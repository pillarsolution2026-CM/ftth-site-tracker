import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_ID, QC_ACCESS, renderScreen } from '@/test-utils/render';
import {
  CC_CONTRACTOR,
  CC_CONTRACTOR_2,
  CC_FEATURE,
  CC_ID,
  CC_SITE,
  contractorCertificate,
  contractorOptions,
} from '@/test-utils/contractor-certificates';
import { ApiClientError } from '@/shared/api/bff-client';
import { ContractorScopePickerPage } from './contractor-scope-picker';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const getContractorCertificateOptions = vi.fn();
const getContractorCertificate = vi.fn();
const createContractorCertificate = vi.fn();
const updateContractorCertificateScope = vi.fn();
const reviseContractorCertificate = vi.fn();
vi.mock('../api/contractor-certificates-api', () => ({
  getContractorCertificateOptions: (...a: unknown[]) => getContractorCertificateOptions(...a),
  getContractorCertificate: (...a: unknown[]) => getContractorCertificate(...a),
  createContractorCertificate: (...a: unknown[]) => createContractorCertificate(...a),
  updateContractorCertificateScope: (...a: unknown[]) => updateContractorCertificateScope(...a),
  reviseContractorCertificate: (...a: unknown[]) => reviseContractorCertificate(...a),
}));

const BASE = '/en/projects/p/work-orders/w/contractor-certificates';

beforeEach(() => {
  push.mockReset();
  getContractorCertificateOptions.mockReset().mockResolvedValue(contractorOptions());
  getContractorCertificate.mockReset().mockResolvedValue(contractorCertificate());
  createContractorCertificate.mockReset().mockResolvedValue(contractorCertificate());
  updateContractorCertificateScope.mockReset().mockResolvedValue(contractorCertificate());
  reviseContractorCertificate.mockReset().mockResolvedValue(contractorCertificate());
});

function renderPicker(
  certificateId: string | null = null,
  access?: Parameters<typeof renderScreen>[1],
) {
  return renderScreen(
    <ContractorScopePickerPage
      projectId={PROJECT_ID}
      certificateId={certificateId}
      basePath={BASE}
    />,
    access,
  );
}

