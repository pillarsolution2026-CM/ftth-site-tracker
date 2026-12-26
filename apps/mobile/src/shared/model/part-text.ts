import { ltr, type MessageKey } from '@ftth/i18n';
import type { LinePart } from '@ftth/shared';

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

/**
 * The words of an executed part (ADR-097): the whole route, a part of it, or one place. `lengthM`
 * is what the part measures on the drawing: information only, never the recorded quantity.
 */
export function partText(
  t: Translate,
  part: LinePart | null,
  lengthM: number | null = null,
): string {
  if (part === null) return t('executedPart.none');
  if (part.kind === 'whole') return t('executedPart.whole');
  if (part.kind === 'point') return t('executedPart.point');
  return lengthM === null
    ? t('executedPart.between')
    : `${t('executedPart.between')} · ${t('executedPart.lengthOnDrawing', { length: ltr(lengthM.toFixed(1)) })}`;
}
