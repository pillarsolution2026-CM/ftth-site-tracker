import { unitText } from './unit-text';

describe('unitText (owner trial 2026-12-07)', () => {
  it('folds the line breaks of the Excel cell and isolates the unit', () => {
    expect(unitText('BULDING\n\n(more than 8 unit/flat per building)')).toBe(
      '\u2068BULDING (more than 8 unit/flat per building)\u2069',
    );
    expect(unitText(' عدد ')).toBe('\u2068عدد\u2069');
  });

  it('shows a dash for no unit', () => {
    expect(unitText(null)).toBe('—');
    expect(unitText(undefined)).toBe('—');
    expect(unitText('  \n ')).toBe('—');
  });
});
