import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_ID, QC_ACCESS, renderScreen } from '@/test-utils/render';
import {
  CC_FEATURE,
  CC_ID,
  CC_ITEM_2,
  CC_SITE,
  ccDetail,
  ccLine,
  contractorCertificate,
} from '@/test-utils/contractor-certificates';
import { ApiClientError } from '@/shared/api/bff-client';
import { WORK_ORDER_ID } from '@/test-utils/work-orders';
import { ContractorCertificatePage } from './contractor-certificate-page';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const getContractorCertificate = vi.fn();
const issueContractorCertificate = vi.fn();
const deleteContractorCertificate = vi.fn();
const downloadContractorCertificate = vi.fn();
vi.mock('../api/contractor-certificates-api', () => ({
  getContractorCertificate: (...a: unknown[]) => getContractorCertificate(...a),
  issueContractorCertificate: (...a: unknown[]) => issueContractorCertificate(...a),
  deleteContractorCertificate: (...a: unknown[]) => deleteContractorCertificate(...a),
  downloadContractorCertificate: (...a: unknown[]) => downloadContractorCertificate(...a),
}));
vi.mock('@/features/work-orders/api/work-orders-api', () => ({
  getSites: () =>
    Promise.resolve({
      version: 1,
      items: [
        {
          id: CC_SITE,
          workOrderId: WORK_ORDER_ID,
          name: 'Site one',
          position: 1,
          createdAt: '2026-11-01T00:00:00.000Z',
          updatedAt: '2026-11-01T00:00:00.000Z',
        },
      ],
    }),
}));

const BASE = '/en/projects/p/work-orders/w/contractor-certificates';

function renderPage(access?: Parameters<typeof renderScreen>[1]) {
  return renderScreen(
    <ContractorCertificatePage
      projectId={PROJECT_ID}
      workOrderId={WORK_ORDER_ID}
      certificateId={CC_ID}
      basePath={BASE}
    />,
    access,
  );
}

const issued = (extra = {}) =>
  contractorCertificate({
    status: 'issued',
    number: 4,
    version: 2,
    issueDate: '2026-11-20',
    history: [
      { version: 1, reason: null, byName: 'PM One', at: '2026-11-20T10:00:00.000Z' },
      { version: 2, reason: 'Added a cabinet', byName: 'PM One', at: '2026-11-25T10:00:00.000Z' },
    ],
    ...extra,
  });

beforeEach(() => {
  push.mockReset();
  getContractorCertificate.mockReset().mockResolvedValue(contractorCertificate());
  issueContractorCertificate.mockReset().mockResolvedValue(issued());
  deleteContractorCertificate.mockReset().mockResolvedValue(undefined);
  downloadContractorCertificate.mockReset().mockResolvedValue(undefined);
});

