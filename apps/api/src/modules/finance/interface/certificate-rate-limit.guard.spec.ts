import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { FixedWindowRateLimiter } from '../../identity/application/fixed-window-rate-limiter.js';
import { CertificateRateLimitGuard } from './certificate-rate-limit.guard.js';

const headers: Record<string, string> = {};
const contextFor = (auth?: { sub: string }) =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({ auth }),
      getResponse: () => ({ setHeader: (name: string, value: string) => (headers[name] = value) }),
    }),
  }) as unknown as ExecutionContext;

describe('CertificateRateLimitGuard', () => {
  it('counts per user, answers 429 over the budget and refuses a request with no user', () => {
    const guard = new CertificateRateLimitGuard(
      new FixedWindowRateLimiter({ now: () => new Date(0) }, 60_000),
      1,
    );
    expect(guard.canActivate(contextFor({ sub: 'u1' }))).toBe(true);
    expect(() => guard.canActivate(contextFor({ sub: 'u1' }))).toThrow(
      expect.objectContaining({ code: 'RATE_LIMITED' }),
    );
    expect(headers['Retry-After']).toBe('60');
    expect(guard.canActivate(contextFor({ sub: 'u2' }))).toBe(true);
    expect(() => guard.canActivate(contextFor())).toThrow(
      expect.objectContaining({ code: 'TOKEN_INVALID' }),
    );
  });
});
