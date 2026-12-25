import { clockText } from './clock-text';

describe('clockText (user test item 31)', () => {
  const now = new Date('2026-12-23T16:00:00Z'); // 18:00 in Cairo

  it('shows the Cairo time in 24-hour digits on the same day, no «PM»', () => {
    expect(clockText('2026-12-23T14:46:47.120Z', now)).toBe('16:46');
  });

  it('adds the date on another Cairo day', () => {
    expect(clockText('2026-12-22T21:30:00Z', now)).toBe('2026-12-22 23:30');
    // 22:30 UTC is already the next day in Cairo.
    expect(clockText('2026-12-23T22:30:00Z', now)).toBe('2026-12-24 00:30');
  });
});
