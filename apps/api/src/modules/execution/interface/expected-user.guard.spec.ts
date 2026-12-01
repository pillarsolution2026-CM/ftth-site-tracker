import type { ExecutionContext } from '@nestjs/common';
import { EXPECTED_USER_HEADER, SESSION_CHANGED } from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import { ExpectedUserGuard } from './expected-user.guard.js';

const SUB = '3f0c9a52-6f0e-4f4a-9d8b-0a1b2c3d4e5f';
function ctx(headers: Record<string, string | string[]>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ auth: { sub: SUB }, headers }) }),
  } as unknown as ExecutionContext;
}
const guard = new ExpectedUserGuard();

describe('ExpectedUserGuard', () => {
  it('lets a request without the header through (the phone)', () => {
    expect(guard.canActivate(ctx({}))).toBe(true);
  });

  it('lets the same user through in any case', () => {
    expect(guard.canActivate(ctx({ [EXPECTED_USER_HEADER]: SUB.toUpperCase() }))).toBe(true);
  });

  it.each([
    ['another user', '00000000-0000-4000-8000-000000000009'],
    ['a malformed value', 'not-a-uuid'],
    ['an empty value', ''],
  ])('refuses %s with 409 SESSION_CHANGED', (_name, value) => {
    expect.assertions(2);
    try {
      guard.canActivate(ctx({ [EXPECTED_USER_HEADER]: value }));
    } catch (error) {
      expect(error).toMatchObject({ code: 'CONFLICT', details: { reason: SESSION_CHANGED } });
      expect((error as { httpStatus: number }).httpStatus).toBe(409);
    }
  });

  it('refuses a repeated header', () => {
    expect(() => guard.canActivate(ctx({ [EXPECTED_USER_HEADER]: [SUB, SUB] }))).toThrow();
  });
});
