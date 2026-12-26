import type { MessageKey } from '@ftth/i18n';
import { isTubeColour } from '@ftth/shared';

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

/**
 * A tube colour in the page's language (ADR-095); one typed before the colour list stays as typed.
 */
export function tubeColourText(t: Translate, value: string): string {
  return isTubeColour(value) ? t(`installedMaterials.tubeColours.${value}`) : value;
}
