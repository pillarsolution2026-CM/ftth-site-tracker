import { z } from 'zod';
import { INVISIBLE_MARKS } from '../common/decimal.js';
import { scopeKeyOf } from '../contractors/contractor.schemas.js';
import type { BoxLineFacts } from './box-install.js';
import { ODF_CASSETTE_PORTS } from './cross-connection.js';
import { BOX_MAIN_GROUP } from './installed-materials.js';

/**
 * ADR-085 (owner 2026-12-24, user test of «تجربه أ», item 4): the supervisor records by hand where
 * a box's cable lands in the cabinet — ODF number, cassette number, ports from–to — so a crowded
 * ODF is filled as it really is. The cross-connection sheet writes what is recorded and no longer
 * computes the ODF2 ports.
 *
 * - Asked on a box element, on a BOX line (ADR-048 main group) given whole or on its part named
 *   «لحام البوكس» (compared by `scopeKeyOf`), for a contractor or the own crew; never on another
 *   part («تركيب البوكس», «تركيب الخوصة» …).
 * - Optional («يتحفظ»): a box without ports is listed in the sheet of what is missing.
 * - One range per cassette; a box over two cassettes records two ranges. Ports 1–12 (12-port
 *   cassettes, ADR-068), from ≤ to, no two ranges of one line overlapping.
 * - The server refuses ports already held by another box of the same cabinet on a record that is
 *   not rejected (`ODF_PORTS_TAKEN`, details: box, odf, cassette, port), at recording and on the
 *   correction of a returned line. The number of ports is not compared with the cable's cores.
 */
export const BOX_SPLICE_SCOPE = 'لحام البوكس';
const BOX_SPLICE_KEY = scopeKeyOf(BOX_SPLICE_SCOPE);

export const ODF_PORT_LIMITS = { odf: 99, cassette: 999, ranges: 12 } as const;

/** The line records the box's ports (see above). */
export function recordsOdfPorts({ featureType, main, scope }: BoxLineFacts): boolean {
  if (featureType !== 'box' || main !== BOX_MAIN_GROUP) return false;
  const key = scopeKeyOf(scope);
  return key === null || key === BOX_SPLICE_KEY;
}

export const OdfPortRangeSchema = z
  .object({
    odf: z.number().int().min(1).max(ODF_PORT_LIMITS.odf),
    cassette: z.number().int().min(1).max(ODF_PORT_LIMITS.cassette),
    from: z.number().int().min(1).max(ODF_CASSETTE_PORTS),
    to: z.number().int().min(1).max(ODF_CASSETTE_PORTS),
  })
  .refine((range) => range.from <= range.to, { message: 'from is after to', path: ['to'] });
export type OdfPortRange = z.infer<typeof OdfPortRangeSchema>;

/** Same ODF, same cassette and at least one port in common. */
export const rangesOverlap = (a: OdfPortRange, b: OdfPortRange): boolean =>
  a.odf === b.odf && a.cassette === b.cassette && a.from <= b.to && b.from <= a.to;

/** The first port two lists hold in common, or null. */
export function firstSharedPort(
  mine: readonly OdfPortRange[],
  theirs: readonly OdfPortRange[],
): { odf: number; cassette: number; port: number } | null {
  for (const a of mine) {
    for (const b of theirs) {
      if (rangesOverlap(a, b)) {
        return { odf: a.odf, cassette: a.cassette, port: Math.max(a.from, b.from) };
      }
    }
  }
  return null;
}

/** The ports of one line: empty = none recorded. */
export const OdfPortsSchema = z
  .array(OdfPortRangeSchema)
  .max(ODF_PORT_LIMITS.ranges)
  .superRefine((ranges, ctx) => {
    ranges.forEach((range, index) => {
      if (ranges.slice(0, index).some((other) => rangesOverlap(other, range))) {
        ctx.addIssue({ code: 'custom', path: [index], message: 'Ranges of one line overlap' });
      }
    });
  });
export type OdfPorts = z.infer<typeof OdfPortsSchema>;

/**
 * Refusals of the ports of a line, at recording (op rejection) and on a correction (409 reason):
 * - ODF_PORTS_NOT_ALLOWED: ports on a line that does not record them (see `recordsOdfPorts`).
 * - ODF_PORTS_TAKEN: another box of the cabinet holds one of the ports (details: line, box, odf,
 *   cassette, port).
 */
export const ODF_PORT_PROBLEMS = ['ODF_PORTS_NOT_ALLOWED', 'ODF_PORTS_TAKEN'] as const;
export type OdfPortProblem = (typeof ODF_PORT_PROBLEMS)[number];

/** «ODF2/C1» */
export const odfCassetteLabel = (range: OdfPortRange): string =>
  `ODF${String(range.odf)}/C${String(range.cassette)}`;

