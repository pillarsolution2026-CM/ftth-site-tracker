import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '@ftth/shared';
import { LocaleProvider } from '@/shared/i18n/locale-provider';
import { ProjectAccessProvider } from '@/features/projects/hooks/project-access-context';
import { cabinet, missing, PROJECT, SITE_A, SITE_B } from '../testing/fixtures';
import { CrossConnectionPage } from './cross-connection-page';

const fetchMock = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

function view(locale: 'en' | 'ar' = 'en', roles: Role[] = ['pm']) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <LocaleProvider locale={locale}>
        <ProjectAccessProvider
          projectId={PROJECT}
          access={{
            status: 'member',
            projectId: PROJECT,
            projectName: null,
            roles,
            isAdmin: false,
          }}
        >
          <CrossConnectionPage projectId={PROJECT} />
        </ProjectAccessProvider>
      </LocaleProvider>
    </QueryClientProvider>,
  );
}

const list = (cabinets: object[]) => Response.json({ cabinets });

const data = () => [
  cabinet({
    cabinetKey: 'CAB 1/x',
    cabinetName: 'CAB-1',
    boxCount: 12,
    missing: [
      missing({
        boxName: 'Box 9',
        field: 'box_gps',
        reason: 'returned',
        comment: 'صورة مش واضحة',
        workDate: '2026-11-30',
      }),
      missing({ boxName: null, field: 'cabinet_gps', reason: 'no_route' }),
    ],
  }),
  cabinet({ cabinetKey: 'CAB-2', cabinetName: 'CAB-2', boxCount: 4, missing: [] }),
  cabinet({
    siteId: SITE_B,
    siteName: 'Site two',
    cabinetKey: 'CAB-3',
    cabinetName: 'CAB-3',
    boxCount: 6,
    missing: [missing({ boxName: 'Box 2', reason: 'pending_review' })],
  }),
];

const card = (name: string) => screen.getByText(name).closest('[data-cabinet]') as HTMLElement;

describe('cross-connection page', () => {
  it('lists cabinets by site with counts and the complete mark', async () => {
    fetchMock.mockResolvedValue(list(data()));
    view();
    expect(await screen.findByRole('heading', { level: 2, name: 'Site one' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Site two' })).toBeInTheDocument();
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/projects/${PROJECT}/cross-connection`);
    expect(within(card('CAB-1')).getByText('12 boxes')).toBeInTheDocument();
    expect(within(card('CAB-1')).getByText('2 missing')).toBeInTheDocument();
    expect(within(card('CAB-2')).getByText('Complete')).toBeInTheDocument();
    expect(
      within(card('CAB-2')).queryByRole('button', { name: 'Show missing' }),
    ).not.toBeInTheDocument();
  });

  it('expands the missing list with its fields, the comment in its own direction and a link', async () => {
    fetchMock.mockResolvedValue(list(data()));
    view();
    await screen.findByText('CAB-1');
    const toggle = within(card('CAB-1')).getByRole('button', { name: 'Show missing' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const items = within(card('CAB-1')).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    const first = within(items[0] as HTMLElement);
    expect(first.getByText('Box 9')).toBeInTheDocument();
    expect(first.getByText('Box GPS')).toBeInTheDocument();
    expect(first.getByText(/Returned to the supervisor/)).toBeInTheDocument();
    expect(first.getByText('صورة مش واضحة')).toHaveAttribute('dir', 'auto');
    expect(first.getByText('2026-11-30')).toBeInTheDocument();
    expect(first.getByRole('link', { name: 'Open the recorded work' })).toHaveAttribute(
      'href',
      `/en/projects/${PROJECT}/updates`,
    );
    const second = within(items[1] as HTMLElement);
    expect(second.getByText('The cabinet')).toBeInTheDocument();
    expect(second.queryByRole('link')).not.toBeInTheDocument();
  });

  it('filters by search text and by reason', async () => {
    fetchMock.mockResolvedValue(list(data()));
    view();
    await screen.findByText('CAB-1');
    const search = screen.getByLabelText('Search (cabinet, box, comment)');
    await userEvent.type(search, 'box 2');
    expect(screen.queryByText('CAB-1')).not.toBeInTheDocument();
    expect(screen.getByText('CAB-3')).toBeInTheDocument();
    expect(screen.getByText('Box 2')).toBeInTheDocument();
    await userEvent.clear(search);
    await userEvent.selectOptions(screen.getByLabelText('Reason'), 'no_route');
    expect(screen.getByText('CAB-1')).toBeInTheDocument();
    expect(screen.queryByText('CAB-3')).not.toBeInTheDocument();
    await userEvent.type(search, 'zzz');
    expect(screen.getByText('No missing item matches the search.')).toBeInTheDocument();
  });

  it('links each cabinet to the page of its sheet values (ADR-089)', async () => {
    fetchMock.mockResolvedValue(list(data()));
    view();
    await screen.findByText('CAB-1');
    expect(within(card('CAB-1')).getByRole('link', { name: 'View sheet CAB-1' })).toHaveAttribute(
      'href',
      `/en/projects/${PROJECT}/cross-connection/${SITE_A}?cabinet=CAB%201%2Fx`,
    );
    // A complete cabinet has its sheet too.
    expect(
      within(card('CAB-2')).getByRole('link', { name: 'View sheet CAB-2' }),
    ).toBeInTheDocument();
  });

  it('downloads the sheet through the BFF with the cabinet key encoded', async () => {
    fetchMock.mockResolvedValueOnce(list(data()));
    fetchMock.mockResolvedValueOnce(new Response('x', { status: 200 }));
    view();
    await screen.findByText('CAB-1');
    await userEvent.click(within(card('CAB-1')).getByRole('button', { name: /Download Excel/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      `/api/projects/${PROJECT}/cross-connection/${SITE_A}/sheet.xlsx?cabinet=CAB%201%2Fx`,
    );
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
  });

  it('shows an error when the download fails', async () => {
    fetchMock.mockResolvedValueOnce(list(data()));
    fetchMock.mockResolvedValueOnce(
      Response.json({ code: 'NOT_FOUND', message: 'x' }, { status: 404 }),
    );
    view();
    await screen.findByText('CAB-1');
    await userEvent.click(within(card('CAB-1')).getByRole('button', { name: /Download Excel/ }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('shows the empty state when no secondary is published', async () => {
    fetchMock.mockResolvedValue(list([]));
    view();
    expect(
      await screen.findByText(
        'No secondary drawing is published yet, so there are no cabinets to show.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Reason')).not.toBeInTheDocument();
  });

  it('shows loading and then an error state', async () => {
    fetchMock.mockResolvedValue(Response.json({ code: 'INTERNAL', message: 'x' }, { status: 500 }));
    view();
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('is RTL-ready in Arabic with the cabinet name kept LTR', async () => {
    fetchMock.mockResolvedValue(list(data()));
    view('ar');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'الكروس كونكشن' }),
    ).toBeInTheDocument();
    expect((await screen.findByText('CAB-1')).closest('bdi')).toHaveAttribute('dir', 'ltr');
    expect(screen.getAllByText('كامل').length).toBeGreaterThan(0);
  });

  it('does not fetch without execution:read', () => {
    view('en', ['contractor']);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});
