import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOX_MAIN_GROUP, type UpdateListItem, type UpdateListLine } from '@ftth/shared';
import { LocaleProvider } from '@/shared/i18n/locale-provider';
import { ProjectAccessProvider } from '@/features/projects/hooks/project-access-context';
import {
  MATERIAL_A,
  MATERIAL_B,
  NO_DETAILS,
  PROJECT,
  SITE,
  UPDATE,
  VERSION_ONE,
  materialLine,
  must,
  offeredMaterial,
  updateItem,
  workLine,
} from '@/features/installed-materials/testing/fixtures';
import { UpdateList } from './update-list';

const fetchMock = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
const calls = (predicate: (path: string, method: string) => boolean) =>
  fetchMock.mock.calls.filter(([path, init]) => predicate(path, init?.method ?? 'GET'));
const listCalls = () =>
  calls((path, method) => method === 'GET' && path.includes('/execution-updates?'));
const cabinetCalls = () => calls((path) => path.endsWith('/cabinet-materials'));
const corrections = () => calls((path, method) => method === 'PUT' && path.endsWith('/correction'));
const decisions = () => calls((path, method) => method === 'POST' && path.endsWith('/decisions'));
const materialsCalls = () => calls((path) => /\/execution-updates\/[^/?]+\/materials/.test(path));

const returnedState = {
  updateId: UPDATE,
  lineNo: 1,
  status: 'returned' as const,
  quantity: '100',
  recordedQuantity: '100',
  decisionCount: 1,
  correctionCount: 0,
  reason: 'Measure again',
  inCertificate: false,
  decisions: [],
  corrections: [],
};

/** A returned blowing line of its own supervisor, with one cable material and the contract's list. */
const returnedLine = (patch: Partial<UpdateListLine> = {}) =>
  workLine({
    review: returnedState,
    canReview: false,
    canCorrect: true,
    materials: [materialLine()],
    offeredMaterials: [
      offeredMaterial('Blown cable 48', 'abf'),
      offeredMaterial('Bundle 12', 'bundle'),
    ],
    ...patch,
  });

let items: UpdateListItem[];

const refused = (reason: string, details: Record<string, string>) =>
  Response.json(
    { code: 'CONFLICT', message: 'conflict', details: { reason, ...details } },
    { status: 409 },
  );

let correctionResponse: () => Response;
let decisionResponse: () => Response;

