import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MATERIAL_CONFLICT_REASONS,
  type UpdateListItem,
  type UpdateMaterialsResponse,
} from '@ftth/shared';
import { LocaleProvider } from '@/shared/i18n/locale-provider';
import {
  LINE_A,
  LINE_B,
  LINE_C,
  NO_DETAILS,
  PROJECT,
  UPDATE,
  materialLine,
  materialsResponse,
  offeredMaterial,
  updateItem,
} from '../testing/fixtures';
import { InstalledMaterialsSection } from './installed-materials-section';

const MATERIALS_PATH = `/api/projects/${PROJECT}/execution-updates/${UPDATE}/materials`;
const REVIEW_PATH = `/api/projects/${PROJECT}/execution-review/updates/${UPDATE}/materials`;

const fetchMock = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
/** What the server holds now; a test changes it to simulate someone else's write. */
let current: UpdateMaterialsResponse;
let onPut: (body: unknown) => Response;
let onPost: (body: unknown) => Response;

function conflict(reason: string, details: Record<string, unknown> = {}): Response {
  return Response.json(
    { code: 'CONFLICT', message: 'conflict', details: { reason, ...details } },
    { status: 409 },
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  current = materialsResponse();
  onPut = () => Response.json(current);
  onPost = () => Response.json(current);
  fetchMock.mockImplementation((path, init) => {
    const method = init?.method ?? 'GET';
    const body: unknown = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (path === MATERIALS_PATH && method === 'GET') return Promise.resolve(Response.json(current));
    if (path === MATERIALS_PATH && method === 'PUT') return Promise.resolve(onPut(body));
    if (path === REVIEW_PATH && method === 'POST') return Promise.resolve(onPost(body));
    return Promise.resolve(Response.json({ code: 'NOT_FOUND', message: 'x' }, { status: 404 }));
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function view(update: UpdateListItem = updateItem()) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <LocaleProvider locale="en">
        <InstalledMaterialsSection projectId={PROJECT} update={update} />
      </LocaleProvider>
    </QueryClientProvider>,
  );
}

async function open() {
  const user = userEvent.setup();
  view();
  await user.click(screen.getByRole('button', { name: 'Show materials' }));
  await screen.findByRole('button', { name: 'Hide materials' });
  return user;
}

const puts = () =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT').map(([, init]) => init);
const posts = () =>
  fetchMock.mock.calls.filter(([path]) => path === REVIEW_PATH).map(([, init]) => init);
const sentBody = (init: RequestInit | undefined) => JSON.parse(String(init?.body)) as unknown;

async function startEdit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Edit the materials' }));
}

function group(name: string, index = 0): HTMLElement {
  return screen.getAllByRole('group', { name })[index] as HTMLElement;
}

const cableLine = materialLine({
  details: { ...NO_DETAILS, drumStart: '0', drumEnd: '100' },
});
const plainCable = materialLine();
const boxLine = materialLine({
  id: LINE_B,
  name: 'Box 24',
  kind: 'box',
  unit: 'pcs',
  quantity: '1',
  main: 'BOX',
  status: 'returned',
  reason: 'Check the colour',
  details: { ...NO_DETAILS, bundleNo: 4, tubeColour: 'Blue', address: 'Street 5' },
  decisions: [
    {
      decisionNo: 1,
      decision: 'return',
      reason: 'Check the colour',
      decidedByName: 'Reviewer one',
      decidedAt: '2026-11-29T09:00:00.000Z',
    },
  ],
});
const pipeLine = materialLine({
  id: LINE_C,
  name: 'Pipe 50',
  kind: 'pipe',
  quantity: '30',
  status: 'approved',
  main: 'Civil group',
});

describe('materials section of an update', () => {
  it('shows the counts and fetches nothing until it is expanded', async () => {
    const user = userEvent.setup();
    view();
    const counts = document.querySelector('[data-material-counts]') as HTMLElement;
    expect(counts).toHaveTextContent('Total: 3');
    expect(counts).toHaveTextContent('Awaiting review: 2');
    expect(counts).toHaveTextContent('Returned: 1');
    const toggle = screen.getByRole('button', { name: 'Show materials' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(fetchMock).not.toHaveBeenCalled();
    current = materialsResponse({ lines: [cableLine] });
    await user.click(toggle);
    expect(await screen.findByText('Blown cable 48')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(MATERIALS_PATH);
    expect(screen.getByRole('button', { name: 'Hide materials' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('says so when no material is recorded', () => {
    view(updateItem({ materials: { total: 0, pending: 0, returned: 0 } }));
    expect(screen.getByText('No materials recorded')).toBeInTheDocument();
  });

  it('shows each line with quantity, details, status, reason and history', async () => {
    current = materialsResponse({ lines: [cableLine, boxLine, pipeLine] });
    await open();
    const cable = document.querySelector(`[data-material="${LINE_A}"]`) as HTMLElement;
    expect(within(cable).getByText('Blown cable 48')).toBeInTheDocument();
    expect(within(cable).getByText('Drum: from 0 to 100 (difference 100)')).toBeInTheDocument();
    expect(within(cable).getByText('Awaiting review')).toBeInTheDocument();
    expect(within(cable).getByText('Versions and decisions (1)')).toBeInTheDocument();
    const box = document.querySelector(`[data-material="${LINE_B}"]`) as HTMLElement;
    expect(within(box).getByText('Bundle number: 4')).toBeInTheDocument();
    expect(within(box).getByText('Tube colour: Blue')).toBeInTheDocument();
    expect(within(box).getByText('Address: Street 5')).toBeInTheDocument();
    expect(within(box).getByText('Returned for correction')).toBeInTheDocument();
    expect(within(box).getByText('Reason for the return:').parentElement).toHaveTextContent(
      'Check the colour',
    );
    expect(within(box).getByText('Versions and decisions (2)')).toBeInTheDocument();
    const pipe = document.querySelector(`[data-material="${LINE_C}"]`) as HTMLElement;
    expect(within(pipe).getByText('Approved')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit the materials' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('warns about the cable against blowing and the cabinet patch cords', async () => {
    current = materialsResponse({
      lines: [cableLine],
      cableMismatch: { materials: '60', works: '100' },
      patchCords: { minimum: '10', recorded: '7', missing: '3' },
    });
    await open();
    expect(document.querySelector('[data-cable-warning]')).toHaveTextContent(
      'Blown cable in the materials (60) differs from the blowing work (100).',
    );
    expect(document.querySelector('[data-patch-warning]')).toHaveTextContent(
      'The cabinet is short of 3 patch cords (minimum 10, recorded 7).',
    );
  });

  it('shows no patch cord warning when none is missing', async () => {
    current = materialsResponse({
      lines: [cableLine],
      patchCords: { minimum: '10', recorded: '12', missing: '0' },
    });
    await open();
    expect(document.querySelector('[data-patch-warning]')).toBeNull();
  });
});

describe('editing (canEdit)', () => {
  beforeEach(() => {
    current = materialsResponse({
      canEdit: true,
      lines: [cableLine, boxLine, pipeLine],
      offered: [
        offeredMaterial('Blown cable 24', 'abf', 'Blowing group'),
        offeredMaterial('Bundle 7', 'bundle', 'Bundles'),
        offeredMaterial('Box 12', 'box', 'BOX', 'pcs'),
        offeredMaterial('Pipe 50', 'pipe', 'Civil group'),
      ],
    });
  });

  it('lists the editable lines only, the decided ones read only', async () => {
    const user = await open();
    await startEdit(user);
    expect(group('Blown cable 48')).toBeInTheDocument();
    expect(group('Box 24')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Pipe 50' })).toBeNull();
    expect(
      screen.getByText('Decided materials (approved or rejected) cannot be edited'),
    ).toBeInTheDocument();
    expect(within(group('Blown cable 48')).getByLabelText('Quantity (m) (required)')).toHaveValue(
      '100',
    );
  });

  it('shows only the fields the kind takes and marks the required ones', async () => {
    const user = await open();
    await startEdit(user);
    const cable = within(group('Blown cable 48'));
    expect(cable.getByLabelText('Drum start (m)')).toHaveValue('0');
    expect(cable.getByLabelText('Drum end (m)')).toHaveValue('100');
    expect(cable.queryByLabelText(/Bundle number/)).toBeNull();
    expect(cable.queryByLabelText(/Address/)).toBeNull();
    const box = within(group('Box 24'));
    expect(box.getByLabelText('Bundle number (required)')).toHaveValue('4');
    expect(box.getByLabelText('Tube colour (required)')).toHaveValue('Blue');
    expect(box.getByLabelText('Address')).toHaveValue('Street 5');
    expect(box.queryByLabelText(/Drum/)).toBeNull();
  });

  it('adds a material from the offered list grouped by works group', async () => {
    const user = await open();
    await startEdit(user);
    const select = screen.getByLabelText('Add a material');
    const groups = within(select)
      .getAllByRole('group')
      .map((entry) => entry.getAttribute('label'));
    expect(groups).toEqual(['Blowing group', 'Bundles', 'BOX', 'Civil group']);
    await user.selectOptions(select, 'Box 12');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    const added = within(group('Box 12'));
    expect(added.getByLabelText('Bundle number (required)')).toHaveValue('');
    expect(added.getByLabelText('Quantity (pcs) (required)')).toHaveValue('');
  });

  it('prefills the first blown cable with the blowing quantity, not a second one', async () => {
    current = materialsResponse({
      canEdit: true,
      lines: [pipeLine],
      blowingQuantity: '250.5',
      offered: [offeredMaterial('Blown cable 24', 'abf', 'Blowing group')],
    });
    const user = await open();
    await startEdit(user);
    const select = screen.getByLabelText('Add a material');
    await user.selectOptions(select, 'Blown cable 24');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(within(group('Blown cable 24', 0)).getByLabelText(/^Quantity/)).toHaveValue('250.5');
    await user.selectOptions(select, 'Blown cable 24');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(within(group('Blown cable 24', 1)).getByLabelText(/^Quantity/)).toHaveValue('');
  });

  it('shows the drum difference and refuses a mismatch beside the line', async () => {
    const user = await open();
    await startEdit(user);
    const cable = within(group('Blown cable 48'));
    expect(cable.getByText('Drum difference: 100 m')).toBeInTheDocument();
    await user.clear(cable.getByLabelText('Drum end (m)'));
    await user.type(cable.getByLabelText('Drum end (m)'), '90');
    const field = cable.getByLabelText('Drum end (m)');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    const message = cable.getByText(/The drum difference \(90\) is not the quantity \(100\)/);
    expect(field.getAttribute('aria-describedby')).toBe(message.closest('p')?.id);
  });

  it('compares the typed cable with the blowing quantity, both numbers shown', async () => {
    const user = await open();
    await startEdit(user);
    const cable = within(group('Blown cable 48'));
    expect(cable.getByText('Blowing work quantity: 100')).toBeInTheDocument();
    await user.clear(cable.getByLabelText(/^Quantity/));
    await user.type(cable.getByLabelText(/^Quantity/), '60');
    expect(
      cable.getByText(
        'Blown cable in the materials (60) is not the blowing work quantity (100). Correct the quantity.',
      ),
    ).toBeInTheDocument();
  });

  it('shows the patch cords short of the minimum with the numbers of the server', async () => {
    current = materialsResponse({
      canEdit: true,
      lines: [],
      patchCords: { minimum: '12', recorded: '8', missing: '4' },
      offered: [offeredMaterial('Patch cord SC', 'patch_cord', 'Cabinet', 'pcs')],
    });
    const user = await open();
    await startEdit(user);
    await user.selectOptions(screen.getByLabelText('Add a material'), 'Patch cord SC');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    const cord = within(group('Patch cord SC'));
    await user.type(cord.getByLabelText(/^Quantity/), '3');
    expect(
      cord.getByText('Below the minimum: recorded 11, needed 12, short by 1. Correct the count.'),
    ).toBeInTheDocument();
    await user.type(cord.getByLabelText(/^Quantity/), '{backspace}4');
    expect(cord.queryByText(/Below the minimum/)).toBeNull();
  });

  it('turns Arabic digits into Latin ones in the numeric fields', async () => {
    const user = await open();
    await startEdit(user);
    const cable = within(group('Blown cable 48'));
    await user.clear(cable.getByLabelText(/^Quantity/));
    await user.type(cable.getByLabelText(/^Quantity/), '١٢٣٫٥');
    expect(cable.getByLabelText(/^Quantity/)).toHaveValue('123.5');
    await user.clear(within(group('Box 24')).getByLabelText(/^Bundle number/));
    await user.type(within(group('Box 24')).getByLabelText(/^Bundle number/), '٧');
    expect(within(group('Box 24')).getByLabelText(/^Bundle number/)).toHaveValue('7');
  });

  it('removes a line from the list and from the request', async () => {
    const user = await open();
    await startEdit(user);
    await user.click(screen.getByRole('button', { name: 'Remove the material Box 24' }));
    expect(screen.queryByRole('group', { name: 'Box 24' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save the materials' }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(sentBody(puts()[0])).toEqual({
      expectedVersion: 3,
      lines: [
        {
          id: LINE_A,
          name: 'Blown cable 48',
          quantity: '100',
          details: { ...NO_DETAILS, drumStart: '0', drumEnd: '100' },
        },
      ],
    });
  });

  it('does not send while a required field is empty, and says what to fix', async () => {
    const user = await open();
    await startEdit(user);
    await user.clear(within(group('Box 24')).getByLabelText(/^Tube colour/));
    await user.click(screen.getByRole('button', { name: 'Save the materials' }));
    expect(puts()).toHaveLength(0);
    expect(screen.getByText('Fix the errors marked below first.')).toBeInTheDocument();
    const field = within(group('Box 24')).getByLabelText(/^Tube colour/);
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription('This field is required for this kind of material');
  });

  it('sends every editable line with the version, then leaves the edit', async () => {
    current = { ...current, version: 3 };
    const user = await open();
    await startEdit(user);
    await user.selectOptions(screen.getByLabelText('Add a material'), 'Bundle 7');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.type(within(group('Bundle 7')).getByLabelText(/^Quantity/), '5');
    onPut = () => {
      current = { ...current, version: 4 };
      return Response.json(current);
    };
    await user.click(screen.getByRole('button', { name: 'Save the materials' }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(sentBody(puts()[0])).toEqual({
      expectedVersion: 3,
      lines: [
        {
          id: LINE_A,
          name: 'Blown cable 48',
          quantity: '100',
          details: { ...NO_DETAILS, drumStart: '0', drumEnd: '100' },
        },
        {
          id: LINE_B,
          name: 'Box 24',
          quantity: '1',
          details: { ...NO_DETAILS, bundleNo: 4, tubeColour: 'Blue', address: 'Street 5' },
        },
        { id: null, name: 'Bundle 7', quantity: '5', details: NO_DETAILS },
      ],
    });
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Box 24' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Edit the materials' })).toBeInTheDocument();
  });

  it('keeps what was typed when the card is collapsed and opened again', async () => {
    const user = await open();
    await startEdit(user);
    const quantity = () => within(group('Blown cable 48')).getByLabelText(/^Quantity/);
    await user.clear(quantity());
    await user.type(quantity(), '55');
    await user.click(screen.getByRole('button', { name: 'Hide materials' }));
    expect(screen.queryByRole('group', { name: 'Blown cable 48' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show materials' }));
    expect(quantity()).toHaveValue('55');
  });

  it('cancels the edit without sending', async () => {
    const user = await open();
    await startEdit(user);
    await user.click(screen.getByRole('button', { name: 'Cancel editing' }));
    expect(puts()).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Edit the materials' })).toBeInTheDocument();
  });
});

describe('a refused save', () => {
  beforeEach(() => {
    current = materialsResponse({
      canEdit: true,
      lines: [plainCable, boxLine],
    });
  });

  const REFUSALS: Record<string, { details?: Record<string, unknown>; text: RegExp }> = {
    MATERIALS_CHANGED: { text: /changed by someone else after you opened them/ },
    NOT_OWN_UPDATE: { text: /Only the supervisor who recorded this work/ },
    LINE_LOCKED: { text: /can no longer be edited \(approved, rejected/ },
    MATERIAL_NOT_OFFERED: {
      details: { name: 'Pipe 50' },
      text: /The material «Pipe 50» is not offered for this work/,
    },
    DETAIL_INVALID: {
      details: { index: 0, key: 'tubeColour', problem: 'required' },
      text: /A material detail is not right: Tube colour is required\./,
    },
    DRUM_MISMATCH: {
      details: { index: 0, drumLength: '90', quantity: '100' },
      text: /The drum difference \(90\) is not the quantity \(100\)/,
    },
    CABLE_MISMATCH: {
      details: { materials: '60', works: '100' },
      text: /Blown cable in the materials \(60\) is not the blowing work quantity \(100\)/,
    },
    PATCH_CORDS_BELOW_MIN: {
      details: { minimum: '12', recorded: '9' },
      text: /Below the minimum of patch cords: recorded 9, needed 12\. Correct the count\./,
    },
    REASON_REQUIRED: { text: /needs a reason/ },
    LINE_IN_CERTIFICATE: { text: /is in a client certificate: its decision is locked/ },
    SAME_DECISION: { text: /already has this decision/ },
  };

  it('has a case for every conflict reason of the contract', () => {
    expect(Object.keys(REFUSALS).sort()).toEqual([...MATERIAL_CONFLICT_REASONS].sort());
  });

  it.each(Object.entries(REFUSALS))(
    '%s shows its own message and keeps the typed input',
    async (reason, { details, text }) => {
      const user = await open();
      await startEdit(user);
      const quantity = within(group('Blown cable 48')).getByLabelText(/^Quantity/);
      await user.clear(quantity);
      await user.type(quantity, '77');
      onPut = () => conflict(reason, details);
      await user.click(screen.getByRole('button', { name: 'Save the materials' }));
      const alert = (await screen.findAllByText(text))[0] as HTMLElement;
      expect(alert).toBeInTheDocument();
      expect(within(group('Blown cable 48')).getByLabelText(/^Quantity/)).toHaveValue('77');
      expect(screen.getByRole('button', { name: 'Save the materials' })).toBeEnabled();
    },
  );

  it('shows a line error on the line the 0-based index names', async () => {
    const user = await open();
    await startEdit(user);
    onPut = () => conflict('DRUM_MISMATCH', { index: 1, drumLength: '5', quantity: '1' });
    await user.click(screen.getByRole('button', { name: 'Save the materials' }));
    const text = /The drum difference \(5\) is not the quantity \(1\)/;
    await screen.findAllByText(text);
    expect(within(group('Blown cable 48')).queryByText(text)).toBeNull();
    // the box has no drum field: the error stays on the box line as a whole
    expect(screen.getAllByText(text)).toHaveLength(1);
    expect(within(group('Box 24')).getByText(text)).toBeInTheDocument();
  });

  it('marks the field of DETAIL_INVALID and the drum field of DRUM_MISMATCH', async () => {
    const user = await open();
    await startEdit(user);
    onPut = () => conflict('DRUM_MISMATCH', { index: 0, drumLength: '90', quantity: '100' });
    await user.click(screen.getByRole('button', { name: 'Save the materials' }));
    const field = await within(group('Blown cable 48')).findByLabelText('Drum end (m)');
    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
    expect(field).toHaveAccessibleDescription(/The drum difference \(90\)/);
  });

  it('offers a reload that keeps the typed values and marks a line decided meanwhile', async () => {
    const user = await open();
    await startEdit(user);
    const quantity = () => within(group('Blown cable 48')).getByLabelText(/^Quantity/);
    await user.clear(quantity());
    await user.type(quantity(), '77');
    onPut = () => conflict('MATERIALS_CHANGED');
    await user.click(screen.getByRole('button', { name: 'Save the materials' }));
    const reload = await screen.findByRole('button', {
      name: 'Load the latest and keep what I typed',
    });
    // meanwhile: the box was approved, a new returned line appeared
    current = materialsResponse({
      canEdit: true,
      version: 5,
      lines: [
        plainCable,
        { ...boxLine, status: 'approved', reason: null },
        materialLine({
          id: LINE_C,
          name: 'Pipe 50',
          kind: 'pipe',
          quantity: '30',
          status: 'returned',
        }),
      ],
    });
    await user.click(reload);
    expect(await screen.findByText(/The latest version is loaded/)).toBeInTheDocument();
    expect(quantity()).toHaveValue('77');
    expect(within(group('Pipe 50')).getByLabelText(/^Quantity/)).toHaveValue('30');
    expect(
      within(group('Box 24')).getByText(/This line can no longer be edited/),
    ).toBeInTheDocument();
    // the decided line blocks the save until the supervisor removes it
    onPut = () => Response.json(current);
    await user.click(screen.getByRole('button', { name: 'Save the materials' }));
    expect(puts()).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Remove the material Box 24' }));
    await user.click(screen.getByRole('button', { name: 'Save the materials' }));
    await waitFor(() => expect(puts()).toHaveLength(2));
    const body = sentBody(puts()[1]) as { expectedVersion: number; lines: { id: string }[] };
    expect(body.expectedVersion).toBe(5);
    expect(body.lines.map((line) => line.id)).toEqual([LINE_A, LINE_C]);
  });

  it('shows a plain error message for a failure that is not a conflict', async () => {
    const user = await open();
    await startEdit(user);
    onPut = () => Response.json({ code: 'FORBIDDEN', message: 'x' }, { status: 403 });
    await user.click(screen.getByRole('button', { name: 'Save the materials' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save the materials' })).toBeEnabled();
  });
});

describe('review (canReview)', () => {
  const rejectedLine = materialLine({
    id: LINE_C,
    name: 'Pipe 50',
    kind: 'pipe',
    status: 'rejected',
    reason: 'Not used',
  });

  beforeEach(() => {
    current = materialsResponse({
      canReview: true,
      lines: [cableLine, { ...boxLine, status: 'approved', reason: null }, rejectedLine],
    });
  });

  const lineEl = (id: string) => document.querySelector(`[data-material="${id}"]`) as HTMLElement;

  it('offers the decisions still open on each line, no edit button', async () => {
    await open();
    const names = (id: string) =>
      within(lineEl(id))
        .getAllByRole('button')
        .map((button) => button.textContent);
    expect(names(LINE_A)).toEqual(['Approve', 'Reject', 'Return for quantity correction']);
    expect(names(LINE_B)).toEqual(['Reject', 'Return for quantity correction']);
    expect(names(LINE_C)).toEqual(['Approve', 'Return for quantity correction']);
    expect(screen.queryByRole('button', { name: 'Edit the materials' })).toBeNull();
  });

  it('approves a pending line straight away with the version it saw', async () => {
    const user = await open();
    await user.click(within(lineEl(LINE_A)).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(sentBody(posts()[0])).toEqual({
      expectedVersion: 3,
      decisions: [{ id: LINE_A, decision: 'approve', reason: null }],
    });
  });

  it('needs a reason to reject, and sends it', async () => {
    const user = await open();
    await user.click(within(lineEl(LINE_A)).getByRole('button', { name: 'Reject' }));
    await user.click(within(lineEl(LINE_A)).getByRole('button', { name: 'Reject' }));
    expect(posts()).toHaveLength(0);
    expect(within(lineEl(LINE_A)).getByText('Write the reason first')).toBeInTheDocument();
    await user.type(within(lineEl(LINE_A)).getByLabelText('Reason (required)'), 'Wrong item');
    await user.click(within(lineEl(LINE_A)).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(sentBody(posts()[0])).toEqual({
      expectedVersion: 3,
      decisions: [{ id: LINE_A, decision: 'reject', reason: 'Wrong item' }],
    });
  });

  it('needs a reason to change an earlier decision, also to approve', async () => {
    const user = await open();
    await user.click(within(lineEl(LINE_C)).getByRole('button', { name: 'Approve' }));
    expect(posts()).toHaveLength(0);
    expect(within(lineEl(LINE_C)).getByLabelText('Reason (required)')).toBeInTheDocument();
    await user.type(within(lineEl(LINE_C)).getByLabelText('Reason (required)'), 'It was used');
    await user.click(within(lineEl(LINE_C)).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(sentBody(posts()[0])).toMatchObject({
      decisions: [{ id: LINE_C, decision: 'approve', reason: 'It was used' }],
    });
  });

  it('shows the refusal of a decision on the line', async () => {
    onPost = () => conflict('SAME_DECISION');
    const user = await open();
    await user.click(within(lineEl(LINE_A)).getByRole('button', { name: 'Approve' }));
    expect(
      await within(lineEl(LINE_A)).findByText('The material already has this decision.'),
    ).toBeInTheDocument();
  });

  it('marks a line in a certificate with a badge and gives it no decision buttons', async () => {
    current = materialsResponse({
      canReview: true,
      lines: [cableLine, { ...boxLine, status: 'approved', inCertificate: true }],
    });
    await open();
    expect(within(lineEl(LINE_B)).getByText('In a certificate')).toBeInTheDocument();
    expect(within(lineEl(LINE_B)).queryByRole('button')).toBeNull();
    expect(within(lineEl(LINE_A)).queryByText('In a certificate')).toBeNull();
    expect(within(lineEl(LINE_A)).getAllByRole('button').length).toBeGreaterThan(0);
  });

  it('shows the refusal of a decision on a line that entered a certificate meanwhile', async () => {
    onPost = () => conflict('LINE_IN_CERTIFICATE');
    const user = await open();
    await user.click(within(lineEl(LINE_A)).getByRole('button', { name: 'Approve' }));
    expect(
      await within(lineEl(LINE_A)).findByText(
        'The material is in a client certificate: its decision is locked.',
      ),
    ).toBeInTheDocument();
  });

  it('approves all the pending lines of the update in one request', async () => {
    current = materialsResponse({
      canReview: true,
      lines: [cableLine, materialLine({ id: LINE_B, name: 'Pipe 20', kind: 'pipe' }), rejectedLine],
    });
    const user = await open();
    await user.click(
      screen.getByRole('button', { name: 'Approve all materials awaiting review (2)' }),
    );
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(sentBody(posts()[0])).toEqual({
      expectedVersion: 3,
      decisions: [
        { id: LINE_A, decision: 'approve', reason: null },
        { id: LINE_B, decision: 'approve', reason: null },
      ],
    });
  });

  it('shows the refusal of approving all, e.g. cable against blowing', async () => {
    onPost = () => conflict('CABLE_MISMATCH', { materials: '60', works: '100' });
    const user = await open();
    await user.click(
      screen.getByRole('button', { name: 'Approve all materials awaiting review (1)' }),
    );
    expect(
      await screen.findByText(/Blown cable in the materials \(60\) is not the blowing work/),
    ).toBeInTheDocument();
  });

  it('hides approve all when nothing is pending', async () => {
    current = materialsResponse({ canReview: true, lines: [rejectedLine] });
    await open();
    expect(screen.queryByRole('button', { name: /Approve all/ })).toBeNull();
  });
});
