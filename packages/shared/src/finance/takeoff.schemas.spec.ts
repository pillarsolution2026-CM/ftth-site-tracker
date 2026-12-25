import { describe, expect, it } from 'vitest';
import { takeoffRowHasWork } from './takeoff.schemas.js';

const zero = { executed: '0', accepted: '0', invoiced: '0', clientCutOpen: '0' };

describe('takeoffRowHasWork (user test 2026-12-23, item 21)', () => {
  it('a row with nothing recorded, accepted, invoiced or cut has no work', () => {
    expect(takeoffRowHasWork(zero)).toBe(false);
    expect(takeoffRowHasWork({ ...zero, executed: '0.0000' })).toBe(false);
  });

  it('any of the four figures above zero is work', () => {
    expect(takeoffRowHasWork({ ...zero, executed: '0.0001' })).toBe(true);
    expect(takeoffRowHasWork({ ...zero, accepted: '3' })).toBe(true);
    expect(takeoffRowHasWork({ ...zero, invoiced: '12.5' })).toBe(true);
    expect(takeoffRowHasWork({ ...zero, clientCutOpen: '1' })).toBe(true);
  });
});
