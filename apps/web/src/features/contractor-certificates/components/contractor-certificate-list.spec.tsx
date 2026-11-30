import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_ID, QC_ACCESS, renderScreen } from '@/test-utils/render';
import { CC_ID, contractorCertificateSummary } from '@/test-utils/contractor-certificates';
import { ContractorCertificateListPage } from './contractor-certificate-list';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const listContractorCertificates = vi.fn();
vi.mock('../api/contractor-certificates-api', () => ({
  listContractorCertificates: (...a: unknown[]) => listContractorCertificates(...a),
}));

const BASE = '/en/projects/p/work-orders/w/contractor-certificates';

beforeEach(() => {
  listContractorCertificates.mockReset().mockResolvedValue({
    items: [
      contractorCertificateSummary(),
      contractorCertificateSummary({
        id: 'c2000000-0000-4000-8000-000000000002',
        number: 2,
        status: 'issued',
        issueDate: '2026-11-20',
        total: '1234.56789',
        contractorName: 'Delta Works',
      }),
    ],
  });
});

function renderList(access?: Parameters<typeof renderScreen>[1]) {
  return renderScreen(
    <ContractorCertificateListPage projectId={PROJECT_ID} basePath={BASE} backPath="/en/wo" />,
    access,
  );
}

describe('ContractorCertificateListPage', () => {
  it('lists contractor, number, a status word with an icon, and the total rounded to 3', async () => {
    renderList();
    expect(await screen.findByRole('link', { name: 'Draft' })).toHaveAttribute(
      'href',
      `${BASE}/${CC_ID}`,
    );
    expect(screen.getByText('Nile Cables')).toBeInTheDocument();
    expect(screen.getByText('Delta Works')).toBeInTheDocument();
    expect(screen.getByText('Issued')).toBeInTheDocument();
    expect(screen.getByText('1234.568 EGP')).toBeInTheDocument();
  });

  it('offers a new certificate only with certificates:write', async () => {
    renderList();
    expect(await screen.findByRole('link', { name: 'New contractor certificate' })).toHaveAttribute(
      'href',
      `${BASE}/new`,
    );
  });

  it('refuses a user without certificates:read and does not load', async () => {
    renderList({ access: QC_ACCESS });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'New contractor certificate' })).toBeNull();
    expect(listContractorCertificates).not.toHaveBeenCalled();
  });

  it('says so when there is none', async () => {
    listContractorCertificates.mockResolvedValue({ items: [] });
    renderList();
    expect(await screen.findByText('No contractor certificates yet.')).toBeInTheDocument();
  });
});
