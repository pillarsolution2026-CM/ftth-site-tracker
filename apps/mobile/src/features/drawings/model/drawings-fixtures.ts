import {
  PUBLISH_CHECK_KEYS,
  type CadFileDetail,
  type CadMapping,
  type CadMappingView,
  type CadFileSummary,
  type DrawingView,
  type DesignRevisionDetail,
  type PlacementDrawing,
  type PublishReadiness,
  type SiteDrawing,
} from '@ftth/shared';
import type { DrawingsApi } from '../api/drawings-api';
import type { MappingApi } from '../api/mapping-api';
import type { PublishApi } from '../api/publish-api';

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
    viewState: refuse(),
    requestView: refuse(),
    view: refuse(),
    ...overrides,
  } as DrawingsApi;
}

// ---------- «عارض الرسومات» (ADR-077) ----------

/** A small drawing: a red route (BYLAYER), a black text (shown white), a blue shape, an off layer. */
export function drawingView(): DrawingView {
  return {
    version: 1,
    cadFileId: F1,
    extents: { minX: 0, minY: 0, maxX: 100, maxY: 50 },
    layers: [
      { name: 'ROUTE', color: '#ff0000', visible: true },
      { name: 'TEXT', color: '#000000', visible: true },
      { name: 'OFF', color: '#00ff00', visible: false },
    ],
    entities: [
      { handle: 'A', layer: 0, color: null, kind: 'LINE', paths: [[0, 0, 100, 50]], texts: [] },
      {
        handle: 'B',
        layer: 1,
        color: null,
        kind: 'TEXT',
        paths: [],
        texts: [{ x: 10, y: 10, height: 5, rotation: 0, text: 'C-12' }],
      },
      {
        handle: 'C',
        layer: 1,
        color: '#0000ff',
        kind: 'LWPOLYLINE',
        paths: [[20, 20, 30, 20, 30, 30]],
        texts: [],
      },
    ],
    truncated: false,
  };
}

// ---------- publishing (part 5-B) ----------

export const R1 = '88888888-8888-4888-8888-888888888888';

export function readiness(overrides: Partial<PublishReadiness> = {}): PublishReadiness {
  return {
    siteId: SITE1,
    checks: PUBLISH_CHECK_KEYS.map((key) => ({ key, ok: true, count: null })),
    canPublish: true,
    revisionId: null,
    drawingKind: null,
    siteRevisionIds: [R1],
    drawings: [
      {
        drawingId: D1,
        drawingKind: 'general',
        ordinal: 1,
        draftRevisionId: R1,
        state: 'draft',
        checks: [],
        warningCount: 0,
        installation: null,
        boxTypes: null,
      },
    ],
    needsAcknowledgement: false,
    cabinets: null,
    cabinetsInOtherSites: [],
    warningCount: 0,
    switchedOff: [],
    ...overrides,
  };
}

export function revisionDetail(
  overrides: Partial<DesignRevisionDetail> = {},
): DesignRevisionDetail {
  return {
    id: R1,
    projectId: P1,
    cadFileId: F1,
    cadFileName: 'general.dwg',
    drawingKind: 'general',
    drawingId: D1,
    siteId: SITE1,
    drawingOrdinal: 1,
    revNo: null,
    status: 'draft',
    crsEpsg: 22992,
    drawingUnit: 'm',
    metresPerUnit: '1',
    insUnits: 6,
    unitsConflict: false,
    baseRevisionId: null,
    counts: {
      features: { route: 3, box: 5, hhi: 0, joint: 0, mh: 0, cabinet: 1, ring: 0 },
      routeLengthM: '120.500',
    },
    textLinkCounts: null,
    diffCounts: null,
    hasTiles: false,
    errorCode: null,
    createdById: null,
    createdAt: NOW,
    builtAt: NOW,
    publishedAt: null,
    publishedById: null,
    rules: [],
    placement: null,
    installation: null,
    boxTypes: null,
    errorMessage: null,
    log: null,
    ...overrides,
  } as DesignRevisionDetail;
}

/** Every method rejects unless the test gives it. */
export function fakePublishApi(overrides: Partial<PublishApi> = {}): PublishApi {
  return {
    siteReadiness: refuse(),
    publish: refuse(),
    getRevision: refuse(),
    problems: refuse(),
    discard: refuse(),
    ...overrides,
  } as PublishApi;
}

// ---------- layer mapping (part 5-C1) ----------

const layerRow = (
  name: string,
  suggestedTarget: CadMappingView['layers'][number]['suggestedTarget'],
  entityTotal = 10,
): CadMappingView['layers'][number] => ({
  name,
  aciColor: 1,
  trueColor: null,
  isOn: true,
  entityCounts: {},
  entityTotal,
  suggestedTarget,
  suggestionSource: 'name_pattern',
});

/** A processed file never mapped: ROUTE → route, CAB → ignore, EMPTY has nothing drawn. */
export function mappingView(overrides: Partial<CadMappingView> = {}): CadMappingView {
  return {
    cadFileId: F1,
    fileStatus: 'processed',
    projectEpsg: 32636,
    insUnits: 6,
    crsDetection: null,
    layers: [
      layerRow('ROUTE-12W', 'route', 30),
      layerRow('CAB', 'ignore', 5),
      layerRow('EMPTY', 'ignore', 0),
    ],
    blocks: [{ name: 'HH', count: 3, layers: ['ROUTE-12W'], suggestedTarget: 'hhi' }],
    texts: [],
    mapping: null,
    ...overrides,
  };
}

export function savedMapping(overrides: Partial<CadMapping> = {}): CadMapping {
  return {
    cadFileId: F1,
    rules: [
      { source: 'layer', layer: 'ROUTE-12W', target: 'route', ways: 12 },
      { source: 'layer', layer: 'CAB', target: 'ignore' },
      { source: 'layer', layer: 'EMPTY', target: 'ignore' },
      { source: 'block', block: 'HH', target: 'mh' },
    ],
    crsEpsg: 32636,
    drawingUnit: 'm',
    metresPerUnit: '1',
    placement: null,
    version: 3,
    updatedById: null,
    updatedAt: NOW,
    ...overrides,
  };
}

/** Every method rejects unless the test gives it. */
export function fakeMappingApi(overrides: Partial<MappingApi> = {}): MappingApi {
  return {
    getMapping: refuse(),
    saveMapping: refuse(),
    build: refuse(),
    rebuild: refuse(),
    placementDrawing: refuse(),
    generalCabinets: refuse(),
    ...overrides,
  } as MappingApi;
}

/** Items and route lines of a mapped file: cabinet 1-7 at (0, 0) and box B2 at (100, 0). */
export function placementDrawing(overrides: Partial<PlacementDrawing> = {}): PlacementDrawing {
  return {
    mappingVersion: 3,
    items: [
      {
        handle: 'A1',
        featureType: 'cabinet',
        code: '1-7',
        names: ['22U'],
        layer: 'CAB',
        x: 0,
        y: 0,
      },
      { handle: 'A2', featureType: 'box', code: 'B2', names: [], layer: 'BOX', x: 100, y: 0 },
    ],
    lines: [
      [
        [0, 0],
        [100, 0],
      ],
    ],
    truncated: false,
    ...overrides,
  };
}
