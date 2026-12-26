import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDrawingState, DRAWING_VIEW_VERSION, type DrawingStateSource } from '@ftth/shared';
import { PROJECT_ID, renderScreen } from '@/test-utils/render';
import { allCivil, approve, id, record, secondary } from '../testing/drawing-fixtures';
import { fakeContext, stubCanvas } from '../testing/fake-canvas';
import { fitBounds, toScreen } from '@/features/recording/model/map-model';
import { elementBounds } from '../model/built-layers';
import { panelOf, type PanelModel } from '../model/panel-model';
import { AsBuiltScreen } from './asbuilt-screen';
import { ElementPanel } from './element-panel';
import { StageChecklist } from './stage-checklist';

const API = `/api/projects/${PROJECT_ID}`;
const SITE = '00000000-0000-4000-8000-0000000000a1';
const CAD_1 = '00000000-0000-4000-8000-0000000000c1';
const CAD_2 = '00000000-0000-4000-8000-0000000000c2';
const GENERAL = '00000000-0000-4000-8000-0000000000d2';

type Answer = { status?: number; body: unknown };
type Route = (url: string) => Answer | undefined;

function stubApi(routes: Route) {
  const urls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(url);
      const answer = routes(url) ?? { status: 404, body: { code: 'NOT_FOUND', message: 'x' } };
      return new Response(JSON.stringify(answer.body), {
        status: answer.status ?? 200,
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
  return urls;
}

const list = {
  items: [
    {
      drawingId: id('drawing'),
      siteId: SITE,
      siteName: 'Site A',
      kind: 'secondary',
      ordinal: 2,
      revisionId: id('revision'),
      revNo: 3,
      cadFileId: CAD_1,
    },
    {
      drawingId: GENERAL,
      siteId: SITE,
      siteName: 'Site A',
      kind: 'general',
      ordinal: 1,
      revisionId: id('revision'),
      revNo: 1,
      cadFileId: CAD_2,
    },
  ],
};

const emptyView = {
  version: DRAWING_VIEW_VERSION,
  cadFileId: CAD_1,
  extents: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
  layers: [{ name: '0', color: '#ffffff', visible: true }],
  entities: [],
  truncated: false,
};

const viewState = (status: 'none' | 'queued' | 'ready') => ({
  cadFileId: CAD_1,
  status,
  errorCode: null,
  sizeBytes: status === 'ready' ? 10 : null,
  renderedAt: status === 'ready' ? '2026-12-26T10:00:00.000Z' : null,
});

function serve(source: DrawingStateSource, extra: Route = () => undefined): string[] {
  return stubApi((url) => {
    const custom = extra(url);
    if (custom) return custom;
    if (url === `${API}/asbuilt/drawings`) return { body: list };
    if (url === `${API}/asbuilt/drawings/${source.drawing.drawingId}/state`)
      return { body: source };
    if (url === `${API}/asbuilt/drawings/${GENERAL}/state`) {
      return {
        body: { ...source, drawing: { ...source.drawing, drawingId: GENERAL, kind: 'general' } },
      };
    }
    if (url.includes('/cad-files/') && url.endsWith('/view/status')) {
      return { body: viewState('ready') };
    }
    if (url.includes('/cad-files/') && url.endsWith('/view')) return { body: emptyView };
    if (url.includes('/asbuilt/edits')) return { body: { items: [], total: 0 } };
    return undefined;
  });
}

let restore: () => void = () => {};
beforeEach(() => {
  restore = stubCanvas(fakeContext());
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  restore();
  vi.unstubAllGlobals();
});

const open = (props: Partial<Parameters<typeof AsBuiltScreen>[0]> = {}) =>
  renderScreen(
    <AsBuiltScreen
      projectId={PROJECT_ID}
      initialTab="drawing"
      initialDrawingId={null}
      {...props}
    />,
  );

describe('the As-Built page tabs', () => {
  it('opens on the drawing tab and keeps the other tab in the address', async () => {
    serve(secondary());
    open();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['As-Built drawing', 'Shape edits']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(tabs[1] as HTMLElement);
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    expect(window.location.search).toBe('?tab=edits');
    expect(await screen.findByRole('heading', { name: 'As-Built review' })).toBeInTheDocument();
    await userEvent.click(tabs[0] as HTMLElement);
    expect(window.location.search).toBe('');
  });

  it('opens on the list of edits when the address says so, with the exports panel', async () => {
    serve(secondary());
    open({ initialTab: 'edits' });
    expect(screen.getByRole('tab', { name: 'Shape edits' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await screen.findByRole('heading', { name: 'As-Built review' })).toBeInTheDocument();
  });

  it('moves between tabs with the arrow keys', async () => {
    serve(secondary());
    open();
    const first = screen.getAllByRole('tab')[0] as HTMLElement;
    first.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getAllByRole('tab')[1]).toHaveAttribute('aria-selected', 'true');
  });
});

describe('the drawing tab', () => {
  it('picks the site, then the drawing, and keeps the drawing in the address', async () => {
    const from = secondary();
    serve(from);
    open({ initialDrawingId: id('drawing') });
    const drawing = (await screen.findByLabelText('Drawing')) as HTMLSelectElement;
    expect(
      within(drawing)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Main · Revision 1', 'Secondary 2 · Revision 3']);
    expect(drawing.value).toBe(id('drawing'));
    expect(screen.getByLabelText('Site')).toHaveValue(SITE);
    await userEvent.selectOptions(drawing, GENERAL);
    expect(window.location.search).toBe(`?drawing=${GENERAL}`);
  });

  it('draws read-only on a canvas with an accessible name, buttons and the two toggles', async () => {
    serve(secondary());
    open({ initialDrawingId: id('drawing') });
    const canvas = await screen.findByRole('group', {
      name: /As-Built drawing: drag to move/,
    });
    expect(canvas).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zoom out' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Whole drawing' })).toBeInTheDocument();
    const texts = screen.getByLabelText('Texts on the elements');
    expect(texts).toBeChecked();
    await userEvent.click(texts);
    expect(texts).not.toBeChecked();
    expect(screen.getByLabelText('Original drawing')).toBeChecked();
  });

  it('shows the elements alone, with a word, when the original drawing cannot be loaded', async () => {
    serve(secondary(), (url) =>
      url.endsWith('/view')
        ? { status: 404, body: { code: 'NOT_FOUND', message: 'x' } }
        : undefined,
    );
    open({ initialDrawingId: id('drawing') });
    expect(
      await screen.findByText(
        'The original drawing is not available: the elements are shown alone.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('group', { name: /As-Built drawing/ })).toBeInTheDocument();
  });

  it('asks for the original drawing when it was never made, the elements shown meanwhile', async () => {
    const urls = serve(secondary(), (url) =>
      url.endsWith('/view/status')
        ? { body: viewState('none') }
        : url.endsWith('/view')
          ? { status: 202, body: viewState('queued') }
          : undefined,
    );
    open({ initialDrawingId: id('drawing') });
    expect(await screen.findByText(/being prepared for the first time/)).toBeInTheDocument();
    expect(screen.getByRole('group', { name: /As-Built drawing/ })).toBeInTheDocument();
    // Asked once; the file itself is read only when it is ready.
    expect(urls.filter((url) => url.endsWith(`/cad-files/${CAD_1}/view`))).toHaveLength(1);
  });

  it('says so when there is no published drawing', async () => {
    stubApi((url) => (url === `${API}/asbuilt/drawings` ? { body: { items: [] } } : undefined));
    open();
    expect(await screen.findByText('No published drawing yet.')).toBeInTheDocument();
  });

  it('shows a failed list with a way to try again', async () => {
    let calls = 0;
    stubApi((url) => {
      if (url !== `${API}/asbuilt/drawings`) return undefined;
      calls += 1;
      return calls === 1
        ? { status: 500, body: { code: 'INTERNAL', message: 'x' } }
        : { body: { items: [] } };
    });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No published drawing yet.')).toBeInTheDocument();
  });

  it('shows a failed state with a way to try again while the pickers stay', async () => {
    stubApi((url) => {
      if (url === `${API}/asbuilt/drawings`) return { body: list };
      if (url.endsWith('/state')) return { status: 500, body: { code: 'INTERNAL', message: 'x' } };
      return undefined;
    });
    open({ initialDrawingId: id('drawing') });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByLabelText('Drawing')).toBeInTheDocument();
  });

  it('is loading first', () => {
    stubApi(() => new Promise<never>(() => {}) as never);
    open();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('lists the cabinets of a Secondary; a click selects the element and opens its panel', async () => {
    const from = secondary();
    allCivil(from);
    approve(from, 'b2', { cancelled: true });
    serve(from);
    open({ initialDrawingId: id('drawing') });
    const cabinets = await screen.findByRole('region', { name: 'Cabinets of the drawing' });
    expect(within(cabinets).getByText('1-4')).toBeInTheDocument();
    expect(within(cabinets).getAllByText(/left/).length).toBeGreaterThan(0);
    await userEvent.click(within(cabinets).getByRole('button', { name: 'Show what is left' }));
    // The things that hold the cabinet are named; a click selects one.
    const holds = within(cabinets).getAllByRole('button', { name: /End caps of the spares/ });
    await userEvent.click(holds[0] as HTMLElement);
    const panel = await screen.findByTestId('element-panel');
    expect(within(panel).getByRole('heading', { level: 2 })).toHaveTextContent(/\S/);
    expect(within(panel).getByText('What is left')).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('element-panel')).toBeNull();
    expect(
      screen.getByText('Click an element of the drawing to see its data.'),
    ).toBeInTheDocument();
  });

  it('has no cabinets list on a General', async () => {
    serve(secondary());
    open({ initialDrawingId: GENERAL });
    await screen.findByRole('group', { name: /As-Built drawing/ });
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Cabinets of the drawing' })).toBeNull(),
    );
  });

  it('folds the legend with a sample of each look', async () => {
    serve(secondary());
    open({ initialDrawingId: id('drawing') });
    const legend = await screen.findByTestId('built-legend');
    expect(legend.querySelectorAll('li')).toHaveLength(9);
    expect(legend.tagName).toBe('DETAILS');
  });

  it('reads in Arabic, right to left, with the names of the other screens', async () => {
    serve(secondary());
    renderScreen(
      <AsBuiltScreen
        projectId={PROJECT_ID}
        initialTab="drawing"
        initialDrawingId={id('drawing')}
      />,
      { locale: 'ar' },
    );
    expect(await screen.findByRole('group', { name: /رسمة الأزبلت/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'رسمة الأزبلت' })).toBeInTheDocument();
  });
});

function modelOf(
  from: DrawingStateSource,
  name: string,
): { model: PanelModel; names: Record<string, string> } {
  const state = buildDrawingState(from);
  const model = panelOf(state, id(name)) as PanelModel;
  return {
    model,
    names: { [id('b1')]: 'Box 1-4/1', [id('B')]: 'Route B', [id('s1')]: 'Route s1' },
  };
}

describe('the panel of an element', () => {
  it('for a box with an open path shows the civil steps and what is left', () => {
    const from = secondary();
    allCivil(from);
    approve(from, 'b2', { cancelled: true });
    record(from, 'b1', 'blow', '495');
    record(from, 'b1', 'box', '1');
    const { model, names } = modelOf(from, 'b1');
    renderScreen(<ElementPanel model={model} name="Box 1-4/1" names={names} onClose={() => {}} />);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Box 1-4/1');
    const civil = screen.getByRole('region', { name: 'Civil' });
    expect(civil).toHaveAttribute('data-stage-state', 'open');
    const caps = within(civil)
      .getByText(/End caps of the spares/)
      .closest('li') as HTMLElement;
    expect(caps).toHaveAttribute('data-look', 'open');
    expect(caps).toHaveTextContent('2 left');
    // Installations are not finished before civil, and the panel says so.
    expect(screen.getByText('Installations are not finished before civil.')).toBeInTheDocument();
    expect(screen.getByText('From the cabinet to Box 1-4/1')).toBeInTheDocument();
    expect(screen.getByText('Work recorded on the element')).toBeInTheDocument();
  });

  it('for a finished box shows every step done', () => {
    const from = secondary();
    allCivil(from);
    record(from, 'b3', 'blow', '215');
    record(from, 'b3', 'box', '1');
    const { model, names } = modelOf(from, 'b3');
    renderScreen(<ElementPanel model={model} name="Box 1-4/3" names={names} onClose={() => {}} />);
    expect(screen.getByRole('region', { name: 'Civil' })).toHaveAttribute(
      'data-stage-state',
      'done',
    );
    expect(screen.getByRole('region', { name: 'Installations' })).toHaveAttribute(
      'data-stage-state',
      'done',
    );
    expect(screen.queryByText('Installations are not finished before civil.')).toBeNull();
  });

  it('for a cancelled element shows the badge with its mark and its word', () => {
    const from = secondary();
    approve(from, 'b2', { cancelled: true });
    const { model } = modelOf(from, 'b2');
    renderScreen(<ElementPanel model={model} name="Box 1-4/2" names={{}} onClose={() => {}} />);
    expect(screen.getByText('Cancelled').closest('li')).toHaveTextContent('✕');
    expect(screen.getByText('No work recorded on the element yet.')).toBeInTheDocument();
  });

  it('shows the built value beside the design’s and a waiting line with its word', () => {
    const from = secondary();
    approve(from, 'b3', { changes: { code: '1-4/9' } });
    record(from, 'b3', 'box', '1', null, { status: 'pending' });
    const { model } = modelOf(from, 'b3');
    renderScreen(<ElementPanel model={model} name="Box 1-4/9" names={{}} onClose={() => {}} />);
    expect(screen.getByTestId('plan-code')).toHaveTextContent('In the design:');
    expect(screen.getByTestId('plan-code')).toHaveTextContent('1-4/3');
    expect(screen.getAllByText('Waiting for review').length).toBeGreaterThan(0);
  });
});

describe('StageChecklist', () => {
  it('renders nothing when the element has no stage', () => {
    const { container } = renderScreen(<StageChecklist civil={null} installation={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('names a step by the element it is on when that is not the element itself', () => {
    const from = secondary();
    const { model } = modelOf(from, 'b1');
    renderScreen(
      <StageChecklist
        civil={model.civil}
        installation={model.installation}
        nameOf={(elementId) => (elementId === id('B') ? 'Route B' : '')}
        elementId={id('b1')}
      />,
    );
    expect(screen.getAllByText('Route B').length).toBeGreaterThan(0);
  });

  it('leaves its own title out when the page has it already', () => {
    const { model } = modelOf(secondary(), 'b1');
    renderScreen(
      <StageChecklist civil={model.civil} installation={model.installation} heading={false} />,
    );
    expect(screen.queryByRole('heading', { name: 'What is left' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'What is left' })).toBeInTheDocument();
  });
});

describe('the texts and the picking on the canvas', () => {
  const worked = () => {
    const from = secondary();
    allCivil(from);
    approve(from, 'b2', { cancelled: true });
    record(from, 'b1', 'blow', '495');
    record(from, 'b1', 'box', '1');
    return from;
  };

  it('writes a block per element with its words, and the toggle hides them', async () => {
    serve(worked());
    open({ initialDrawingId: id('drawing') });
    const canvas = await screen.findByTestId('built-canvas');
    await waitFor(() => expect(canvas.querySelectorAll('[data-label]').length).toBeGreaterThan(0));
    // The state is a chip with its word and a mark; the drawing’s own texts stay as written.
    expect(canvas.textContent).toContain('ABF 4 Core *495');
    expect(canvas.textContent).toContain('✓ Complete');
    expect(canvas.textContent).toContain('✕ Cancelled');
    await userEvent.click(screen.getByLabelText('Texts on the elements'));
    expect(canvas.querySelectorAll('[data-label]')).toHaveLength(0);
  });

  it('selects the element under a click and shows its panel', async () => {
    const from = worked();
    serve(from);
    open({ initialDrawingId: id('drawing') });
    const canvas = await screen.findByTestId('built-canvas');
    await screen.findByTestId('built-canvas-surface');
    const bounds = elementBounds(from);
    const vp = fitBounds(bounds as NonNullable<typeof bounds>, 640, 480);
    const at = toScreen(vp, 200, 11);
    fireEvent.click(canvas, { clientX: at.sx, clientY: at.sy });
    const panel = await screen.findByTestId('element-panel');
    expect(within(panel).getByRole('heading', { level: 2 })).toHaveTextContent('1-4/3');
    // A click on nothing leaves the drawing and keeps the panel closed.
    fireEvent.click(canvas, { clientX: 5, clientY: 470 });
    await waitFor(() => expect(screen.queryByTestId('element-panel')).toBeNull());
  });

  it('draws the selected element in a frame and keeps the keyboard on the canvas', async () => {
    serve(worked());
    open({ initialDrawingId: id('drawing') });
    const canvas = await screen.findByTestId('built-canvas');
    canvas.focus();
    await userEvent.keyboard('+');
    await userEvent.keyboard('{ArrowLeft}');
    await userEvent.keyboard('0');
    expect(canvas).toHaveFocus();
  });
});
