import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DrawingViewState } from '@ftth/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreen } from '@/test-utils/render';
import { FILE_ID, testView } from '../model/drawing-test-view';
import { createMockContext, FakePath2D } from '../model/mock-canvas';
import { fitTransform, toScreen } from '../model/view-transform';
import { DrawingViewer } from './drawing-viewer';

/** The owner's own AutoLISP commands on the CAD screen (owner 2026-12-22). */

const api = vi.hoisted(() => ({
  getDrawingViewState: vi.fn(),
  requestDrawingView: vi.fn(),
  getDrawingView: vi.fn(),
  listDrawingProblems: vi.fn(),
  listCorrections: vi.fn(),
  createCorrection: vi.fn(),
  createCorrections: vi.fn(),
}));
vi.mock('../api/design-revisions-api', () => api);
const installationApi = vi.hoisted(() => ({
  getInstallation: vi.fn(),
  createTrenchMark: vi.fn(),
  withdrawTrenchMark: vi.fn(),
  setInstallationAnswer: vi.fn(),
}));
vi.mock('@/features/installation/api/installation-api', () => installationApi);
const mappingApi = vi.hoisted(() => ({ getMapping: vi.fn() }));
vi.mock('@/features/cad-mapping/api/mapping-api', () => mappingApi);
const boxApi = vi.hoisted(() => ({
  getBoxTypesReport: vi.fn(),
  getBoxTypeState: vi.fn(),
  listAllBoxes: vi.fn(),
}));
vi.mock('@/features/box-types/api/box-types-api', () => boxApi);
const orderApi = vi.hoisted(() => ({ listWorkOrders: vi.fn(), getWorkOrder: vi.fn() }));
vi.mock('@/features/work-orders/api/work-orders-api', () => orderApi);

