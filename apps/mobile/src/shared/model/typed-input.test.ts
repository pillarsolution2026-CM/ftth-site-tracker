import { cleanDateInput, cleanWholeNumberInput, dateOrAsTyped } from './typed-input';

describe('cleanDateInput', () => {
  it.each([
    ['2026-12-06', '2026-12-06'],
    ['\u200E2026-12-06', '2026-12-06'], // a hidden direction mark from an RTL page
    ['\u200F2026-12-06\u200F', '2026-12-06'],
    ['\u202A2026-12-06\u202C', '2026-12-06'],
    ['\u20662026-12-06\u2069', '2026-12-06'],
    ['\uFEFF2026-12-06\u200B', '2026-12-06'],
    ['\u061C2026-12-06', '2026-12-06'],
    [' 2026-12-06\u00A0', '2026-12-06'],
    ['٢٠٢٦-١٢-٠٦', '2026-12-06'],
    ['۲۰۲۶-۱۲-۰۶', '2026-12-06'],
    ['2026–12–06', '2026-12-06'], // en dash
    ['2026—12—06', '2026-12-06'], // em dash
    ['2026‐12‐06', '2026-12-06'], // unicode hyphen
    ['2026−12−06', '2026-12-06'], // minus sign
    ['2026/12/06', '2026-12-06'],
    ['2026.12.06', '2026-12-06'],
    ['2026-12-6', '2026-12-06'],
    ['2026-1-6', '2026-01-06'],
  ])('reads %j as %s', (raw, expected) => {
    expect(cleanDateInput(raw)).toBe(expected);
  });

  it.each([
    ['06/12/2026'], // day first: ambiguous, never guessed
    ['06-12-2026'],
    ['2026-13-01'],
    ['2026-02-30'],
    ['2026-12'],
    ['abc'],
    [''],
  ])('refuses %j', (raw) => {
    expect(cleanDateInput(raw)).toBeNull();
  });
});

describe('cleanWholeNumberInput', () => {
  it.each([
    ['365', '365'],
    ['٣٦٥', '365'],
    ['۳۶۵', '365'],
    ['\u200F365\u200E', '365'],
    [' 365 ', '365'],
  ])('reads %j as %s', (raw, expected) => {
    expect(cleanWholeNumberInput(raw)).toBe(expected);
  });
});

describe('dateOrAsTyped', () => {
  it('cleans a date, keeps a bad one for the check, and empties a field of only marks', () => {
    expect(dateOrAsTyped('\u200E2026/12/6')).toBe('2026-12-06');
    expect(dateOrAsTyped(' 06/12/2026 ')).toBe('06/12/2026');
    expect(dateOrAsTyped('\u200E\u200F')).toBe('');
  });
});

describe('cleanDateInput while typing', () => {
  it('waits for two-digit month and day, still cleaning marks and digits', () => {
    expect(cleanDateInput('2026-10-3', { shortParts: false })).toBeNull();
    expect(cleanDateInput('\u200E٢٠٢٦/١٠/٣٠', { shortParts: false })).toBe('2026-10-30');
  });
});
