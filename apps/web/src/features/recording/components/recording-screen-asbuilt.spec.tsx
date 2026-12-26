import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { BLOWING_MAIN_GROUP, type DrawingStateSource } from '@ftth/shared';
import { renderScreen } from '@/test-utils/render';
import {
  ITEM_PIPE,
  ROUTE,
  USER,
  fakeServices,
  makeBundle,
  makeStateSource,
  must,
  type FakeOptions,
} from '../testing/fixtures';
import { boundsOf, fitBounds, mapFeatures, toScreen } from '../model/map-model';
import { routeFeature } from '../model/part-picker-model';
import { RecordingScreen } from './recording-screen';

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
});

/** The pipe line of the catalog is a laying line («تركيب مواسير جديدة»), so the drawing reads it. */
const PIPE_GROUP = { main: 'مواسير', sub: 'تركيب مواسير جديدة' };
const base = makeBundle();
const bundle = makeBundle({
  catalog: base.catalog.map((item) =>
    item.id === ITEM_PIPE ? { ...item, group: PIPE_GROUP } : item,
  ),
  elementGroups: [
    { element: 'route_general', mains: ['مواسير', 'Digging', BLOWING_MAIN_GROUP] },
    { element: 'cabinet', mains: ['مواسير'] },
    { element: 'planning', mains: ['As Built'] },
  ],
});

const laid = (part: unknown) => ({
  key: 'u1:1',
  featureId: ROUTE,
  workOrderItemId: ITEM_PIPE,
  status: 'approved' as const,
  workType: 'civil' as const,
  group: PIPE_GROUP,
  description: 'Line P-1',
  unit: 'm',
  quantity: '30',
  dimensions: null,
  part,
  scope: null,
  materials: [],
});
const TICK = {
  featureId: ROUTE,
  stage: 'civil' as const,
  finished: true,
  sharedDig: false,
  byName: 'Supervisor two',
  at: '2026-12-01T07:00:00.000Z',
};

function setup(state: DrawingStateSource | null, options: FakeOptions = {}, canEdit = true) {
  const fake = fakeServices({
    bundle,
    ...(state ? { state } : {}),
    ...options,
  });
  const view = renderScreen(
    <RecordingScreen
      projectId="0f8fad5b-d9cb-469f-a165-70867728950e"
      services={fake.services}
      identity={{ userId: USER, displayName: 'Supervisor one' }}
      canEditAsBuilt={canEdit}
    />,
  );
  return { ...fake, ...view, user: userEvent.setup() };
}
type Ctx = ReturnType<typeof setup>;

const pickRoute = async ({ user }: Ctx) =>
  user.click(await screen.findByRole('button', { name: /R-100/ }));
const op = (ctx: Ctx, index = 0) => must(ctx.calls.push[index]?.ops[0]);

/** Where a point of the route is on the picture of the part. */
const features = mapFeatures(bundle.features, []);
const routeOnly = boundsOf([
  routeFeature(
    must(features.find((f) => f.id === ROUTE)).geometry.type === 'LineString'
      ? (
          must(features.find((f) => f.id === ROUTE)).geometry as { coordinates: [number, number][] }
        ).coordinates.map(([x, y]) => ({ x, y }))
      : [],
  ),
]);
const VIEW = fitBounds(must(routeOnly), 640, 420);
const clickRoute = (x: number) => {
  const { sx, sy } = toScreen(VIEW, x, 3300000);
  fireEvent.click(document.querySelector('[data-part-map]') as HTMLElement, {
    clientX: sx,
    clientY: sy,
  });
};

