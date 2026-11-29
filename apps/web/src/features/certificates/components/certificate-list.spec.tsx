import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QC_ACCESS, PROJECT_ID, renderScreen } from '@/test-utils/render';
import { certificateSummary } from '@/test-utils/certificates';
import { CertificateListPage } from './certificate-list';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const listCertificates = vi.fn();
vi.mock('../api/certificates-api', () => ({
  listCertificates: (...args: unknown[]) => listCertificates(...args),
}));

function renderList(access?: Parameters<typeof renderScreen>[1]) {
  return renderScreen(
    <CertificateListPage projectId={PROJECT_ID} basePath="/en/wo/certificates" backPath="/en/wo" />,
    access,
  );
}

beforeEach(() => {
  listCertificates.mockReset().mockResolvedValue({
    items: [
      certificateSummary(),
      certificateSummary({
        id: 'c1000000-0000-4000-8000-000000000002',
        number: 4,
        status: 'client_approved',
        version: 3,
        issueDate: '2026-11-20',
        grandTotal: '420685.92232776',
        lineCount: 12,
      }),
    ],
  });
});

describe('CertificateList', () => {
  it('shows number or draft, status, version, date, grand total and lines', async () => {
    renderList();
    const draft = await screen.findByRole('row', { name: /Draft/ });
    expect(within(draft).getByText('147.777 EGP')).toBeInTheDocument();
    const approved = screen.getByRole('row', { name: /Client approved/ });
    expect(within(approved).getByRole('link', { name: '4' })).toHaveAttribute(
      'href',
      '/en/wo/certificates/c1000000-0000-4000-8000-000000000002',
    );
    expect(within(approved).getByText('420685.922 EGP')).toBeInTheDocument();
    expect(within(approved).getByText('2026-11-20')).toBeInTheDocument();
    expect(within(approved).getByText('12')).toBeInTheDocument();
  });

  it('offers a new certificate to those who can write', async () => {
    renderList();
    expect(await screen.findByRole('link', { name: 'New certificate' })).toHaveAttribute(
      'href',
      '/en/wo/certificates/new',
    );
  });

  it('refuses a user without certificates:read and does not load', async () => {
    renderList({ access: QC_ACCESS });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'New certificate' })).not.toBeInTheDocument();
    expect(listCertificates).not.toHaveBeenCalled();
  });
});
