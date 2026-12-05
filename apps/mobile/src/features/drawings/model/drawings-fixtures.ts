import type { CadFileDetail, CadFileSummary, SiteDrawing } from '@ftth/shared';
import type { DrawingsApi } from '../api/drawings-api';

export const P1 = '11111111-1111-4111-8111-111111111111';
export const SITE1 = '22222222-2222-4222-8222-222222222222';
export const SITE2 = '33333333-3333-4333-8333-333333333333';
export const D1 = '44444444-4444-4444-8444-444444444444';
export const D2 = '55555555-5555-4555-8555-555555555555';
export const F1 = '66666666-6666-4666-8666-666666666666';
export const F2 = '77777777-7777-4777-8777-777777777777';
const NOW = '2026-12-05T10:00:00.000Z';

export function drawing(overrides: Partial<SiteDrawing> = {}): SiteDrawing {
  return {
    id: D1,
    siteId: SITE1,
    siteName: 'Site A',
    kind: 'general',
    ordinal: 1,
    currentFileId: F1,
    currentFileName: 'general.dwg',
    openRevision: null,
    latestPublished: null,
    withdrawnAt: null,
    ...overrides,
  };
}

export function fileSummary(overrides: Partial<CadFileSummary> = {}): CadFileSummary {
  return {
    id: F1,
    projectId: P1,
    originalName: 'general.dwg',
    format: 'dwg',
    sizeBytes: 2 * 1024 * 1024,
    sha256: 'a'.repeat(64),
    status: 'processed',
    drawingKind: 'general',
    drawingId: D1,
    siteId: SITE1,
    drawingOrdinal: 1,
    supersededAt: null,
    supersededById: null,
    uploadedById: null,
    counts: { layers: 4, inserts: 10, texts: 20, curves: 30 },
    warningCount: 0,
    errorCode: null,
    createdAt: NOW,
    updatedAt: NOW,
    processedAt: NOW,
    ...overrides,
  } as CadFileSummary;
}

export function fileDetail(overrides: Partial<CadFileDetail> = {}): CadFileDetail {
  return {
    ...fileSummary(),
    dxfVersion: 'AC1032',
    converter: 'oda',
    converterVersion: '1',
    insUnits: 6,
    extents: null,
    crsDetection: null,
    warnings: [],
    errorMessage: null,
    queuedAt: NOW,
    processingStartedAt: NOW,
    ...overrides,
  } as CadFileDetail;
}

const refuse = () => jest.fn(async () => Promise.reject(new Error('not expected')));

/** Every method rejects unless the test gives it. */
export function fakeDrawingsApi(overrides: Partial<DrawingsApi> = {}): DrawingsApi {
  return {
    siteDrawings: refuse(),
    listFiles: refuse(),
    getFile: refuse(),
    fileLog: refuse(),
    reprocess: refuse(),
    upload: refuse(),
    assignSite: refuse(),
    withdraw: refuse(),
    ...overrides,
  } as DrawingsApi;
}
