import { elementName, type Locale } from '@ftth/i18n';
import { compareElements, type CertificateOptionElement } from '@ftth/shared';

type OptionElement = Pick<
  CertificateOptionElement,
  'featureType' | 'featureCode' | 'lengthM' | 'routeEnds'
>;

/** A certificate option element by its name (ADR-091): «وصلة J1», a route by its ends and length. */
export const optionElementName = (locale: Locale, element: OptionElement): string =>
  elementName(locale, {
    type: element.featureType,
    code: element.featureCode,
    lengthM: element.lengthM,
    routeEnds: element.routeEnds,
  });

/** Option elements in reading order: by type, then codes as numbers; a route by its ends. */
export const byOptionElementOrder = (a: OptionElement, b: OptionElement): number =>
  compareElements(
    { type: a.featureType, code: a.featureCode, routeEnds: a.routeEnds },
    { type: b.featureType, code: b.featureCode, routeEnds: b.routeEnds },
  );
