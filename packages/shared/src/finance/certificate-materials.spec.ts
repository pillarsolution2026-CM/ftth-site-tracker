import { describe, expect, it } from 'vitest';
import { certificateMaterialRows } from './certificate-materials.js';

const line = (nameKey: string, kind: 'abf' | 'bundle' | 'box', quantity: string, unit = 'متر') => ({
  nameKey,
  name: nameKey.toUpperCase(),
  unit,
  kind,
  quantity,
});

describe('certificateMaterialRows', () => {
  it('sums a name and unit exactly, in the order of the kinds', () => {
    expect(
      certificateMaterialRows([
        line('box 8', 'box', '1', 'عدد'),
        line('abf 4', 'abf', '0.1'),
        line('bundle', 'bundle', '3'),
        line('abf 4', 'abf', '0.2'),
        line('abf 12', 'abf', '5'),
        line('abf 4', 'abf', '7', 'عدد'),
      ]).map((row) => [row.name, row.unit, row.quantity]),
    ).toEqual([
      ['BUNDLE', 'متر', '3'],
      ['ABF 4', 'متر', '0.3'],
      ['ABF 12', 'متر', '5'],
      ['ABF 4', 'عدد', '7'],
      ['BOX 8', 'عدد', '1'],
    ]);
    expect(certificateMaterialRows([])).toEqual([]);
  });
});
