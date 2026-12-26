import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LineReviewState, UpdateListItem, UpdateListLine } from '@ftth/shared';
import { LocaleProvider } from '@/shared/i18n/locale-provider';
import { useLineReview } from '../hooks/use-line-review';
import { approvalsOf, lineKey } from '../model/line-review-model';
import { listQuery } from '../model/update-list-model';
import { UpdateListView } from './update-list';

const PROJECT = '0f8fad5b-d9cb-469f-a165-70867728950a';
const SITE = '0f8fad5b-d9cb-469f-a165-70867728950b';
const UPDATE = '0f8fad5b-d9cb-469f-a165-70867728950c';
const UPDATE_2 = '0f8fad5b-d9cb-469f-a165-70867728951c';

function reviewState(lineNo: number, patch: Partial<LineReviewState> = {}): LineReviewState {
  return {
    updateId: UPDATE,
    lineNo,
    status: 'pending',
    quantity: '10',
    recordedQuantity: '10',
    decisionCount: 0,
    correctionCount: 0,
    reason: null,
    inCertificate: false,
    decisions: [],
    corrections: [],
    ...patch,
  };
}

const digging: UpdateListLine = {
  lineNo: 1,
  role: 'work',
  workOrderNumber: 'WO-1',
  itemCode: 'C-10',
  itemDescription: 'Digging',
  unit: 'm3',
  quantity: '3.15',
  dimensions: { lengthM: '10', widthM: '0.35', depthM: '0.9' },
  performer: { kind: 'contractor', contractorName: 'Contractor one', scope: null },
  review: reviewState(1, { quantity: '3.15', recordedQuantity: '3.15' }),
  canReview: false,
  canCorrect: false,
  mainGroup: null,
  materials: [],
  materialsMissing: false,
  offeredMaterials: [],
  odfPorts: [],
  recordsOdfPorts: false,
  part: null,
};

const pipe: UpdateListLine = {
  lineNo: 2,
  role: 'material',
  workOrderNumber: 'WO-1',
  itemCode: 'M-2',
  itemDescription: 'Pipe',
  unit: 'm',
  quantity: '10',
  dimensions: null,
  performer: null,
  review: reviewState(2),
  canReview: false,
  canCorrect: false,
  mainGroup: null,
  materials: [],
  materialsMissing: false,
  offeredMaterials: [],
  odfPorts: [],
  recordsOdfPorts: false,
  part: null,
};

const update: UpdateListItem = {
  id: UPDATE,
  status: 'pending',
  workType: 'civil',
  featureId: '0f8fad5b-d9cb-469f-a165-70867728950d',
  featureType: 'cabinet',
  featureCode: '1-7',
  siteId: SITE,
  siteName: 'Site one',
  drawingKind: 'secondary',
  drawingOrdinal: 2,
  revNo: 3,
  supervisorName: 'Supervisor one',
  workDate: '2026-11-25',
  capturedAt: '2026-11-25T08:00:00.000Z',
  receivedAt: '2026-11-25T08:05:00.000Z',
  gps: { lat: 30.123456, lon: 31.654321, accuracyM: 4 },
  gpsDistanceM: '12.5',
  flags: ['GPS_FAR'],
  label: null,
  note: 'note text',
  reviewReason: null,
  lines: [digging, pipe],
  hasCabinet: false,
  photos: [
    { photoId: '0f8fad5b-d9cb-469f-a165-70867728950e', requirementKey: 'general', stored: true },
    { photoId: '0f8fad5b-d9cb-469f-a165-70867728950f', requirementKey: 'general', stored: false },
  ],
};

/** The update as QC sees it: both lines can be reviewed. */
function qcUpdate(lines: UpdateListLine[] = [digging, pipe], id = UPDATE): UpdateListItem {
  return {
    ...update,
    id,
    lines: lines.map((line) => ({
      ...line,
      canReview: true,
      review: line.review ? { ...line.review, updateId: id } : null,
    })),
  };
}

const fetchMock = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

function ok(body: unknown = { lines: [] }): Response {
  return Response.json(body);
}

