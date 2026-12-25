import { cairoDateTimeOf } from '@ftth/shared';

/**
 * A moment as Cairo shows it, in 24-hour digits (user test 2026-12-23, item 31: «4:46:47 PM»
 * in English on an Arabic screen). The time alone on the same Cairo day as `now`, the date
 * before it on another day.
 */
export function clockText(instant: string, now: Date): string {
  const at = cairoDateTimeOf(instant);
  const today = cairoDateTimeOf(now).slice(0, 10);
  return at.slice(0, 10) === today ? at.slice(11) : at;
}
