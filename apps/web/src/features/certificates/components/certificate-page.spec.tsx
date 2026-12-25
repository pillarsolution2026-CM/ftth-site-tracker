import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_ID, QC_ACCESS, renderScreen } from '@/test-utils/render';
import {
  CERT_FEATURE,
  CERT_ID,
  CERT_ITEM,
  CERT_SITE,
  certificate,
  certificateLine,
} from '@/test-utils/certificates';
import { ApiClientError } from '@/shared/api/bff-client';
import { WORK_ORDER_ID } from '@/test-utils/work-orders';
import { CertificatePage } from './certificate-page';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const getCertificate = vi.fn();
const issueCertificate = vi.fn();
const deleteCertificate = vi.fn();
const recordClientApproval = vi.fn();
vi.mock('../api/certificates-api', () => ({
  getCertificate: (...a: unknown[]) => getCertificate(...a),
  issueCertificate: (...a: unknown[]) => issueCertificate(...a),
  deleteCertificate: (...a: unknown[]) => deleteCertificate(...a),
  recordClientApproval: (...a: unknown[]) => recordClientApproval(...a),
}));
vi.mock('../api/certificate-documents-api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getCertificateDocuments: () => new Promise(() => undefined),
}));
vi.mock('@/features/work-orders/api/work-orders-api', () => ({
  getSites: () =>
    Promise.resolve({
      version: 1,
      items: [
        {
          id: CERT_SITE,
          workOrderId: WORK_ORDER_ID,
          name: 'Site one',
          position: 1,
          createdAt: '2026-11-01T00:00:00.000Z',
          updatedAt: '2026-11-01T00:00:00.000Z',
        },
      ],
    }),
}));

const BASE = '/en/projects/p/work-orders/w/certificates';

function renderPage(access?: Parameters<typeof renderScreen>[1]) {
  return renderScreen(
    <CertificatePage
      projectId={PROJECT_ID}
      workOrderId={WORK_ORDER_ID}
      certificateId={CERT_ID}
      basePath={BASE}
    />,
    access,
  );
}

beforeEach(() => {
  push.mockReset();
  getCertificate.mockReset().mockResolvedValue(certificate());
  issueCertificate.mockReset().mockResolvedValue(certificate({ status: 'issued', number: 1 }));
  deleteCertificate.mockReset().mockResolvedValue(undefined);
  recordClientApproval.mockReset().mockResolvedValue(certificate({ status: 'client_approved' }));
});

