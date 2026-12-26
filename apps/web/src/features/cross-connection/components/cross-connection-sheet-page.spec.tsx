import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '@ftth/shared';
import { LocaleProvider } from '@/shared/i18n/locale-provider';
import { ProjectAccessProvider } from '@/features/projects/hooks/project-access-context';
import { PROJECT, SITE_A, sheetValues } from '../testing/fixtures';
import { CrossConnectionSheetPage } from './cross-connection-sheet-page';

const fetchMock = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

function view(
  { locale = 'en', roles = ['pm'], cabinetKey = 'CAB 1/x' } = {} as {
    locale?: 'en' | 'ar';
    roles?: Role[];
    cabinetKey?: string | null;
  },
) {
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
          <CrossConnectionSheetPage projectId={PROJECT} siteId={SITE_A} cabinetKey={cabinetKey} />
        </ProjectAccessProvider>
      </LocaleProvider>
    </QueryClientProvider>,
  );
}

const group = (key: string) => document.querySelector(`[data-group="${key}"]`) as HTMLElement;
const valueOf = (scope: HTMLElement, label: string) =>
  within(scope).getByText(label, { selector: 'dt' }).nextElementSibling as HTMLElement;
const row = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;

describe('cross-connection sheet page (ADR-089)', () => {
  it('reads the values of one cabinet with its key encoded, and shows the cabinet groups', async () => {
    fetchMock.mockResolvedValue(Response.json(sheetValues()));
    view();
    expect(await screen.findByRole('heading', { level: 2, name: 'Cabinet' })).toBeInTheDocument();
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/projects/${PROJECT}/cross-connection/${SITE_A}/sheet?cabinet=CAB%201%2Fx`,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Cabinet sheet CAB-1');
    expect(screen.getByText('2 boxes')).toBeInTheDocument();
    expect(screen.getByText('9 missing')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Back to cross-connection/ })).toHaveAttribute(
      'href',
      `/en/projects/${PROJECT}/cross-connection`,
    );
    expect(valueOf(group('feeder'), 'Cores')).toHaveTextContent('12');
    expect(valueOf(group('feeder'), 'Start')).toHaveTextContent('4000');
    expect(valueOf(group('cabinet'), 'Lat')).toHaveTextContent('30.100000');
    expect(valueOf(group('inside'), 'LGX count × capacity')).toHaveTextContent('3 × 1:8');
    // An empty cell is «—», read as «Empty».
    const bundleNo = valueOf(group('feederBundle'), 'No.');
    expect(bundleNo.querySelector('[data-empty]')).toHaveTextContent('—Empty');
  });

  it('shows the box table in three views, the box column first in each', async () => {
    fetchMock.mockResolvedValue(Response.json(sheetValues()));
    view();
    const ports = await screen.findByRole('table', { name: 'Boxes – Ports' });
    expect(screen.getByRole('button', { name: 'Ports' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(ports).getByRole('columnheader', { name: 'Cabinet OUT – ODF2' })).toHaveAttribute(
      'colspan',
      '3',
    );
    expect(
      within(row('Box 1 (CAB-1/1)'))
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['1', 'ODF1/C1', '1', '1', '1:8', '1', 'ODF2/C1', '1', '1-4']);
    expect(within(row('Box 2 (CAB-1/2)')).getAllByText('Empty')).toHaveLength(3);

    await userEvent.click(screen.getByRole('button', { name: 'Box' }));
    const box = screen.getByRole('table', { name: 'Boxes – Box' });
    expect(screen.getByRole('button', { name: 'Box' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(box).getByRole('rowheader', { name: 'Box 1 (CAB-1/1)' })).toBeInTheDocument();
    expect(
      within(row('Box 1 (CAB-1/1)'))
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['1', '8 core + splitter 1:4', '4', 'Street one', '30.044420', '31.235712']);

    await userEvent.click(screen.getByRole('button', { name: 'Cable and bundle' }));
    expect(screen.getByRole('table', { name: 'Boxes – Cable and bundle' })).toBeInTheDocument();
    expect(within(row('Box 1 (CAB-1/1)')).getByText('Blue')).toBeInTheDocument();
    expect(within(row('Box 1 (CAB-1/1)')).getByText('1×12way 7/3.5')).toBeInTheDocument();
  });

  it('downloads the same cabinet as Excel', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(sheetValues()));
    fetchMock.mockResolvedValueOnce(new Response('x', { status: 200 }));
    view();
    await userEvent.click(await screen.findByRole('button', { name: 'Download Excel' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      `/api/projects/${PROJECT}/cross-connection/${SITE_A}/sheet.xlsx?cabinet=CAB%201%2Fx`,
    );
  });

  it('says when the drawing has no boxes, and when the cabinet is complete', async () => {
    fetchMock.mockResolvedValue(Response.json(sheetValues({ boxes: [], missingCount: 0 })));
    view();
    expect(
      await screen.findByText('The drawing has no boxes for this cabinet.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Complete')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Columns shown' })).not.toBeInTheDocument();
  });

  it('shows a cabinet that is not found as an error', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ code: 'NOT_FOUND', message: 'x' }, { status: 404 }),
    );
    view();
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('asks to pick a cabinet when the link has none, without reading', () => {
    view({ cabinetKey: null });
    expect(screen.getByText('Pick the cabinet on the cross-connection page.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not read without execution:read', () => {
    view({ roles: ['contractor'] });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('is RTL-ready in Arabic with names, codes and numbers kept LTR', async () => {
    fetchMock.mockResolvedValue(Response.json(sheetValues()));
    view({ locale: 'ar' });
    expect(
      await screen.findByRole('heading', { level: 2, name: 'بيانات الكابينة' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('شيت الكابينة');
    expect(screen.getByText('CAB-1').closest('bdi')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText('ODF2/C1').closest('bdi')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByRole('button', { name: 'البورتات' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
