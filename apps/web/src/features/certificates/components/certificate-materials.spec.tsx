import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  CERTIFICATE_MATERIALS_CONFLICT_REASONS,
  type CertificateMaterialsResponse,
} from '@ftth/shared';
import { translate, type Locale } from '@ftth/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_ID, renderScreen } from '@/test-utils/render';
import { CERT_ID, certificate } from '@/test-utils/certificates';
import { WORK_ORDER_ID } from '@/test-utils/work-orders';
import { ApiClientError } from '@/shared/api/bff-client';
import { MATERIALS_REASON_MESSAGES, materialsErrorKey } from '../model/certificate-model';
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
const getMaterials = vi.fn();
const issueCertificate = vi.fn();
vi.mock('../api/certificates-api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getCertificate: (...a: unknown[]) => getCertificate(...a),
  issueCertificate: (...a: unknown[]) => issueCertificate(...a),
}));
vi.mock('../api/certificate-materials-api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getCertificateMaterials: (...a: unknown[]) => getMaterials(...a),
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
  certificate({ status: 'issued', number: 3, version: 2, ...overrides });

const sheet = (
  patch: Partial<CertificateMaterialsResponse> = {},
): CertificateMaterialsResponse => ({
  version: null,
  rows: [
    { name: 'Blown cable 48', unit: 'm', kind: 'abf', quantity: '120.5' },
    { name: 'Pipe 20', unit: 'm', kind: 'pipe', quantity: '30' },
  ],
  ...patch,
});

const conflict = (reason: string) =>
  new Response(JSON.stringify({ code: 'CONFLICT', message: 'x', details: { reason } }), {
    status: 409,
    headers: { 'content-type': 'application/json' },
  });

const downloadName = 'Materials used in the certificate (Excel)';

beforeEach(() => {
  getCertificate.mockReset().mockResolvedValue(issued());
  issueCertificate.mockReset();
  getMaterials.mockReset().mockResolvedValue(sheet({ version: 2 }));
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

describe('materials used section', () => {
  it('lists the rows of the issued version with its frozen note', async () => {
    renderPage();
    const section = await screen.findByRole('region', { name: 'Materials used' });
    expect(await within(section).findByText('Blown cable 48')).toBeInTheDocument();
    expect(within(section).getByText('120.5')).toBeInTheDocument();
    expect(within(section).getByText('Pipe 20')).toBeInTheDocument();
    expect(within(section).getByText('Materials frozen with version 2.')).toBeInTheDocument();
    expect(getMaterials).toHaveBeenCalledWith(PROJECT_ID, CERT_ID, 2);
  });

  it('keeps the quantity of a row left to right', async () => {
    renderPage();
    const quantity = await screen.findByText('120.5');
    expect(quantity.closest('[dir="ltr"]')).not.toBeNull();
  });

  it('tells a draft that its rows are live and reads them without a version', async () => {
    getCertificate.mockResolvedValue(certificate());
    getMaterials.mockResolvedValue(sheet());
    renderPage();
    expect(await screen.findByText(/These rows are live/)).toBeInTheDocument();
    await screen.findByText('Blown cable 48');
    expect(getMaterials).toHaveBeenCalledWith(PROJECT_ID, CERT_ID, null);
  });

  it('says the materials go with the works the certificate took, with no warning (ADR-066)', async () => {
    renderPage();
    await screen.findByText('Blown cable 48');
    expect(screen.getByText(/go with the works this certificate took/)).toBeInTheDocument();
    expect(screen.queryByText(/not accepted yet/)).not.toBeInTheDocument();
  });

  it('says so when there is no material', async () => {
    getMaterials.mockResolvedValue(sheet({ version: 2, rows: [] }));
    renderPage();
    expect(await screen.findByText('No accepted materials in this selection.')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Materials used' })).not.toBeInTheDocument();
  });

  it('refetches the frozen rows after the draft is issued', async () => {
    getCertificate.mockResolvedValue(certificate());
    getMaterials.mockResolvedValue(sheet());
    issueCertificate.mockImplementation(() => {
      getCertificate.mockResolvedValue(issued({ version: 2 }));
      getMaterials.mockResolvedValue(
        sheet({ version: 2, rows: [{ name: 'Duct 40', unit: 'm', kind: 'pipe', quantity: '9' }] }),
      );
      return Promise.resolve(issued({ version: 2 }));
    });
    renderPage();
    await screen.findByText('Blown cable 48');
    await userEvent.click(await screen.findByRole('button', { name: 'Issue' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yes, issue' }));
    expect(await screen.findByText('Duct 40')).toBeInTheDocument();
    expect(getMaterials).toHaveBeenLastCalledWith(PROJECT_ID, CERT_ID, 2);
    expect(screen.queryByText('Blown cable 48')).not.toBeInTheDocument();
  });
});

describe('materials sheet download', () => {
  it('has no download button on a draft', async () => {
    getCertificate.mockResolvedValue(certificate());
    renderPage();
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: downloadName })).not.toBeInTheDocument();
  });

  it('downloads the sheet of the current version', async () => {
    fetchMock.mockResolvedValue(new Response('x', { status: 200 }));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: downloadName }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/projects/${PROJECT_ID}/certificates/${CERT_ID}/materials.xlsx?version=2`,
    );
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
  });

  it('is offered on a client-approved certificate', async () => {
    getCertificate.mockResolvedValue(issued({ status: 'client_approved' }));
    renderPage();
    expect(await screen.findByRole('button', { name: downloadName })).toBeInTheDocument();
  });

  it('shows the message of a 409 reason', async () => {
    fetchMock.mockResolvedValue(conflict('NOTHING_OF_KIND'));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: downloadName }));
    expect(await screen.findByText('This version has no materials.')).toBeInTheDocument();
  });
});

describe('materials conflict reasons', () => {
  const locales: Locale[] = ['ar', 'en', 'fr'];
  it.each(CERTIFICATE_MATERIALS_CONFLICT_REASONS)(
    '%s has a message in all three languages',
    (reason) => {
      const key = materialsErrorKey(new ApiClientError('CONFLICT', 409, { reason }));
      expect(key).toBe(MATERIALS_REASON_MESSAGES[reason]);
      for (const locale of locales) {
        expect(translate(locale, key)).not.toBe(key);
      }
    },
  );
});