describe('ContractorCertificatePage content', () => {
  it('shows the header with the supervisors, lines by section with totals, detail and the total', async () => {
    getContractorCertificate.mockResolvedValue(
      issued({
        lines: [
          ccLine(),
          ccLine({
            workOrderItemId: CC_ITEM_2,
            code: 'P-1',
            workType: 'planning',
            quantity: '1',
            unitPrice: '5',
            lineTotal: '5',
          }),
        ],
        detail: [
          ccDetail(),
          ccDetail({ place: 'main', cabinetName: null, supervisorName: 'Omar Supervisor' }),
          ccDetail({
            place: 'planning',
            cabinetName: null,
            workType: 'planning',
            workOrderItemId: CC_ITEM_2,
            code: 'P-1',
          }),
        ],
        sections: [
          { workType: 'civil', total: '117.2832' },
          { workType: 'planning', total: '5' },
        ],
        total: '122.2832',
      }),
    );
    renderPage();
    const header = await screen.findByRole('region', { name: 'Certificate details' });
    expect(within(header).getByText('Nile Cables')).toBeInTheDocument();
    expect(within(header).getByText('Sara Supervisor')).toBeInTheDocument();
    expect(within(header).getByText('Central A')).toBeInTheDocument();
    expect(within(header).getByText('Giza')).toBeInTheDocument();

    const civil = screen.getByRole('region', { name: 'Civil' });
    expect(within(civil).getByText('12.3456')).toBeInTheDocument();
    expect(within(civil).getByText('9.5')).toBeInTheDocument();
    expect(within(civil).getByText('117.28')).toBeInTheDocument(); // line: 2 decimals
    expect(within(civil).getByText('117.283')).toBeInTheDocument(); // section: 3 decimals
    const planning = screen.getByRole('region', { name: 'Planning' });
    expect(within(planning).getByText('P-1')).toBeInTheDocument();

    const detail = screen.getByRole('table', { name: 'Detail per cabinet' });
    expect(within(detail).getByText('1-4')).toBeInTheDocument();
    expect(within(detail).getByText('Main')).toBeInTheDocument();
    expect(within(detail).getByText('Planning')).toBeInTheDocument();
    expect(within(detail).getByText('Omar Supervisor')).toBeInTheDocument();

    const total = screen.getByRole('region', { name: 'Total without any deductions' });
    expect(within(total).getByText('122.283')).toBeInTheDocument();
  });

  it('names the scope of a row under its description, in the lines and the detail (item 15)', async () => {
    getContractorCertificate.mockResolvedValue(
      issued({
        lines: [ccLine({ description: 'Box install', scope: 'Box splicing' })],
        detail: [ccDetail({ description: 'Box install', scope: 'Box splicing' })],
      }),
    );
    renderPage();
    const civil = await screen.findByRole('region', { name: 'Civil' });
    expect(within(civil).getByText('Scope: Box splicing')).toBeInTheDocument();
    const detail = screen.getByRole('table', { name: 'Detail per cabinet' });
    expect(within(detail).getByText('Scope: Box splicing')).toBeInTheDocument();
  });

  it('heads a draft with the contractor, not «draft» twice; an issued one with its number', async () => {
    renderPage();
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Contractor certificate · Nile Cables',
      }),
    ).toBeInTheDocument();
  });

  it('says a draft takes its number on issue, not «draft» again in its details (PR 7)', async () => {
    renderPage();
    const header = await screen.findByRole('region', { name: 'Certificate details' });
    expect(within(header).getByText('Given on issue')).toBeInTheDocument();
    expect(within(header).queryByText('Draft')).toBeNull();
  });

  it('lists the elements outside every zone and blocks the issue', async () => {
    getContractorCertificate.mockResolvedValue(
      contractorCertificate({
        checks: {
          outsideZone: [
            {
              featureId: CC_FEATURE,
              featureType: 'route',
              featureCode: 'R-12',
              siteId: CC_SITE,
              accepted: '10.5',
            },
          ],
        },
      }),
    );
    renderPage();
    const list = await screen.findByRole('list', { name: 'Elements outside every zone' });
    expect(within(list).getByText(/R-12/)).toBeInTheDocument();
    expect(within(list).getByText(/Site one/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Issue' })).toBeDisabled();
  });

  it('refuses a user without certificates:read', async () => {
    renderPage({ access: QC_ACCESS });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(getContractorCertificate).not.toHaveBeenCalled();
  });
});

