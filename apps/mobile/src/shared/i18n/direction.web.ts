import { directionOf, type Locale } from '@ftth/i18n';

/**
 * The web twin of `direction.ts` (ADR-072): the browser lays the page out by the `dir` of the
 * document, so a new direction applies at once and no restart is ever needed.
 */
export function applyDirection(
  locale: Locale,
  root: HTMLElement = document.documentElement,
): boolean {
  root.dir = directionOf(locale);
  root.lang = locale;
  return false;
}
