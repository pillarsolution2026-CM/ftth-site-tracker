import { describe, expect, it } from 'vitest';
import {
  cairoDateTimeByRule,
  cairoDateTimeOf,
  cairoDayByRule,
  shiftDay,
  workDayOf,
} from './work-date.js';

describe('workDayOf (ADR-057, Africa/Cairo)', () => {
  it('reads the day in Cairo, not in UTC', () => {
    // 23:30 UTC on the 10th is already the 11th in Cairo (UTC+2 in November).
    expect(workDayOf(new Date('2026-11-10T23:30:00Z'))).toBe('2026-11-11');
    expect(workDayOf(new Date('2026-11-10T21:30:00Z'))).toBe('2026-11-10');
  });

  it('keeps 1 a.m. Cairo on the new day', () => {
    expect(workDayOf(new Date('2026-11-11T01:00:00+02:00'))).toBe('2026-11-11');
  });
});

describe('cairoDayByRule (phones without Intl time zones)', () => {
  it('matches Intl for every hour of 2024 to 2027, summer time included', () => {
    const misses: string[] = [];
    for (let t = Date.UTC(2024, 0, 1); t < Date.UTC(2028, 0, 1); t += 3_600_000) {
      const instant = new Date(t);
      if (cairoDayByRule(instant) !== workDayOf(instant)) misses.push(instant.toISOString());
    }
    expect(misses).toEqual([]);
  });
});

describe('shiftDay', () => {
  it('moves across month and year ends', () => {
    expect(shiftDay('2026-11-01', -1)).toBe('2026-10-31');
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDay('2028-03-01', -1)).toBe('2028-02-29');
  });
});

describe('cairoDateTimeOf (user test 2026-12-23, item 14)', () => {
  it('shows the Cairo time, not the UTC time', () => {
    // December: UTC+2. 15:22 UTC was 17:22 in Cairo.
    expect(cairoDateTimeOf('2026-12-23T15:22:41.123Z')).toBe('2026-12-23 17:22');
    expect(cairoDateTimeOf(new Date('2026-12-23T15:22:00Z'))).toBe('2026-12-23 17:22');
  });

  it('moves to the next day after 22:00 UTC, and writes midnight as 00', () => {
    expect(cairoDateTimeOf('2026-11-10T22:05:00Z')).toBe('2026-11-11 00:05');
  });

  it('uses summer time (UTC+3) in July', () => {
    expect(cairoDateTimeOf('2026-07-01T09:00:00Z')).toBe('2026-07-01 12:00');
  });

  it('keeps a text that is no time as it is', () => {
    expect(cairoDateTimeOf('not a time')).toBe('not a time');
  });

  it('the rule without Intl gives the same minute every hour of 2025 to 2027', () => {
    const misses: string[] = [];
    for (let t = Date.UTC(2025, 0, 1, 0, 17); t < Date.UTC(2028, 0, 1); t += 3_600_000) {
      const instant = new Date(t);
      if (cairoDateTimeByRule(instant) !== cairoDateTimeOf(instant)) {
        misses.push(instant.toISOString());
      }
    }
    expect(misses).toEqual([]);
  });
});