beforeEach(() => {
  fetchMock.mockReset();
  items = [updateItem({ lines: [workLine()] })];
  correctionResponse = () => new Response(null, { status: 204 });
  decisionResponse = () => Response.json({ lines: [] });
  fetchMock.mockImplementation((path, init) => {
    const method = init?.method ?? 'GET';
    if (path.includes('/execution-updates?')) {
      return Promise.resolve(
        Response.json({ items, total: items.length, sites: [{ id: SITE, name: 'Site one' }] }),
      );
    }
    if (path.endsWith('/cabinet-materials')) {
      return Promise.resolve(
        Response.json({
          cabinets: [
            {
              siteId: SITE,
              siteName: 'Site one',
              cabinetName: 'C-1',
              minimum: '10',
              recorded: '7',
              missing: '3',
            },
          ],
        }),
      );
    }
    if (method === 'PUT' && path.endsWith('/correction'))
      return Promise.resolve(correctionResponse());
    if (method === 'POST' && path.endsWith('/decisions'))
      return Promise.resolve(decisionResponse());
    return Promise.resolve(Response.json({}));
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function page(locale: 'en' | 'ar' = 'en') {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <LocaleProvider locale={locale}>
        <ProjectAccessProvider
          projectId={PROJECT}
          access={{
            status: 'member',
            projectId: PROJECT,
            projectName: null,
            roles: [],
            isAdmin: true,
          }}
        >
          <UpdateList projectId={PROJECT} />
        </ProjectAccessProvider>
      </LocaleProvider>
    </QueryClientProvider>,
  );
}

const lineEl = (lineNo = 1) =>
  waitFor(() => {
    const found = document.querySelector(`[data-line="${UPDATE}:${lineNo}"]`);
    if (!found) throw new Error('line not yet');
    return found as HTMLElement;
  });

const sentBody = (index = 0) => JSON.parse(String(corrections()[index]?.[1]?.body)) as unknown;

async function openCorrection(user: ReturnType<typeof userEvent.setup>) {
  const line = within(await lineEl());
  await user.click(line.getByRole('button', { name: 'Correct the quantity' }));
  return line;
}

describe('the materials of a works line on the recorded work page (ADR-066)', () => {
  it('keeps the cabinet warnings on top, and has no materials section, counts, filter or call of its own', async () => {
    items = [updateItem({ lines: [workLine({ materials: [materialLine()] })] })];
    page();
    expect(
      await screen.findByText('Cabinet C-1 (Site one): short of 3 patch cords'),
    ).toBeInTheDocument();
    const card = (await screen.findByText('C-10')).closest('[data-update]') as HTMLElement;
    expect(within(card).queryByRole('button', { name: /materials/i })).toBeNull();
    expect(within(card).queryByText(/Awaiting review: /)).toBeNull();
    expect(screen.queryByLabelText('Materials status')).toBeNull();
    expect(card.querySelector('[data-material-status], [data-in-certificate]')).toBeNull();
    expect(materialsCalls()).toHaveLength(0);
    expect(listCalls().every(([path]) => !String(path).includes('materialStatus'))).toBe(true);
  });

  it('shows the materials under their own line, read-only', async () => {
    items = [
      updateItem({
        lines: [
          workLine({
            materials: [
              materialLine({
                details: { ...NO_DETAILS, drumStart: '0', drumEnd: '100', address: 'Street 4' },
              }),
            ],
          }),
          workLine({ lineNo: 2, itemCode: 'C-20', itemDescription: 'Pipes', materials: [] }),
        ],
      }),
    ];
    page();
    const first = within(await lineEl(1));
    expect(first.getByText('Blown cable 48')).toBeInTheDocument();
    expect(first.getByText('Drum: from 0 to 100 (difference 100)')).toBeInTheDocument();
    expect(first.getByText('Address: Street 4')).toBeInTheDocument();
    expect(within(await lineEl(2)).queryByText('Blown cable 48')).toBeNull();
  });

  it('warns on a line that has no materials recorded while some are offered', async () => {
    items = [updateItem({ lines: [workLine({ materialsMissing: true })] })];
    page();
    expect(
      within(await lineEl()).getByText('This line has no materials recorded'),
    ).toBeInTheDocument();
  });

  it('shows the versions history of a material when there is more than one', async () => {
    const first = VERSION_ONE;
    items = [
      updateItem({
        lines: [
          workLine({
            materials: [
              materialLine({
                quantity: '90',
                versions: [first, { ...first, versionNo: 2, quantity: '90' }],
              }),
            ],
          }),
        ],
      }),
    ];
    page();
    expect(within(await lineEl()).getByText('Versions (2)')).toBeInTheDocument();
  });
});

describe('the correction of a returned line edits the quantity and the materials together', () => {
  it('shows the materials of the line in the form and sends them all in one save, ids kept', async () => {
    items = [updateItem({ lines: [returnedLine()] })];
    const user = userEvent.setup();
    page();
    const line = await openCorrection(user);
    // the read-only list gives way to the editor
    expect(line.queryByText('Versions (1)')).toBeNull();
    const quantity = line.getByLabelText('Correct quantity (m)');
    await user.clear(quantity);
    await user.type(quantity, '120');
    expect(line.getByText(/is not the blowing quantity of the line \(120\)/)).toBeInTheDocument();
    const material = line.getByLabelText('Quantity (m) (required)');
    await user.clear(material);
    await user.type(material, '١٢٠');
    expect(line.queryByText(/is not the blowing quantity/)).toBeNull();
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    await waitFor(() => expect(corrections()).toHaveLength(1));
    expect(sentBody()).toEqual({
      quantity: '120',
      dimensions: null,
      note: null,
      materials: [{ id: MATERIAL_A, name: 'Blown cable 48', quantity: '120', details: NO_DETAILS }],
      // ADR-085: a line that records no ports keeps the ones in force (none).
      odfPorts: null,
      part: null,
      expectedDecisionCount: 1,
    });
  });

  it('says the correction was sent, and that the line waits for review again (item 42)', async () => {
    items = [updateItem({ lines: [returnedLine({ materials: [] })] })];
    const user = userEvent.setup();
    page();
    const line = await openCorrection(user);
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    await waitFor(() => expect(corrections()).toHaveLength(1));
    expect(await screen.findByText(/Correction sent/)).toBeInTheDocument();
  });

  it('adds a material from the offered ones, the first cable taking the line quantity', async () => {
    items = [updateItem({ lines: [returnedLine({ materials: [] })] })];
    const user = userEvent.setup();
    page();
    const line = await openCorrection(user);
    await user.selectOptions(line.getByLabelText('Add a material'), 'Blown cable 48');
    await user.click(line.getByRole('button', { name: 'Add' }));
    expect(line.getByLabelText('Quantity (m) (required)')).toHaveValue('100');
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    await waitFor(() => expect(corrections()).toHaveLength(1));
    expect(sentBody()).toMatchObject({
      materials: [{ id: null, name: 'Blown cable 48', quantity: '100' }],
    });
  });

  it('sends an empty list when every material was removed', async () => {
    items = [updateItem({ lines: [returnedLine({ itemCode: 'C-30' })] })];
    const user = userEvent.setup();
    page();
    const line = await openCorrection(user);
    await user.click(line.getByRole('button', { name: 'Remove the material Blown cable 48' }));
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    await waitFor(() => expect(corrections()).toHaveLength(1));
    expect(sentBody()).toMatchObject({ materials: [] });
  });

  it('sends materials null for a line that has none and is offered none', async () => {
    items = [updateItem({ lines: [returnedLine({ materials: [], offeredMaterials: [] })] })];
    const user = userEvent.setup();
    page();
    const line = await openCorrection(user);
    expect(line.queryByLabelText('Add a material')).toBeNull();
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    await waitFor(() => expect(corrections()).toHaveLength(1));
    expect(sentBody()).toMatchObject({ materials: null });
  });

  it('refuses before sending while the blown cable is not the line quantity, with the numbers', async () => {
    items = [updateItem({ lines: [returnedLine()] })];
    const user = userEvent.setup();
    page();
    const line = await openCorrection(user);
    const material = line.getByLabelText('Quantity (m) (required)');
    await user.clear(material);
    await user.type(material, '90');
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    expect(
      line.getAllByText(
        'Blown cable in the materials (90) is not the blowing quantity of the line (100). Correct the quantity.',
      ).length,
    ).toBeGreaterThan(0);
    expect(corrections()).toHaveLength(0);
  });

  it('keeps the box of a returned box installation, and sends it once added (ADR-084)', async () => {
    // A box line of the part «تركيب البوكس» (the owner's trial contractor sheets), no box recorded.
    items = [
      updateItem({
        featureType: 'box',
        hasCabinet: true,
        lines: [
          returnedLine({
            quantity: '1',
            mainGroup: BOX_MAIN_GROUP,
            performer: {
              kind: 'contractor',
              contractorName: 'Contractor one',
              scope: 'تركيب البوكس',
            },
            materials: [],
            offeredMaterials: [offeredMaterial('Box 8 cores', 'box', BOX_MAIN_GROUP, 'pc')],
          }),
        ],
      }),
    ];
    const user = userEvent.setup();
    page();
    const line = await openCorrection(user);
    const needed = /A box installation is not saved without the box itself/;
    expect(line.getAllByText(needed).length).toBeGreaterThan(0);
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    expect(corrections()).toHaveLength(0);
    await user.selectOptions(line.getByLabelText('Add a material'), 'Box 8 cores');
    await user.click(line.getByRole('button', { name: 'Add' }));
    await user.type(line.getByLabelText('Quantity (pc) (required)'), '1');
    await user.type(line.getByLabelText('Bundle number (required)'), '1');
    await user.selectOptions(line.getByLabelText('Tube colour (required)'), 'Blue');
    expect(line.queryByText(needed)).toBeNull();
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    await waitFor(() => expect(corrections()).toHaveLength(1));
    expect(sentBody()).toMatchObject({ materials: [{ name: 'Box 8 cores', quantity: '1' }] });
  });

  it('asks no box of the splice part of a box line', async () => {
    items = [
      updateItem({
        featureType: 'box',
        lines: [
          returnedLine({
            quantity: '1',
            mainGroup: BOX_MAIN_GROUP,
            performer: {
              kind: 'contractor',
              contractorName: 'Contractor two',
              scope: 'لحام البوكس',
            },
            materials: [],
            offeredMaterials: [offeredMaterial('Box 8 cores', 'box', BOX_MAIN_GROUP, 'pc')],
          }),
        ],
      }),
    ];
    const user = userEvent.setup();
    page();
    const line = await openCorrection(user);
    expect(line.queryByText(/A box installation is not saved/)).toBeNull();
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    await waitFor(() => expect(corrections()).toHaveLength(1));
  });

  it('marks the empty fields only after a save was tried, and sends nothing', async () => {
    items = [updateItem({ lines: [returnedLine({ materials: [] })] })];
    const user = userEvent.setup();
    page();
    const line = await openCorrection(user);
    await user.selectOptions(line.getByLabelText('Add a material'), 'Bundle 12');
    await user.click(line.getByRole('button', { name: 'Add' }));
    expect(line.queryByText('Enter the quantity')).toBeNull();
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    expect(line.getByText('Enter the quantity')).toBeInTheDocument();
    expect(line.getByText(/missing or wrong entries/)).toBeInTheDocument();
    expect(corrections()).toHaveLength(0);
  });

  it('asks for the bundle number of a bundle on an element of a cabinet', async () => {
    items = [
      updateItem({
        hasCabinet: true,
        lines: [returnedLine({ materials: [], mainGroup: 'Other group', quantity: '10' })],
      }),
    ];
    const user = userEvent.setup();
    page();
    const line = await openCorrection(user);
    await user.selectOptions(line.getByLabelText('Add a material'), 'Bundle 12');
    await user.click(line.getByRole('button', { name: 'Add' }));
    expect(line.getByLabelText('Bundle number (required)')).toBeInTheDocument();
  });

  it('shows a refused drum difference beside its material and keeps everything typed', async () => {
    items = [
      updateItem({
        lines: [
          returnedLine({
            materials: [
              materialLine(),
              materialLine({ id: MATERIAL_B, name: 'Pipe 20', kind: 'pipe' }),
            ],
            mainGroup: 'Other group',
          }),
        ],
      }),
    ];
    correctionResponse = () =>
      refused('DRUM_MISMATCH', { index: '1', drumLength: '90', quantity: '100' });
    const user = userEvent.setup();
    page();
    const line = await openCorrection(user);
    const note = line.getByLabelText('Note (optional)');
    await user.type(note, 'Typed note');
    const draftAt = (index: number) =>
      within(must(document.querySelectorAll<HTMLElement>('[data-material-draft]')[index]));
    const first = draftAt(0);
    const second = draftAt(1);
    await user.type(second.getByLabelText('Quantity (m) (required)'), '5');
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    await waitFor(() => expect(corrections()).toHaveLength(1));
    expect(
      await second.findByText(/The drum difference \(90\) is not the quantity \(100\)/),
    ).toBeInTheDocument();
    expect(first.queryByText(/The drum difference/)).toBeNull();
    // nothing typed is lost
    expect(line.getByLabelText('Note (optional)')).toHaveValue('Typed note');
    expect(second.getByLabelText('Quantity (m) (required)')).toHaveValue('1005');
    // typing answers the refusal
    await user.type(second.getByLabelText('Quantity (m) (required)'), '0');
    expect(second.queryByText(/The drum difference \(90\)/)).toBeNull();
  });

  it.each([
    ['CABLE_MISMATCH', { materials: '99', works: '100' }, 'Blown cable in the materials (99)'],
    ['PATCH_CORDS_BELOW_MIN', { minimum: '12', recorded: '10' }, 'recorded 10, needed 12'],
    ['MATERIAL_NOT_OFFERED', { index: '0', name: 'Pipe 20' }, '“Pipe 20” is not offered'],
    [
      'MATERIAL_DETAIL_INVALID',
      { index: '0', key: 'bundleNo', problem: 'required' },
      'Bundle number is required',
    ],
  ])('shows the %s refusal of a save with its numbers', async (reason, details, text) => {
    items = [updateItem({ lines: [returnedLine()] })];
    correctionResponse = () => refused(reason, details);
    const user = userEvent.setup();
    page();
    const line = await openCorrection(user);
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    expect(await line.findByText(new RegExp(text.replace(/[()]/g, '\\$&')))).toBeInTheDocument();
    expect(line.getByLabelText('Correct quantity (m)')).toHaveValue('100');
  });

  it('re-reads the list and the cabinet warnings after a save', async () => {
    items = [updateItem({ lines: [returnedLine()] })];
    const user = userEvent.setup();
    page();
    const line = await openCorrection(user);
    const cabinetsBefore = cabinetCalls().length;
    const listBefore = listCalls().length;
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    await waitFor(() => expect(cabinetCalls().length).toBeGreaterThan(cabinetsBefore));
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(listBefore));
  });
});

describe('the box ports in the cabinet (ADR-085)', () => {
  const spliceLine = (patch: Partial<UpdateListLine> = {}) =>
    returnedLine({
      quantity: '1',
      mainGroup: BOX_MAIN_GROUP,
      performer: { kind: 'contractor', contractorName: 'Contractor two', scope: 'لحام البوكس' },
      materials: [],
      offeredMaterials: [],
      recordsOdfPorts: true,
      odfPorts: [{ odf: 2, cassette: 1, from: 1, to: 4 }],
      ...patch,
    });

  it('shows the ports recorded on the line, read-only', async () => {
    items = [updateItem({ featureType: 'box', lines: [spliceLine()] })];
    page();
    const line = within(await lineEl());
    expect(line.getByText('ODF2/C1 1-4')).not.toBeNull();
    expect(line.queryByLabelText('ODF')).toBeNull();
  });

  it('edits the ports in the correction, refused at once while wrong', async () => {
    items = [updateItem({ featureType: 'box', lines: [spliceLine()] })];
    const user = userEvent.setup();
    page();
    const line = await openCorrection(user);
    expect((line.getByLabelText('To port') as HTMLInputElement).value).toBe('4');
    await user.clear(line.getByLabelText('From port'));
    await user.type(line.getByLabelText('From port'), '9');
    expect(line.getByText(/The «from» port is after the «to» port/)).not.toBeNull();
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    expect(corrections()).toHaveLength(0);
    await user.clear(line.getByLabelText('From port'));
    await user.type(line.getByLabelText('From port'), '3');
    await user.click(line.getByRole('button', { name: '+ Another cassette' }));
    const rows = document.querySelectorAll<HTMLElement>('[data-odf-port-row]');
    const second = within(must(rows[1]));
    await user.type(second.getByLabelText('ODF'), '2');
    await user.type(second.getByLabelText('Cassette'), '2');
    await user.type(second.getByLabelText('From port'), '1');
    await user.type(second.getByLabelText('To port'), '2');
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    await waitFor(() => expect(corrections()).toHaveLength(1));
    expect(sentBody()).toMatchObject({
      odfPorts: [
        { odf: 2, cassette: 1, from: 3, to: 4 },
        { odf: 2, cassette: 2, from: 1, to: 2 },
      ],
    });
  });

  it('names the box already on the port when the server refuses it', async () => {
    items = [updateItem({ featureType: 'box', lines: [spliceLine()] })];
    correctionResponse = () =>
      refused('ODF_PORTS_TAKEN', { box: 'Box 7', odf: '2', cassette: '1', port: '3' });
    const user = userEvent.setup();
    page();
    const line = await openCorrection(user);
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    expect(
      await line.findByText(
        'Port 3 of ODF2 cassette 1 is recorded on Box 7 in the same cabinet. Change the ports.',
      ),
    ).not.toBeNull();
  });

  it('sends no ports for a line that does not record them', async () => {
    items = [updateItem({ lines: [returnedLine()] })];
    const user = userEvent.setup();
    page();
    const line = await openCorrection(user);
    expect(line.queryByLabelText('ODF')).toBeNull();
    await user.click(line.getByRole('button', { name: 'Send the correction' }));
    await waitFor(() => expect(corrections()).toHaveLength(1));
    expect(sentBody()).toMatchObject({ odfPorts: null });
  });
});

describe('the reviewer approving a line whose materials are wrong (ADR-066)', () => {
  it('shows a refused drum difference on the line', async () => {
    items = [updateItem({ lines: [workLine({ materials: [materialLine()] })] })];
    decisionResponse = () =>
      refused('DRUM_MISMATCH', { index: '0', drumLength: '90', quantity: '100' });
    const user = userEvent.setup();
    page();
    const line = within(await lineEl());
    await user.click(line.getByRole('button', { name: 'Approve' }));
    await user.click(line.getByRole('button', { name: 'Yes, approve' }));
    expect(
      await line.findByText(/The drum difference \(90\) is not the quantity \(100\)/),
    ).toBeInTheDocument();
    expect(decisions()).toHaveLength(1);
  });

  it('shows a refused cable difference on the line', async () => {
    items = [updateItem({ lines: [workLine({ materials: [materialLine()] })] })];
    decisionResponse = () => refused('CABLE_MISMATCH', { materials: '99', works: '100' });
    const user = userEvent.setup();
    page();
    const line = within(await lineEl());
    await user.click(line.getByRole('button', { name: 'Approve' }));
    await user.click(line.getByRole('button', { name: 'Yes, approve' }));
    expect(
      await line.findByText(
        /Blown cable in the materials \(99\) is not the blowing quantity of the line \(100\)/,
      ),
    ).toBeInTheDocument();
  });

  it('shows a bulk approval refusal on the line the server names', async () => {
    items = [
      updateItem({
        lines: [workLine(), workLine({ lineNo: 2, itemCode: 'C-20', itemDescription: 'Other' })],
      }),
    ];
    decisionResponse = () =>
      refused('CABLE_MISMATCH', { materials: '99', works: '100', updateId: UPDATE, lineNo: '2' });
    const user = userEvent.setup();
    page();
    await lineEl();
    await user.click(screen.getByLabelText('Select all lines awaiting review'));
    await user.click(screen.getByRole('button', { name: 'Approve selected' }));
    await user.click(screen.getByRole('button', { name: 'Yes, approve' }));
    expect(
      await within(await lineEl(2)).findByText(/Blown cable in the materials \(99\)/),
    ).toBeInTheDocument();
    expect(within(await lineEl(1)).queryByText(/Blown cable in the materials/)).toBeNull();
  });

  it('shows a bulk approval refusal of a single selected line on that line', async () => {
    items = [updateItem({ lines: [workLine()] })];
    decisionResponse = () =>
      refused('DRUM_MISMATCH', { index: '0', drumLength: '90', quantity: '100' });
    const user = userEvent.setup();
    page();
    const line = within(await lineEl());
    await user.click(line.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Approve selected' }));
    await user.click(screen.getByRole('button', { name: 'Yes, approve' }));
    expect(await line.findByText(/The drum difference \(90\)/)).toBeInTheDocument();
  });

  it('keeps a bulk refusal that names no line on top when several lines were sent', async () => {
    items = [
      updateItem({
        lines: [workLine(), workLine({ lineNo: 2, itemCode: 'C-20', itemDescription: 'Other' })],
      }),
    ];
    decisionResponse = () => refused('CABLE_MISMATCH', { materials: '99', works: '100' });
    const user = userEvent.setup();
    page();
    await lineEl();
    await user.click(screen.getByLabelText('Select all lines awaiting review'));
    await user.click(screen.getByRole('button', { name: 'Approve selected' }));
    await user.click(screen.getByRole('button', { name: 'Yes, approve' }));
    const alert = await screen.findByText(/Blown cable in the materials \(99\)/);
    expect(alert.closest('[data-line]')).toBeNull();
  });
});

describe('the page in Arabic', () => {
  it('shows the missing-materials warning in Egyptian Arabic', async () => {
    items = [updateItem({ lines: [workLine({ materialsMissing: true })] })];
    page('ar');
    expect(await screen.findByText('هذا البند ليس له مهمات مسجّلة')).toBeInTheDocument();
  });
});
