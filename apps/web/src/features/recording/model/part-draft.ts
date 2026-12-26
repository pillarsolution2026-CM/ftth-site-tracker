import { takesPart, type LinePart } from '@ftth/shared';
import type { DraftLine, RecordingDraft } from './recording-draft';

/**
 * «الجزء المنفذ» of the draft (ADR-097). One part for the whole recording, and each works line may
 * have a part of its own. Only the works lines of a route carry one; the part says where the work
 * was done and never changes a quantity.
 */

/** True when the lines of this draft must say which part of the route they were done on. */
export function draftTakesPart(
  draft: Pick<RecordingDraft, 'target' | 'workType'>,
  featureType: string | null,
): boolean {
  return (
    draft.target?.kind === 'feature' &&
    draft.workType !== 'planning' &&
    takesPart(featureType as Parameters<typeof takesPart>[0])
  );
}

/** The part a line goes with: its own, else the common one; null = not marked. */
export function partOfLine(
  draft: Pick<RecordingDraft, 'part'>,
  line: Pick<DraftLine, 'ownPart' | 'part'>,
): LinePart | null {
  return line.ownPart === true ? (line.part ?? null) : draft.part;
}

/** The common part, taken by every line that has none of its own. */
export const setCommonPart = (draft: RecordingDraft, part: LinePart | null): RecordingDraft => ({
  ...draft,
  part,
});

/** «جزء مختلف لهذا البند». */
export function setLinePart(
  draft: RecordingDraft,
  key: string,
  part: LinePart | null,
): RecordingDraft {
  return {
    ...draft,
    lines: draft.lines.map((line) => (line.key === key ? { ...line, ownPart: true, part } : line)),
  };
}

/** «استخدام الجزء المشترك». */
export function shareCommonPart(draft: RecordingDraft, key: string): RecordingDraft {
  return {
    ...draft,
    lines: draft.lines.map((line) =>
      line.key === key ? { ...line, ownPart: false, part: null } : line,
    ),
  };
}

/** The keys of the lines that still have no part (saving is blocked while there are some). */
export function linesWithoutPart(draft: RecordingDraft): string[] {
  return draft.lines.filter((line) => partOfLine(draft, line) === null).map((line) => line.key);
}

/** True when two parts mark the same place (to know whether a line needs a part of its own). */
export function samePart(a: LinePart | null, b: LinePart | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind) return false;
  if (a.kind === 'whole') return true;
  if (a.kind === 'point' && b.kind === 'point') return a.at[0] === b.at[0] && a.at[1] === b.at[1];
  if (a.kind === 'between' && b.kind === 'between') {
    return (
      a.from[0] === b.from[0] &&
      a.from[1] === b.from[1] &&
      a.to[0] === b.to[0] &&
      a.to[1] === b.to[1]
    );
  }
  return false;
}
