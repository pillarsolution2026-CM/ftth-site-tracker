import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { AppError } from '../../../common/app-error.js';
import type { FixedWindowRateLimiter } from '../../identity/application/fixed-window-rate-limiter.js';
import type { AuthenticatedRequest } from '../../identity/interface/auth-request.js';
import { CERTIFICATE_RATE_LIMIT, CERTIFICATE_RATE_LIMITER } from '../finance.tokens.js';

/**
 * Per-user fixed window over the client certificate routes (security review of ADR-097): they
 * build the state of every drawing they touch, the writes under the project lock. Same budget as
 * the sync routes (`SYNC_RATE_LIMIT`), counted separately. Use after JwtAuthGuard.
 */
@Injectable()
export class CertificateRateLimitGuard implements CanActivate {
  constructor(
    @Inject(CERTIFICATE_RATE_LIMITER) private readonly limiter: FixedWindowRateLimiter,
    @Inject(CERTIFICATE_RATE_LIMIT) private readonly limit: number,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    if (!request.auth) throw new AppError('TOKEN_INVALID', 'Authentication required');
    const decision = this.limiter.hit(`certificate:${request.auth.sub}`, this.limit);
    if (decision.allowed) return true;
    http.getResponse<Response>().setHeader('Retry-After', String(decision.retryAfterSeconds));
    throw new AppError('RATE_LIMITED');
  }
}
