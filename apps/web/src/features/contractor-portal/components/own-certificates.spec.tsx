import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@/shared/api/bff-client';
import { renderScreen } from '@/test-utils/render';
import { CC_ID, ownCertificate } from '@/test-utils/contractor-certificates';
import { OwnCertificates } from './own-certificates';

const api = vi.hoisted(() => ({
  listOwnCertificates: vi.fn(),
  getOwnCertificate: vi.fn(),
  downloadOwnCertificate: vi.fn(),
}));
vi.mock('../api/own-certificates-api', () => api);

beforeEach(() => {
  vi.resetAllMocks();
  const { header, lines, detail, sections, ...summary } = ownCertificate();
  void header;
  void lines;
  void detail;
  void sections;
  api.listOwnCertificates.mockResolvedValue({ items: [summary] });
  api.getOwnCertificate.mockResolvedValue(ownCertificate());
  api.downloadOwnCertificate.mockResolvedValue(undefined);
});

describe('OwnCertificates («مستخلصاتي»)', () => {
  it('lists number, date, contract, work order and the total', async () => {
    renderScreen(<OwnCertificates />);
    const table = await screen.findByRole('table', { name: 'My certificates' });
    const row = within(table).getByRole('row', { name: /C-100/ });
    expect(within(row).getAllByText('3').length).toBeGreaterThan(0);
    expect(within(row).getByText('2026-11-20')).toBeInTheDocument();
    expect(within(row).getByText('C-100')).toBeInTheDocument();
    expect(within(row).getByText('WO-7')).toBeInTheDocument();
    expect(within(row).getByText('117.283 EGP')).toBeInTheDocument();
  });

  it('says so when nothing is issued', async () => {
    api.listOwnCertificates.mockResolvedValue({ items: [] });
    renderScreen(<OwnCertificates />);
    expect(
      await screen.findByText('No certificate has been issued to you yet.'),
    ).toBeInTheDocument();
  });

  it('opens a read-only view with the supervisors, lines, detail and total', async () => {
    const user = userEvent.setup();
    renderScreen(<OwnCertificates />);
    await user.click(await screen.findByRole('button', { name: /Open/ }));
    expect(api.getOwnCertificate).toHaveBeenCalledWith(CC_ID);
    const header = await screen.findByRole('region', { name: 'Certificate details' });
    expect(within(header).getByText('Sara Supervisor')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Civil' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Detail per cabinet' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Total without any deductions' })).getByText(
        '117.283',
      ),
    ).toBeInTheDocument();
    // Read only: no write action of the staff screens.
    expect(screen.queryByRole('button', { name: 'Issue' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Revise' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Back to my certificates' }));
    expect(await screen.findByRole('table', { name: 'My certificates' })).toBeInTheDocument();
  });

  it('downloads the Excel and the PDF of the latest version', async () => {
    const user = userEvent.setup();
    renderScreen(<OwnCertificates />);
    await user.click(await screen.findByRole('button', { name: /Open/ }));
    await user.click(await screen.findByRole('button', { name: 'Download Excel' }));
    await waitFor(() =>
      expect(api.downloadOwnCertificate).toHaveBeenCalledWith(
        CC_ID,
        'xlsx',
        'contractor-certificate-3-v2.xlsx',
      ),
    );
    await user.click(screen.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() =>
      expect(api.downloadOwnCertificate).toHaveBeenCalledWith(
        CC_ID,
        'pdf',
        'contractor-certificate-3-v2.pdf',
      ),
    );
  });

  it('says the PDF service is down on a 503', async () => {
    const user = userEvent.setup();
    api.downloadOwnCertificate.mockRejectedValue(new ApiClientError('INTERNAL', 503));
    renderScreen(<OwnCertificates />);
    await user.click(await screen.findByRole('button', { name: /Open/ }));
    await user.click(await screen.findByRole('button', { name: 'Download PDF' }));
    expect(await screen.findByText(/PDF conversion service is not available/)).toBeInTheDocument();
  });
});