describe('ContractorScopePicker (new)', () => {
  it('says planning comes automatically and asks for the contractor first', async () => {
    renderPicker();
    expect(await screen.findByText(/Planning comes automatically/)).toBeInTheDocument();
    expect(screen.getByText(/Pick the contractor first/)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Sites' })).toBeNull();
    expect(getContractorCertificateOptions).toHaveBeenCalledWith(PROJECT_ID, null);
  });

  it('creates from the contractor, a site, a cabinet and a Main element', async () => {
    const user = userEvent.setup();
    renderPicker();
    await user.selectOptions(await screen.findByLabelText('Contractor'), CC_CONTRACTOR);
    await waitFor(() =>
      expect(getContractorCertificateOptions).toHaveBeenCalledWith(PROJECT_ID, CC_CONTRACTOR),
    );
    await user.click(await screen.findByRole('checkbox', { name: 'Site one' }));
    await user.click(screen.getByRole('checkbox', { name: /^1-4/ }));
    await user.click(screen.getByRole('checkbox', { name: /^Route \u2066R-12\u2069/ }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(createContractorCertificate).toHaveBeenCalledWith(PROJECT_ID, {
        contractorId: CC_CONTRACTOR,
        scope: {
          siteIds: [CC_SITE],
          cabinets: [{ siteId: CC_SITE, cabinetName: '1-4' }],
          mainElementFeatureIds: [CC_FEATURE],
        },
      }),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith(`${BASE}/${CC_ID}`));
  });

  it('marks the cabinets that have open work and those that have none', async () => {
    const user = userEvent.setup();
    renderPicker();
    await user.selectOptions(await screen.findByLabelText('Contractor'), CC_CONTRACTOR);
    await user.click(await screen.findByRole('checkbox', { name: 'Site one' }));
    expect(
      screen.getByRole('checkbox', { name: '1-4 — Open work: Civil، Planning' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '1-5 — No open work' })).toBeInTheDocument();
  });

  it('refetches for another contractor and resets the picks', async () => {
    const user = userEvent.setup();
    renderPicker();
    const select = await screen.findByLabelText('Contractor');
    await user.selectOptions(select, CC_CONTRACTOR);
    await user.click(await screen.findByRole('checkbox', { name: 'Site one' }));
    await user.click(screen.getByRole('checkbox', { name: /^1-4/ }));
    await user.selectOptions(select, CC_CONTRACTOR_2);
    await waitFor(() =>
      expect(getContractorCertificateOptions).toHaveBeenCalledWith(PROJECT_ID, CC_CONTRACTOR_2),
    );
    const site = await screen.findByRole('checkbox', { name: 'Site one' });
    expect(site).not.toBeChecked();
    await user.click(site);
    expect(screen.getByRole('checkbox', { name: /^1-4/ })).not.toBeChecked();
  });

  it('asks for the contractor, a site, then something to pick, before saving', async () => {
    const user = userEvent.setup();
    renderPicker();
    await user.click(await screen.findByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Pick the contractor.')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Contractor'), CC_CONTRACTOR);
    await user.click(await screen.findByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Pick at least one site.')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Site one' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Pick a cabinet or a Main element before saving.'),
    ).toBeInTheDocument();
    expect(createContractorCertificate).not.toHaveBeenCalled();
  });

  it('shows the translated reason of a conflict', async () => {
    const user = userEvent.setup();
    createContractorCertificate.mockRejectedValue(
      new ApiClientError('CONFLICT', 409, { reason: 'OVERLAPS_DRAFT' }),
    );
    renderPicker();
    await user.selectOptions(await screen.findByLabelText('Contractor'), CC_CONTRACTOR);
    await user.click(await screen.findByRole('checkbox', { name: 'Site one' }));
    await user.click(screen.getByRole('checkbox', { name: /^1-4/ }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText(/held by another draft of the same contractor/),
    ).toBeInTheDocument();
  });

  it('refuses a user without certificates:write', async () => {
    renderPicker(null, { access: QC_ACCESS });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});

describe('ContractorScopePicker (edit and revise)', () => {
  it('fixes the contractor and starts from the draft scope', async () => {
    const user = userEvent.setup();
    renderPicker(CC_ID);
    expect(await screen.findByRole('checkbox', { name: /^1-4/ })).toBeChecked();
    expect(screen.queryByLabelText('Contractor')).toBeNull();
    expect(screen.getByText('Nile Cables')).toBeInTheDocument();
    expect(getContractorCertificateOptions).toHaveBeenCalledWith(PROJECT_ID, CC_CONTRACTOR);
    await user.click(screen.getByRole('checkbox', { name: /^Route \u2066R-12\u2069/ }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(updateContractorCertificateScope).toHaveBeenCalledWith(PROJECT_ID, CC_ID, {
        scope: {
          siteIds: [CC_SITE],
          cabinets: [{ siteId: CC_SITE, cabinetName: '1-4' }],
          mainElementFeatureIds: [CC_FEATURE],
        },
        expectedVersion: 1,
      }),
    );
  });

  it('needs a reason to revise an issued certificate', async () => {
    const user = userEvent.setup();
    getContractorCertificate.mockResolvedValue(
      contractorCertificate({ status: 'issued', number: 3, version: 2 }),
    );
    renderPicker(CC_ID);
    await screen.findByRole('checkbox', { name: /^1-4/ });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('This field is required')).toBeInTheDocument();
    expect(reviseContractorCertificate).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText(/Reason for the revision/), 'Added a cabinet');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(reviseContractorCertificate).toHaveBeenCalledWith(PROJECT_ID, CC_ID, {
        scope: {
          siteIds: [CC_SITE],
          cabinets: [{ siteId: CC_SITE, cabinetName: '1-4' }],
          mainElementFeatureIds: [],
        },
        reason: 'Added a cabinet',
        expectedVersion: 2,
      }),
    );
  });
});
