import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { translate } from '@ftth/i18n';
import type { AsBuiltExport, Certificate } from '@ftth/shared';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ApiError } from '../../auth/api/api-client';
import type { FinanceApi } from '../api/finance-api';
import { C1, P1, certificate, fakeFinanceApi, has } from '../model/test-fixtures';
import { CertificateDrawings } from './CertificateDrawings';

const E1 = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1';
const E2 = 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2';

const exportOf = (
  id: string,
  status: AsBuiltExport['status'],
  kind: 'general' | 'secondary' = 'general',
): AsBuiltExport => ({
  id,
  revisionId: '11111111-1111-4111-8111-111111111111',
  drawing: {
    drawingId: '22222222-2222-4222-8222-222222222222',
    siteName: 'Site A',
    kind,
    ordinal: 1,
    revNo: 2,
  },
  status,
  requestedBy: '33333333-3333-4333-8333-333333333333',
  requestedAt: new Date().toISOString(),
  finishedAt: null,
  stats: null,
  sizeBytes: status === 'done' ? 20480 : null,
  error: status === 'failed' ? 'MAX_ATTEMPTS_EXCEEDED' : null,
});

const issued = (): Certificate => certificate({ status: 'issued', number: 4, version: 2 });

function setup(api: FinanceApi, cert: Certificate, share = jest.fn(async () => undefined)) {
  return render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <CertificateDrawings
        projectId={P1}
        certificate={cert}
        api={api}
        share={share}
        pollMs={1000}
      />
    </I18nProvider>,
  );
}

describe('CertificateDrawings (ADR-097)', () => {
  it('says on a draft that the drawings are made at the issue, and reads nothing', async () => {
    const api = fakeFinanceApi();
    await setup(api, certificate());
    expect(screen.getByTestId('drawings-draft')).toHaveTextContent(
      translate('ar', 'certificates.drawings.draft'),
    );
    expect(api.drawings).not.toHaveBeenCalled();
  });

  it('says there are none for a version issued before the feature', async () => {
    const api = fakeFinanceApi({ drawings: jest.fn(async () => ({ version: 2, items: [] })) });
    await setup(api, issued());
    expect(await screen.findByTestId('drawings-none')).toHaveTextContent(
      translate('ar', 'certificates.drawings.none'),
    );
    expect(api.drawings).toHaveBeenCalledWith(P1, C1, 2);
  });

  it('lists each drawing with its status in words, its size and a download that is shared', async () => {
    const api = fakeFinanceApi({
      drawings: jest.fn(async () => ({
        version: 2,
        items: [exportOf(E1, 'done'), exportOf(E2, 'failed', 'secondary')],
      })),
      drawingFile: jest.fn(async () => ({ bytes: new Uint8Array([1]), contentType: 'x' })),
    });
    const share = jest.fn(async () => undefined);
    await setup(api, issued(), share);
    const done = await screen.findByTestId(`drawing-${E1}`);
    expect(done).toHaveTextContent(has('Site A'));
    expect(done).toHaveTextContent(has(translate('ar', 'asbuiltReview.exports.status.done')));
    expect(done).toHaveTextContent(has('20 KB'));
    expect(screen.getByTestId(`drawing-${E2}`)).toHaveTextContent(
      has(translate('ar', 'asbuiltReview.exports.status.failed')),
    );
    await fireEvent.press(screen.getByTestId(`drawing-download-${E1}`));
    await waitFor(() => expect(share).toHaveBeenCalled());
    expect(api.drawingFile).toHaveBeenCalledWith(P1, C1, E1);
    expect(share).toHaveBeenCalledWith(
      'certificate-4-v2-general-f1f1f1f1.dxf',
      expect.any(Uint8Array),
      'application/dxf',
    );
    // Nothing to download or retry on the wrong status.
    expect(screen.queryByTestId(`drawing-download-${E2}`)).toBeNull();
    expect(screen.queryByTestId(`drawing-retry-${E1}`)).toBeNull();
  });

  it('writes a failed file again and reads the list', async () => {
    const drawings = jest
      .fn()
      .mockResolvedValueOnce({ version: 2, items: [exportOf(E1, 'failed')] })
      .mockResolvedValue({ version: 2, items: [exportOf(E1, 'queued')] });
    const api = fakeFinanceApi({
      drawings,
      retryDrawing: jest.fn(async () => exportOf(E1, 'queued')),
    });
    await setup(api, issued());
    await fireEvent.press(await screen.findByTestId(`drawing-retry-${E1}`));
    await waitFor(() => expect(api.retryDrawing).toHaveBeenCalledWith(P1, C1, E1));
    expect(await screen.findByTestId(`drawing-status-${E1}`)).toHaveTextContent(
      has(translate('ar', 'asbuiltReview.exports.status.queued')),
    );
    expect(screen.queryByTestId(`drawing-retry-${E1}`)).toBeNull();
  });

  it('reads the list again when a retry says the file is not one to write again', async () => {
    const drawings = jest
      .fn()
      .mockResolvedValueOnce({ version: 2, items: [exportOf(E1, 'failed')] })
      .mockResolvedValue({ version: 2, items: [exportOf(E1, 'done')] });
    const api = fakeFinanceApi({
      drawings,
      retryDrawing: jest.fn(async () =>
        Promise.reject(new ApiError('CONFLICT', 409, undefined, { reason: 'NOT_FAILED' })),
      ),
    });
    await setup(api, issued());
    await fireEvent.press(await screen.findByTestId(`drawing-retry-${E1}`));
    expect(await screen.findByTestId(`drawing-download-${E1}`)).toBeTruthy();
    expect(screen.queryByTestId('drawings-error')).toBeNull();
  });

  it('offers a retry on a file queued for over ten minutes, not on a new one', async () => {
    const old = { ...exportOf(E1, 'queued'), requestedAt: '2020-01-01T00:00:00+02:00' };
    const fresh = { ...exportOf(E2, 'queued'), requestedAt: new Date().toISOString() };
    const api = fakeFinanceApi({
      drawings: jest.fn(async () => ({ version: 2, items: [old, fresh] })),
    });
    await setup(api, issued());
    expect(await screen.findByTestId(`drawing-retry-${E1}`)).toBeTruthy();
    expect(screen.queryByTestId(`drawing-retry-${E2}`)).toBeNull();
  });

  it('says a call was refused for too many in a minute', async () => {
    const api = fakeFinanceApi({
      drawings: jest.fn(async () => Promise.reject(new ApiError('RATE_LIMITED', 429))),
    });
    await setup(api, issued());
    expect(await screen.findByTestId('drawings-error')).toHaveTextContent(
      translate('ar', 'errors.RATE_LIMITED'),
    );
  });
});

