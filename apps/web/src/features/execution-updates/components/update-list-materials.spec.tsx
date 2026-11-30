import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UpdateListItem, UpdateListLine } from '@ftth/shared';
import { LocaleProvider } from '@/shared/i18n/locale-provider';
import { ProjectAccessProvider } from '@/features/projects/hooks/project-access-context';
import {
  PROJECT,
  SITE,
  UPDATE,
  LINE_A,
  materialLine,
  materialsResponse,
  updateItem,
} from '@/features/installed-materials/testing/fixtures';
import { UpdateList } from './update-list';

const fetchMock = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
const calls = (predicate: (path: string, method: string) => boolean) =>
  fetchMock.mock.calls.filter(([path, init]) => predicate(path, init?.method ?? 'GET'));
const listCalls = () =>
  calls((path, method) => method === 'GET' && path.includes('/execution-updates?'));
const cabinetCalls = () => calls((path) => path.endsWith('/cabinet-materials'));
const materialsGets = () =>
  calls((path, method) => method === 'GET' && path.endsWith(`/${UPDATE}/materials`));

const workLine: UpdateListLine = {
  lineNo: 1,
  role: 'work',
  workOrderNumber: 'WO-1',
  itemCode: 'C-10',
  itemDescription: 'Blowing',
  unit: 'm',
  quantity: '100',
  dimensions: null,
  performer: null,
  review: {
    updateId: UPDATE,
    lineNo: 1,
    status: 'pending',
    quantity: '100',
    recordedQuantity: '100',
    decisionCount: 0,
    correctionCount: 0,
    reason: null,
    inCertificate: false,
    decisions: [],
    corrections: [],
  },
  canReview: true,
  canCorrect: false,
};

let items: UpdateListItem[];
let total: number;

beforeEach(() => {
  fetchMock.mockReset();
  items = [updateItem({ lines: [workLine] })];
  total = 1;
  fetchMock.mockImplementation((path, init) => {
    const method = init?.method ?? 'GET';
    if (path.includes('/execution-updates?')) {
      return Promise.resolve(
        Response.json({ items, total, sites: [{ id: SITE, name: 'Site one' }] }),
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
    if (path.endsWith(`/${UPDATE}/materials`) && method === 'GET') {
      return Promise.resolve(
        Response.json(
          materialsResponse({ canEdit: true, canReview: true, lines: [materialLine()] }),
        ),
      );
    }
    if (path.endsWith(`/${UPDATE}/materials`) && method === 'PUT') {
      return Promise.resolve(Response.json(materialsResponse({ canEdit: true, version: 4 })));
    }
    if (path.endsWith(`/updates/${UPDATE}/materials`)) {
      return Promise.resolve(Response.json(materialsResponse({ canReview: true, version: 4 })));
    }
    return Promise.resolve(Response.json({ lines: [] }));
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function page() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <LocaleProvider locale="en">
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

const lastList = () => String(listCalls().at(-1)?.[0]);

describe('the recorded work page with installed materials (ADR-065 part 7-B)', () => {
  it('shows the cabinets short of patch cords on top and the materials section in the card', async () => {
    page();
    expect(
      await screen.findByText('Cabinet C-1 (Site one): short of 3 patch cords'),
    ).toBeInTheDocument();
    const card = (await screen.findByText('C-10')).closest('[data-update]') as HTMLElement;
    expect(within(card).getByRole('heading', { name: 'Materials' })).toBeInTheDocument();
    expect(within(card).getByText('Total: 3')).toBeInTheDocument();
    expect(materialsGets()).toHaveLength(0);
  });

  it('filters by the materials status beside the other filters and goes back to page one', async () => {
    total = 45;
    const user = userEvent.setup();
    page();
    await screen.findByText('C-10');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(lastList()).toContain('offset=20'));
    const filter = screen.getByLabelText('Materials status');
    expect(
      within(filter)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Any', 'Awaiting review', 'Returned for correction']);
    await user.selectOptions(filter, 'Returned for correction');
    await waitFor(() => expect(lastList()).toContain('materialStatus=returned'));
    expect(lastList()).toContain('offset=0');
    await user.selectOptions(filter, 'Any');
    await waitFor(() => expect(lastList()).not.toContain('materialStatus'));
  });

  it('re-reads the cabinet warnings and the counts after saving materials', async () => {
    const user = userEvent.setup();
    page();
    await screen.findByText('C-10');
    await user.click(screen.getByRole('button', { name: 'Show materials' }));
    await user.click(await screen.findByRole('button', { name: 'Edit the materials' }));
    const cabinetsBefore = cabinetCalls().length;
    const listBefore = listCalls().length;
    await user.click(screen.getByRole('button', { name: 'Save the materials' }));
    await waitFor(() => expect(cabinetCalls().length).toBeGreaterThan(cabinetsBefore));
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(listBefore));
  });

  it('re-reads the cabinet warnings after a materials decision', async () => {
    const user = userEvent.setup();
    page();
    await screen.findByText('C-10');
    await user.click(screen.getByRole('button', { name: 'Show materials' }));
    const line = await waitFor(() => {
      const found = document.querySelector(`[data-material="${LINE_A}"]`);
      if (!found) throw new Error('not yet');
      return found as HTMLElement;
    });
    const before = cabinetCalls().length;
    await user.click(within(line).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(cabinetCalls().length).toBeGreaterThan(before));
  });

  it('re-reads the cabinet warnings and the open materials after a works-line decision', async () => {
    const user = userEvent.setup();
    page();
    await screen.findByText('C-10');
    await user.click(screen.getByRole('button', { name: 'Show materials' }));
    await waitFor(() => expect(materialsGets()).toHaveLength(1));
    const cabinetsBefore = cabinetCalls().length;
    const line = document.querySelector(`[data-line="${UPDATE}:1"]`) as HTMLElement;
    await user.click(within(line).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(cabinetCalls().length).toBeGreaterThan(cabinetsBefore));
    await waitFor(() => expect(materialsGets().length).toBeGreaterThan(1));
  });
});
