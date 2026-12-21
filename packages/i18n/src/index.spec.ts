import { describe, expect, it } from 'vitest';
import { directionOf, ltr, messages, translate } from './index.js';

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
    ];
    const pattern = new RegExp(`(?<!${letter})(?:${colloquial.join('|')})(?!${letter})`);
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
});
