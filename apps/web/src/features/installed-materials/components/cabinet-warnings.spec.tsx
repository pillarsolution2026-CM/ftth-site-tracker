import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '@/shared/i18n/locale-provider';
import { PROJECT, SITE } from '../testing/fixtures';
import { CabinetWarnings } from './cabinet-warnings';

const fetchMock = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function view(locale: 'en' | 'ar' = 'en', enabled = true) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <LocaleProvider locale={locale}>
        <div data-testid="host">
          <CabinetWarnings projectId={PROJECT} enabled={enabled} />
        </div>
      </LocaleProvider>
    </QueryClientProvider>,
  );
}

const cabinet = (name: string, site: string, missing: string) => ({
  siteId: SITE,
  siteName: site,
  cabinetName: name,
  minimum: '10',
  recorded: '5',
  missing,
});

describe('cabinets short of patch cords', () => {
  it('lists each cabinet with its site and the missing count', async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        cabinets: [cabinet('C-1', 'Site one', '3'), cabinet('C-2', 'Site two', '1')],
      }),
    );
    view();
    expect(
      await screen.findByText('Cabinet C-1 (Site one): short of 3 patch cords'),
    ).toBeInTheDocument();
    expect(screen.getByText('Cabinet C-2 (Site two): short of 1 patch cords')).toBeInTheDocument();
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/projects/${PROJECT}/cabinet-materials`);
  });

  it('is written in Arabic as «كابينة X (الموقع): ناقص N باتش كورد»', async () => {
    fetchMock.mockResolvedValue(Response.json({ cabinets: [cabinet('C-1', 'Site one', '3')] }));
    view('ar');
    expect(await screen.findByText('كابينة C-1 (Site one): ناقص 3 باتش كورد')).toBeInTheDocument();
  });

  it('shows nothing when no cabinet is short', async () => {
    fetchMock.mockResolvedValue(Response.json({ cabinets: [] }));
    view();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId('host')).toBeEmptyDOMElement();
  });

  it('shows nothing when the request is forbidden', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ code: 'FORBIDDEN', message: 'x' }, { status: 403 }),
    );
    view();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId('host')).toBeEmptyDOMElement();
  });

  it('shows an error for any other failure', async () => {
    fetchMock.mockResolvedValue(Response.json({ code: 'INTERNAL', message: 'x' }, { status: 500 }));
    view();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('asks nothing without the permission to read', () => {
    view('en', false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
