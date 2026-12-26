import { boxCode } from '../cad/text-roles.js';
import type { FeatureType } from '../design/feature-types.js';

/** What the server keeps of a name; «cabinet/number» of a long label may pass it. */
export const NEW_ELEMENT_CODE_MAX = 200;

/**
 * ADR-097: the name of an element added in the As-Built. A box is named «cabinet/number»: «14»
 * beside cabinet 1-4 is 1-4/14, and «1-4/14» says the cabinet itself. One rule for the server
 * (which freezes it) and the phone (which shows it before it is sent).
 */
export function newElementName(element: {
  readonly type: FeatureType;
  /** As the supervisor wrote it; null = no name. */
  readonly label: string | null;
  readonly drawing: 'general' | 'secondary';
  /** The cabinet of the nearest element that has one (a Secondary). */
  readonly cabinet: string | null;
}): { code: string | null; cabinet: string | null; number: string | null } {
  const { type, label, drawing } = element;
  const slash = type === 'box' && label !== null ? label.lastIndexOf('/') : -1;
  const written = slash > 0 ? (label as string).slice(0, slash).trim() : null;
  const number = slash >= 0 ? (label as string).slice(slash + 1).trim() : label;
  const cabinet = drawing === 'secondary' ? (written ?? element.cabinet) : null;
  const code = type === 'box' && cabinet !== null && number ? boxCode(cabinet, number) : label;
  return { code, cabinet, number: number || null };
}
