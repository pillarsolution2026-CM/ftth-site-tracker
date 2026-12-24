import { describe, expect, it } from 'vitest';
import { pointName } from '../../finance/domain/takeoff-sheets.js';
import { boxLabel } from './box-label.js';

const nameOf = (code: string | null, readingNumber: string | null) =>
  boxLabel(
    pointName({ featureType: 'box', code, readingNumber, readingName: null, readingType: null }),
    code,
  );

describe('the box label of the cross-connection sheet and the ports refusal (ADR-086)', () => {
  it('names the box by its drawing reading, then by the code the supervisor picks it by', () => {
    expect(nameOf('1-4/1', '1')).toBe('Box 1 (1-4/1)');
    expect(nameOf(' 1-4/12 ', '12')).toBe('Box 12 (1-4/12)');
  });

  it('keeps the reading alone when the box has no code', () => {
    expect(nameOf(null, '3')).toBe('Box 3');
    expect(nameOf('  ', '3')).toBe('Box 3');
  });

  it('does not repeat the code of a box with no reading', () => {
    expect(nameOf('1-4/5', null)).toBe('1-4/5');
  });
});