function conflict(reason: string, extra: Record<string, unknown> = {}): Response {
  return Response.json(
    { code: 'CONFLICT', message: 'conflict', details: { reason, ...extra } },
    { status: 409 },
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(() => Promise.resolve(ok()));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The real review hook around the view, as the page wires them. */
function Harness({ items }: { items: UpdateListItem[] | null }) {
  const review = useLineReview(PROJECT, items);
  return (
    <UpdateListView
      projectId={PROJECT}
      review={review}
      items={items}
      total={items?.length ?? 0}
      sites={[{ id: SITE, name: 'Site one' }]}
      page={1}
      pageSize={20}
      status="all"
      siteId=""
      errorCode={null}
      onStatusChange={vi.fn()}
      onSiteChange={vi.fn()}
      onPageChange={vi.fn()}
    />
  );
}

function view(items: UpdateListItem[] | null) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <LocaleProvider locale="en">
        <Harness items={items} />
      </LocaleProvider>
    </QueryClientProvider>,
  );
}

function lineOf(updateId: string, lineNo: number): HTMLElement {
  return document.querySelector(`[data-line="${lineKey(updateId, lineNo)}"]`) as HTMLElement;
}

/** Method, path and parsed JSON body of the n-th call. */
function sent(index: number) {
  const call = fetchMock.mock.calls[index];
  if (!call) throw new Error(`no call ${index}`);
  const [path, init] = call;
  return { path, method: init?.method, body: JSON.parse(String(init?.body)) as unknown };
}

