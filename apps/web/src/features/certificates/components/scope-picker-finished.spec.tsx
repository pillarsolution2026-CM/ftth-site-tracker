import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_ID, renderScreen } from '@/test-utils/render';
import {
  CERT_FEATURE,
  CERT_FEATURE_2,
  CERT_ID,
  CERT_SITE,
  certificate,
  certificateOptions,
  numberRow,
} from '@/test-utils/certificates';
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
const getNumbers = vi.fn();
vi.mock('../api/certificates-api', () => ({
  getCertificateOptions: (...a: unknown[]) => getCertificateOptions(...a),
  getCertificate: (...a: unknown[]) => getCertificate(...a),
  createCertificate: (...a: unknown[]) => createCertificate(...a),
  updateCertificateScope: (...a: unknown[]) => updateCertificateScope(...a),
  reviseCertificate: (...a: unknown[]) => reviseCertificate(...a),
}));
vi.mock('../api/certificate-numbers-api', () => ({
  getCertificateNumbers: (...a: unknown[]) => getNumbers(...a),
}));

const left = (n: number) => ({
  ready: false,
  holdingCount: n,
  holding: [
    {
      featureId: CERT_FEATURE,
      featureType: 'route',
      featureCode: null,
      step: 'LAYING' as const,
      left: '12.5',
    },
    { featureId: CERT_FEATURE_2, featureType: 'box', featureCode: '1-4/2', step: null, left: null },
  ],
});
const finished = { ready: true, holding: [], holdingCount: 0 };

function optionsWith(over: Record<string, unknown>) {
  const base = certificateOptions();
  const [first, ...rest] = base.cabinets;
  return {
    ...base,
    cabinets: [{ ...first, civilOpen: true, installationOpen: true, ...over }, ...rest],
  };
}

beforeEach(() => {
  push.mockReset();
  getCertificateOptions.mockReset().mockResolvedValue(certificateOptions());
  getCertificate.mockReset().mockResolvedValue(certificate());
  reviseCertificate.mockReset().mockResolvedValue(certificate());
  updateCertificateScope.mockReset().mockResolvedValue(certificate());
  getNumbers.mockReset().mockResolvedValue({ version: 1, rows: [], problems: [] });
});

const BASE = '/en/projects/p/work-orders/w/certificates';
const renderPicker = (id: string | null = null) =>
  renderScreen(<ScopePickerPage projectId={PROJECT_ID} certificateId={id} basePath={BASE} />);

describe('ScopePicker: what is not finished cannot be picked (ADR-097)', () => {
  it('locks an unfinished stage, says why, and lists what is left', async () => {
    getCertificateOptions.mockResolvedValue(
      optionsWith({ civil: finished, installation: left(3) }),
    );
    const user = userEvent.setup();
    renderPicker();
    await user.click(await screen.findByLabelText('Site one'));
    const cabinet = screen.getByLabelText('1-4');
    expect(within(cabinet).getByRole('option', { name: 'Civil' })).toBeEnabled();
    expect(within(cabinet).getByRole('option', { name: 'Installations' })).toBeDisabled();
    // «Both» only when both are finished.
    expect(within(cabinet).getByRole('option', { name: 'Both' })).toBeDisabled();
    // The reason is tied to the field for a screen reader.
    const reason = screen.getByText('Installations: not finished yet');
    expect(cabinet.getAttribute('aria-describedby')).toContain(reason.id);
    const list = screen.getByRole('list', { name: '1-4: Installations' });
    expect(within(list).getByText(/Laying/)).toBeInTheDocument();
    expect(within(list).getByText(/12\.5 m left/)).toBeInTheDocument();
    expect(within(list).getByText(/waiting for review/)).toBeInTheDocument();
    // Three are left; two are shown.
    expect(within(list).getByText('and 1 more')).toBeInTheDocument();
  });

  it('says in words when a cabinet is in no published drawing any more (nothing left to list)', async () => {
    getCertificateOptions.mockResolvedValue(
      optionsWith({
        civil: finished,
        installation: { ready: false, holding: [], holdingCount: 0 },
      }),
    );
    const user = userEvent.setup();
    renderPicker();
    await user.click(await screen.findByLabelText('Site one'));
    expect(screen.getByText(/no longer in any published drawing/)).toBeInTheDocument();
    expect(
      within(screen.getByLabelText('1-4')).getByRole('option', { name: 'Installations' }),
    ).toBeDisabled();
  });

  it('offers « both » when both stages are finished', async () => {
    getCertificateOptions.mockResolvedValue(
      optionsWith({ civil: finished, installation: finished }),
    );
    const user = userEvent.setup();
    renderPicker();
    await user.click(await screen.findByLabelText('Site one'));
    expect(
      within(screen.getByLabelText('1-4')).getByRole('option', { name: 'Both' }),
    ).toBeEnabled();
  });

  it('keeps a pick of the draft that is no longer finished, marks it, and takes it out on request', async () => {
    getCertificateOptions.mockResolvedValue(optionsWith({ civil: left(2) }));
    const user = userEvent.setup();
    renderPicker(CERT_ID);
    await waitFor(() => expect(screen.getByLabelText('Site one')).toBeChecked());
    expect(screen.getByLabelText('1-4')).toHaveValue('civil');
    expect(
      screen.getByText('No longer finished. Take it out of the certificate.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Take out' }));
    expect(screen.getByLabelText('1-4')).toHaveValue('');
    expect(screen.queryByText(/No longer finished/)).not.toBeInTheDocument();
  });
});

describe('ScopePicker revision: the numbers (ADR-097)', () => {
  const issued = certificate({ status: 'issued', number: 3, version: 2 });
  const rows = [
    numberRow(),
    numberRow({
      featureId: CERT_FEATURE_2,
      planCode: 'B-2',
      number: 2,
      code: '1-4/2',
      proposed: 2,
    }),
  ];

  it('shows the numbers of the issued version and sends only the changed ones', async () => {
    getCertificate.mockResolvedValue(issued);
    getNumbers.mockResolvedValue({ version: 2, rows, problems: [] });
    const user = userEvent.setup();
    renderPicker(CERT_ID);
    await screen.findByRole('table', { name: new RegExp(`Cabinet 1-4`) });
    const first = screen.getByLabelText(/^Box B-1: New number/);
    await user.clear(first);
    await user.type(first, '2');
    expect(screen.getByText('The number was swapped with B-2.')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Reason for the revision/), 'Renumbered');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(reviseCertificate).toHaveBeenCalledWith(
        PROJECT_ID,
        CERT_ID,
        expect.objectContaining({
          numbers: [
            { featureId: CERT_FEATURE, number: 2 },
            { featureId: CERT_FEATURE_2, number: 1 },
          ],
        }),
      ),
    );
    expect(CERT_SITE).toBeTruthy();
  });

  it('sends no numbers when none was changed', async () => {
    getCertificate.mockResolvedValue(issued);
    getNumbers.mockResolvedValue({ version: 2, rows, problems: [] });
    const user = userEvent.setup();
    renderPicker(CERT_ID);
    await screen.findByRole('table', { name: new RegExp(`Cabinet 1-4`) });
    await user.type(screen.getByLabelText(/Reason for the revision/), 'Other');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(reviseCertificate).toHaveBeenCalledWith(
        PROJECT_ID,
        CERT_ID,
        expect.objectContaining({ numbers: [] }),
      ),
    );
  });
});
