import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../../common/app-error.js';
import type { ObjectStorage } from '../../../common/object-storage.port.js';
import { GetDrawingBackgroundUseCase } from './drawing-background.use-cases.js';
import type {
  DrawingBackgroundSource,
  ExecutionReadQueries,
  ExecutionScope,
  PublishedDrawing,
} from './ports.js';

const PROJECT = '10000000-0000-4000-8000-000000000001';
const DRAWING = '20000000-0000-4000-8000-000000000002';
const OTHER = '20000000-0000-4000-8000-000000000003';
const REVISION = '30000000-0000-4000-8000-000000000004';
const FILE = '40000000-0000-4000-8000-000000000005';
const SITE = '50000000-0000-4000-8000-000000000006';

const drawing: PublishedDrawing = {
  drawingId: DRAWING,
  siteId: SITE,
  siteName: 'A',
  kind: 'secondary',
  ordinal: 1,
  revision: {
    id: REVISION,
    drawingId: DRAWING,
    revNo: 2,
    publishedAt: new Date('2026-12-01T00:00:00Z'),
    hasTiles: false,
  },
};

const ready: DrawingBackgroundSource = {
  cadFileId: FILE,
  crsEpsg: 32636,
  metresPerUnit: '1',
  placement: null,
  viewStatus: 'ready',
  viewStorageKey: 'views/x.json.gz',
  viewSizeBytes: 1234,
};

function setup(source: DrawingBackgroundSource | null = ready) {
  const asked: { scope?: ExecutionScope; revisionId?: string; key?: string } = {};
  const queries = {
    publishedDrawings: async (_p: string, scope: ExecutionScope) => {
      asked.scope = scope;
      // A site scope sees only the drawings of its sites.
      return scope.kind === 'sites' && !scope.siteIds.includes(SITE) ? [] : [drawing];
    },
    drawingBackground: async (_p: string, revisionId: string) => {
      asked.revisionId = revisionId;
      return source;
    },
  } as unknown as ExecutionReadQueries;
  const storage = {
    get: async (key: string) => {
      asked.key = key;
      return Readable.from(['x']);
    },
  } as unknown as ObjectStorage;
  return { useCase: new GetDrawingBackgroundUseCase(queries, storage), asked };
}

const mine: ExecutionScope = { kind: 'sites', siteIds: [SITE] };

describe('GetDrawingBackgroundUseCase', () => {
  it('describes the latest published revision of a drawing of his sites', async () => {
    const { useCase, asked } = setup();
    const meta = await useCase.meta({ projectId: PROJECT, drawingId: DRAWING, scope: mine });
    expect(asked.revisionId).toBe(REVISION);
    expect(meta).toEqual({
      drawingId: DRAWING,
      revisionId: REVISION,
      cadFileId: FILE,
      status: 'ready',
      sizeBytes: 1234,
      crsEpsg: 32636,
      metresPerUnit: '1',
      placement: null,
    });
  });

  it('answers 404 for a drawing outside his sites or unknown, as for an unknown id', async () => {
    const { useCase } = setup();
    const other = { kind: 'sites', siteIds: ['60000000-0000-4000-8000-000000000007'] } as const;
    await expect(
      useCase.meta({ projectId: PROJECT, drawingId: DRAWING, scope: other }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      useCase.content({ projectId: PROJECT, drawingId: DRAWING, scope: other }),
    ).rejects.toBeInstanceOf(AppError);
    await expect(
      useCase.meta({ projectId: PROJECT, drawingId: OTHER, scope: { kind: 'project' } }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('streams the stored view when ready', async () => {
    const { useCase, asked } = setup();
    const out = await useCase.content({ projectId: PROJECT, drawingId: DRAWING, scope: mine });
    expect(out.sizeBytes).toBe(1234);
    expect(asked.key).toBe('views/x.json.gz');
  });

  it('says not ready, and refuses the content, while the view is missing', async () => {
    const { useCase } = setup({
      ...ready,
      viewStatus: 'none',
      viewStorageKey: null,
      viewSizeBytes: null,
    });
    const meta = await useCase.meta({ projectId: PROJECT, drawingId: DRAWING, scope: mine });
    expect(meta.status).toBe('none');
    expect(meta.sizeBytes).toBeNull();
    await expect(
      useCase.content({ projectId: PROJECT, drawingId: DRAWING, scope: mine }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('reads a ready row without its file as not ready', async () => {
    const { useCase } = setup({ ...ready, viewStorageKey: null });
    const meta = await useCase.meta({ projectId: PROJECT, drawingId: DRAWING, scope: mine });
    expect(meta.status).toBe('none');
  });
});
