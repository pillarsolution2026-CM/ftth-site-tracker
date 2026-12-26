import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_ID, renderScreen } from '@/test-utils/render';
import { CERT_EXPORT, CERT_ID, drawingExport } from '@/test-utils/certificates';
import { ApiClientError } from '@/shared/api/bff-client';
import { DRAWINGS_POLL_MS } from '../hooks/use-certificate-drawings';
import { CertificateDrawings } from './certificate-drawings';

const listDrawings = vi.fn();
const retryDrawing = vi.fn();
vi.mock('../api/certificate-drawings-api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listCertificateDrawings: (...a: unknown[]) => listDrawings(...a),
  retryCertificateDrawing: (...a: unknown[]) => retryDrawing(...a),
}));

beforeEach(() => {
  listDrawings.mockReset().mockResolvedValue({ version: 2, items: [drawingExport()] });
  retryDrawing.mockReset().mockResolvedValue(drawingExport({ status: 'queued' }));
});
afterEach(() => vi.useRealTimers());

function renderDrawings(draft = false, canWrite = true) {
  return renderScreen(
    <CertificateDrawings
      projectId={PROJECT_ID}
      certificateId={CERT_ID}
      version={2}
      draft={draft}
      canWrite={canWrite}
    />,
  );
}

describe('CertificateDrawings', () => {
  it('says on a draft that the drawings are made at the issue, and asks for nothing', () => {
    renderDrawings(true);
    expect(
      screen.getByText('The drawings are made when the certificate is issued.'),
    ).toBeInTheDocument();
    expect(listDrawings).not.toHaveBeenCalled();
  });

  it('lists each drawing with status in words, size and a download link', async () => {
    renderDrawings();
    expect(await screen.findByText(/Site one · Secondary drawing/)).toBeInTheDocument();
    expect(screen.getByText('Design revision 2')).toBeInTheDocument();
    expect(screen.getByText(/Done/)).toBeInTheDocument();
    expect(screen.getByText('20 KB')).toBeInTheDocument();
    expect(listDrawings).toHaveBeenCalledWith(PROJECT_ID, CERT_ID, 2);
    const link = screen.getByRole('link', { name: 'Download DXF' });
    expect(link).toHaveAttribute(
      'href',
      `/api/projects/${PROJECT_ID}/certificates/${CERT_ID}/drawings/${CERT_EXPORT}/file`,
    );
  });

  it('says a version issued before the drawings existed has none', async () => {
    listDrawings.mockResolvedValue({ version: 2, items: [] });
    renderDrawings();
    expect(
      await screen.findByText(
        'This version has no drawings: it was issued before the drawings were added.',
      ),
    ).toBeInTheDocument();
  });

  it('offers a retry on a failed drawing only to a writer, and sends it', async () => {
    const user = userEvent.setup();
    listDrawings.mockResolvedValue({
      version: 2,
      items: [drawingExport({ status: 'failed', sizeBytes: null, error: 'MAX_ATTEMPTS_EXCEEDED' })],
    });
    const { unmount } = renderDrawings(false, false);
    await screen.findByText(/Failed/);
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    unmount();
    renderDrawings();
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() =>
      expect(retryDrawing).toHaveBeenCalledWith(PROJECT_ID, CERT_ID, CERT_EXPORT),
    );
  });

  it('offers a retry on a file queued for over ten minutes, not on a fresh one', async () => {
    listDrawings.mockResolvedValue({
      version: 2,
      items: [
        drawingExport({
          status: 'queued',
          sizeBytes: null,
          requestedAt: '2020-01-01T00:00:00.000Z',
        }),
      ],
    });
    const { unmount } = renderDrawings();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    unmount();
    listDrawings.mockResolvedValue({
      version: 2,
      items: [
        drawingExport({ status: 'queued', sizeBytes: null, requestedAt: new Date().toISOString() }),
      ],
    });
    renderDrawings();
    await screen.findByText(/Queued/);
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('shows why a retry was refused', async () => {
    const user = userEvent.setup();
    listDrawings.mockResolvedValue({ version: 2, items: [drawingExport({ status: 'failed' })] });
    retryDrawing.mockRejectedValue(new ApiClientError('CONFLICT', 409, { reason: 'NOT_FAILED' }));
    renderDrawings();
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByText('Only a drawing that failed is written again.'),
    ).toBeInTheDocument();
  });

  it('refreshes while one is being written and stops once none is', async () => {
    listDrawings
      .mockResolvedValueOnce({
        version: 2,
        items: [drawingExport({ status: 'processing', sizeBytes: null })],
      })
      .mockResolvedValue({ version: 2, items: [drawingExport()] });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderDrawings();
    expect(await screen.findByText(/Processing/)).toBeInTheDocument();
    expect(
      screen.getByText('This list refreshes by itself while a drawing is being written.'),
    ).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(DRAWINGS_POLL_MS + 100));
    expect(await screen.findByText(/Done/)).toBeInTheDocument();
    expect(listDrawings).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(DRAWINGS_POLL_MS * 3));
    expect(listDrawings).toHaveBeenCalledTimes(2);
  });
});
