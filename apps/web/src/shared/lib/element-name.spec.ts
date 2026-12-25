import { describe, expect, it } from 'vitest';
import { ltr } from '@ftth/i18n';
import { byOptionElementOrder, optionElementName } from './element-name';

const route = (fromCode: string | null, toCode: string | null) => ({
  featureType: 'route',
  featureCode: null,
  lengthM: '120.4',
  routeEnds: { fromCode, toCode },
});

describe('certificate option element names (ADR-091)', () => {
  it('names a joint by type and code, and a route by its ends and length', () => {
    expect(optionElementName('ar', { featureType: 'joint', featureCode: 'J1' })).toBe(
      `وصلة ${ltr('J1')}`,
    );
    expect(optionElementName('ar', route('1-4', null))).toBe(`مسار من ${ltr('1-4')} إلى … · 120 م`);
  });

  it('orders by type, then codes as numbers', () => {
    const list = [
      route('J10', 'J2'),
      { featureType: 'joint', featureCode: 'J10' },
      route('J2', 'J10'),
      { featureType: 'joint', featureCode: 'J2' },
    ];
    expect([...list].sort(byOptionElementOrder)).toEqual([
      { featureType: 'joint', featureCode: 'J2' },
      { featureType: 'joint', featureCode: 'J10' },
      route('J2', 'J10'),
      route('J10', 'J2'),
    ]);
  });
});