/** «1-8»; «5» for a single port. */
export const odfPortSpan = (range: OdfPortRange): string =>
  range.from === range.to ? String(range.from) : `${String(range.from)}-${String(range.to)}`;

/** «ODF2/C1 1-8 + ODF2/C2 1-4»; empty text for none. */
export const formatOdfPorts = (ranges: readonly OdfPortRange[]): string =>
  ranges.map((range) => `${odfCassetteLabel(range)} ${odfPortSpan(range)}`).join(' + ');

/** A comparison key of a line's ports (order does not matter). */
export const odfPortsKey = (ranges: readonly OdfPortRange[]): string =>
  ranges
    .map((r) => `${String(r.odf)}/${String(r.cassette)}/${String(r.from)}-${String(r.to)}`)
    .sort()
    .join('|');

// ---------- what the web and the phone type ----------

/** One row of the ports editor, as typed. */
export interface OdfPortDraft {
  odf: string;
  cassette: string;
  from: string;
  to: string;
}
export const EMPTY_ODF_PORT_DRAFT: OdfPortDraft = { odf: '', cassette: '', from: '', to: '' };

/**
 * - ODF_PORTS_INCOMPLETE: a row has some of its four numbers only.
 * - ODF_PORTS_NOT_NUMBER: not a whole number, or out of its limits (ODF 1–99, cassette 1–999).
 * - ODF_PORTS_OUT_OF_CASSETTE: a port outside 1–12.
 * - ODF_PORTS_ORDER: «من» is after «لـ».
 * - ODF_PORTS_OVERLAP: two rows of the line share a port.
 */
export const ODF_PORT_DRAFT_PROBLEMS = [
  'ODF_PORTS_INCOMPLETE',
  'ODF_PORTS_NOT_NUMBER',
  'ODF_PORTS_OUT_OF_CASSETTE',
  'ODF_PORTS_ORDER',
  'ODF_PORTS_OVERLAP',
] as const;
export type OdfPortDraftProblem = (typeof ODF_PORT_DRAFT_PROBLEMS)[number];

const wholeNumber = (raw: string): number | null => {
  const text = raw
    .replace(INVISIBLE_MARKS, '')
    .trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  if (!/^\d{1,4}$/.test(text)) return null;
  return Number(text);
};

const isBlank = (draft: OdfPortDraft): boolean =>
  [draft.odf, draft.cassette, draft.from, draft.to].every((value) => value.trim() === '');

/**
 * The typed rows as ranges; blank rows are skipped (none at all = no ports). `row` is the index of
 * the first row with a problem.
 */
export function readOdfPortDrafts(
  drafts: readonly OdfPortDraft[],
): { ranges: OdfPortRange[] } | { problem: OdfPortDraftProblem; row: number } {
  const ranges: OdfPortRange[] = [];
  for (const [row, draft] of drafts.entries()) {
    if (isBlank(draft)) continue;
    if ([draft.odf, draft.cassette, draft.from, draft.to].some((value) => value.trim() === '')) {
      return { problem: 'ODF_PORTS_INCOMPLETE', row };
    }
    const odf = wholeNumber(draft.odf);
    const cassette = wholeNumber(draft.cassette);
    const from = wholeNumber(draft.from);
    const to = wholeNumber(draft.to);
    if (odf === null || cassette === null || from === null || to === null) {
      return { problem: 'ODF_PORTS_NOT_NUMBER', row };
    }
    if (
      odf < 1 ||
      odf > ODF_PORT_LIMITS.odf ||
      cassette < 1 ||
      cassette > ODF_PORT_LIMITS.cassette
    ) {
      return { problem: 'ODF_PORTS_NOT_NUMBER', row };
    }
    if (from < 1 || to < 1 || from > ODF_CASSETTE_PORTS || to > ODF_CASSETTE_PORTS) {
      return { problem: 'ODF_PORTS_OUT_OF_CASSETTE', row };
    }
    if (from > to) return { problem: 'ODF_PORTS_ORDER', row };
    const range = { odf, cassette, from, to };
    if (ranges.some((other) => rangesOverlap(other, range))) {
      return { problem: 'ODF_PORTS_OVERLAP', row };
    }
    ranges.push(range);
  }
  return { ranges };
}

/** The rows of the editor for recorded ports; one blank row when there are none. */
export const draftsOfOdfPorts = (ranges: readonly OdfPortRange[]): OdfPortDraft[] =>
  ranges.length === 0
    ? [{ ...EMPTY_ODF_PORT_DRAFT }]
    : ranges.map((range) => ({
        odf: String(range.odf),
        cassette: String(range.cassette),
        from: String(range.from),
        to: String(range.to),
      }));
