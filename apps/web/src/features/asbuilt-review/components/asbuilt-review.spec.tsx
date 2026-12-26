import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AsBuiltExport, AsBuiltLineString } from '@ftth/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectAccess } from '@/features/projects/model/project-access';
import { PROJECT_ID, QC_ACCESS, renderScreen } from '@/test-utils/render';
import { EDIT_ID, makeDetail, makeEdit } from '../model/asbuilt-fixtures';
import { ComparisonDrawing, DrawingLegend } from './comparison-drawing';
import { EditDetailScreen } from './edit-detail';
import { EditList } from './edit-list';
import { ExportsPanel, ExportsPanelView } from './exports-panel';

const SUPERVISOR_ACCESS: ProjectAccess = {
  status: 'member',
  projectId: PROJECT_ID,
  projectName: 'Project',
  roles: ['supervisor'],
  isAdmin: false,
};
const API = `/api/projects/${PROJECT_ID}/asbuilt`;

interface Call {
  method: string;
  url: string;
  body: unknown;
}
type Handler = (call: Call) => { status?: number; body: unknown } | undefined;

/** Stubs `fetch`; every request is recorded and answered by the handler. */
function stubApi(handler: Handler) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const call: Call = {
        method: init?.method ?? 'GET',
        url,
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      };
      calls.push(call);
      const answer = handler(call) ?? { status: 404, body: { code: 'NOT_FOUND', message: 'x' } };
      return new Response(JSON.stringify(answer.body), {
        status: answer.status ?? 200,
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('ComparisonDrawing', () => {
  const design: AsBuiltLineString = {
    type: 'LineString',
    coordinates: [
      [0, 0],
      [120, 0],
    ],
  };
  const proposed: AsBuiltLineString = {
    type: 'LineString',
    coordinates: [
      [0, 0],
      [60, 10],
      [120, 0],
    ],
  };

  it('draws the design dashed and the proposal solid, with a text legend', () => {
    renderScreen(
      <>
        <ComparisonDrawing
          design={design}
          current={null}
          proposed={proposed}
          designCode="R-014"
          proposedLabel="R-014 as built"
          crsEpsg={32636}
        />
        <DrawingLegend />
      </>,
    );
    const designPath = screen
      .getByTestId('comparison-drawing')
      .querySelector('[data-layer="design"] path');
    const proposedPath = screen
      .getByTestId('comparison-drawing')
      .querySelector('[data-layer="proposed"] path');
    expect(designPath).toHaveAttribute('stroke-dasharray');
    expect(proposedPath).not.toHaveAttribute('stroke-dasharray');
    expect(screen.getByText('Design (dashed line)')).toBeInTheDocument();
    expect(screen.getByText('Proposed by the supervisor (solid thick line)')).toBeInTheDocument();
    expect(screen.getByText('R-014')).toBeInTheDocument();
    expect(screen.getByText('R-014 as built')).toBeInTheDocument();
    expect(screen.getByText(/EPSG:32636/)).toBeInTheDocument();
  });

  it('draws points with a different symbol per layer', () => {
    renderScreen(
      <ComparisonDrawing
        design={{ type: 'Point', coordinates: [10, 10] }}
        current={{ type: 'Point', coordinates: [11, 10] }}
        proposed={{ type: 'Point', coordinates: [12, 11] }}
        designCode={null}
        proposedLabel={null}
        crsEpsg={32636}
      />,
    );
    const svg = screen.getByTestId('comparison-drawing');
    expect(svg.querySelector('[data-layer="design"] rect')).not.toBeNull();
    expect(svg.querySelector('[data-layer="current"] circle')).not.toBeNull();
    expect(svg.querySelector('[data-layer="proposed"] polygon')).not.toBeNull();
  });
});

describe('EditDetailScreen', () => {
  const detailUrl = `${API}/edits/${EDIT_ID}`;

  function serve(
    detail = makeDetail({ flags: ['BASE_OUTDATED', 'CLOCK_AHEAD'] }),
    extra?: Handler,
  ) {
    return stubApi((call) => {
      const custom = extra?.(call);
      if (custom) return custom;
      if (call.method === 'GET' && call.url === detailUrl) return { body: detail };
      return undefined;
    });
  }

  it('shows the lengths, the exact difference and the flags in words', async () => {
    serve();
    renderScreen(<EditDetailScreen projectId={PROJECT_ID} editId={EDIT_ID} listPath="/en/list" />);
    expect(await screen.findByTestId('design-length')).toHaveTextContent('120.000 m');
    expect(screen.getByTestId('proposed-length')).toHaveTextContent('122.066 m');
    expect(screen.getByTestId('length-difference')).toHaveTextContent('+2.066 m');
    expect(screen.getByText('Outdated base')).toBeInTheDocument();
    expect(screen.getByText(/Another edit of this feature was approved after/)).toBeInTheDocument();
    expect(screen.getByText(/phone clock was ahead/)).toBeInTheDocument();
    expect(screen.getByText('The duct bends around the new pole')).toBeInTheDocument();
    expect(screen.getByText('Awaiting review')).toBeInTheDocument();
  });

  it('approves and refetches', async () => {
    const user = userEvent.setup();
    let approved = false;
    const calls = serve(undefined, (call) => {
      if (call.method === 'POST' && call.url === `${detailUrl}/approve`) {
        approved = true;
        return { body: makeEdit({ status: 'approved', approvedVersion: 1 }) };
      }
      if (call.method === 'GET' && call.url === detailUrl && approved) {
        return {
          body: makeDetail({ status: 'approved', approvedVersion: 1 }, { approvable: false }),
        };
      }
      return undefined;
    });
    renderScreen(<EditDetailScreen projectId={PROJECT_ID} editId={EDIT_ID} listPath="/en/list" />);
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Approved')).toBeInTheDocument();
    expect(calls.filter((call) => call.method === 'POST').map((call) => call.url)).toEqual([
      `${detailUrl}/approve`,
    ]);
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByText(/already been reviewed/)).toBeInTheDocument();
  });

  it('disables approve with an explanation when the base is stale, but allows reject', async () => {
    serve(makeDetail({ flags: ['BASE_OUTDATED'] }, { approvable: false }));
    renderScreen(<EditDetailScreen projectId={PROJECT_ID} editId={EDIT_ID} listPath="/en/list" />);
    const approve = await screen.findByRole('button', { name: 'Approve' });
    expect(approve).toBeDisabled();
    expect(approve).toHaveAccessibleDescription(
      /another edit of this feature was approved after it was drawn/,
    );
    expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
  });

  it('shows no review buttons to a user without asbuilt:review', async () => {
    serve();
    renderScreen(<EditDetailScreen projectId={PROJECT_ID} editId={EDIT_ID} listPath="/en/list" />, {
      access: SUPERVISOR_ACCESS,
    });
    await screen.findByTestId('design-length');
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    expect(screen.getByText('You do not have permission to review edits.')).toBeInTheDocument();
  });

  it('lets a QC reviewer approve', async () => {
    serve();
    renderScreen(<EditDetailScreen projectId={PROJECT_ID} editId={EDIT_ID} listPath="/en/list" />, {
      access: QC_ACCESS,
    });
    expect(await screen.findByRole('button', { name: 'Approve' })).toBeEnabled();
  });

  it.each([
    [403, 'FORBIDDEN', 'SELF_REVIEW', /cannot review an edit you recorded yourself/],
    [409, 'CONFLICT', 'NOT_PENDING', /already reviewed by someone else/],
    [409, 'CONFLICT', 'STALE_BASE', /approved in the meantime/],
  ] as const)(
    'maps %s %s %s to a clear message and refetches',
    async (status, code, reason, text) => {
      const user = userEvent.setup();
      const calls = serve(undefined, (call) =>
        call.method === 'POST'
          ? { status, body: { code, message: code, details: { reason } } }
          : undefined,
      );
      renderScreen(
        <EditDetailScreen projectId={PROJECT_ID} editId={EDIT_ID} listPath="/en/list" />,
      );
      await user.click(await screen.findByRole('button', { name: 'Approve' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(text);
      await waitFor(() =>
        expect(calls.filter((call) => call.method === 'GET' && call.url === detailUrl).length).toBe(
          2,
        ),
      );
    },
  );

  it('needs a reason to reject, then sends it trimmed', async () => {
    const user = userEvent.setup();
    const calls = serve(undefined, (call) =>
      call.method === 'POST' && call.url === `${detailUrl}/reject`
        ? { body: makeEdit({ status: 'rejected', reviewReason: 'Wrong duct' }) }
        : undefined,
    );
    renderScreen(<EditDetailScreen projectId={PROJECT_ID} editId={EDIT_ID} listPath="/en/list" />);
    await user.click(await screen.findByRole('button', { name: 'Reject' }));
    const dialog = screen.getByRole('alertdialog');

    await user.click(within(dialog).getByRole('button', { name: 'Reject the edit' }));
    expect(within(dialog).getByText('A reason is required')).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);

    await user.type(within(dialog).getByLabelText('Reason'), '  Wrong duct  ');
    await user.click(within(dialog).getByRole('button', { name: 'Reject the edit' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    const post = calls.find((call) => call.method === 'POST');
    expect(post).toMatchObject({ url: `${detailUrl}/reject`, body: { reason: 'Wrong duct' } });
  });

  it('shows the label-only edit without a drawing of the proposal', async () => {
    serve(makeDetail({ kind: 'label', geometry: null, lengthM: null, label: 'New name' }));
    renderScreen(<EditDetailScreen projectId={PROJECT_ID} editId={EDIT_ID} listPath="/en/list" />);
    expect(await screen.findByText('New name')).toBeInTheDocument();
    expect(screen.getByText(/changes the label only/)).toBeInTheDocument();
    expect(screen.queryByTestId('length-difference')).not.toBeInTheDocument();
  });

  it('shows a cancel with the element on the drawing crossed out, and no lengths', async () => {
    serve(makeDetail({ kind: 'cancel', geometry: null, lengthM: null, featureType: 'box' }));
    renderScreen(<EditDetailScreen projectId={PROJECT_ID} editId={EDIT_ID} listPath="/en/list" />);
    expect(await screen.findByText('Cancel an element')).toBeInTheDocument();
    expect(screen.getByTestId('cancelled-mark')).toHaveTextContent('✕');
    expect(screen.queryByTestId('design-length')).not.toBeInTheDocument();
  });

  it('shows a restore with the element on the drawing', async () => {
    serve(makeDetail({ kind: 'restore', geometry: null, lengthM: null }));
    renderScreen(<EditDetailScreen projectId={PROJECT_ID} editId={EDIT_ID} listPath="/en/list" />);
    expect(await screen.findByText('Restore an element')).toBeInTheDocument();
    expect(screen.getByTestId('comparison-drawing')).toBeInTheDocument();
    expect(screen.queryByTestId('cancelled-mark')).not.toBeInTheDocument();
  });

  it('says «was box / now ring» for a convert', async () => {
    serve(makeDetail({ kind: 'convert', convertTo: 'ring', featureType: 'box', geometry: null }));
    renderScreen(<EditDetailScreen projectId={PROJECT_ID} editId={EDIT_ID} listPath="/en/list" />);
    const change = await screen.findByTestId('convert-change');
    expect(change).toHaveTextContent('Was: Box');
    expect(change).toHaveTextContent('Now: Ring');
  });

  it('shows each changed field with its old value beside the new one', async () => {
    serve(
      makeDetail(
        { kind: 'change', geometry: null, changes: { code: '1-4/9', status: 'existing' } },
        {
          design: {
            revisionId: '4f8fad5b-d9cb-469f-a165-70867728950e',
            code: '1-4/3',
            layer: 'SUB',
            geometry: { type: 'Point', coordinates: [1, 1] },
            lengthM: null,
          },
        },
      ),
    );
    renderScreen(<EditDetailScreen projectId={PROJECT_ID} editId={EDIT_ID} listPath="/en/list" />);
    const code = await screen.findByTestId('change-code');
    expect(code).toHaveTextContent('Was: 1-4/3');
    expect(code).toHaveTextContent('Now: 1-4/9');
    expect(screen.getByTestId('change-status')).toHaveTextContent('Now: Existing');
  });

  it('shows the layer and the cabinet of an added element', async () => {
    serve(
      makeDetail(
        { kind: 'add_symbol', featureType: 'box', baseVersion: null, layer: 'SUB', cabinet: '1-4' },
        { design: null },
      ),
    );
    renderScreen(<EditDetailScreen projectId={PROJECT_ID} editId={EDIT_ID} listPath="/en/list" />);
    expect(await screen.findByTestId('added-layer')).toHaveTextContent('SUB');
    expect(screen.getByTestId('added-cabinet')).toHaveTextContent('1-4');
  });

  it.each([
    ['ELEMENT_HAS_WORK', /Work that is not rejected is recorded/],
    ['BOX_HAS_INSTALLATIONS', /Installations are recorded on the box/],
  ])('explains the refusal %s on approving', async (reason, words) => {
    const user = userEvent.setup();
    serve(undefined, (call) =>
      call.method === 'POST' && call.url === `${detailUrl}/approve`
        ? { status: 409, body: { code: 'CONFLICT', message: 'x', details: { reason } } }
        : undefined,
    );
    renderScreen(<EditDetailScreen projectId={PROJECT_ID} editId={EDIT_ID} listPath="/en/list" />);
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(await screen.findByText(words)).toBeInTheDocument();
  });

  it('is right-to-left friendly: Arabic text with the lengths kept left-to-right', async () => {
    serve();
    renderScreen(<EditDetailScreen projectId={PROJECT_ID} editId={EDIT_ID} listPath="/ar/list" />, {
      locale: 'ar',
    });
    const length = await screen.findByTestId('design-length');
    expect(length.closest('[dir="ltr"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'اعتماد' })).toBeInTheDocument();
    expect(screen.getByTestId('comparison-drawing')).toHaveAttribute('direction', 'ltr');
  });
});

describe('EditList', () => {
  beforeEach(() => {
    stubApi((call) =>
      call.url.startsWith(`${API}/edits`)
        ? {
            body: {
              total: 45,
              items: [
                makeEdit({ flags: ['FEATURE_REMOVED'] }),
                makeEdit({
                  id: '8f8fad5b-d9cb-469f-a165-70867728950e',
                  kind: 'move',
                  featureType: 'box',
                  geometry: { type: 'Point', coordinates: [1, 2] },
                  lengthM: null,
                  status: 'approved',
                }),
              ],
            },
          }
        : undefined,
    );
  });

  it('lists pending first with the columns, flags and status as text', async () => {
    renderScreen(<EditList projectId={PROJECT_ID} />);
    const table = await screen.findByRole('table', { name: 'As-Built review' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(within(rows[1] as HTMLElement).getByText('Hassan Ali')).toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).getByText('Reshape route')).toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).getByText('Route')).toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).getByText('Feature removed')).toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).getByText('122.066 m')).toBeInTheDocument();
    expect(within(rows[2] as HTMLElement).getByText('Approved')).toBeInTheDocument();
    expect(within(rows[2] as HTMLElement).getByText('No flags')).toBeInTheDocument();
    expect(screen.getByLabelText('Status')).toHaveValue('pending');
    expect(vi.mocked(fetch).mock.calls.map((call) => call[0])).toContain(
      `${API}/edits?status=pending&limit=20&offset=0`,
    );
  });

  it('pages with limit/offset and filters by status', async () => {
    const user = userEvent.setup();
    renderScreen(<EditList projectId={PROJECT_ID} />);
    await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() =>
      expect(vi.mocked(fetch).mock.calls.map((call) => call[0])).toContain(
        `${API}/edits?status=pending&limit=20&offset=20`,
      ),
    );
    await user.selectOptions(screen.getByLabelText('Status'), 'all');
    await waitFor(() =>
      expect(vi.mocked(fetch).mock.calls.map((call) => call[0])).toContain(
        `${API}/edits?limit=20&offset=0`,
      ),
    );
  });
});

describe('EditList kinds of ADR-097', () => {
  it('names the four new kinds in words', async () => {
    const kinds = ['cancel', 'restore', 'convert', 'change'] as const;
    stubApi((call) =>
      call.url.startsWith(`${API}/edits`)
        ? {
            body: {
              total: 4,
              items: kinds.map((kind, i) =>
                makeEdit({
                  id: `8f8fad5b-d9cb-469f-a165-70867728950${i}`,
                  kind,
                  featureType: 'box',
                  geometry: null,
                  lengthM: null,
                }),
              ),
            },
          }
        : undefined,
    );
    renderScreen(<EditList projectId={PROJECT_ID} />);
    const table = await screen.findByRole('table', { name: 'As-Built review' });
    for (const word of [
      'Cancel an element',
      'Restore an element',
      'Box / ring',
      'Change element data',
    ]) {
      expect(within(table).getByText(word)).toBeInTheDocument();
    }
  });
});

describe('ExportsPanelView', () => {
  const base: AsBuiltExport = {
    id: '9f8fad5b-d9cb-469f-a165-70867728950e',
    revisionId: '4f8fad5b-d9cb-469f-a165-70867728950e',
    drawing: {
      drawingId: '1a8fad5b-d9cb-469f-a165-70867728950e',
      siteName: 'Site one',
      kind: 'secondary',
      ordinal: 2,
      revNo: 3,
    },
    status: 'queued',
    requestedBy: '5f8fad5b-d9cb-469f-a165-70867728950e',
    requestedAt: '2026-05-02T08:00:00.000+00:00',
    finishedAt: null,
    stats: null,
    sizeBytes: null,
    error: null,
  };
  const render = (items: AsBuiltExport[], extra: { running?: boolean } = {}) =>
    renderScreen(
      <ExportsPanelView
        items={items}
        running={extra.running ?? false}
        requesting={false}
        errorKey={null}
        onRequest={vi.fn()}
        fileUrl={(id) => `${API}/exports/${id}/file`}
      />,
    );

  it('offers the download link only when done', () => {
    render(
      [
        base,
        {
          ...base,
          id: 'af8fad5b-d9cb-469f-a165-70867728950e',
          status: 'done',
          sizeBytes: 2048,
          stats: { designFeatures: 10, editedFeatures: 2, addedFeatures: 1 },
        },
      ],
      { running: true },
    );
    expect(screen.getByText('Queued')).toBeInTheDocument();
    expect(screen.getByText(/refreshes by itself/)).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: 'Download DXF' });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute(
      'href',
      `${API}/exports/af8fad5b-d9cb-469f-a165-70867728950e/file`,
    );
    expect(screen.getByText('10 design, 2 edited, 1 added')).toBeInTheDocument();
  });

  it('names the drawing of each file, says only accepted work is written, and sends the picked one', async () => {
    const onRequest = vi.fn();
    const onDrawing = vi.fn();
    renderScreen(
      <ExportsPanelView
        items={[base]}
        drawings={[
          {
            drawingId: base.drawing.drawingId,
            siteName: 'Site one',
            kind: 'secondary',
            ordinal: 2,
            revNo: 3,
          },
          {
            drawingId: '2a8fad5b-d9cb-469f-a165-70867728950e',
            siteName: 'Site one',
            kind: 'general',
            ordinal: 1,
            revNo: 1,
          },
        ]}
        drawingId={base.drawing.drawingId}
        onDrawing={onDrawing}
        running={false}
        requesting={false}
        errorKey={null}
        onRequest={onRequest}
        fileUrl={(id) => `${API}/exports/${id}/file`}
      />,
    );
    expect(screen.getByText('Only accepted work is written in the file.')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'As-Built DXF exports' });
    expect(within(table).getByText('Site one · Secondary 2 · Revision 3')).toBeInTheDocument();
    const select = screen.getByLabelText('Drawing to export');
    expect(select).toHaveValue(base.drawing.drawingId);
    await userEvent.selectOptions(select, '2a8fad5b-d9cb-469f-a165-70867728950e');
    expect(onDrawing).toHaveBeenCalledWith('2a8fad5b-d9cb-469f-a165-70867728950e');
    await userEvent.click(screen.getByRole('button', { name: 'Export As-Built DXF' }));
    expect(onRequest).toHaveBeenCalled();
  });

  it('shows the error code of a failed export', () => {
    render([{ ...base, status: 'failed', error: 'MAX_ATTEMPTS_EXCEEDED' }]);
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByText('MAX_ATTEMPTS_EXCEEDED')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Download DXF' })).not.toBeInTheDocument();
  });
});

