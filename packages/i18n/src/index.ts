import ar from './locales/ar.json' with { type: 'json' };
import en from './locales/en.json' with { type: 'json' };
import fr from './locales/fr.json' with { type: 'json' };

export const LOCALES = ['ar', 'en', 'fr'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'ar';

export type Messages = typeof ar;
export const messages: Record<Locale, Messages> = { ar, en, fr };

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

export function directionOf(locale: Locale): 'rtl' | 'ltr' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}

type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];
export type MessageKey = Leaves<Messages>;

/** Looks up a dotted key and fills `{param}` placeholders. Falls back to the key itself. */
export function translate(
  locale: Locale,
  key: MessageKey,
  params: Record<string, string | number> = {},
): string {
  const template = key
    .split('.')
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      messages[locale],
    );
  if (typeof template !== 'string') return key;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** Wraps codes, numbers and coordinates so they stay left-to-right inside RTL text. */
export function ltr(value: string | number): string {
  return `⁦${value}⁩`;
}

/** What names an element on screen (ADR-091); structural, so each app passes its own shape. */
export interface ElementNameInput {
  type: string;
  code: string | null;
  /** A route's design length in metres (decimal text). */
  lengthM?: string | null | undefined;
  /** A route's end codes (`RouteEnds` of @ftth/shared); absent from an older server. */
  routeEnds?: { fromCode: string | null; toCode: string | null } | null | undefined;
}

/**
 * An element's name (ADR-091): its type, then its code kept left-to-right («بوكس 1-4/3»). A route
 * has no code: «مسار من 1-4 إلى 1-4/3 · 85 م» from the codes at its ends («…» where there is
 * none) and its design length in whole metres. Without a code, the type alone.
 */
export function elementName(locale: Locale, element: ElementNameInput): string {
  const types: Record<string, string> = messages[locale].featureType;
  const typeName = types[element.type] ?? element.type;
  if (element.type === 'route' && element.routeEnds) {
    const end = (code: string | null): string =>
      code === null || code.trim() === '' ? translate(locale, 'elementName.noEnd') : ltr(code);
    const ends = { from: end(element.routeEnds.fromCode), to: end(element.routeEnds.toCode) };
    const metres =
      element.lengthM === null || element.lengthM === undefined
        ? Number.NaN
        : Math.round(Number(element.lengthM));
    return Number.isFinite(metres)
      ? translate(locale, 'elementName.route', { ...ends, length: metres })
      : translate(locale, 'elementName.routeNoLength', ends);
  }
  return element.code ? `${typeName} ${ltr(element.code)}` : typeName;
}

/** A name or sentence without the isolate marks of `ltr`, for searching and comparing. */
export function plainText(value: string): string {
  return value.replace(/[\u2066-\u2069]/g, '');
}
