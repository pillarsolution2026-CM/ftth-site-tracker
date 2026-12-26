import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@/shared/api/bff-client';
import { renderScreen } from '@/test-utils/render';
import { BLOWING_MAIN_GROUP } from '@ftth/shared';
import { FIX, USER, fakeServices, makeBundle, must, type FakeOptions } from '../testing/fixtures';
import { boundsOf, fitBounds, mapFeatures, toScreen } from '../model/map-model';
import { RecordingScreen } from './recording-screen';

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
});

const identity = { userId: USER, displayName: 'Supervisor one' };

function setup(options: FakeOptions = {}) {
  const fake = fakeServices(options);
  const view = renderScreen(
    <RecordingScreen
      projectId="0f8fad5b-d9cb-469f-a165-70867728950e"
      services={fake.services}
      identity={identity}
    />,
  );
  return { ...fake, ...view, user: userEvent.setup() };
}
type Ctx = ReturnType<typeof setup>;

const photo = () => new File([new Uint8Array([1, 2])], 'site.jpg', { type: 'image/jpeg' });

async function pickRoute({ user }: Ctx) {
  await user.click(await screen.findByRole('button', { name: /R-100/ }));
}
async function chooseCivil({ user }: Ctx) {
  await user.click(await screen.findByRole('radio', { name: 'Civil' }));
}
async function addLine({ user }: Ctx, code: string) {
  await user.click(await screen.findByRole('button', { name: new RegExp(`Add ${code}`) }));
}
async function openGroup({ user }: Ctx, name: string) {
  await user.click(await screen.findByRole('button', { name: new RegExp(name) }));
}
async function addPhoto({ user }: Ctx) {
  await user.upload(screen.getByTestId('photo-file'), photo());
  await screen.findByAltText('Photo 1');
}
async function acknowledgeAll({ user }: Ctx) {
  const box = await screen.findByLabelText(/I understand the warnings/);
  await user.click(box);
}
const save = (ctx: Ctx) => ctx.user.click(screen.getByRole('button', { name: 'Save' }));

/** ADR-097: the lines on a route say where they were done: here, on the whole route. */
async function markWholeRoute({ user }: Ctx) {
  await user.click(await screen.findByRole('radio', { name: 'Whole route' }));
}

/** A complete, valid recording of 5 m of «Line P-1» on the route, up to the save button. */
async function fillPipe(ctx: Ctx, quantity = '5') {
  await pickRoute(ctx);
  await chooseCivil(ctx);
  await openGroup(ctx, 'Pipes');
  await addLine(ctx, 'P-1');
  await ctx.user.type(await screen.findByLabelText(/Quantity \(m\)/), quantity);
  await markWholeRoute(ctx);
  await addPhoto(ctx);
}

