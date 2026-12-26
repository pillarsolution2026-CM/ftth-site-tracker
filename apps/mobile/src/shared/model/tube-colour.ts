import { isTubeColour } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

/**
 * A tube colour in the screen's language (ADR-095); one typed before the colour list stays as
 * typed.
 */
export function tubeColourText(t: Translate, value: string): string {
  return isTubeColour(value) ? t(`installedMaterials.tubeColours.${value}`) : value;
}

/** The colour of the swatch beside each name (display only). */
export const TUBE_SWATCH: Record<string, string> = {
  blue: '#1f6fd1',
  orange: '#f28c28',
  green: '#2e9e44',
  brown: '#8b5a2b',
  slate: '#708090',
  white: '#ffffff',
  red: '#d93838',
  black: '#111111',
  yellow: '#f5d000',
  violet: '#8a4fd8',
  rose: '#f4a6c0',
  aqua: '#2ec4c4',
};
