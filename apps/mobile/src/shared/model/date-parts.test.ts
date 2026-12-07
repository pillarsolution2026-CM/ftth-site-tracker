import { changePart, clampDate, daysInMonth, joinDate, splitDate, yearChoices } from './date-parts';

describe('date parts', () => {
  it('knows month lengths, leap years included', () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 12)).toBe(31);
  });

  it('splits only real days', () => {
    expect(splitDate('2026-12-06')).toEqual({ year: 2026, month: 12, day: 6 });
    expect(splitDate('2026-02-30')).toBeNull();
    expect(splitDate('')).toBeNull();
  });

  it('keeps the day real when the month changes', () => {
    expect(joinDate({ year: 2026, month: 4, day: 31 })).toBe('2026-04-30');
    expect(changePart({ year: 2026, month: 1, day: 31 }, 'month', 2)).toBe('2026-02-28');
  });

  it('never goes past the limits', () => {
    expect(clampDate('2026-12-10', undefined, '2026-12-07')).toBe('2026-12-07');
    expect(changePart({ year: 2026, month: 12, day: 1 }, 'day', 20, { max: '2026-12-07' })).toBe(
      '2026-12-07',
    );
    expect(changePart({ year: 2026, month: 12, day: 1 }, 'year', 2020, { min: '2025-01-01' })).toBe(
      '2025-01-01',
    );
  });

  it('offers years around the current one, within the limits', () => {
    expect(yearChoices(2026)).toHaveLength(21);
    expect(yearChoices(2026, { max: '2026-12-07' }).at(-1)).toBe(2026);
    expect(yearChoices(2026, { max: '2026-12-07' })[0]).toBe(2016);
  });
});
