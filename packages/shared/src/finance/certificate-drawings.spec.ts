import { describe, expect, it } from 'vitest';
import {
  canRetryDrawing,
  CERTIFICATE_DRAWING_STUCK_MS,
  certificateDrawingFileName,
} from './certificate-drawings.schemas.js';

describe('the files of a certificate (ADR-097)', () => {
  const requestedAt = '2026-12-26T10:00:00.000Z';
  const after = (ms: number) => new Date(Date.parse(requestedAt) + ms);

  it('are asked for again when they failed, or never reached the worker', () => {
    const retry = (status: string, ms: number) =>
      canRetryDrawing({ status, requestedAt }, after(ms));
    expect(retry('failed', 0)).toBe(true);
    expect(retry('queued', CERTIFICATE_DRAWING_STUCK_MS - 1)).toBe(false);
    expect(retry('queued', CERTIFICATE_DRAWING_STUCK_MS)).toBe(true);
    expect(retry('processing', CERTIFICATE_DRAWING_STUCK_MS)).toBe(false);
    expect(retry('done', CERTIFICATE_DRAWING_STUCK_MS)).toBe(false);
  });

  it('are named in ASCII by certificate, version and drawing', () => {
    expect(
      certificateDrawingFileName(7, 2, 'secondary', 'ABCDEF01-0000-4000-8000-000000000000'),
    ).toBe('certificate-7-v2-secondary-abcdef01.dxf');
  });
});
