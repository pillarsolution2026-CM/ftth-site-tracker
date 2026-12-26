import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_ID, renderScreen } from '@/test-utils/render';
import {
  CERT_FEATURE,
  CERT_FEATURE_2,
  CERT_FEATURE_3,
  CERT_ID,
  CERT_SITE,
  numberRow,
} from '@/test-utils/certificates';
import { ApiClientError } from '@/shared/api/bff-client';
import { CertificateNumbers } from './certificate-numbers';

const getNumbers = vi.fn();
const saveNumbers = vi.fn();
vi.mock('../api/certificate-numbers-api', () => ({
  getCertificateNumbers: (...a: unknown[]) => getNumbers(...a),
  saveCertificateNumbers: (...a: unknown[]) => saveNumbers(...a),
}));

const rows = () => [
  numberRow(),
  numberRow({ featureId: CERT_FEATURE_2, planCode: 'B-2', number: 2, code: '1-4/2', proposed: 2 }),
  numberRow({
    featureId: CERT_FEATURE_3,
    kind: 'ring',
    planCode: null,
    number: 1,
    code: 'R1',
    proposed: 1,
  }),
];

beforeEach(() => {
  getNumbers.mockReset().mockResolvedValue({ version: 1, rows: rows(), problems: [] });
  saveNumbers.mockReset().mockResolvedValue({ version: 1, rows: rows(), problems: [] });
});

function renderNumbers(draft = true) {
  return renderScreen(
    <CertificateNumbers
      projectId={PROJECT_ID}
      certificateId={CERT_ID}
      version={4}
      draft={draft}
      canWrite
      siteName={(id) => (id === CERT_SITE ? 'Site one' : id)}
    />,
  );
}

const box = (n: number) => screen.getByLabelText(new RegExp(`^Box B-${String(n)}: New number`));

describe('CertificateNumbers', () => {
  it('shows design number, type, new number and the code as written per cabinet', async () => {
    renderNumbers();
    const table = await screen.findByRole('table', { name: /Site one · Cabinet 1-4/ });
    expect(within(table).getByText('B-1')).toBeInTheDocument();
    expect(within(table).getByText('1-4/2')).toBeInTheDocument();
    expect(within(table).getByText('R1')).toBeInTheDocument();
    // An element of the As-Built only has no design number.
    expect(within(table).getByText('New element')).toBeInTheDocument();
    expect(box(1)).toHaveValue('1');
  });

  it('swaps two numbers when one is typed and says so', async () => {
    const user = userEvent.setup();
    renderNumbers();
    await screen.findByRole('table', { name: /Cabinet 1-4/ });
    await user.clear(box(1));
    await user.type(box(1), '2');
    expect(box(1)).toHaveValue('2');
    expect(box(2)).toHaveValue('1');
    expect(screen.getByText('The number was swapped with B-2.')).toBeInTheDocument();
  });

  it('swaps a two-digit number with its own element only, not with the digits on the way', async () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      numberRow({
        featureId: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
        planCode: `B-${String(i + 1)}`,
        number: i + 1,
        code: `1-4/${String(i + 1)}`,
        proposed: i + 1,
      }),
    );
    getNumbers.mockResolvedValue({ version: 1, rows: many, problems: [] });
    const user = userEvent.setup();
    renderNumbers();
    await screen.findByRole('table', { name: /Cabinet 1-4/ });
    await user.clear(box(5));
    await user.type(box(5), '12');
    expect(box(5)).toHaveValue('12');
    expect(box(12)).toHaveValue('5');
    expect(box(1)).toHaveValue('1');
    expect(screen.getByText('The number was swapped with B-12.')).toBeInTheDocument();
  });

  it('keeps boxes and rings as two sequences: a ring never swaps with a box', async () => {
    const user = userEvent.setup();
    renderNumbers();
    await screen.findByRole('table', { name: /Cabinet 1-4/ });
    const ring = screen.getByLabelText(/^Ring New element: New number/);
    await user.clear(ring);
    await user.type(ring, '2');
    expect(box(2)).toHaveValue('2');
    expect(screen.queryByText(/was swapped/)).not.toBeInTheDocument();
  });

  it('goes back to the proposed order', async () => {
    const user = userEvent.setup();
    renderNumbers();
    await screen.findByRole('table', { name: /Cabinet 1-4/ });
    await user.clear(box(1));
    await user.type(box(1), '2');
    await user.click(screen.getByRole('button', { name: 'Back to the proposed order' }));
    expect(box(1)).toHaveValue('1');
    expect(box(2)).toHaveValue('2');
  });

  it('refuses text that is not a number and does not save', async () => {
    const user = userEvent.setup();
    renderNumbers();
    await screen.findByRole('table', { name: /Cabinet 1-4/ });
    await user.clear(box(1));
    await user.type(box(1), '0');
    expect(screen.getByText('Enter a whole number from 1 to 9999.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save the numbering' })).toBeDisabled();
  });

  it('saves only the changed numbers with the expected version', async () => {
    const user = userEvent.setup();
    renderNumbers();
    await screen.findByRole('table', { name: /Cabinet 1-4/ });
    await user.clear(box(1));
    await user.type(box(1), '2');
    await user.click(screen.getByRole('button', { name: 'Save the numbering' }));
    await waitFor(() => expect(saveNumbers).toHaveBeenCalled());
    expect(saveNumbers).toHaveBeenCalledWith(PROJECT_ID, CERT_ID, {
      numbers: [
        { featureId: CERT_FEATURE, number: 2 },
        { featureId: CERT_FEATURE_2, number: 1 },
      ],
      expectedVersion: 4,
    });
    expect(await screen.findByText('The numbering is saved.')).toBeInTheDocument();
  });

  it('tells a changed version and offers a reload', async () => {
    const user = userEvent.setup();
    saveNumbers.mockRejectedValue(
      new ApiClientError('CONFLICT', 409, { reason: 'VERSION_CHANGED' }),
    );
    renderNumbers();
    await screen.findByRole('table', { name: /Cabinet 1-4/ });
    await user.clear(box(1));
    await user.type(box(1), '2');
    await user.click(screen.getByRole('button', { name: 'Save the numbering' }));
    expect(await screen.findByText(/Someone else changed this certificate/)).toBeInTheDocument();
    getNumbers.mockClear();
    await user.click(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(getNumbers).toHaveBeenCalled());
  });

  it('is read-only on an issued version', async () => {
    renderNumbers(false);
    const table = await screen.findByRole('table', { name: /Cabinet 1-4/ });
    expect(screen.getByText('The numbers are frozen in this version.')).toBeInTheDocument();
    expect(within(table).queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save the numbering' })).not.toBeInTheDocument();
  });

  it('says there is nothing to number', async () => {
    getNumbers.mockResolvedValue({ version: 1, rows: [], problems: [] });
    renderNumbers();
    expect(await screen.findByText('No boxes or rings in this certificate.')).toBeInTheDocument();
  });
});