describe('UpdateListView (ADR-059)', () => {
  it('shows an update with its element, drawing, lines, GPS and photos', () => {
    view([update]);
    const card = screen.getByText('note text').closest('[data-update]') as HTMLElement;
    const inCard = within(card);
    expect(inCard.getByText('Cabinet \u20661-7\u2069')).toBeInTheDocument();
    expect(inCard.getByText('Secondary 2')).toBeInTheDocument();
    expect(inCard.getByText('Revision 3')).toBeInTheDocument();
    expect(inCard.getByText('Supervisor one')).toBeInTheDocument();
    expect(inCard.getByText('2026-11-25')).toBeInTheDocument();
    expect(inCard.getByText('10 × 0.35 × 0.9 = 3.15')).toBeInTheDocument();
    expect(inCard.getByText(/Contractor one/)).toBeInTheDocument();
    expect(inCard.getByText('30.123456, 31.654321')).toBeInTheDocument();
    expect(inCard.getByText('12.5 m from the element')).toBeInTheDocument();
    expect(inCard.getByText(/Far from the element/)).toBeInTheDocument();
    const photo = inCard.getByRole('img', { name: 'Open photo 1' });
    expect(photo).toHaveAttribute(
      'src',
      `/api/projects/${PROJECT}/execution-updates/photos/0f8fad5b-d9cb-469f-a165-70867728950e`,
    );
    expect(inCard.getByText('Photo 2 still uploading')).toBeInTheDocument();
    expect(card.querySelector('[data-status="pending"]')).toHaveTextContent('Awaiting review');
  });

  it('says the state of a record from its lines, never «awaiting» over decided lines (item 42)', () => {
    const decided: UpdateListItem = {
      ...update,
      id: UPDATE_2,
      lines: [
        { ...digging, review: reviewState(1, { status: 'approved', decisionCount: 1 }) },
        { ...pipe, review: reviewState(2, { status: 'returned', decisionCount: 1 }) },
      ],
    };
    const allApproved: UpdateListItem = {
      ...update,
      status: 'approved',
      lines: [{ ...digging, review: reviewState(1, { status: 'approved', decisionCount: 1 }) }],
    };
    view([decided, allApproved]);
    const mixed = document.querySelector(`[data-update="${UPDATE_2}"]`) as HTMLElement;
    const states = mixed.querySelector('[data-line-states]') as HTMLElement;
    expect(states).toHaveTextContent('Approved (1)');
    expect(states).toHaveTextContent('Returned for correction (1)');
    expect(states).not.toHaveTextContent('Awaiting review');
    const single = document.querySelector(`[data-update="${UPDATE}"]`) as HTMLElement;
    expect(single.querySelector('[data-status="approved"]')).toHaveTextContent('Approved');
  });

  it('describes the page without «read only», as it reviews and corrects (item 42)', () => {
    view([]);
    expect(screen.queryByText(/Read only/)).toBeNull();
  });

  it('shows the empty state and the site filter', () => {
    view([]);
    expect(screen.getByText('No recorded work matches this filter')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Site one' })).toBeInTheDocument();
  });

  it('builds the list query from the filters (line status, ADR-063)', () => {
    expect(listQuery('all', '', 1)).toEqual({ limit: 20, offset: 0 });
    expect(listQuery('pending', SITE, 3)).toEqual({
      lineStatus: 'pending',
      siteId: SITE,
      limit: 20,
      offset: 40,
    });
    expect(listQuery('returned', '', 1)).toEqual({ lineStatus: 'returned', limit: 20, offset: 0 });
  });

  it('offers the line statuses as a filter', () => {
    view([]);
    const filter = screen.getByLabelText('Status');
    expect(
      within(filter)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['All', 'Awaiting review', 'Returned for correction', 'Approved', 'Rejected']);
  });
});

describe('line review actions (ADR-063)', () => {
  it('shows each line status and no actions without the capability', () => {
    view([update]);
    expect(within(lineOf(UPDATE, 1)).getByText('Awaiting review')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve selected' })).toBeNull();
  });

  it('shows approve, reject and return to the reviewer of a pending line', () => {
    view([qcUpdate()]);
    const line = within(lineOf(UPDATE, 2));
    expect(line.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(line.getByRole('button', { name: 'Reject' })).toBeInTheDocument();
    expect(
      line.getByRole('button', { name: 'Return for quantity correction' }),
    ).toBeInTheDocument();
  });

  // ADR-092 (user test item 11): one click approved, with no question and no word after it.
  it('asks before approving one line, then sends the counts it saw and says it is done', async () => {
    const user = userEvent.setup();
    view([qcUpdate()]);
    const line = within(lineOf(UPDATE, 2));
    await user.click(line.getByRole('button', { name: 'Approve' }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      line.getByText('Approve line \u2066M-2\u2069, quantity \u206610\u2069 m?'),
    ).toBeInTheDocument();
    await user.click(line.getByRole('button', { name: 'Cancel' }));
    expect(line.queryByText('Approve line \u2066M-2\u2069, quantity \u206610\u2069 m?')).toBeNull();
    await user.click(line.getByRole('button', { name: 'Approve' }));
    await user.click(line.getByRole('button', { name: 'Yes, approve' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Line approved · Cabinet \u20661-7\u2069')).toBeInTheDocument();
    expect(sent(0)).toEqual({
      path: `/api/projects/${PROJECT}/execution-review/decisions`,
      method: 'POST',
      body: {
        decisions: [
          {
            updateId: UPDATE,
            lineNo: 2,
            decision: 'approve',
            reason: null,
            expectedDecisionCount: 0,
            expectedCorrectionCount: 0,
          },
        ],
        confirmAboveWorkOrder: false,
      },
    });
  });

  it('needs a reason to reject, then sends it', async () => {
    const user = userEvent.setup();
    view([qcUpdate()]);
    const line = within(lineOf(UPDATE, 2));
    await user.click(line.getByRole('button', { name: 'Reject' }));
    await user.click(line.getByRole('button', { name: 'Reject' }));
    expect(line.getByText('Write the reason first')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    await user.type(line.getByLabelText('Reason (required)'), 'Wrong pipe');
    await user.click(line.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(sent(0).body).toMatchObject({
      decisions: [{ lineNo: 2, decision: 'reject', reason: 'Wrong pipe' }],
    });
  });

  it('needs a reason to return a line for a quantity correction', async () => {
    const user = userEvent.setup();
    view([qcUpdate()]);
    const line = within(lineOf(UPDATE, 2));
    await user.click(line.getByRole('button', { name: 'Return for quantity correction' }));
    await user.type(line.getByLabelText('Reason (required)'), 'Measure again');
    await user.click(line.getByRole('button', { name: 'Return for quantity correction' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(sent(0).body).toMatchObject({
      decisions: [{ decision: 'return', reason: 'Measure again' }],
    });
  });

  it('asks for a reason to change a decision, with the counts of that decision', async () => {
    const user = userEvent.setup();
    const approved = {
      ...pipe,
      review: reviewState(2, {
        status: 'approved',
        decisionCount: 1,
        decisions: [
          {
            decisionNo: 1,
            decision: 'approve' as const,
            reason: null,
            decidedByName: 'QC one',
            decidedAt: '2026-11-26T09:00:00.000Z',
          },
        ],
      }),
    };
    view([qcUpdate([approved])]);
    const line = within(lineOf(UPDATE, 2));
    // The decision already in force is not offered again.
    expect(line.queryByRole('button', { name: 'Approve' })).toBeNull();
    await user.click(line.getByRole('button', { name: 'Reject' }));
    await user.type(line.getByLabelText('Reason (required)'), 'Found a defect');
    await user.click(line.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(sent(0).body).toMatchObject({
      decisions: [{ decision: 'reject', reason: 'Found a defect', expectedDecisionCount: 1 }],
    });
  });

  it('needs a reason to approve a rejected line again', async () => {
    const user = userEvent.setup();
    const rejected = {
      ...pipe,
      review: reviewState(2, { status: 'rejected', decisionCount: 1, reason: 'Wrong pipe' }),
    };
    view([qcUpdate([rejected])]);
    const line = within(lineOf(UPDATE, 2));
    expect(line.getByText(/Wrong pipe/)).toBeInTheDocument();
    await user.click(line.getByRole('button', { name: 'Approve' }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(line.getByLabelText('Reason (required)')).toBeInTheDocument();
    await user.click(line.getByRole('button', { name: 'Yes, approve' }));
    expect(line.getByText('Write the reason first')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows who decided, when, why, and the correction quantities of a line', () => {
    const history = {
      ...pipe,
      review: reviewState(2, {
        status: 'pending',
        quantity: '12',
        decisionCount: 1,
        correctionCount: 1,
        decisions: [
          {
            decisionNo: 1,
            decision: 'return' as const,
            reason: 'Measure again',
            decidedByName: 'QC one',
            decidedAt: '2026-11-26T09:00:00.000Z',
          },
        ],
        corrections: [
          {
            correctionNo: 1,
            quantityBefore: '10',
            quantityAfter: '12',
            note: 'Re-measured',
            correctedByName: 'Supervisor one',
            correctedAt: '2026-11-27T09:00:00.000Z',
          },
        ],
      }),
    };
    view([update, { ...update, id: UPDATE_2, lines: [history] }]);
    const line = within(lineOf(UPDATE_2, 2));
    expect(line.getByText('Decisions and corrections (2)')).toBeInTheDocument();
    expect(line.getByText(/QC one/)).toHaveTextContent('Reason: Measure again');
    expect(line.getByText('10 → 12')).toBeInTheDocument();
    expect(line.getByText(/· Re-measured/)).toBeInTheDocument();
    // ADR-092 (user test item 12): the line came back looking new; it now says it was corrected.
    const sign = within(line.getByTestId('line-corrected'));
    expect(
      sign.getByText(
        'Supervisor one corrected the quantity from \u206610\u2069 to \u206612\u2069 m',
      ),
    ).toBeInTheDocument();
    expect(sign.getByText('Reason for the return: Measure again')).toBeInTheDocument();
    expect(sign.getByText('Correction note: Re-measured')).toBeInTheDocument();
    // Still waiting for review: no «approved quantity» yet.
    expect(line.queryByText(/Quantity in force:/)).toBeNull();
  });

  it('gives the quantity in force of an approved corrected line', () => {
    const approved = {
      ...pipe,
      review: reviewState(2, {
        status: 'approved',
        quantity: '12',
        decisionCount: 2,
        correctionCount: 1,
        corrections: [
          {
            correctionNo: 1,
            quantityBefore: '10',
            quantityAfter: '12',
            note: null,
            correctedByName: 'Supervisor one',
            correctedAt: '2026-11-27T09:00:00.000Z',
          },
        ],
      }),
    };
    view([{ ...update, lines: [approved] }]);
    const line = within(lineOf(UPDATE, 2));
    expect(line.getByText(/Quantity in force:/)).toHaveTextContent('12 m');
    expect(line.getByTestId('line-corrected')).toBeInTheDocument();
  });

  it('says a rejection was sent', async () => {
    const user = userEvent.setup();
    view([qcUpdate()]);
    const line = within(lineOf(UPDATE, 2));
    await user.click(line.getByRole('button', { name: 'Reject' }));
    await user.type(line.getByLabelText('Reason (required)'), 'Wrong pipe');
    await user.click(line.getByRole('button', { name: 'Reject' }));
    expect(await screen.findByText('Line rejected · Cabinet \u20661-7\u2069')).toBeInTheDocument();
  });

  it('locks a line that is in a certificate', () => {
    const locked = {
      ...pipe,
      review: reviewState(2, { status: 'approved', decisionCount: 1, inCertificate: true }),
    };
    view([qcUpdate([locked])]);
    const line = within(lineOf(UPDATE, 2));
    expect(line.getByText(/in a certificate/)).toBeInTheDocument();
    expect(line.queryByRole('button')).toBeNull();
    expect(line.queryByRole('checkbox')).toBeNull();
  });
});

describe('bulk approval', () => {
  it('approves every selected line in one request', async () => {
    const user = userEvent.setup();
    view([qcUpdate([digging, pipe]), qcUpdate([pipe], UPDATE_2)]);
    const bulk = screen.getByRole('button', { name: 'Approve selected' });
    expect(bulk).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'Select line C-10' }));
    const pipes = screen.getAllByRole('checkbox', { name: 'Select line M-2' });
    expect(pipes).toHaveLength(2);
    await user.click(pipes[1] as HTMLElement);
    expect(screen.getByText('Selected: 2')).toBeInTheDocument();
    await user.click(bulk);
    // ADR-092 (user test item 11): the selection is approved only once confirmed.
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText('Approve the selected lines (2)?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Yes, approve' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Lines approved (2)')).toBeInTheDocument();
    expect(sent(0).body).toEqual({
      decisions: [
        {
          updateId: UPDATE,
          lineNo: 1,
          decision: 'approve',
          reason: null,
          expectedDecisionCount: 0,
          expectedCorrectionCount: 0,
        },
        {
          updateId: UPDATE_2,
          lineNo: 2,
          decision: 'approve',
          reason: null,
          expectedDecisionCount: 0,
          expectedCorrectionCount: 0,
        },
      ],
      confirmAboveWorkOrder: false,
    });
  });

  it('selects all the lines awaiting review at once', async () => {
    const user = userEvent.setup();
    view([qcUpdate()]);
    await user.click(screen.getByRole('checkbox', { name: 'Select all lines awaiting review' }));
    expect(screen.getByText('Selected: 2')).toBeInTheDocument();
  });

  it('builds the request only from selectable lines', () => {
    const decided = qcUpdate([{ ...pipe, review: reviewState(2, { status: 'approved' }) }]);
    const keys = new Set([lineKey(UPDATE, 1), lineKey(UPDATE, 2)]);
    expect(approvalsOf([qcUpdate([digging]), decided], keys).map((d) => d.lineNo)).toEqual([1]);
  });
});

describe('above the work order (ADR-063)', () => {
  const warning = () =>
    conflict('ABOVE_WORK_ORDER', {
      items: [
        { workOrderItemId: 'wi-1', code: 'M-2', workOrderQuantity: '100', acceptedQuantity: '110' },
      ],
    });

  it('warns with the items, then resends with the confirmation', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(warning());
    view([qcUpdate()]);
    await user.click(within(lineOf(UPDATE, 2)).getByRole('button', { name: 'Approve' }));
    await user.click(within(lineOf(UPDATE, 2)).getByRole('button', { name: 'Yes, approve' }));
    const box = await screen.findByText(/above the work-order quantity/);
    const item = within(box.closest('[data-above-work-order]') as HTMLElement);
    expect(item.getByText('M-2')).toBeInTheDocument();
    expect(item.getByText('100')).toBeInTheDocument();
    expect(item.getByText('110')).toBeInTheDocument();
    expect(sent(0).body).toMatchObject({ confirmAboveWorkOrder: false });

    await user.click(screen.getByRole('button', { name: 'Yes, approve anyway' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(sent(1).body).toEqual({ ...(sent(0).body as object), confirmAboveWorkOrder: true });
    await waitFor(() => expect(screen.queryByText(/above the work-order quantity/)).toBeNull());
  });

  it('drops the warning on cancel without sending anything more', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(warning());
    view([qcUpdate()]);
    await user.click(within(lineOf(UPDATE, 2)).getByRole('button', { name: 'Approve' }));
    await user.click(within(lineOf(UPDATE, 2)).getByRole('button', { name: 'Yes, approve' }));
    const box = await screen.findByText(/above the work-order quantity/);
    const warningBox = box.closest('[data-above-work-order]') as HTMLElement;
    await user.click(within(warningBox).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(/above the work-order quantity/)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('conflicts of a review', () => {
  it.each([
    ['DECISION_CHANGED', /The list was reloaded/],
    ['REASON_REQUIRED', /needs a reason/],
    ['SAME_DECISION', /already has this decision/],
    ['LINE_IN_CERTIFICATE', /decision is locked/],
    ['CONTRACTOR_QUANTITY_EXCEEDED', /less than what is recorded on them/],
    ['CABINET_RECORDED_IN_OTHER_DRAWING', /other drawing/],
  ])('maps %s to its own message', async (reason, message) => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(conflict(reason));
    view([qcUpdate()]);
    await user.click(screen.getByRole('checkbox', { name: 'Select line M-2' }));
    await user.click(screen.getByRole('button', { name: 'Approve selected' }));
    await user.click(screen.getByRole('button', { name: 'Yes, approve' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('shows the generic message of other errors', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(
      Response.json({ code: 'FORBIDDEN', message: 'no' }, { status: 403 }),
    );
    view([qcUpdate()]);
    await user.click(within(lineOf(UPDATE, 2)).getByRole('button', { name: 'Approve' }));
    await user.click(within(lineOf(UPDATE, 2)).getByRole('button', { name: 'Yes, approve' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    // A single-line failure is shown on the line.
    expect(await within(lineOf(UPDATE, 2)).findByRole('alert')).toBeInTheDocument();
  });
});

describe('supervisor correction of a returned line (ADR-063)', () => {
  const returnedState = (patch: Partial<LineReviewState> = {}) =>
    reviewState(2, {
      status: 'returned',
      decisionCount: 1,
      reason: 'Measure again',
      decisions: [
        {
          decisionNo: 1,
          decision: 'return',
          reason: 'Measure again',
          decidedByName: 'QC one',
          decidedAt: '2026-11-26T09:00:00.000Z',
        },
      ],
      ...patch,
    });

  it('shows the QC reason and the correct button only on his own returned line', () => {
    view([
      {
        ...update,
        lines: [
          { ...pipe, review: returnedState(), canCorrect: true },
          { ...digging, review: reviewState(1) },
        ],
      },
    ]);
    const line = within(lineOf(UPDATE, 2));
    expect(line.getByText('Returned for correction')).toBeInTheDocument();
    expect(line.getByText('Reason for the return:').parentElement).toHaveTextContent(
      'Measure again',
    );
    expect(line.getByRole('button', { name: 'Correct the quantity' })).toBeInTheDocument();
    expect(
      within(lineOf(UPDATE, 1)).queryByRole('button', { name: 'Correct the quantity' }),
    ).toBeNull();
  });

  it('sends the new quantity with the decision count the line was returned at', async () => {
    const user = userEvent.setup();
    view([{ ...update, lines: [{ ...pipe, review: returnedState(), canCorrect: true }] }]);
    const line = within(lineOf(UPDATE, 2));
    await user.click(line.getByRole('button', { name: 'Correct the quantity' }));
    const quantity = line.getByLabelText('Correct quantity (m)');
    await user.clear(quantity);
    await user.type(quantity, '12.5');
    await user.type(line.getByLabelText('Note (optional)'), 'Re-measured');
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(sent(0)).toEqual({
      path: `/api/projects/${PROJECT}/execution-updates/${UPDATE}/lines/2/correction`,
      method: 'PUT',
      body: {
        quantity: '12.5',
        dimensions: null,
        note: 'Re-measured',
        materials: null,
        odfPorts: null,
        part: null,
        expectedDecisionCount: 1,
      },
    });
  });

  it('computes the quantity of a dimensioned line from length × width × depth', async () => {
    const user = userEvent.setup();
    const returnedDigging = {
      ...digging,
      review: reviewState(1, {
        status: 'returned',
        quantity: '3.15',
        decisionCount: 2,
        reason: 'Depth is wrong',
      }),
      canCorrect: true,
    };
    view([{ ...update, lines: [returnedDigging] }]);
    const line = within(lineOf(UPDATE, 1));
    await user.click(line.getByRole('button', { name: 'Correct the quantity' }));
    expect(line.queryByLabelText(/Correct quantity/)).toBeNull();
    const depth = line.getByLabelText('Depth (m)');
    await user.clear(depth);
    await user.type(depth, '1');
    expect(line.getByText(/Quantity = length/)).toHaveTextContent('3.5');
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(sent(0).body).toEqual({
      quantity: '3.5',
      dimensions: { lengthM: '10', widthM: '0.35', depthM: '1' },
      note: null,
      materials: null,
      odfPorts: null,
      part: null,
      expectedDecisionCount: 2,
    });
  });

  it('refuses a bad quantity before sending', async () => {
    const user = userEvent.setup();
    view([{ ...update, lines: [{ ...pipe, review: returnedState(), canCorrect: true }] }]);
    const line = within(lineOf(UPDATE, 2));
    await user.click(line.getByRole('button', { name: 'Correct the quantity' }));
    const quantity = line.getByLabelText('Correct quantity (m)');
    await user.clear(quantity);
    await user.type(quantity, '0');
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    // Said on the box itself (owner trial 2026-12-21), not again under the buttons.
    expect(quantity).toHaveAccessibleDescription(/Enter a quantity above zero/);
    expect(line.queryByRole('alert')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('marks a bad quantity on its own box as soon as it is typed (owner trial 2026-12-21)', async () => {
    const user = userEvent.setup();
    view([{ ...update, lines: [{ ...pipe, review: returnedState(), canCorrect: true }] }]);
    const line = within(lineOf(UPDATE, 2));
    await user.click(line.getByRole('button', { name: 'Correct the quantity' }));
    const quantity = line.getByLabelText('Correct quantity (m)');
    await user.clear(quantity);
    await user.type(quantity, '0');
    // Before any send: on the box, not under the buttons.
    expect(quantity).toHaveAttribute('aria-invalid', 'true');
    expect(quantity).toHaveAccessibleDescription(/Enter a quantity above zero/);
    await user.type(quantity, '.5');
    expect(quantity).not.toHaveAttribute('aria-invalid');
  });

  it('marks bad dimensions under the length, width and depth as they are typed (owner trial 2026-12-21)', async () => {
    const user = userEvent.setup();
    const returnedDigging = {
      ...digging,
      review: reviewState(1, { status: 'returned', quantity: '3.15', decisionCount: 2 }),
      canCorrect: true,
    };
    view([{ ...update, lines: [returnedDigging] }]);
    const line = within(lineOf(UPDATE, 1));
    await user.click(line.getByRole('button', { name: 'Correct the quantity' }));
    const depth = line.getByLabelText('Depth (m)');
    await user.clear(depth);
    await user.type(depth, '0');
    expect(depth).toHaveAttribute('aria-invalid', 'true');
    expect(depth).toHaveAccessibleDescription(/length, width and depth/i);
  });

  it('asks «Discard changes / Cancel» before «Cancel» drops a typed correction (owner trial 2026-12-21)', async () => {
    const user = userEvent.setup();
    view([{ ...update, lines: [{ ...pipe, review: returnedState(), canCorrect: true }] }]);
    const line = within(lineOf(UPDATE, 2));
    // Nothing typed: «Cancel» closes at once.
    await user.click(line.getByRole('button', { name: 'Correct the quantity' }));
    await user.click(line.getByRole('button', { name: 'Cancel' }));
    expect(line.queryByLabelText('Correct quantity (m)')).not.toBeInTheDocument();

    await user.click(line.getByRole('button', { name: 'Correct the quantity' }));
    const quantity = line.getByLabelText('Correct quantity (m)');
    await user.clear(quantity);
    await user.type(quantity, '7');
    await user.click(line.getByRole('button', { name: 'Cancel' }));
    const question = line.getByRole('alertdialog', { name: 'What you entered is not saved' });
    // «Cancel» in the question keeps what was typed; it has the focus, so Enter drops nothing.
    expect(within(question).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(within(question).getByRole('button', { name: 'Cancel' }));
    expect(line.getByLabelText('Correct quantity (m)')).toHaveValue('7');
    await user.click(line.getByRole('button', { name: 'Cancel' }));
    await user.click(line.getByRole('button', { name: 'Discard changes' }));
    expect(line.queryByLabelText('Correct quantity (m)')).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