describe('recording a part of a route (ADR-097)', () => {
  it('asks for the part after the lines, blocks the save without it, and sends it with the line', async () => {
    const ctx = setup(makeStateSource());
    const { user } = ctx;
    await pickRoute(ctx);
    await user.click(await screen.findByRole('radio', { name: 'Civil' }));
    await user.click(await screen.findByRole('button', { name: /مواسير/ }));
    await user.click(await screen.findByRole('button', { name: /تركيب مواسير جديدة/ }));
    await user.click(await screen.findByRole('button', { name: /Add P-1/ }));
    await user.type(await screen.findByLabelText(/Quantity \(m\)/), '5');
    // The drawing state was read once for the picked drawing.
    await waitFor(() => expect(ctx.calls.state).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getAllByText(/Mark the executed part on the route/).length).toBeGreaterThan(0);
    expect(ctx.calls.push).toHaveLength(0);
    // A part of it: the first point, then the last.
    await user.click(screen.getByRole('radio', { name: 'A part of it' }));
    clickRoute(500020);
    clickRoute(500070);
    expect(screen.getByText(/50 m on the drawing/)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByText(/Mark the executed part on the route/)).toBeNull(),
    );
    await user.upload(
      screen.getByTestId('photo-file'),
      new File([new Uint8Array([1, 2])], 'site.jpg', { type: 'image/jpeg' }),
    );
    await screen.findByAltText('Photo 1');
    await user.click(await screen.findByLabelText(/I understand the warnings/));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved and sent.')).toBeInTheDocument();
    const sent = op(ctx);
    if (sent.kind !== 'execution_update.record') throw new Error('op');
    // The part is the place only: the typed quantity is what is sent.
    expect(sent.payload.lines[0]).toMatchObject({
      quantity: '5',
      part: { kind: 'between', from: [500020, 3300000], to: [500070, 3300000] },
    });
  }, 30_000);

  it('draws the stretches already executed for the line, with their word', async () => {
    const ctx = setup(
      makeStateSource({
        work: [laid({ kind: 'between', from: [500000, 3300000], to: [500030, 3300000] })],
      }),
    );
    const { user } = ctx;
    await pickRoute(ctx);
    await user.click(await screen.findByRole('radio', { name: 'Civil' }));
    await user.click(await screen.findByRole('button', { name: /مواسير/ }));
    await user.click(await screen.findByRole('button', { name: /تركيب مواسير جديدة/ }));
    await user.click(await screen.findByRole('button', { name: /Add P-1/ }));
    const svg = await screen.findByTestId('part-picker-svg');
    expect(within(svg as unknown as HTMLElement).getByText('Already executed')).toBeInTheDocument();
  });

  it('still asks for the part when the state cannot be read (the route of the bundle)', async () => {
    const ctx = setup(null);
    const { user } = ctx;
    await pickRoute(ctx);
    await user.click(await screen.findByRole('radio', { name: 'Civil' }));
    await user.click(await screen.findByRole('button', { name: /مواسير/ }));
    await user.click(await screen.findByRole('button', { name: /تركيب مواسير جديدة/ }));
    await user.click(await screen.findByRole('button', { name: /Add P-1/ }));
    await user.click(await screen.findByRole('radio', { name: 'Whole route' }));
    expect(screen.queryByText('What is left')).toBeNull();
    expect(screen.getByRole('radio', { name: 'Whole route' })).toBeChecked();
  });
});

