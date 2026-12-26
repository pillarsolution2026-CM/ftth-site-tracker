import { describe, expect, it } from 'vitest';
import { directionOf, elementName, ltr, messages, plainText, translate } from './index.js';

function keysOf(node: unknown, prefix = ''): string[] {
  return Object.entries(node as Record<string, unknown>).flatMap(([key, value]) =>
    typeof value === 'string' ? [`${prefix}${key}`] : keysOf(value, `${prefix}${key}.`),
  );
}

describe('i18n', () => {
  it('has the same keys in every locale', () => {
    const arKeys = keysOf(messages.ar).sort();
    expect(keysOf(messages.en).sort()).toEqual(arKeys);
    expect(keysOf(messages.fr).sort()).toEqual(arKeys);
  });

  it('fills placeholders', () => {
    expect(translate('en', 'auth.welcome', { name: 'Mona' })).toBe('Welcome, Mona');
  });

  it('is RTL for Arabic only', () => {
    expect(directionOf('ar')).toBe('rtl');
    expect(directionOf('fr')).toBe('ltr');
  });

  // Owner, 2026-12-21: buttons, statuses and messages use standard Arabic,
  // buttons in the noun form («حذف، حفظ، إرسال»). «سجّل شغل» stays (his choice).
  it('writes Arabic in standard wording, not colloquial', () => {
    const letter = '[\\u0621-\\u0652]';
    const colloquial = [
      'مش',
      'مفيش',
      'اللي',
      'لسه',
      'دلوقتي',
      'عشان',
      'علشان',
      'إزاي',
      'ازاي',
      'كده',
      'بتاع',
      'بتاعة',
      'بتاعه',
      'برضه',
      'أيوه',
      'لأ',
      'شيل',
      'ضيف',
      'ابعت',
      'اقفل',
      'جرّب',
      'اخفي',
      'وريني',
      'خلّي',
      'خلي',
      'كمّل',
      'اختار',
      'دوس',
      'زرار',
      'السيستم',
      'الأدمن',
      'أكتر',
      'تاني',
      'فاضي',
      'مظبوط',
      'حوالين',
      'قايمة',
      'القايمة',
      'الكباين',
      'جاري',
      'اتحفظ',
      'اتسجل',
      'اترفع',
      'اتقبل',
      'اترفض',
      'اتصلّح',
      'اتشال',
      'اتبعت',
      // User test 2026-12-23, item 41: «فهمت التحذيرات وعايز أحفظ».
      'عايز',
      'عاوز',
      'عايزة',
    ];
    // A word may carry «و» in front of it («وعايز»: item 41 slipped through without it).
    const pattern = new RegExp(`(?<!${letter})و?(?:${colloquial.join('|')})(?!${letter})`);
    const textOf = (key: string): string =>
      key
        .split('.')
        .reduce<unknown>(
          (node, part) => (node as Record<string, unknown>)[part],
          messages.ar,
        ) as string;
    const colloquialTexts = keysOf(messages.ar)
      .map((key) => [key, textOf(key)] as const)
      .filter(([, text]) => pattern.test(text));
    expect(colloquialTexts).toEqual([]);
  });

  it('isolates LTR values', () => {
    expect(ltr('F 36 C')).toBe('⁦F 36 C⁩');
  });

  // ADR-091 (owner 2026-12-25: «بطرفيه وطوله»): user test items 10, 20, 34 and 36.
  describe('element names', () => {
    it('puts the type before the code and keeps the code left-to-right', () => {
      expect(elementName('ar', { type: 'box', code: '1-4/3' })).toBe(`بوكس ${ltr('1-4/3')}`);
      expect(elementName('en', { type: 'cabinet', code: '1-4' })).toBe(`Cabinet ${ltr('1-4')}`);
      expect(elementName('ar', { type: 'joint', code: null })).toBe('وصلة');
    });

    it('names a route by the codes at its ends and its length in whole metres', () => {
      const route = {
        type: 'route',
        code: null,
        lengthM: '84.6',
        routeEnds: { fromCode: '1-4', toCode: '1-4/3' },
      };
      expect(elementName('ar', route)).toBe(`مسار من ${ltr('1-4')} إلى ${ltr('1-4/3')} · 85 م`);
      expect(elementName('en', route)).toBe(`Route from ${ltr('1-4')} to ${ltr('1-4/3')} · 85 m`);
      expect(elementName('fr', route)).toBe(`Tracé de ${ltr('1-4')} à ${ltr('1-4/3')} · 85 m`);
    });

    it('shows «…» at an end without a code, and leaves out an unknown length', () => {
      expect(
        elementName('ar', {
          type: 'route',
          code: null,
          lengthM: null,
          routeEnds: { fromCode: null, toCode: ' ' },
        }),
      ).toBe('مسار من … إلى …');
    });

    it('falls back to the type for a route from an older server', () => {
      expect(elementName('ar', { type: 'route', code: null, lengthM: '12' })).toBe('مسار');
    });

    it('drops the isolate marks for searching', () => {
      expect(plainText(elementName('ar', { type: 'box', code: '1-4/3' }))).toBe('بوكس 1-4/3');
    });
  });
});
