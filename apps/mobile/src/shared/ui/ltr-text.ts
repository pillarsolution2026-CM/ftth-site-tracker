import { Platform, type TextStyle } from 'react-native';

/**
 * Codes, numbers and coordinates stay left-to-right inside Arabic text.
 *
 * On the iPhone web app (Safari, ADR-072) a text nested in a line keeps its own direction only
 * when it is isolated: the browser ignores `direction` alone on part of a line, so a number or a
 * Latin unit was shuffled with the Arabic around it (owner trial 2026-12-07).
 */
export const ltrText: TextStyle =
  Platform.OS === 'web'
    ? ({ writingDirection: 'ltr', unicodeBidi: 'isolate' } as TextStyle)
    : { writingDirection: 'ltr' };