describe('CertificateDrawings refresh (ADR-097)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const settle = async () => {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
  };

  it('reads again while a file is being written, and stops when it is done', async () => {
    const drawings = jest
      .fn()
      .mockResolvedValueOnce({ version: 2, items: [exportOf(E1, 'queued')] })
      .mockResolvedValueOnce({ version: 2, items: [exportOf(E1, 'processing')] })
      .mockResolvedValue({ version: 2, items: [exportOf(E1, 'done')] });
    const api = fakeFinanceApi({ drawings });
    await setup(api, issued());
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(drawings).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('drawings-auto')).toBeTruthy();
    await settle();
    expect(drawings).toHaveBeenCalledTimes(2);
    await settle();
    expect(drawings).toHaveBeenCalledTimes(3);
    expect(screen.queryByTestId('drawings-auto')).toBeNull();
    // Done: no more reads, however long it waits.
    await settle();
    await settle();
    expect(drawings).toHaveBeenCalledTimes(3);
  });

  it('stops reading when the screen is left', async () => {
    const drawings = jest.fn(async () => ({ version: 2, items: [exportOf(E1, 'queued')] }));
    const api = fakeFinanceApi({ drawings });
    const view = await setup(api, issued());
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    await settle();
    expect(drawings).toHaveBeenCalledTimes(2);
    await view.unmount();
    await settle();
    await settle();
    expect(drawings).toHaveBeenCalledTimes(2);
  });

  it('does not poll when nothing is running', async () => {
    const drawings = jest.fn(async () => ({ version: 2, items: [exportOf(E1, 'failed')] }));
    await setup(fakeFinanceApi({ drawings }), issued());
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    await settle();
    await settle();
    expect(drawings).toHaveBeenCalledTimes(1);
  });
});