describe('CertificatePage totals and lines', () => {
  it('shows the totals in order with display rounding and the quantities exactly', async () => {
    getCertificate.mockResolvedValue(
      certificate({
        status: 'issued',
        number: 2,
        issueDate: '2026-11-20',
        lines: [
          certificateLine({ quantity: '12.3456', addedBackCut: '1.5', lineTotal: '129.6288' }),
          certificateLine({
            workOrderItemId: 'b1000000-0000-4000-8000-000000000002',
            code: 'P-1',
            workType: 'planning',
            quantity: '1',
            unitPrice: '5',
            lineTotal: '5',
          }),
        ],
        totals: {
          sections: [
            { workType: 'civil', total: '129.6288' },
            { workType: 'planning', total: '5' },
          ],
          worksTotal: '134.6288',
          allowancePercent: '2',
          allowance: '2.692576',
          totalBeforeVat: '420685.92232776',
          vatPercent: '14',
          vat: '58896.0291258864',
          grandTotal: '479581.9514536464',
        },
      }),
    );
    renderPage();
    const totals = await screen.findByRole('region', { name: 'Totals' });
    const labels = within(totals)
      .getAllByRole('term')
      .map((el) => el.textContent);
    expect(labels).toEqual([
      'Civil',
      'Planning',
      'Works total',
      'Allowance (2%)',
      'Total before VAT',
      'VAT (14%)',
      'Grand total (EGP)',
    ]);
    const values = within(totals)
      .getAllByRole('definition')
      .map((el) => el.textContent);
    expect(values).toEqual([
      '129.629',
      '5.000',
      '134.629',
      '2.693',
      '420685.922',
      '58896.029',
      '479581.951',
    ]);
    const row = screen.getByRole('row', { name: /A-1/ });
    expect(within(row).getByText('12.3456')).toBeInTheDocument();
    expect(within(row).getByText('1.5')).toBeInTheDocument();
    expect(within(row).getByText('10.5')).toBeInTheDocument();
    expect(within(row).getByText('129.63')).toBeInTheDocument();
    expect(screen.getByText('2026-11-20')).toBeInTheDocument();
  });

  it('leaves out the allowance row when the contract has none', async () => {
    renderPage();
    const totals = await screen.findByRole('region', { name: 'Totals' });
    expect(within(totals).queryByText(/Allowance/)).not.toBeInTheDocument();
  });

  it('tells the admin to enter the contract VAT % and blocks the issue', async () => {
    getCertificate.mockResolvedValue(
      certificate({
        totals: { ...certificate().totals, vatPercent: null, vat: null },
      }),
    );
    renderPage();
    expect(await screen.findByText(/The contract has no VAT %/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Issue' })).toBeDisabled();
  });
});

describe('CertificatePage issue', () => {
  it('disables the issue while work is outside every zone', async () => {
    getCertificate.mockResolvedValue(
      certificate({
        checks: {
          planningMissing: [],
          outsideZone: [
            {
              featureId: CERT_FEATURE,
              featureType: 'box',
              featureCode: 'B-7',
              siteId: CERT_SITE,
              accepted: '2.5',
            },
          ],
        },
      }),
    );
    renderPage();
    expect(
      await screen.findByText('Work outside every zone: fix it before issuing'),
    ).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Elements outside every zone' });
    expect(within(list).getByText(/box/)).toBeInTheDocument();
    expect(within(list).getByText('B-7')).toBeInTheDocument();
    expect(within(list).getByText(/Site one/)).toBeInTheDocument();
    expect(within(list).getByText('2.500')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Issue' })).toBeDisabled();
  });

  it('needs the confirmation when a drawing has no accepted planning', async () => {
    const user = userEvent.setup();
    getCertificate.mockResolvedValue(
      certificate({
        checks: {
          outsideZone: [],
          planningMissing: [
            {
              drawingId: 'a1000000-0000-4000-8000-000000000009',
              siteId: CERT_SITE,
              kind: 'secondary',
            },
          ],
        },
      }),
    );
    renderPage();
    expect(await screen.findByText('This drawing has no accepted planning.')).toBeInTheDocument();
    const issue = screen.getByRole('button', { name: 'Issue' });
    expect(issue).toBeDisabled();
    await user.click(screen.getByLabelText(/I know there is no accepted planning/));
    expect(issue).toBeEnabled();
    await user.click(issue);
    await user.click(screen.getByRole('button', { name: 'Yes, issue' }));
    await waitFor(() =>
      expect(issueCertificate).toHaveBeenCalledWith(PROJECT_ID, CERT_ID, {
        issueDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        confirmNoPlanning: true,
        expectedVersion: 1,
      }),
    );
  });

  it('issues with confirmNoPlanning false when nothing is missing', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Issue' }));
    await user.click(screen.getByRole('button', { name: 'Yes, issue' }));
    await waitFor(() =>
      expect(issueCertificate).toHaveBeenCalledWith(
        PROJECT_ID,
        CERT_ID,
        expect.objectContaining({ confirmNoPlanning: false, expectedVersion: 1 }),
      ),
    );
  });

  it('asks to reload on a version conflict', async () => {
    const user = userEvent.setup();
    issueCertificate.mockRejectedValue(
      new ApiClientError('CONFLICT', 409, { reason: 'VERSION_CHANGED' }),
    );
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Issue' }));
    await user.click(screen.getByRole('button', { name: 'Yes, issue' }));
    expect(await screen.findByText(/Someone else changed this certificate/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  it('asks before it issues, sends nothing on cancel, then says it is done (item 13)', async () => {
    const user = userEvent.setup();
    issueCertificate.mockResolvedValue(certificate({ status: 'issued', number: 4 }));
    renderPage();
    const date = await screen.findByLabelText('Issue date');
    await user.clear(date);
    await user.type(date, '2026-12-20');
    await user.click(screen.getByRole('button', { name: 'Issue' }));
    expect(screen.getByText(/Issue the certificate dated/)).toHaveTextContent(
      'Issue the certificate dated \u20662026-12-20\u2069? Once issued it takes its number and is frozen',
    );
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(/Issue the certificate dated/)).toBeNull();
    expect(issueCertificate).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Issue' }));
    await user.click(screen.getByRole('button', { name: 'Yes, issue' }));
    expect(await screen.findByText('Certificate 4 issued')).toBeInTheDocument();
    expect(issueCertificate).toHaveBeenCalledTimes(1);
  });

  it('deletes a draft only after confirmation', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Delete draft' }));
    expect(deleteCertificate).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() =>
      expect(deleteCertificate).toHaveBeenCalledWith(PROJECT_ID, CERT_ID, expect.any(Number)),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith(BASE));
  });
});

describe('CertificatePage client approval', () => {
  beforeEach(() => {
    getCertificate.mockResolvedValue(
      certificate({ status: 'issued', number: 5, issueDate: '2026-11-20' }),
    );
  });

  it('offers revise and approval on an issued certificate', async () => {
    renderPage();
    expect(await screen.findByRole('link', { name: 'Revise' })).toHaveAttribute(
      'href',
      `${BASE}/${CERT_ID}/edit`,
    );
    expect(screen.getByRole('button', { name: 'Record client approval' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Issue' })).not.toBeInTheDocument();
  });

  it('refuses a client quantity above the line, compared exactly', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Record client approval' }));
    const input = screen.getByLabelText('Client quantity A-1');
    expect(input).toHaveValue('12.3456');
    await user.clear(input);
    await user.type(input, '12.3457');
    await user.click(screen.getByRole('button', { name: 'Record approval' }));
    expect(
      await screen.findByText('The client quantity is above the line quantity.'),
    ).toBeInTheDocument();
    expect(recordClientApproval).not.toHaveBeenCalled();
  });

  it('sends the quantities as strings with the version', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Record client approval' }));
    const input = screen.getByLabelText('Client quantity A-1');
    await user.clear(input);
    await user.type(input, '12.3455');
    await user.type(screen.getByLabelText('Note'), 'Client cut a little');
    await user.click(screen.getByRole('button', { name: 'Record approval' }));
    await waitFor(() =>
      expect(recordClientApproval).toHaveBeenCalledWith(PROJECT_ID, CERT_ID, {
        approvedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        lines: [{ workOrderItemId: CERT_ITEM, clientQuantity: '12.3455' }],
        note: 'Client cut a little',
        expectedVersion: 1,
      }),
    );
  });

  it('has no actions once the client approved', async () => {
    getCertificate.mockResolvedValue(
      certificate({
        status: 'client_approved',
        number: 5,
        clientApprovedOn: '2026-11-25',
        lines: [certificateLine({ clientQuantity: '12', clientCut: '0.3456' })],
      }),
    );
    renderPage();
    expect(await screen.findByText('0.3456')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Certificate actions' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Revise' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Record client approval' }),
    ).not.toBeInTheDocument();
  });

  it('refuses a user without certificates:read', async () => {
    renderPage({ access: QC_ACCESS });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(getCertificate).not.toHaveBeenCalled();
  });
});
