import type { CadFileSummary, SiteDrawing } from '@ftth/shared';
import { isBusyStatus, missingKinds } from './drawings';

/** The five steps of a site's drawings, in order (owner's UX round, 2026-12-12). */
export const SITE_STEPS = ['upload', 'map', 'build', 'review', 'publish'] as const;
export type SiteStep = (typeof SITE_STEPS)[number];

export interface SiteProgress {
  /** The step the site is on; `done` when every drawing is published and nothing waits. */
  step: SiteStep | 'done';
  /** 1-based number of the step (6 when done). */
  index: number;
  /** The drawing the next action is about, if one. */
  drawing: SiteDrawing | null;
  /** The server is working (reading a file, building): nothing to press, just wait. */
  waiting: boolean;
  /** A file the server could not read: upload it again. */
  failed: boolean;
}

const at = (
  step: SiteStep | 'done',
  drawing: SiteDrawing | null,
  extra: Partial<Pick<SiteProgress, 'waiting' | 'failed'>> = {},
): SiteProgress => ({
  step,
  index: step === 'done' ? SITE_STEPS.length + 1 : SITE_STEPS.indexOf(step) + 1,
  drawing,
  waiting: extra.waiting ?? false,
  failed: extra.failed ?? false,
});

/**
 * Where a site stands and what to do next. `files` gives each current file's reading status;
 * `ready` is the publish checklist's answer once it is read (every blocking check done).
 */
export function siteProgress(
  drawings: readonly SiteDrawing[],
  files: ReadonlyMap<string, Pick<CadFileSummary, 'status'>>,
  ready: boolean,
): SiteProgress {
  const fileOf = (d: SiteDrawing) => (d.currentFileId ? files.get(d.currentFileId) : undefined);
  const noFile = drawings.find((d) => !d.currentFileId);
  if (noFile) return at('upload', noFile);
  const failed = drawings.find((d) => fileOf(d)?.status === 'failed');
  if (failed) return at('upload', failed, { failed: true });
  const reading = drawings.find((d) => {
    const file = fileOf(d);
    return file !== undefined && isBusyStatus(file.status);
  });
  if (reading) return at('upload', reading, { waiting: true });
  if (missingKinds(drawings).length > 0) return at('upload', null);
  const unbuilt = drawings.find((d) => d.openRevision === null && d.latestPublished === null);
  if (unbuilt) return at('map', unbuilt);
  const building = drawings.find(
    (d) => d.openRevision?.status === 'queued' || d.openRevision?.status === 'building',
  );
  if (building) return at('build', building, { waiting: true });
  const draft = drawings.find((d) => d.openRevision?.status === 'draft');
  if (draft) return ready ? at('publish', draft) : at('review', draft);
  return at('done', null);
}
