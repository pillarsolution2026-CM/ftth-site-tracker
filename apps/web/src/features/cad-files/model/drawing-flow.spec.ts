import { describe, expect, it } from 'vitest';
import type { SiteDrawing } from '@ftth/shared';
import { drawingFlow } from './drawing-flow';

const FILE_ID = '00000000-0000-4000-8000-0000000000f1';
const REV_ID = '00000000-0000-4000-8000-0000000000a1';

function drawing(overrides: Partial<SiteDrawing> = {}): SiteDrawing {
  return {
    id: '00000000-0000-4000-8000-0000000000d1',
    siteId: null,
    siteName: null,
    kind: 'general',
    ordinal: 1,
    currentFileId: FILE_ID,
    currentFileName: 'a.dxf',
    openRevision: null,
    latestPublished: null,
    withdrawnAt: null,
    ...overrides,
  };
}

const states = (d: SiteDrawing, file: Parameters<typeof drawingFlow>[1]) =>
  drawingFlow(d, file).steps.map((step) => step.state);

const processed = { status: 'processed' as const, createdAt: '2026-01-01T00:00:00.000Z' };

describe('drawingFlow', () => {
  it('asks for a file when the drawing has none', () => {
    const d = drawing({ currentFileId: null, currentFileName: null });
    expect(states(d, null)).toEqual(['current', 'todo', 'todo', 'todo', 'todo']);
    expect(drawingFlow(d, null).next).toEqual({ kind: 'upload' });
  });

  it('waits while the file is processed and points at the file when it failed', () => {
    expect(states(drawing(), { ...processed, status: 'processing' })[0]).toBe('running');
    expect(drawingFlow(drawing(), { ...processed, status: 'queued' }).next.kind).toBe('wait');
    const failed = drawingFlow(drawing(), { ...processed, status: 'failed' });
    expect(failed.steps[0]?.state).toBe('failed');
    expect(failed.next).toEqual({ kind: 'fixFile', fileId: FILE_ID });
  });

  it('sends a processed file without a revision to the mapping', () => {
    expect(states(drawing(), processed)).toEqual(['done', 'current', 'todo', 'todo', 'todo']);
    expect(drawingFlow(drawing(), processed).next).toEqual({ kind: 'mapping', fileId: FILE_ID });
  });

  it('shows a build in progress, then the draft to review', () => {
    const building = drawing({ openRevision: { id: REV_ID, status: 'building' } });
    expect(states(building, processed)).toEqual(['done', 'done', 'running', 'todo', 'todo']);
    const draft = drawing({ openRevision: { id: REV_ID, status: 'draft' } });
    expect(states(draft, processed)).toEqual(['done', 'done', 'done', 'current', 'todo']);
    expect(drawingFlow(draft, processed).next).toEqual({ kind: 'review', revisionId: REV_ID });
  });

  it('is done once published, unless a newer file came after the publication', () => {
    const published = drawing({
      latestPublished: { id: REV_ID, revNo: 2, publishedAt: '2026-02-01T00:00:00.000Z' },
    });
    expect(states(published, processed)).toEqual(['done', 'done', 'done', 'done', 'done']);
    const newer = { ...processed, createdAt: '2026-03-01T00:00:00.000Z' };
    expect(states(published, newer)).toEqual(['done', 'current', 'todo', 'todo', 'todo']);
  });
});
