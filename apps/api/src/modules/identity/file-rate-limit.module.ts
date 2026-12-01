import { Global, Module } from '@nestjs/common';
import type { ApiEnv } from '@ftth/shared';
import { systemClock } from '../../common/clock.js';
import { APP_ENV } from '../../config/config.module.js';
import { FixedWindowRateLimiter } from './application/fixed-window-rate-limiter.js';
import { FILE_RATE_LIMIT, FILE_RATE_LIMITER } from './interface/file-rate-limit.guard.js';

/** Global: one limiter for every controller that uses FileRateLimitGuard. */
@Global()
@Module({
  providers: [
    {
      provide: FILE_RATE_LIMITER,
      useFactory: () => new FixedWindowRateLimiter(systemClock, 60_000),
    },
    {
      provide: FILE_RATE_LIMIT,
      inject: [APP_ENV],
      useFactory: (env: ApiEnv) => env.FILE_RATE_LIMIT,
    },
  ],
  exports: [FILE_RATE_LIMITER, FILE_RATE_LIMIT],
})
export class FileRateLimitModule {}
