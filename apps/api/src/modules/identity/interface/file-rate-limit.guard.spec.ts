import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { FixedWindowRateLimiter } from '../application/fixed-window-rate-limiter.js';
import { FileRateLimitGuard } from './file-rate-limit.guard.js';

function context(sub: string | null, headers: Record<string, string>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ auth: sub ? { sub } : undefined }),
      getResponse: () => ({ setHeader: (name: string, value: string) => (headers[name] = value) }),
    }),
  } as unknown as ExecutionContext;
}

describe('FileRateLimitGuard', () => {
  const limiter = () => new FixedWindowRateLimiter({ now: () => new Date(1_000_000) }, 60_000);

  it('lets a user through up to the limit, then answers 429 with Retry-After', () => {
    const guard = new FileRateLimitGuard(limiter(), 2);
    const headers: Record<string, string> = {};
    expect(guard.canActivate(context('u1', headers))).toBe(true);
    expect(guard.canActivate(context('u1', headers))).toBe(true);
    expect(() => guard.canActivate(context('u1', headers))).toThrowError(
      expect.objectContaining({ code: 'RATE_LIMITED' }),
    );
    expect(Number(headers['Retry-After'])).toBeGreaterThanOrEqual(1);
  });

  it('counts each user on their own', () => {
    const guard = new FileRateLimitGuard(limiter(), 1);
    expect(guard.canActivate(context('u1', {}))).toBe(true);
    expect(guard.canActivate(context('u2', {}))).toBe(true);
  });

  it('needs a signed-in user', () => {
    const guard = new FileRateLimitGuard(limiter(), 1);
    expect(() => guard.canActivate(context(null, {}))).toThrowError(
      expect.objectContaining({ code: 'TOKEN_INVALID' }),
    );
  });
});
