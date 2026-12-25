import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import type { Locale } from '@ftth/i18n';
import { LocaleProvider } from '@/shared/i18n/locale-provider';
import { LineDimensionsText } from './line-dimensions';
import { UpdateElement } from './update-element';
import { dimensionsText, isPlanningUpdate } from '../model/update-display';

const FEATURE = '0f8fad5b-d9cb-469f-a165-70867728950e';
const wrap = (ui: ReactElement, locale: Locale = 'en') =>
  render(<LocaleProvider locale={locale}>{ui}</LocaleProvider>);

describe('UpdateElement', () => {
  it('shows the feature type of an element update without a code', () => {
    wrap(<UpdateElement update={{ featureId: FEATURE, featureType: 'box', featureCode: null }} />);
    expect(screen.getByText('Box')).toBeInTheDocument();
  });

  // ADR-091 (user test item 10): the type before the code, the code kept left-to-right.
  it('names an element by its type and code', () => {
    wrap(
      <UpdateElement update={{ featureId: FEATURE, featureType: 'box', featureCode: '1-4/3' }} />,
      'ar',
    );
    expect(screen.getByText('بوكس \u20661-4/3\u2069')).toBeInTheDocument();
  });

  it('names a route by the codes at its ends and its length', () => {
    wrap(
      <UpdateElement
        update={{
          featureId: FEATURE,
          featureType: 'route',
          featureCode: null,
          featureLengthM: '68.2',
          routeEnds: { fromCode: '1-4', toCode: '1-4/2' },
        }}
      />,
      'ar',
    );
    expect(
      screen.getByText('مسار من \u20661-4\u2069 إلى \u20661-4/2\u2069 · 68 م'),
    ).toBeInTheDocument();
  });

  it('shows the planning label for an update with no feature', () => {
    wrap(
      <UpdateElement update={{ featureId: null, featureType: null, featureCode: null }} />,
      'ar',
    );
    expect(screen.getByText('التخطيط')).toBeInTheDocument();
    expect(isPlanningUpdate({ featureId: null })).toBe(true);
    expect(isPlanningUpdate({ featureId: FEATURE })).toBe(false);
  });
});

describe('LineDimensionsText', () => {
  const dims = { lengthM: '10', widthM: '0.35', depthM: '0.9' };

  it('shows L × W × D = quantity m3 with the numbers left-to-right', () => {
    wrap(<LineDimensionsText dimensions={dims} quantity="3.15" />, 'ar');
    const numbers = screen.getByText('10 × 0.35 × 0.9 = 3.15');
    expect(numbers.closest('bdi')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText(/م3/)).toBeInTheDocument();
    expect(dimensionsText(dims)).toBe('10 × 0.35 × 0.9');
  });

  it('shows nothing for a line without dimensions', () => {
    const { container } = wrap(<LineDimensionsText dimensions={null} quantity="3.15" />);
    expect(container).toBeEmptyDOMElement();
  });
});
