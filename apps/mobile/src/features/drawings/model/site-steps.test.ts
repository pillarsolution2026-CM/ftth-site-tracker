import type { SiteDrawing } from '@ftth/shared';
import { siteProgress } from './site-steps';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const drawing = (n: number, over: Partial<SiteDrawing> = {}): SiteDrawing => ({
  id: id(n),
  siteId: id(100),
  siteName: 'S-02',
  kind: n === 1 ? 'general' : 'secondary',
  ordinal: n === 1 ? 1 : n - 1,
  currentFileId: id(200 + n),
  currentFileName: `f${String(n)}.dwg`,
  openRevision: null,
  latestPublished: null,
  withdrawnAt: null,
  ...over,
});
const processed = (...ns: number[]) =>
  new Map(ns.map((n) => [id(200 + n), { status: 'processed' as const }]));

describe('siteProgress', () => {
  it('asks for the first upload of an empty site', () => {
    expect(siteProgress([], new Map(), false)).toMatchObject({
      step: 'upload',
      index: 1,
      drawing: null,
    });
  });

  it('waits while a file is read, and asks again when reading failed', () => {
    const d = [drawing(1), drawing(2)];
    const files = processed(1);
    files.set(id(202), { status: 'processing' } as never);
    expect(siteProgress(d, files, false)).toMatchObject({
      step: 'upload',
      waiting: true,
      drawing: d[1],
    });
    files.set(id(202), { status: 'failed' } as never);
    expect(siteProgress(d, files, false)).toMatchObject({ step: 'upload', failed: true });
  });

  it('asks for the missing secondary before mapping', () => {
    expect(siteProgress([drawing(1)], processed(1), false)).toMatchObject({
      step: 'upload',
      drawing: null,
    });
  });

  it('maps the first drawing never built', () => {
    const d = [
      drawing(1, {
        latestPublished: { id: id(9), revNo: 1, publishedAt: '2026-01-01T00:00:00.000Z' },
      }),
      drawing(2),
    ];
    expect(siteProgress(d, processed(1, 2), false)).toMatchObject({
      step: 'map',
      index: 2,
      drawing: d[1],
    });
  });

  it('waits for a build, then reviews the draft, then publishes when ready', () => {
    const building = [
      drawing(1, { openRevision: { id: id(8), status: 'building' } }),
      drawing(2, { openRevision: { id: id(7), status: 'draft' } }),
    ];
    expect(siteProgress(building, processed(1, 2), false)).toMatchObject({
      step: 'build',
      index: 3,
      waiting: true,
    });
    const drafts = [
      drawing(1, { openRevision: { id: id(8), status: 'draft' } }),
      drawing(2, { openRevision: { id: id(7), status: 'draft' } }),
    ];
    expect(siteProgress(drafts, processed(1, 2), false)).toMatchObject({
      step: 'review',
      index: 4,
    });
    expect(siteProgress(drafts, processed(1, 2), true)).toMatchObject({
      step: 'publish',
      index: 5,
    });
  });

  it('is done when everything is published', () => {
    const pub = { id: id(9), revNo: 2, publishedAt: '2026-01-01T00:00:00.000Z' };
    const d = [drawing(1, { latestPublished: pub }), drawing(2, { latestPublished: pub })];
    expect(siteProgress(d, processed(1, 2), false)).toMatchObject({ step: 'done', index: 6 });
  });
});