describe('the recording screen (ADR-067)', () => {
  it('records on an element: pick, activity, group, line, quantity, photo, accept warnings, save', async () => {
    const ctx = setup();
    await fillPipe(ctx);
    // The location was asked once with the photo; the fix is far from the route: a warning.
    expect(await screen.findByText(/more than 50 m/)).toBeInTheDocument();
    await save(ctx);
    expect(ctx.calls.push).toHaveLength(0);
    expect(screen.getByText('Accept the warnings first')).toBeInTheDocument();
    await acknowledgeAll(ctx);
    await save(ctx);
    expect(await screen.findByText('Saved and sent.')).toBeInTheDocument();
    const op = ctx.calls.push[0]?.ops[0];
    expect(op?.kind).toBe('execution_update.record');
    if (op?.kind !== 'execution_update.record') throw new Error('op');
    expect(op.payload.lines[0]).toMatchObject({
      quantity: '5',
      role: 'work',
      performer: { kind: 'self' },
      part: { kind: 'whole' },
    });
    // The page reads and sends the ADR-097 vocabulary.
    expect(ctx.calls.push[0]?.asBuilt).toBe('2');
    expect(op.payload.acknowledgedWarnings).toEqual(['GPS_FAR']);
    expect(op.payload.photos).toHaveLength(1);
    expect(ctx.calls.chunks.length).toBeGreaterThan(0);
    expect(ctx.calls.push[0]?.deviceId).toBe('0c8fad5b-d9cb-469f-a165-70867728950a');
    expect(await ctx.outbox.list(USER, '0f8fad5b-d9cb-469f-a165-70867728950e')).toEqual([]);
    // A new recording starts on the same drawing.
    expect(screen.queryByRole('radio', { name: 'Civil' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /recorded work/ })).toHaveAttribute(
      'href',
      '/en/projects/0f8fad5b-d9cb-469f-a165-70867728950e/updates',
    );
  });

  it('drops the result of the last save once the next recording is under way (item 40)', async () => {
    const ctx = setup();
    await fillPipe(ctx);
    await acknowledgeAll(ctx);
    await save(ctx);
    expect(await screen.findByText('Saved and sent.')).toBeInTheDocument();
    await pickRoute(ctx);
    await chooseCivil(ctx);
    await openGroup(ctx, 'Pipes');
    // Still there while nothing of the next recording is typed: it says the last one is safe.
    expect(screen.getByText('Saved and sent.')).toBeInTheDocument();
    await addLine(ctx, 'P-1');
    await waitFor(() => expect(screen.queryByText('Saved and sent.')).toBeNull());
  });

  it('says how much of the work-order line is recorded, with its unit (item 38)', async () => {
    const ctx = setup();
    await pickRoute(ctx);
    await chooseCivil(ctx);
    await openGroup(ctx, 'Pipes');
    const row = (await screen.findByRole('button', { name: /Add P-1/ })).closest(
      'li',
    ) as HTMLElement;
    expect(row).toHaveTextContent(/Recorded \S+ of \S+ m/);
    expect(row).not.toHaveTextContent(/Contract/);
  });

  it('blocks a save without the required photo', async () => {
    const ctx = setup({ position: () => Promise.reject(new Error('no')) });
    await pickRoute(ctx);
    await chooseCivil(ctx);
    await openGroup(ctx, 'Pipes');
    await addLine(ctx, 'P-1');
    await ctx.user.type(await screen.findByLabelText(/Quantity \(m\)/), '5');
    await save(ctx);
    expect(screen.getByText('The required photos are missing')).toBeInTheDocument();
    expect(ctx.calls.push).toHaveLength(0);
  });

  it('reports no GPS as a warning to accept', async () => {
    const ctx = setup({ position: () => Promise.reject(new Error('denied')) });
    await fillPipe(ctx);
    expect(await screen.findByText('No GPS location for this update')).toBeInTheDocument();
    await acknowledgeAll(ctx);
    await save(ctx);
    expect(await screen.findByText('Saved and sent.')).toBeInTheDocument();
    const op = ctx.calls.push[0]?.ops[0];
    expect(op?.kind === 'execution_update.record' && op.payload.gps).toBeNull();
  });

  it('records «التخطيط» on the drawing: no element, drawingId sent, planning activity', async () => {
    const ctx = setup({ position: () => Promise.resolve(FIX) });
    await ctx.user.click(await screen.findByRole('button', { name: 'Planning', pressed: false }));
    expect(screen.getByRole('radio', { name: 'Planning' })).toBeChecked();
    await openGroup(ctx, 'As Built');
    await addLine(ctx, 'PL-1');
    await ctx.user.type(await screen.findByLabelText(/Quantity \(m\)/), '2');
    await addPhoto(ctx);
    await save(ctx);
    expect(await screen.findByText('Saved and sent.')).toBeInTheDocument();
    const op = ctx.calls.push[0]?.ops[0];
    if (op?.kind !== 'execution_update.record') throw new Error('op');
    expect(op.payload.featureId).toBeNull();
    expect(op.payload.drawingId).toBe('3f8fad5b-d9cb-469f-a165-70867728950a');
    expect(op.payload.workType).toBe('planning');
  });

  it('splits one line over the company and a contractor, and blocks above the contractor left', async () => {
    const ctx = setup();
    await pickRoute(ctx);
    await chooseCivil(ctx);
    await openGroup(ctx, 'Pipes');
    await addLine(ctx, 'P-1');
    await addLine(ctx, 'P-1');
    // Every performer is on a row now: the add button is off.
    expect(screen.getByRole('button', { name: /Add P-1/ })).toBeDisabled();
    const rows = document.querySelectorAll('[data-line-row]');
    expect(rows).toHaveLength(2);
    const contractorRow = rows[1] as HTMLElement;
    const quantity = within(contractorRow).getByLabelText(/Quantity \(m\)/);
    await ctx.user.type(quantity, '10.5');
    expect(contractorRow.querySelector('[data-contractor-exceeded]')?.textContent).toMatch(
      /left: 10|10 m/,
    );
    expect(within(contractorRow).getByRole('combobox')).toHaveDisplayValue(
      /Contractor one \(North part\)/,
    );
    await ctx.user.clear(quantity);
    await ctx.user.type(quantity, '10');
    expect(contractorRow.querySelector('[data-contractor-exceeded]')).toBeNull();
  });

  it('takes length x width x depth for a digging line and shows the volume', async () => {
    const ctx = setup();
    await pickRoute(ctx);
    await chooseCivil(ctx);
    await openGroup(ctx, 'Digging');
    await openGroup(ctx, 'Soil');
    await addLine(ctx, 'D-1');
    expect(screen.queryByLabelText(/Quantity \(/)).not.toBeInTheDocument();
    await ctx.user.type(screen.getByLabelText('Length (m)'), '10');
    await ctx.user.type(screen.getByLabelText('Width (m)'), '٠٫٣٥');
    await ctx.user.type(screen.getByLabelText('Depth (m)'), '0,9');
    expect(document.querySelector('[data-volume]')?.textContent).toBe('3.15');
  });

  it('shows the materials editor under a blowing line and blocks a cable that does not match', async () => {
    const ctx = setup();
    await pickRoute(ctx);
    await chooseCivil(ctx);
    await openGroup(ctx, 'أعمال الدفع الهوائي');
    await addLine(ctx, 'B-1');
    await ctx.user.type(await screen.findByLabelText(/Quantity \(m\)/), '100');
    await ctx.user.selectOptions(screen.getByLabelText('Add a material'), 'Blown cable 48');
    await ctx.user.click(screen.getByRole('button', { name: 'Add' }));
    // The cable quantity starts as the line's; change it so the totals differ.
    const materialQuantity = document.querySelector(
      '[data-materials-editor] input',
    ) as HTMLInputElement;
    await ctx.user.clear(materialQuantity);
    await ctx.user.type(materialQuantity, '90');
    await addPhoto(ctx);
    await ctx.user.click(screen.getByRole('button', { name: 'Save' }));
    expect(document.querySelector('[data-problem="MATERIALS"]')).not.toBeNull();
    expect(ctx.calls.push).toHaveLength(0);
  });

  it('offers under a blowing line only the cables inside the capacity it names (ADR-095)', async () => {
    const base = makeBundle();
    const cable = (cores: string) => ({
      name: `ABF ${cores}`,
      unit: 'm',
      state: {
        kind: 'abf',
        specs: { cores },
        main: BLOWING_MAIN_GROUP,
        place: null,
        source: 'rule',
      },
    });
    const bundle = makeBundle({
      catalog: base.catalog.map((line) =>
        line.code === 'B-1'
          ? { ...line, description: 'تركيب كوابل فيبر بسعات من 2 الي 12 بالدفع الهوائي' }
          : line,
      ),
      materials: [cable('4'), cable('8'), cable('144')],
    });
    const ctx = setup({ bundle });
    await pickRoute(ctx);
    await chooseCivil(ctx);
    await openGroup(ctx, 'أعمال الدفع الهوائي');
    await addLine(ctx, 'B-1');
    await ctx.user.type(await screen.findByLabelText(/Quantity \(m\)/), '100');
    const offered = within(screen.getByLabelText('Add a material'))
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(offered).toEqual(expect.arrayContaining(['ABF 4', 'ABF 8']));
    expect(offered).not.toContain('ABF 144');
  });

  it('offers no materials on a planning update', async () => {
    const ctx = setup();
    await ctx.user.click(await screen.findByRole('button', { name: 'Planning', pressed: false }));
    await openGroup(ctx, 'As Built');
    await addLine(ctx, 'PL-1');
    expect(document.querySelector('[data-materials-editor]')).toBeNull();
  });

  it('keeps the form after a refusal and saves again with a NEW clientOpId and NEW photo ids', async () => {
    const ctx = setup({
      pushAnswers: (request, call) =>
        call === 1
          ? {
              clientOpId: must(request.ops[0]).clientOpId,
              outcome: 'rejected',
              code: 'ITEM_NOT_FOUND',
            }
          : new Error('use default'),
    });
    // The fake throws for the second call; replace with a normal answer by resetting the option.
    ctx.services.api.push = async (_p, request) => {
      ctx.calls.push.push(request);
      const op = must(request.ops[0]);
      const refused = ctx.calls.push.length === 1;
      return {
        serverTime: '2026-12-01T09:00:01.000Z',
        results: [
          refused
            ? { clientOpId: op.clientOpId, outcome: 'rejected', code: 'ITEM_NOT_FOUND' }
            : {
                clientOpId: op.clientOpId,
                outcome: 'applied',
                updateId: '0a8fad5b-d9cb-469f-a165-70867728950a',
              },
        ],
      };
    };
    await fillPipe(ctx);
    await acknowledgeAll(ctx);
    await save(ctx);
    expect(await screen.findByText(/A contract line does not exist/)).toBeInTheDocument();
    expect(await ctx.outbox.list(USER, '0f8fad5b-d9cb-469f-a165-70867728950e')).toEqual([]);
    // The form still holds what was typed.
    expect(screen.getByLabelText(/Quantity \(m\)/)).toHaveValue('5');
    expect(screen.getByAltText('Photo 1')).toBeInTheDocument();
    await save(ctx);
    expect(await screen.findByText('Saved and sent.')).toBeInTheDocument();
    const [first, second] = ctx.calls.push.map((p) => p.ops[0]);
    if (first?.kind !== 'execution_update.record' || second?.kind !== 'execution_update.record') {
      throw new Error('ops');
    }
    expect(second.clientOpId).not.toBe(first.clientOpId);
    expect(second.payload.photos[0]?.photoId).not.toBe(first.payload.photos[0]?.photoId);
  });

  // ADR-085, staging trial: the refusal read «… change the ports and save Correct it and save again».
  it('names the box that holds the port once, with one instruction to save again', async () => {
    const ctx = setup();
    ctx.services.api.push = async (_p, request) => {
      ctx.calls.push.push(request);
      return {
        serverTime: '2026-12-01T09:00:01.000Z',
        results: [
          {
            clientOpId: must(request.ops[0]).clientOpId,
            outcome: 'rejected',
            code: 'ODF_PORTS_TAKEN',
            details: { line: '0', box: 'Box 1', odf: '2', cassette: '1', port: '4' },
          },
        ],
      };
    };
    await fillPipe(ctx);
    await acknowledgeAll(ctx);
    await save(ctx);
    expect(
      await screen.findByText(
        'The server did not accept the recording: Port 4 of ODF2 cassette 1 is recorded on \u2066Box 1\u2069 ' +
          'in the same cabinet: change the ports. Correct it and save again; nothing was recorded.',
      ),
    ).toBeInTheDocument();
  });

  it('keeps the work in the panel after a network failure and retries with the same clientOpId', async () => {
    const ctx = setup();
    let failing = true;
    const push = ctx.services.api.push;
    ctx.services.api.push = async (project, request, expectedUser) => {
      if (failing) {
        ctx.calls.push.push(request);
        throw new ApiClientError('NETWORK', 0);
      }
      return push(project, request, expectedUser);
    };
    await fillPipe(ctx);
    await acknowledgeAll(ctx);
    await save(ctx);
    expect(await screen.findByText(/Saved in this browser but not finished/)).toBeInTheDocument();
    const panel = await screen.findByRole('region', { name: 'Unfinished saves' });
    expect(within(panel).getByText(/Photos 0\/1/)).toBeInTheDocument();
    failing = false;
    await ctx.user.click(within(panel).getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Unfinished saves' })).not.toBeInTheDocument(),
    );
    const ids = new Set(ctx.calls.push.map((p) => p.ops[0]?.clientOpId));
    expect(ids.size).toBe(1);
  });

  it('a push the server cannot take (403) keeps the form filled and leaves no entry', async () => {
    const ctx = setup();
    ctx.services.api.push = async () => Promise.reject(new ApiClientError('FORBIDDEN', 403));
    await fillPipe(ctx);
    await acknowledgeAll(ctx);
    await save(ctx);
    expect(await screen.findByText(/could not take the recording/)).toBeInTheDocument();
    expect(await ctx.outbox.list(USER, '0f8fad5b-d9cb-469f-a165-70867728950e')).toEqual([]);
    expect(screen.getByLabelText(/Quantity \(m\)/)).toHaveValue('5');
    expect(screen.getByAltText('Photo 1')).toBeInTheDocument();
  });

  it('a refusal met on a retry keeps the work, opens it for editing, and replaces it with new ids', async () => {
    const ctx = setup();
    let mode: 'offline' | 'refuse' | 'accept' = 'offline';
    ctx.services.api.push = async (_p, request) => {
      ctx.calls.push.push(request);
      const op = must(request.ops[0]);
      if (mode === 'offline') throw new ApiClientError('NETWORK', 0);
      return {
        serverTime: '2026-12-01T09:00:01.000Z',
        results: [
          mode === 'refuse'
            ? { clientOpId: op.clientOpId, outcome: 'rejected', code: 'ITEM_NOT_FOUND' }
            : {
                clientOpId: op.clientOpId,
                outcome: 'applied',
                updateId: '0a8fad5b-d9cb-469f-a165-70867728950a',
              },
        ],
      };
    };
    await fillPipe(ctx);
    await acknowledgeAll(ctx);
    await save(ctx);
    const panel = await screen.findByRole('region', { name: 'Unfinished saves' });
    // The form was cleared: the entry is the only copy of the work.
    mode = 'refuse';
    await ctx.user.click(within(panel).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(within(panel).getByText(/does not exist/)).toBeInTheDocument());
    const kept = await ctx.outbox.list(USER, '0f8fad5b-d9cb-469f-a165-70867728950e');
    expect(kept).toHaveLength(1);
    expect(kept[0]?.refused?.code).toBe('ITEM_NOT_FOUND');
    expect(kept[0]?.photos).toHaveLength(1);
    expect(within(panel).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    const pushesBefore = ctx.calls.push.length;
    await ctx.user.click(within(panel).getByRole('button', { name: 'Open for editing' }));
    // The op and its photo are back in the form; the entry stays until the new one is stored.
    expect(await screen.findByLabelText(/Quantity \(m\)/)).toHaveValue('5');
    expect(screen.getByAltText('Photo 1')).toBeInTheDocument();
    expect(ctx.calls.push.length).toBe(pushesBefore);
    mode = 'accept';
    await acknowledgeAll(ctx);
    await save(ctx);
    expect(await screen.findByText('Saved and sent.')).toBeInTheDocument();
    expect(await ctx.outbox.list(USER, '0f8fad5b-d9cb-469f-a165-70867728950e')).toEqual([]);
    const ops = ctx.calls.push.map((p) => must(p.ops[0]));
    const first = ops[0];
    const last = ops[ops.length - 1];
    if (first?.kind !== 'execution_update.record' || last?.kind !== 'execution_update.record') {
      throw new Error('ops');
    }
    expect(last.clientOpId).not.toBe(first.clientOpId);
    expect(last.payload.photos[0]?.photoId).not.toBe(first.payload.photos[0]?.photoId);
  });

  it('a refused entry is discarded only after a confirmation', async () => {
    const ctx = setup();
    ctx.services.api.push = async () => Promise.reject(new ApiClientError('NETWORK', 0));
    await fillPipe(ctx);
    await acknowledgeAll(ctx);
    await save(ctx);
    const [entry] = await ctx.outbox.list(USER, '0f8fad5b-d9cb-469f-a165-70867728950e');
    await ctx.outbox.put({ ...must(entry), refused: { code: 'ITEM_NOT_FOUND', details: {} } });
    // Reload the panel from the store: the refusal survives a reload.
    ctx.unmount();
    renderScreen(
      <RecordingScreen
        projectId="0f8fad5b-d9cb-469f-a165-70867728950e"
        services={ctx.services}
        identity={identity}
      />,
    );
    const panel = await screen.findByRole('region', { name: 'Unfinished saves' });
    expect(within(panel).getByText(/Refused by the server/)).toBeInTheDocument();
    await ctx.user.click(within(panel).getByRole('button', { name: 'Discard' }));
    expect(within(panel).getByText(/Discard this save/)).toBeInTheDocument();
    expect(await ctx.outbox.list(USER, '0f8fad5b-d9cb-469f-a165-70867728950e')).toHaveLength(1);
    await ctx.user.click(within(panel).getByRole('button', { name: 'Yes, discard it' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Unfinished saves' })).not.toBeInTheDocument(),
    );
  });

  it('an applied entry whose photo was given up can be discarded, with a warning that it stays missing', async () => {
    const ctx = setup();
    ctx.services.api.putChunk = async () =>
      Promise.reject(new ApiClientError('UNSUPPORTED_FILE', 422));
    await fillPipe(ctx);
    await acknowledgeAll(ctx);
    await save(ctx);
    const panel = await screen.findByRole('region', { name: 'Unfinished saves' });
    await waitFor(() =>
      expect(within(panel).getByText(/Recorded, photos still uploading/)).toBeInTheDocument(),
    );
    await ctx.user.click(within(panel).getByRole('button', { name: 'Discard' }));
    expect(within(panel).getByText(/will stay missing/)).toBeInTheDocument();
    await ctx.user.click(within(panel).getByRole('button', { name: 'Yes, discard it' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Unfinished saves' })).not.toBeInTheDocument(),
    );
  });

  it('warns that the server may already hold an unsent entry whose push was only waiting', async () => {
    const ctx = setup();
    ctx.services.api.push = async () => Promise.reject(new ApiClientError('NETWORK', 0));
    await fillPipe(ctx);
    await acknowledgeAll(ctx);
    await save(ctx);
    const panel = await screen.findByRole('region', { name: 'Unfinished saves' });
    await ctx.user.click(within(panel).getByRole('button', { name: 'Discard' }));
    expect(within(panel).getByText(/may already have received it/)).toBeInTheDocument();
  });

  it('discards an unsent entry only after a confirmation', async () => {
    const ctx = setup();
    ctx.services.api.push = async () => Promise.reject(new ApiClientError('NETWORK', 0));
    await fillPipe(ctx);
    await acknowledgeAll(ctx);
    await save(ctx);
    const panel = await screen.findByRole('region', { name: 'Unfinished saves' });
    await ctx.user.click(within(panel).getByRole('button', { name: 'Discard' }));
    expect(within(panel).getByText(/Discard this save/)).toBeInTheDocument();
    await ctx.user.click(within(panel).getByRole('button', { name: 'Yes, discard it' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Unfinished saves' })).not.toBeInTheDocument(),
    );
  });

  it('says so to a supervisor with no sites', async () => {
    const bundle = makeBundle({
      scope: { kind: 'sites', siteIds: [] },
      drawings: [],
      revision: null,
      features: [],
      catalog: [],
    });
    setup({ bundle });
    expect(await screen.findByText(/You have no sites on this project/)).toBeInTheDocument();
  });

  it('says so when nothing is published', async () => {
    setup({ bundle: makeBundle({ drawings: [], revision: null, features: [], catalog: [] }) });
    expect(await screen.findByText(/No drawings are published/i)).toBeInTheDocument();
  });

  it('opens the first drawing when the server found no General to open', async () => {
    const ctx = setup({ bundle: makeBundle({ revision: null, features: [] }) });
    await waitFor(() => expect(ctx.calls.bootstrap).toHaveLength(2));
    expect(ctx.calls.bootstrap[0]).toBeNull();
    expect(ctx.calls.bootstrap[1]).not.toBeNull();
  });

  it('asks before another element drops the lines and photos, and asks for a new GPS fix', async () => {
    const position = vi.fn(async () => FIX);
    const ctx = setup({ position });
    await fillPipe(ctx);
    // The page asks itself, in the element part, with «Discard changes» / «Cancel» (owner trial
    // 2026-12-21): no browser box.
    await ctx.user.click(screen.getByRole('button', { name: /CAB-1/ }));
    const element = screen.getByRole('group', { name: 'Element' });
    const question = within(element).getByRole('alertdialog', {
      name: 'What you entered is not saved',
    });
    expect(question).toHaveAccessibleDescription(/clears the lines, quantities and photos/);
    await ctx.user.click(within(question).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByAltText('Photo 1')).toBeInTheDocument();
    expect(screen.getByText(/Recording on: Route \u2066R-100\u2069/)).toBeInTheDocument();
    await ctx.user.click(screen.getByRole('button', { name: /CAB-1/ }));
    await ctx.user.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.getByText(/Recording on: Cabinet \u2066CAB-1\u2069/)).toBeInTheDocument();
    expect(screen.queryByAltText('Photo 1')).not.toBeInTheDocument();
    await addPhoto(ctx);
    expect(position).toHaveBeenCalledTimes(2);
  });

  it('asks before another activity drops the lines typed for this one (owner trial 2026-12-21)', async () => {
    const ctx = setup();
    await fillPipe(ctx);
    // The section, not the choice's own fieldset of the same name.
    const activity = screen.getAllByRole('group', { name: 'Activity' })[0];
    if (!activity) throw new Error('activity section');
    await ctx.user.click(within(activity).getByRole('radio', { name: 'Installation' }));
    const question = within(activity).getByRole('alertdialog');
    expect(question).toHaveAccessibleDescription(/clears the lines and quantities/);
    await ctx.user.click(within(question).getByRole('button', { name: 'Cancel' }));
    expect(within(activity).getByRole('radio', { name: 'Civil' })).toBeChecked();
    expect(screen.getByLabelText(/Quantity \(m\)/)).toHaveValue('5');
    await ctx.user.click(within(activity).getByRole('radio', { name: 'Installation' }));
    await ctx.user.click(within(activity).getByRole('button', { name: 'Discard changes' }));
    expect(within(activity).getByRole('radio', { name: 'Installation' })).toBeChecked();
    expect(screen.queryByLabelText(/Quantity \(m\)/)).not.toBeInTheDocument();
  });

  it('zooms the map to an element picked from the list (item 37)', async () => {
    const ctx = setup();
    const label = () => screen.getByTestId('element-map-svg').querySelector('text');
    await ctx.user.click(await screen.findByRole('button', { name: /CAB-1/ }));
    // The cabinet in the middle of the map (640 × 420 here), its label beside it.
    await waitFor(() => expect(label()).toHaveAttribute('x', '330'));
    expect(label()).toHaveAttribute('y', '200');
  });

  it('lists the elements in a searchable list that picks like the map', async () => {
    const ctx = setup();
    const search = await screen.findByLabelText('Search by code or type');
    await ctx.user.type(search, 'cab');
    expect(screen.queryByRole('button', { name: /R-100/ })).not.toBeInTheDocument();
    await ctx.user.click(screen.getByRole('button', { name: /CAB-1/ }));
    expect(screen.getByText(/Recording on: Cabinet \u2066CAB-1\u2069/)).toBeInTheDocument();
  });

  it('picks the element tapped on the map, in project metres, and ignores a tap far from everything', async () => {
    const ctx = setup();
    await screen.findByTestId('element-map-svg');
    const map = document.querySelector('[data-element-map]') as HTMLElement;
    // jsdom has no layout: the map is 640×420 and fitted to the drawing.
    const features = mapFeatures(ctx.bundle.features, []);
    const view = fitBounds(boundsOf(features) ?? { minX: 0, minY: 0, maxX: 1, maxY: 1 }, 640, 420);
    const cabinet = toScreen(view, 500050, 3300050);
    fireEvent.click(map, { clientX: cabinet.sx + 4, clientY: cabinet.sy - 3 });
    expect(await screen.findByText(/Recording on: Cabinet \u2066CAB-1\u2069/)).toBeInTheDocument();
    fireEvent.click(map, { clientX: 2, clientY: 2 });
    expect(screen.getByText(/Recording on: Cabinet \u2066CAB-1\u2069/)).toBeInTheDocument();
    expect(
      document.querySelector(
        '[data-feature="5f8fad5b-d9cb-469f-a165-70867728950b"][data-selected]',
      ),
    ).not.toBeNull();
  });

  it('refuses a browser that cannot keep the work safe', async () => {
    const fake = fakeServices();
    renderScreen(
      <RecordingScreen
        projectId="0f8fad5b-d9cb-469f-a165-70867728950e"
        services={{ ...fake.services, outbox: null }}
        identity={identity}
      />,
    );
    expect(await screen.findByText(/cannot keep a recording safe/)).toBeInTheDocument();
  });
});
