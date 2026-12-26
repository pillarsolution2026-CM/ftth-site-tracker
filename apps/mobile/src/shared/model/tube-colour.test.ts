import { translate, type MessageKey } from '@ftth/i18n';
import { TUBE_COLOURS } from '@ftth/shared';
import { TUBE_SWATCH, tubeColourText } from './tube-colour';

const t = (key: MessageKey, params?: Record<string, string | number>) =>
  translate('ar', key, params);

describe('tubeColourText (ADR-095)', () => {
  it('names a picked colour in the screen language and keeps one typed before the list', () => {
    expect(tubeColourText(t, 'blue')).toBe('أزرق');
    expect(tubeColourText(t, 'aqua')).toBe('تركواز');
    expect(tubeColourText(t, 'أحمر غامق')).toBe('أحمر غامق');
  });

  it('has a swatch for each of the twelve colours', () => {
    expect(TUBE_COLOURS.every((colour) => TUBE_SWATCH[colour] !== undefined)).toBe(true);
  });
});