const PROJECT = '11111111-1111-4111-8111-111111111111';
const REVISION = '22222222-2222-4222-8222-222222222222';
const ready: DrawingViewState = {
  cadFileId: FILE_ID,
  status: 'ready',
  errorCode: null,
  sizeBytes: 1234,
  renderedAt: '2026-11-09T10:00:00+00:00',
};

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  Object.values(installationApi).forEach((fn) => fn.mockReset());
  Object.values(boxApi).forEach((fn) => fn.mockReset());
  Object.values(orderApi).forEach((fn) => fn.mockReset());
  mappingApi.getMapping.mockReset();
  api.getDrawingViewState.mockResolvedValue(ready);
  api.listDrawingProblems.mockResolvedValue({ total: 0, warningTotal: 0, items: [] });
  api.listCorrections.mockResolvedValue({ items: [], activeCount: 0 });
  api.getDrawingView.mockResolvedValue(testView());
  api.createCorrections.mockResolvedValue({ items: [] });
  mappingApi.getMapping.mockResolvedValue({
    cadFileId: FILE_ID,
    layers: [{ name: 'Sap' }, { name: 'Route' }],
    mapping: {
      metresPerUnit: '1',
      version: 1,
      rules: [
        { source: 'layer', layer: 'Sap', target: 'label' },
        { source: 'layer', layer: 'Route', target: 'route' },
      ],
    },
  });
  vi.stubGlobal('Path2D', FakePath2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(createMockContext() as never);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function openWorkspace() {
  renderScreen(
    <DrawingViewer
      projectId={PROJECT}
      revisionId={REVISION}
      cadFileId={FILE_ID}
      enabled
      canWrite
      canFix
      isGeneral={false}
      isSecondary={false}
      focus={null}
    />,
  );
  const canvas = await screen.findByLabelText(/The drawing: drag to pan/);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Edit the drawing' }));
  return { canvas, user };
}

const command = () => screen.getByLabelText('Command') as HTMLInputElement;
const prompt = () => screen.getByTestId('cad-prompt').textContent ?? '';
const history = () => screen.getByRole('log', { name: 'Command history' }).textContent ?? '';
type User = ReturnType<typeof userEvent.setup>;
const type = async (user: User, text: string) => user.type(command(), `${text}{Enter}`);
const size = { width: 800, height: 600 };
const tf = fitTransform(testView().extents, size);
/** A click on the drawing point (x, y) of the fitted view. */
async function clickAt(user: User, canvas: Element, x: number, y: number) {
  const p = toScreen(tf, size, x, y);
  await user.pointer([
    { keys: '[MouseLeft>]', target: canvas, coords: { clientX: p.x, clientY: p.y } },
    { keys: '[/MouseLeft]' },
  ]);
}
const sent = () =>
  (
    api.createCorrections.mock.calls[0]?.[2] as {
      items: { correction: Record<string, unknown> }[];
    }
  ).items.map((item) => item.correction);
const save = async (user: User) => user.click(screen.getByRole('button', { name: /^Save \(/ }));

const corr = () => sent();

describe('TL (Total Length)', { timeout: 30_000 }, () => {
  it('adds up the picked curves (PickFirst) and shows the total', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    const { canvas, user } = await openWorkspace();
    await clickAt(user, canvas, 25, 0);
    await clickAt(user, canvas, 75, 25);
    await type(user, 'tl');
    expect(history()).toContain('Total length = 125.0000');
    expect(alert).toHaveBeenCalledWith('Total length = 125.0000');
  });
});

describe('MYFILLET', { timeout: 30_000 }, () => {
  it('asks the radius, then fillets every corner of the picked polylines with true arcs', async () => {
    const { canvas, user } = await openWorkspace();
    await type(user, 'myfillet');
    expect(prompt()).toBe('MYFILLET Enter Fillet Radius:');
    await type(user, '5');
    expect(history()).toContain('Select Polylines to fillet:');
    await clickAt(user, canvas, 25, 0);
    await type(user, '');
    expect(history()).toContain('Done! 1 Polylines processed.');
    await save(user);
    const [edit] = corr();
    expect(edit).toMatchObject({ kind: 'set_curve', handle: 'A', closed: false });
    const vertices = (edit as { vertices: number[][] }).vertices;
    expect(vertices.map((v) => [v[0], v[1]])).toEqual([
      [0, 0],
      [45, 0],
      [50, 5],
      [50, 25],
    ]);
    expect(vertices[1]?.[2]).toBeCloseTo(Math.tan(Math.PI / 8), 5);
  });
});

describe('EXPLODEM', { timeout: 30_000 }, () => {
  it('explodes a block to its shapes and says what cannot be exploded', async () => {
    const { canvas, user } = await openWorkspace();
    await clickAt(user, canvas, 21, 20);
    await clickAt(user, canvas, 75, 25);
    await type(user, 'explodem');
    expect(history()).toContain('1 was not able to be exploded.');
    await save(user);
    expect(corr()).toEqual([
      { kind: 'erase_item', handle: 'A1' },
      expect.objectContaining({
        kind: 'add_curve',
        layer: 'Sap',
        points: [
          [20, 20],
          [22, 20],
          [22, 22],
          [20, 22],
          [20, 20],
        ],
      }),
    ]);
  });

  it('explodes a polyline to lines', async () => {
    const { canvas, user } = await openWorkspace();
    await clickAt(user, canvas, 25, 0);
    await type(user, 'explodem');
    await save(user);
    expect(
      corr()
        .filter((c) => c.kind === 'add_curve')
        .map((c) => c.points),
    ).toEqual([
      [
        [0, 0],
        [50, 0],
      ],
      [
        [50, 0],
        [50, 25],
      ],
    ]);
  });
});

describe('RPL and MTE', { timeout: 30_000 }, () => {
  it('RPL replaces the text of the picked texts', async () => {
    const { canvas, user } = await openWorkspace();
    await type(user, 'rpl');
    expect(history()).toContain('--- Replace Selected Texts Command ---');
    await clickAt(user, canvas, 32, 31);
    await type(user, '');
    expect(prompt()).toBe('RPL Enter new text:');
    await type(user, 'SP 12');
    expect(history()).toContain('Successfully updated (1) objects.');
    await save(user);
    expect(corr()).toEqual([{ kind: 'set_text', handle: 'T1', text: 'SP 12' }]);
  });

  it('MTE takes the picked texts and changes height and rotation; eXit becomes the default', async () => {
    const { canvas, user } = await openWorkspace();
    await clickAt(user, canvas, 32, 31);
    await type(user, 'mte');
    expect(history()).toContain('1 text object(s) ready to edit.');
    expect(prompt()).toBe('MTE Edit [Text/Height/Rotation/Style/eXit] <Text>:');
    await type(user, 'h');
    await type(user, '5');
    expect(history()).toContain('Height changed on 1 of 1 object(s).');
    expect(prompt()).toBe('MTE Edit [Text/Height/Rotation/Style/eXit] <eXit>:');
    await type(user, 'r');
    await type(user, '90');
    await type(user, '');
    expect(prompt()).toBe('Type a command');
    await save(user);
    expect(corr()).toEqual([
      { kind: 'scale_item', handle: 'T1', x: 30, y: 30, factor: 2 },
      { kind: 'rotate_item', handle: 'T1', x: 30, y: 30, angle: 90 },
    ]);
  });
});

describe('ADD (Numbering)', { timeout: 30_000 }, () => {
  it('places numbers by the pattern on layer ADD, then asks a new pattern on Enter', async () => {
    const { canvas, user } = await openWorkspace();
    await type(user, 'add');
    expect(prompt()).toBe('ADD Select object, or [Name] to type a layer name <ADD>:');
    await type(user, '');
    expect(history()).toContain('Working on layer: ADD');
    expect(prompt()).toBe('ADD Text height <2.5000>:');
    await type(user, '2');
    await type(user, 'SP-4-$');
    expect(prompt()).toBe('ADD Starting number <1>:');
    await type(user, '');
    expect(prompt()).toBe('ADD First point (SP-4-1):');
    await clickAt(user, canvas, 10, 10);
    expect(prompt()).toBe('ADD Next point (SP-4-2) [Enter = new pattern, Esc = exit]:');
    await type(user, '');
    expect(prompt()).toBe('ADD Numbering pattern, $ = number <$>:');
    await user.keyboard('{Escape}');
    await save(user);
    const [layer, text] = corr();
    expect(layer).toEqual({ kind: 'add_layer', layer: 'ADD', like: null });
    expect(text).toMatchObject({ kind: 'add_text', layer: 'ADD', text: 'SP-4-1', height: 2 });
  });
});

describe('DDFIBER', { timeout: 30_000 }, () => {
  it('Manual: End A → along the nearest master → perpendicular → each box', async () => {
    const { canvas, user } = await openWorkspace();
    await type(user, 'ddfiber');
    expect(history()).toContain('Manual = pick boxes one by one');
    expect(prompt()).toBe('DDFIBER Drawing method [Manual/Auto] <Auto>:');
    await type(user, 'm');
    expect(history()).toContain('Select master fiber cable(s) (LWPOLYLINE)');
    await clickAt(user, canvas, 25, 0);
    await type(user, '');
    await type(user, '0,0');
    expect(history()).toContain('1 master cable(s) loaded.');
    await type(user, '40,10');
    await type(user, '');
    expect(history()).toContain('Created 1 fiber cables.');
    await save(user);
    expect(corr()[0]).toMatchObject({
      kind: 'add_curve',
      layer: 'Route',
      points: [
        [0, 0],
        [40, 0],
        [40, 10],
      ],
    });
    expect(corr().some((c) => c.kind === 'set_style')).toBe(true);
  });
});

describe('CIVILPATH', { timeout: 30_000 }, () => {
  it('merges the cables into one route on layer Civil Path and reports the lengths', async () => {
    vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    const { canvas, user } = await openWorkspace();
    await clickAt(user, canvas, 25, 0);
    await clickAt(user, canvas, 75, 25);
    await type(user, 'civilpath');
    expect(prompt()).toBe('CIVILPATH Q1 - Max gap to merge <1.000>:');
    await type(user, '');
    expect(prompt()).toBe('CIVILPATH Q2 - Drawing units in 1 meter <1.000>:');
    await type(user, '');
    expect(history()).toContain('Trench length (merged)   : 125.00');
    await save(user);
    const curves = corr().filter((c) => c.kind === 'add_curve');
    expect(corr()[0]).toEqual({ kind: 'add_layer', layer: 'Civil Path', like: null });
    expect(curves).toHaveLength(1);
    expect(curves[0]).toMatchObject({
      layer: 'Civil Path',
      points: [
        [0, 0],
        [50, 0],
        [50, 25],
        [100, 25],
      ],
    });
  });
});

describe('OA (Object Align)', { timeout: 30_000 }, () => {
  it('places a copy on the curve facing the cursor; + steps the offset', async () => {
    const { canvas, user } = await openWorkspace();
    await clickAt(user, canvas, 32, 31);
    await type(user, 'oa');
    expect(prompt()).toBe('OA Specify basepoint <center>:');
    await type(user, '');
    expect(prompt()).toBe('OA Select curve to align objects <exit>:');
    await clickAt(user, canvas, 75, 25);
    expect(prompt()).toBe('OA [+/-] for [O]ffset | [</>] for [R]otation | [M]ultiple | <[E]xit>:');
    await clickAt(user, canvas, 75, 35);
    expect(prompt()).toBe('Type a command');
    await save(user);
    const [copy, ...rest] = corr();
    expect(copy).toMatchObject({ kind: 'copy_item', handle: 'T1' });
    expect(rest.filter((c) => c.kind === 'rotate_item')).toEqual([]);
  });
});

describe('LABELMACHINE', { timeout: 30_000 }, () => {
  it('Mode 1: copies the label to the head of every polyline of the layer, slid by +', async () => {
    const { canvas, user } = await openWorkspace();
    await type(user, 'labelmachine');
    expect(prompt()).toBe('LABELMACHINE Choose mode [Mode1/Mode2] <Mode1>:');
    await type(user, '1');
    expect(prompt()).toBe('LABELMACHINE Select a polyline to take its layer:');
    await clickAt(user, canvas, 25, 0);
    await clickAt(user, canvas, 32, 31);
    await type(user, '');
    await type(user, '30,30');
    expect(prompt()).toBe('LABELMACHINE Which end is the head [Start/End/Pick element] <End>:');
    await type(user, '');
    expect(prompt()).toMatch(/^LABELMACHINE Offset 0\.000 \| Rot 0\.0 \|/);
    // + acts at once (live key, like the LISP grread loop); Enter then exits the adjust loop.
    await type(user, '+');
    expect(prompt()).toBe('LABELMACHINE Update the length text in the labels? [Yes/No] <No>:');
    await type(user, '');
    expect(history()).toMatch(/Done\. Layer: Route \| labels placed: 1/);
    await save(user);
    expect(corr()).toEqual([
      { kind: 'add_layer', layer: 'Label Machine - Layer', like: null },
      { kind: 'copy_item', handle: 'T1', dx: 20, dy: -6, toLayer: 'Label Machine - Layer' },
    ]);
  });
});