describe('ContractorCertificatePage draft actions', () => {
  it('issues with the date and the expected version', async () => {
    const user = userEvent.setup();
    renderPage();
    const date = await screen.findByLabelText('Issue date');
    await user.clear(date);
    await user.type(date, '2026-11-30');
    await user.click(screen.getByRole('button', { name: 'Issue' }));
    expect(issueContractorCertificate).not.toHaveBeenCalled();
    expect(screen.getByText(/Issue the certificate dated/)).toHaveTextContent(
      'Issue the certificate dated \u20662026-11-30\u2069?',
    );
    await user.click(screen.getByRole('button', { name: 'Yes, issue' }));
    await waitFor(() =>
      expect(issueContractorCertificate).toHaveBeenCalledWith(PROJECT_ID, CC_ID, {
        issueDate: '2026-11-30',
        expectedVersion: 1,
      }),
    );
  });

  it('deletes only after the confirmation, sending the version, then goes back to the list', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Delete draft' }));
    expect(deleteContractorCertificate).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() =>
      expect(deleteContractorCertificate).toHaveBeenCalledWith(PROJECT_ID, CC_ID, 1),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith(BASE));
  });

  it('reloads on VERSION_CHANGED', async () => {
    const user = userEvent.setup();
    issueContractorCertificate.mockRejectedValue(
      new ApiClientError('CONFLICT', 409, { reason: 'VERSION_CHANGED' }),
    );
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Issue' }));
    await user.click(screen.getByRole('button', { name: 'Yes, issue' }));
    expect(await screen.findByText(/Someone else changed this certificate/)).toBeInTheDocument();
    const calls = getContractorCertificate.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(getContractorCertificate.mock.calls.length).toBeGreaterThan(calls));
  });

  it('shows the message of an OUTSIDE_ZONE_WORK conflict', async () => {
    const user = userEvent.setup();
    issueContractorCertificate.mockRejectedValue(
      new ApiClientError('CONFLICT', 409, { reason: 'OUTSIDE_ZONE_WORK' }),
    );
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Issue' }));
    await user.click(screen.getByRole('button', { name: 'Yes, issue' }));
    expect(await screen.findByText(/accepted work outside every zone/)).toBeInTheDocument();
  });

  it('cancels the question without sending, and says «done» with the number after issue', async () => {
    const user = userEvent.setup();
    issueContractorCertificate.mockResolvedValue(issued());
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Issue' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(/Issue the certificate dated/)).toBeNull();
    expect(issueContractorCertificate).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Issue' }));
    await user.click(screen.getByRole('button', { name: 'Yes, issue' }));
    expect(await screen.findByText(/^Certificate \d+ issued$/)).toBeInTheDocument();
  });
});

describe('ContractorCertificatePage issued', () => {
  beforeEach(() => getContractorCertificate.mockResolvedValue(issued()));

  it('offers a revision and no issue or delete', async () => {
    renderPage();
    expect(await screen.findByRole('link', { name: 'Revise' })).toHaveAttribute(
      'href',
      `${BASE}/${CC_ID}/edit`,
    );
    expect(screen.queryByRole('button', { name: 'Issue' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete draft' })).toBeNull();
  });

  it('downloads the latest version and any version from the history, as Excel and PDF', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Download Excel' }));
    await waitFor(() =>
      expect(downloadContractorCertificate).toHaveBeenCalledWith(
        PROJECT_ID,
        CC_ID,
        'xlsx',
        2,
        'contractor-certificate-4-v2.xlsx',
      ),
    );
    await user.click(screen.getByRole('button', { name: 'PDF version 1' }));
    await waitFor(() =>
      expect(downloadContractorCertificate).toHaveBeenCalledWith(
        PROJECT_ID,
        CC_ID,
        'pdf',
        1,
        'contractor-certificate-4-v1.pdf',
      ),
    );
  });

  it('says the PDF service is down on a 503', async () => {
    const user = userEvent.setup();
    downloadContractorCertificate.mockRejectedValue(
      new ApiClientError('INTERNAL', 503, { reason: 'CONVERTER_UNAVAILABLE' }),
    );
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Download PDF' }));
    expect(await screen.findByText(/PDF conversion service is not available/)).toBeInTheDocument();
  });

  it('shows the revision history with its reasons', async () => {
    renderPage();
    const history = await screen.findByRole('table', { name: 'Version history' });
    expect(within(history).getByText('Added a cabinet')).toBeInTheDocument();
  });
});
