import type { AsBuiltExport } from '@ftth/shared';
import { ApiError } from '../../auth/api/api-client';
import {
  anyDrawingRunning,
  drawingFileInfo,
  drawingsErrorKey,
  isDrawingRunning,
  kilobytes,
} from './drawings';

const item = (status: AsBuiltExport['status']): AsBuiltExport => ({
  id: 'ABCDEF12-0000-4000-8000-000000000000',
  revisionId: '11111111-1111-4111-8111-111111111111',
  drawing: {
    drawingId: '22222222-2222-4222-8222-222222222222',
    siteName: 'Site A',
    kind: 'secondary',
    ordinal: 1,
    revNo: 2,
  },
  status,
  requestedBy: '33333333-3333-4333-8333-333333333333',
  requestedAt: '2026-12-26T10:00:00+02:00',
  finishedAt: null,
  stats: null,
  sizeBytes: null,
  error: null,
});

describe('certificate drawings (ADR-097)', () => {
  it('runs while a file is queued or being written', () => {
    expect(isDrawingRunning('queued')).toBe(true);
    expect(isDrawingRunning('processing')).toBe(true);
    expect(isDrawingRunning('done')).toBe(false);
    expect(isDrawingRunning('failed')).toBe(false);
    expect(anyDrawingRunning([item('done'), item('queued')])).toBe(true);
    expect(anyDrawingRunning([item('done'), item('failed')])).toBe(false);
  });

  it('names the file as the server does, ASCII only', () => {
    expect(drawingFileInfo(4, 2, item('done'))).toEqual({
      name: 'certificate-4-v2-secondary-abcdef12.dxf',
      mimeType: 'application/dxf',
    });
  });

  it('writes the size in KB, at least 1', () => {
    expect(kilobytes(10)).toBe('1 KB');
    expect(kilobytes(2048)).toBe('2 KB');
  });

  it('turns a failure into a message: the 409 reason, offline, or the general one', () => {
    const conflict = new ApiError('CONFLICT', 409, 'x', { reason: 'NOT_FAILED' });
    expect(drawingsErrorKey(conflict)).toBe('certificates.drawings.reasons.NOT_FAILED');
    expect(drawingsErrorKey(new ApiError('NETWORK', 0, 'x'))).toBe('mobileFinance.offline');
    expect(drawingsErrorKey(new Error('x'))).toBe('mobileFinance.failed');
  });
});
