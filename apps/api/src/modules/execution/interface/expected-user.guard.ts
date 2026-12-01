import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { EXPECTED_USER_HEADER, SESSION_CHANGED } from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { AuthenticatedRequest } from '../../identity/interface/auth-request.js';

/**
 * ADR-069: a queued operation says who recorded it (`x-expected-user`). When the signed-in user
 * is somebody else (another person signed in on the same browser) the request is refused with
 * 409 CONFLICT / SESSION_CHANGED before any body is read or anything is written. Absent header:
 * unchanged (the phone does not send it). A malformed or repeated header counts as a mismatch.
 * Use after JwtAuthGuard.
 */
@Injectable()
export class ExpectedUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers[EXPECTED_USER_HEADER];
    if (header === undefined) return true;
    const sub = request.auth?.sub;
    if (typeof header === 'string' && sub && header.toLowerCase() === sub.toLowerCase()) {
      return true;
    }
    throw new AppError('CONFLICT', 'Another user is signed in', { reason: SESSION_CHANGED });
  }
}
