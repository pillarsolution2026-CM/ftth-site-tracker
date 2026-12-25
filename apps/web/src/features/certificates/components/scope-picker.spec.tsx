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
  certificateOptions,
} from '@/test-utils/certificates';
import { ApiClientError } from '@/shared/api/bff-client';
import { ScopePickerPage } from './scope-picker';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const getCertificateOptions = vi.fn();
const getCertificate = vi.fn();
const createCertificate = vi.fn();
const updateCertificateScope = vi.fn();
const reviseCertificate = vi.fn();
vi.mock('../api/certificates-api', () => ({
  getCertificateOptions: (...a: unknown[]) => getCertificateOptions(...a),
  getCertificate: (...a: unknown[]) => getCertificate(...a),
  createCertificate: (...a: unknown[]) => createCertificate(...a),
  updateCertificateScope: (...a: unknown[]) => updateCertificateScope(...a),
  reviseCertificate: (...a: unknown[]) => reviseCertificate(...a),
}));

beforeEach(() => {
  push.mockReset();
  getCertificateOptions.mockReset().mockResolvedValue(certificateOptions());
  getCertificate.mockReset().mockResolvedValue(certificate());
  createCertificate.mockReset().mockResolvedValue(certificate());
  updateCertificateScope.mockReset().mockResolvedValue(certificate());
  reviseCertificate.mockReset().mockResolvedValue(certificate());
});

const BASE = '/en/projects/p/work-orders/w/certificates';

function renderPicker(certificateId: string | null = null, access?: { access: typeof QC_ACCESS }) {
  return renderScreen(
    <ScopePickerPage projectId={PROJECT_ID} certificateId={certificateId} basePath={BASE} />,
    access,
  );
}

describe('ScopePicker', () => {
  it('builds the scope from sites, cabinet parts, element parts and a cut', async () => {
    const user = userEvent.setup();
    renderPicker();
    await user.click(await screen.findByLabelText('Site one'));

    const cabinet = screen.getByLabelText('1-4');
    // Only civil is open on this cabinet: installations and both are disabled.
    expect(within(cabinet).getByRole('option', { name: 'Civil' })).toBeEnabled();
    expect(within(cabinet).getByRole('option', { name: 'Installations' })).toBeDisabled();
    expect(within(cabinet).getByRole('option', { name: 'Both' })).toBeDisabled();
    await user.selectOptions(cabinet, 'civil');
    await user.selectOptions(screen.getByLabelText('1-5'), 'both');
    await user.selectOptions(screen.getByLabelText('Route \u2066R-9\u2069'), 'installation');
    await user.type(screen.getByLabelText('Quantity to add back'), '3.5');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(createCertificate).toHaveBeenCalled());
    expect(createCertificate).toHaveBeenCalledWith(PROJECT_ID, {
      scope: {
        siteIds: [CERT_SITE],
        cabinets: [
          { siteId: CERT_SITE, cabinetName: '1-4', part: 'civil' },
          { siteId: CERT_SITE, cabinetName: '1-5', part: 'both' },
        ],
        mainElements: [{ featureId: CERT_FEATURE, part: 'installation' }],
        addClientCuts: [{ workOrderItemId: CERT_ITEM, quantity: '3.5' }],
      },
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith(`${BASE}/${CERT_ID}`));
  });

  it('says planning comes with the drawn work', async () => {
    renderPicker();
    expect(
      await screen.findByText('Planning is added automatically with the work you pick.'),
    ).toBeInTheDocument();
  });

  it('refuses a cut above the open quantity and does not send', async () => {
    const user = userEvent.setup();
    renderPicker();
    await user.click(await screen.findByLabelText('Site one'));
    await user.type(screen.getByLabelText('Quantity to add back'), '3.5001');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('The quantity is above the open cut.')).toBeInTheDocument();
    expect(createCertificate).not.toHaveBeenCalled();
  });

  it('asks for something to be picked', async () => {
    const user = userEvent.setup();
    renderPicker();
    await user.click(await screen.findByLabelText('Site one'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Pick a cabinet, an element or a cut before saving.'),
    ).toBeInTheDocument();
  });

  it('edits a draft with its version and shows the conflict message', async () => {
    const user = userEvent.setup();
    updateCertificateScope.mockRejectedValue(
      new ApiClientError('CONFLICT', 409, { reason: 'OVERLAPS_DRAFT' }),
    );
    renderPicker(CERT_ID);
    // The draft's own picks are loaded into the picker.
    await waitFor(() => expect(screen.getByLabelText('Site one')).toBeChecked());
    expect(screen.getByLabelText('1-4')).toHaveValue('civil');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(updateCertificateScope).toHaveBeenCalledWith(
        PROJECT_ID,
        CERT_ID,
        expect.objectContaining({ expectedVersion: 1 }),
      ),
    );
    expect(await screen.findByText(/held by another draft/)).toBeInTheDocument();
  });

  it('needs a reason to revise an issued certificate', async () => {
    const user = userEvent.setup();
    getCertificate.mockResolvedValue(certificate({ status: 'issued', number: 3, version: 2 }));
    renderPicker(CERT_ID);
    await waitFor(() => expect(screen.getByLabelText('Site one')).toBeChecked());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('This field is required')).toBeInTheDocument();
    expect(reviseCertificate).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText(/Reason for the revision/), 'Wrong cabinet');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(reviseCertificate).toHaveBeenCalledWith(
        PROJECT_ID,
        CERT_ID,
        expect.objectContaining({
          reason: 'Wrong cabinet',
          confirmNoPlanning: false,
          expectedVersion: 2,
        }),
      ),
    );
  });

  it('leaves at once when nothing was changed, and asks first when something was (owner trial 2026-12-21)', async () => {
    const user = userEvent.setup();
    renderPicker(CERT_ID);
    // The draft's own picks loaded: nothing changed yet, the link just goes back.
    await waitFor(() => expect(screen.getByLabelText('Site one')).toBeChecked());
    const cancel = screen.getByRole('link', { name: 'Cancel' });
    expect(cancel).toHaveAttribute('href', `${BASE}/${CERT_ID}`);
    await user.selectOptions(screen.getByLabelText('1-5'), 'both');
    await user.click(cancel);
    const question = screen.getByRole('alertdialog', { name: 'What you entered is not saved' });
    await user.click(within(question).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('1-5')).toHaveValue('both');
    expect(push).not.toHaveBeenCalled();
    await user.click(cancel);
    await user.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(push).toHaveBeenCalledWith(`${BASE}/${CERT_ID}`);
  });

  it('refuses a user without certificates:write', async () => {
    renderPicker(null, { access: QC_ACCESS });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(getCertificateOptions).not.toHaveBeenCalled();
  });
});
