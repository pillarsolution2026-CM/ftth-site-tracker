import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { INVOICE_FILE_CONFLICT_REASONS } from '@ftth/shared';
import { translate, type Locale } from '@ftth/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_ID, renderScreen } from '@/test-utils/render';
import { CERT_ID, certificate } from '@/test-utils/certificates';
import { WORK_ORDER_ID } from '@/test-utils/work-orders';
import { INVOICE_REASON_MESSAGES, invoiceErrorOf } from '../model/certificate-model';
import { ApiClientError } from '@/shared/api/bff-client';
import { CertificatePage } from './certificate-page';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const getCertificate = vi.fn();
vi.mock('../api/certificates-api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getCertificate: (...a: unknown[]) => getCertificate(...a),
}));
vi.mock('../api/certificate-materials-api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getCertificateMaterials: () => Promise.resolve({ version: null, rows: [] }),
}));
vi.mock('../api/certificate-numbers-api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getCertificateNumbers: () => Promise.resolve({ version: 1, rows: [], problems: [] }),
}));
vi.mock('../api/certificate-drawings-api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listCertificateDrawings: () => Promise.resolve({ version: 1, items: [] }),
}));
vi.mock('../api/certificate-documents-api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getCertificateDocuments: () => new Promise(() => undefined),
}));
vi.mock('@/features/work-orders/api/work-orders-api', () => ({
  getSites: () => Promise.resolve({ version: 1, items: [] }),
}));

const fetchMock = vi.fn();

function renderPage() {
  return renderScreen(
    <CertificatePage
      projectId={PROJECT_ID}
      workOrderId={WORK_ORDER_ID}
      certificateId={CERT_ID}
      basePath="/en/p"
    />,
  );
}

const issued = (overrides = {}) =>
  certificate({
    status: 'issued',
    number: 3,
    version: 2,
    history: [
      { version: 1, reason: null, byName: 'PM One', at: '2026-11-29T10:00:00.000Z' },
      { version: 2, reason: 'fix', byName: 'PM One', at: '2026-11-29T11:00:00.000Z' },
    ],
    ...overrides,
  });

const conflict = (reason: string, extra: object = {}) =>
  new Response(JSON.stringify({ code: 'CONFLICT', message: 'x', details: { reason, ...extra } }), {
    status: 409,
    headers: { 'content-type': 'application/json' },
  });

beforeEach(() => {
  getCertificate.mockReset().mockResolvedValue(issued());
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

describe('certificate invoice download', () => {
  it('has no button on a draft', async () => {
    getCertificate.mockResolvedValue(certificate());
    renderPage();
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: /invoice/i })).not.toBeInTheDocument();
  });

  it('downloads the current version from the right URL', async () => {
    fetchMock.mockResolvedValue(new Response('x', { status: 200 }));
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Download the Excel invoice' }),
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/projects/${PROJECT_ID}/certificates/${CERT_ID}/invoice.xlsx?version=2`,
    );
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
  });

  it('downloads an older version from the history list', async () => {
    fetchMock.mockResolvedValue(new Response('x', { status: 200 }));
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Download the invoice of version 1' }),
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/invoice\.xlsx\?version=1$/);
  });

  it('is offered on a client-approved certificate too', async () => {
    getCertificate.mockResolvedValue(issued({ status: 'client_approved' }));
    renderPage();
    expect(
      await screen.findByRole('button', { name: 'Download the Excel invoice' }),
    ).toBeInTheDocument();
  });

  it('lists the missing labels on TEMPLATE_LABELS_MISSING', async () => {
    fetchMock.mockResolvedValue(
      conflict('TEMPLATE_LABELS_MISSING', { missing: ['total', 'site'] }),
    );
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Download the Excel invoice' }),
    );
    expect(await screen.findByText(/lacks labels/)).toBeInTheDocument();
    expect(screen.getByText(/الاجمالي/)).toBeInTheDocument();
    expect(screen.getByText(/موقع/)).toBeInTheDocument();
  });

  it('shows the template-missing message', async () => {
    fetchMock.mockResolvedValue(conflict('TEMPLATE_MISSING'));
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Download the Excel invoice' }),
    );
    expect(await screen.findByText(/has no invoice template/)).toBeInTheDocument();
  });
});

describe('invoice conflict reasons', () => {
  const locales: Locale[] = ['ar', 'en', 'fr'];
  it.each(INVOICE_FILE_CONFLICT_REASONS)('%s has a message in all three languages', (reason) => {
    const { key } = invoiceErrorOf(new ApiClientError('CONFLICT', 409, { reason }));
    expect(key).toBe(INVOICE_REASON_MESSAGES[reason]);
    for (const locale of locales) {
      expect(translate(locale, key)).not.toBe(key);
    }
  });
});