describe('ExportsPanel (the request of one drawing)', () => {
  const GENERAL = '2a8fad5b-d9cb-469f-a165-70867728950e';
  const SECONDARY = '1a8fad5b-d9cb-469f-a165-70867728950e';
  const listed = (drawingId: string, kind: 'general' | 'secondary', ordinal: number) => ({
    drawingId,
    siteId: null,
    siteName: 'Site one',
    kind,
    ordinal,
    revisionId: '4f8fad5b-d9cb-469f-a165-70867728950e',
    revNo: 1,
    cadFileId: '6f8fad5b-d9cb-469f-a165-70867728950e',
  });

  it('shows no export panel to a user without asbuilt:export', async () => {
    const calls = stubApi(() => ({ body: { items: [] } }));
    renderScreen(<ExportsPanel projectId={PROJECT_ID} />, { access: QC_ACCESS });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole('button', { name: 'Export As-Built DXF' })).not.toBeInTheDocument();
    expect(calls.some((call) => call.url.includes('/exports'))).toBe(false);
  });

  it('shows the export panel to a PM, even before a drawing is published', async () => {
    stubApi(() => ({ body: { items: [] } }));
    renderScreen(<ExportsPanel projectId={PROJECT_ID} />);
    expect(await screen.findByRole('button', { name: 'Export As-Built DXF' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Drawing to export')).not.toBeInTheDocument();
  });

  it('starts on the drawing open in the drawing tab and sends its id', async () => {
    const calls = stubApi((call) => {
      if (call.url.endsWith('/asbuilt/drawings'))
        return {
          body: { items: [listed(GENERAL, 'general', 1), listed(SECONDARY, 'secondary', 2)] },
        };
      if (call.url.endsWith('/asbuilt/exports') && call.method === 'GET')
        return { body: { items: [] } };
      if (call.url.includes('/asbuilt/exports') && call.method === 'POST')
        return { status: 404, body: { code: 'NOT_FOUND', message: 'x' } };
      return undefined;
    });
    renderScreen(<ExportsPanel projectId={PROJECT_ID} openDrawingId={SECONDARY} />);
    const select = await screen.findByLabelText('Drawing to export');
    await waitFor(() => expect(select).toHaveValue(SECONDARY));
    await userEvent.click(screen.getByRole('button', { name: 'Export As-Built DXF' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
    expect(calls.find((call) => call.method === 'POST')?.url).toBe(
      `${API}/exports?drawingId=${SECONDARY}`,
    );
  });
});
