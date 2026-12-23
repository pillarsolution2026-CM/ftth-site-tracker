import { scopeKeyOf } from '../contractors/contractor.schemas.js';
import type { LinePerformer } from '../execution/execution.schemas.js';
import { BOX_MAIN_GROUP } from './installed-materials.js';
import type { MaterialKind } from './material-rules.js';

/**
 * ADR-084 (owner 2026-12-23 / 24: «امنع الحفظ», «تركيب البوكس بس», «من اسمه»): a box is not
 * recorded as installed without its box material.
 *
 * - A works line installs the box when it is a BOX line (ADR-048 main group) on a box element and
 *   it is given whole (no part), or its part is named «تركيب البوكس» (compared by `scopeKeyOf`:
 *   spaces, diacritics and hamza forms do not matter). Other parts (e.g. «لحام البوكس») never need
 *   it. A part written another way is not recognised: the admin names it so.
 * - Such a line needs at least one material of kind `box` under it, when the line offers one (a
 *   list with no box material cannot be satisfied, so nothing is asked then).
 * - Checked on the phone and the web before saving and by the server on recording and on the
 *   correction of a returned line (`BOX_MATERIAL_REQUIRED`); approval is not checked again.
 */
export const BOX_INSTALL_SCOPE = 'تركيب البوكس';
const BOX_INSTALL_KEY = scopeKeyOf(BOX_INSTALL_SCOPE);

export interface BoxLineFacts {
  /** The element's feature type; null on a «التخطيط» update. */
  featureType: string | null;
  /** The works main group of the line (ADR-048); null when ungrouped. */
  main: string | null;
  /** The performer's part of the line: a contractor line's scope or the own crew's; null = whole. */
  scope: string | null;
}

/** The line installs the box (see above). */
export function installsBox({ featureType, main, scope }: BoxLineFacts): boolean {
  if (featureType !== 'box' || main !== BOX_MAIN_GROUP) return false;
  const key = scopeKeyOf(scope);
  return key === null || key === BOX_INSTALL_KEY;
}

/** A box material (kind `box`) is among what is offered under a line. */
export const offersBox = (offered: readonly { state: { kind: MaterialKind | null } }[]): boolean =>
  offered.some(({ state }) => state.kind === 'box');

/** The line installs the box and a box material is offered under it. */
export function needsBoxMaterial(
  line: BoxLineFacts,
  offered: readonly { state: { kind: MaterialKind | null } }[],
): boolean {
  return installsBox(line) && offersBox(offered);
}

/**
 * The part a recorded line's performer did, as the device knows it: the scope of the contractor
 * line it names (from the catalog), or the own crew's part; null = the line given whole.
 */
export function performerScopeOf(
  performer: LinePerformer | null | undefined,
  contractors: readonly { contractorLineId: string; scope: string | null }[],
): string | null {
  if (!performer) return null;
  if (performer.kind === 'self') return performer.scope ?? null;
  return (
    contractors.find((entry) => entry.contractorLineId === performer.contractorLineId)?.scope ??
    null
  );
}
