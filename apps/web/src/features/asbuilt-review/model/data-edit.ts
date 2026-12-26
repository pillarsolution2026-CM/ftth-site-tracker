import type { MessageKey } from '@ftth/i18n';
import type {
  AsBuiltConvertType,
  AsBuiltEditDetail,
  AsBuiltGeometry,
  ElementChanges,
  ItemStatus,
} from '@ftth/shared';
import { isDataKind } from '@ftth/shared';

/**
 * What the detail page says of an edit of the element's DATA (ADR-097): cancel, restore, convert,
 * change. The «was» of a value is the one in force (approved, else the design); null = not known.
 */
export interface ChangeLine {
  field: 'code' | 'kind' | 'status';
  was: string | null;
  now: string;
  /** `status` is told in words: the key of each. */
  wasKey: MessageKey | null;
  nowKey: MessageKey | null;
}

const STATUS_KEY: Record<ItemStatus, MessageKey> = {
  new: 'elementChange.statusNew',
  existing: 'elementChange.statusExisting',
};

export function changeLines(detail: AsBuiltEditDetail): ChangeLine[] {
  const { changes } = detail.edit;
  if (changes === null) return [];
  const inForce: ElementChanges | null = detail.current?.changes ?? null;
  const lines: ChangeLine[] = [];
  if (changes.code !== undefined) {
    lines.push({
      field: 'code',
      was: inForce?.code ?? detail.design?.code ?? null,
      now: changes.code,
      wasKey: null,
      nowKey: null,
    });
  }
  if (changes.kind !== undefined) {
    lines.push({
      field: 'kind',
      was: inForce?.kind ?? null,
      now: changes.kind,
      wasKey: null,
      nowKey: null,
    });
  }
  if (changes.status !== undefined) {
    const was = inForce?.status ?? null;
    lines.push({
      field: 'status',
      was: was,
      now: changes.status,
      wasKey: was === null ? null : STATUS_KEY[was],
      nowKey: STATUS_KEY[changes.status],
    });
  }
  return lines;
}

/** A box turns into a ring and back: the other of the two is what it was. */
export function convertFrom(to: AsBuiltConvertType): AsBuiltConvertType {
  return to === 'ring' ? 'box' : 'ring';
}

/**
 * The shape to show on the comparison drawing of an edit that has none of its own: the element as
 * it stands (approved, else the design).
 */
export function elementShape(detail: AsBuiltEditDetail): AsBuiltGeometry | null {
  if (!isDataKind(detail.edit.kind)) return detail.edit.geometry;
  return detail.edit.geometry ?? detail.current?.geometry ?? detail.design?.geometry ?? null;
}
