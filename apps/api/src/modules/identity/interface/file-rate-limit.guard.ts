import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { AppError } from '../../../common/app-error.js';
import type { FixedWindowRateLimiter } from '../application/fixed-window-rate-limiter.js';
import type { AuthenticatedRequest } from './auth-request.js';

export const FILE_RATE_LIMITER = 'FILE_RATE_LIMITER';
export const FILE_RATE_LIMIT = 'FILE_RATE_LIMIT';

/**
 * ADR-069: per-user fixed window over the routes that parse an upload on the server, build an
 * export or convert to PDF (all of them share one budget, `FILE_RATE_LIMIT` per minute). Use
 * after JwtAuthGuard. 429 RATE_LIMITED + Retry-After.
 */
@Injectable()
export class FileRateLimitGuard implements CanActivate {
  constructor(
    @Inject(FILE_RATE_LIMITER) private readonly limiter: FixedWindowRateLimiter,
    @Inject(FILE_RATE_LIMIT) private readonly limit: number,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    if (!request.auth) throw new AppError('TOKEN_INVALID', 'Authentication required');
    const decision = this.limiter.hit(`file:${request.auth.sub}`, this.limit);
    if (decision.allowed) return true;
    http.getResponse<Response>().setHeader('Retry-After', String(decision.retryAfterSeconds));
    throw new AppError('RATE_LIMITED');
  }
}