describe('«هل اكتمل؟» (ADR-097)', () => {
  it('says what is left and keeps the button off while something else is open', async () => {
    const ctx = setup(makeStateSource());
    await pickRoute(ctx);
    expect(await screen.findByText('What is left')).toBeInTheDocument();
    expect(screen.getByText('Laying')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Civil is finished' })).toBeDisabled();
    expect(screen.getAllByText('Record what is left first.').length).toBeGreaterThan(0);
  });

  it('ticks civil when only the tick is left: one element_state.set, then the state is read again', async () => {
    const ctx = setup(makeStateSource({ work: [laid({ kind: 'whole' })] }));
    await pickRoute(ctx);
    const button = await screen.findByRole('button', { name: 'Civil is finished' });
    await waitFor(() => expect(button).toBeEnabled());
    await ctx.user.click(button);
    const sent = op(ctx);
    expect(ctx.calls.push[0]?.asBuilt).toBe('2');
    expect(sent.kind).toBe('element_state.set');
    expect(sent).toMatchObject({
      payload: { featureId: ROUTE, stage: 'civil', finished: true, sharedDig: false },
    });
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    await waitFor(() => expect(ctx.calls.state.length).toBeGreaterThan(1));
  });

  it('shows who ticked and when, and takes it back with a new operation', async () => {
    const ctx = setup(makeStateSource({ work: [laid({ kind: 'whole' })], ticks: [TICK] }));
    await pickRoute(ctx);
    expect(await screen.findByText(/Supervisor two ·/)).toBeInTheDocument();
    await ctx.user.click(screen.getByRole('button', { name: 'Take “finished” back' }));
    expect(op(ctx)).toMatchObject({
      kind: 'element_state.set',
      payload: { stage: 'civil', finished: false },
    });
  });

  it('«الحفر مشترك» keeps the tick it finds', async () => {
    const ctx = setup(makeStateSource({ work: [laid({ kind: 'whole' })], ticks: [TICK] }));
    await pickRoute(ctx);
    await ctx.user.click(await screen.findByRole('checkbox', { name: /digging is shared/i }));
    expect(op(ctx)).toMatchObject({
      payload: { stage: 'civil', finished: true, sharedDig: true },
    });
  });

  it('sends the same operation again after a lost connection', async () => {
    const { ApiClientError } = await import('@/shared/api/bff-client');
    let calls = 0;
    const ctx = setup(makeStateSource({ work: [laid({ kind: 'whole' })] }), {
      pushAnswers: (request) => {
        calls += 1;
        return calls === 1
          ? new ApiClientError('NETWORK', 0)
          : {
              clientOpId: request.ops[0]?.clientOpId ?? '',
              outcome: 'applied',
              updateId: '0a8fad5b-d9cb-469f-a165-70867728950a',
            };
      },
    });
    await pickRoute(ctx);
    const button = await screen.findByRole('button', { name: 'Civil is finished' });
    await waitFor(() => expect(button).toBeEnabled());
    await ctx.user.click(button);
    await ctx.user.click(await screen.findByRole('button', { name: /Retry/ }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(ctx.calls.push).toHaveLength(2);
    expect(op(ctx, 1).clientOpId).toBe(op(ctx, 0).clientOpId);
  });
});

describe('«تغيير على العنصر» (ADR-097)', () => {
  it('cancels after the confirmation, as an edit on the data axis', async () => {
    const ctx = setup(makeStateSource());
    await pickRoute(ctx);
    await ctx.user.click(await screen.findByText('Change the element'));
    await ctx.user.click(screen.getByRole('button', { name: 'Cancel the element' }));
    expect(screen.getByText(/will not be built/)).toBeInTheDocument();
    await ctx.user.click(
      screen.getAllByRole('button', { name: 'Send for review' })[0] as HTMLElement,
    );
    expect(op(ctx)).toMatchObject({
      kind: 'asbuilt_edit.record',
      payload: { kind: 'cancel', featureId: ROUTE, baseVersion: 0, note: null },
    });
    expect(await screen.findByText('Sent for review')).toBeInTheDocument();
  });

  it('explains before sending why an element with work is not cancelled', async () => {
    const ctx = setup(makeStateSource({ work: [laid({ kind: 'whole' })] }));
    await pickRoute(ctx);
    await ctx.user.click(await screen.findByText('Change the element'));
    expect(screen.getByRole('button', { name: 'Cancel the element' })).toBeDisabled();
    expect(document.querySelector('[data-change-problem="ELEMENT_HAS_WORK"]')).not.toBeNull();
    expect(ctx.calls.push).toHaveLength(0);
  });

  it('sends only the fields that changed', async () => {
    const ctx = setup(makeStateSource());
    await pickRoute(ctx);
    await ctx.user.click(await screen.findByText('Change the element'));
    const code = screen.getByLabelText('Number or name');
    await ctx.user.clear(code);
    await ctx.user.type(code, 'R-200');
    const panel = document.querySelector('[data-element-change]') as HTMLElement;
    await ctx.user.type(within(panel).getByLabelText(/Note/), 'Renamed on site');
    await ctx.user.click(screen.getByRole('button', { name: 'Send for review' }));
    expect(op(ctx)).toMatchObject({
      payload: { kind: 'change', changes: { code: 'R-200' }, note: 'Renamed on site' },
    });
  });

  it('says «nothing changed» and sends nothing for an untouched form', async () => {
    const ctx = setup(makeStateSource());
    await pickRoute(ctx);
    await ctx.user.click(await screen.findByText('Change the element'));
    await ctx.user.click(screen.getByRole('button', { name: 'Send for review' }));
    expect(screen.getByText('Nothing changed.')).toBeInTheDocument();
    expect(ctx.calls.push).toHaveLength(0);
  });

  it('shows a change that waits for review', async () => {
    const pending = {
      id: '0a8fad5b-d9cb-469f-a165-0000000000b1',
      clientOpId: '0a8fad5b-d9cb-469f-a165-0000000000b2',
      featureId: ROUTE,
      kind: 'cancel',
      featureType: 'route',
      designRevisionId: '4f8fad5b-d9cb-469f-a165-70867728950a',
      baseVersion: 0,
      geometry: null,
      label: null,
      lengthM: null,
      note: null,
      userId: USER,
      userName: 'Supervisor one',
      deviceId: '0c8fad5b-d9cb-469f-a165-70867728950a',
      capturedAt: '2026-12-01T07:00:00.000Z',
      receivedAt: '2026-12-01T07:00:01.000Z',
      flags: [],
      status: 'pending',
      reviewReason: null,
      reviewedBy: null,
      reviewedAt: null,
      approvedVersion: null,
    } as const;
    const ctx = setup(makeStateSource({ pending: [pending] }));
    await pickRoute(ctx);
    await ctx.user.click(await screen.findByText('Change the element'));
    expect(screen.getByText('A change of the element is waiting for review.')).toBeInTheDocument();
  });

  it('a cancelled element offers no recording, only the restore', async () => {
    const approved = {
      featureId: ROUTE,
      featureType: 'route' as const,
      added: false,
      geometry: {
        type: 'LineString' as const,
        coordinates: [
          [500000, 3300000],
          [500100, 3300000],
        ],
      },
      lengthM: '100',
      label: null,
      geometryVersion: 0,
      labelVersion: 0,
      dataVersion: 3,
      cancelled: true,
    };
    const ctx = setup(makeStateSource({ approved: [approved] }), {
      bundle: makeBundle({ ...bundle, asBuilt: [approved] }),
    });
    await pickRoute(ctx);
    await waitFor(() => expect(document.querySelector('[data-element-cancelled]')).not.toBeNull());
    expect(screen.queryByRole('radio', { name: 'Civil' })).toBeNull();
    await ctx.user.click(await screen.findByRole('button', { name: 'Restore the element' }));
    expect(op(ctx)).toMatchObject({
      kind: 'asbuilt_edit.record',
      payload: { kind: 'restore', baseVersion: 3 },
    });
  });

  it('is not offered to a user who may not edit the As-Built', async () => {
    const ctx = setup(makeStateSource(), {}, false);
    await pickRoute(ctx);
    await screen.findByText('What is left');
    expect(screen.queryByText('Change the element')).toBeNull();
  });
});
