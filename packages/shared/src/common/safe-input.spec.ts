import { describe, expect, it } from 'vitest';
import { DateInputSchema, freeText, IdInputSchema, isPrintableLine } from './safe-input.js';

describe('safe input', () => {
  it('reads ids in one case', () => {
    const id = 'ABCDEF00-0000-4000-8000-000000000001';
    expect(IdInputSchema.parse(id)).toBe(id.toLowerCase());
  });

  it('refuses text PostgreSQL cannot store and keeps new lines', () => {
    const text = freeText(20);
    expect(text.safeParse('a\u0000b').success).toBe(false);
    expect(text.safeParse('a\ud800b').success).toBe(false);
    expect(text.safeParse('a\nb 😀').success).toBe(true);
  });

  it('refuses control characters in a printed line', () => {
    expect(isPrintableLine('12-a')).toBe(true);
    expect(isPrintableLine('a\u000bb')).toBe(false);
    expect(isPrintableLine('a\nb')).toBe(false);
  });

  it('keeps dates in range', () => {
    expect(DateInputSchema.safeParse('0000-01-01').success).toBe(false);
    expect(DateInputSchema.safeParse('2026-12-01').success).toBe(true);
  });
});
