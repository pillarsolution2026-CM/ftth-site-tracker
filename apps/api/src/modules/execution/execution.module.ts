import {
  Inject,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
  type Provider,
} from '@nestjs/common';
import type { ApiEnv } from '@ftth/shared';
import { APP_ENV } from '../../config/config.module.js';
import { FixedWindowRateLimiter } from '../identity/application/fixed-window-rate-limiter.js';
import { systemClock, uuidGenerator, type Clock } from '../../common/clock.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../common/object-storage.port.js';
import { PermissionGuard } from '../../common/permission.guard.js';
import { DB, type Database } from '../../db/db.module.js';
import { AsBuiltModule } from '../asbuilt/asbuilt.module.js';
import { ASBUILT_EDIT_FEED, ASBUILT_STATE_READER } from '../asbuilt/asbuilt.tokens.js';
import type { AsBuiltEditFeed, AsBuiltStateReader } from '../asbuilt/application/ports.js';
import { IdentityModule } from '../identity/identity.module.js';
import {
  GetElementGroupsUseCase,
  ReplaceElementGroupsUseCase,
} from './application/element-groups.use-cases.js';
import type { LineReviewUnitOfWork } from './application/line-review.ports.js';
import {
  CorrectReturnedLineUseCase,
  ReviewLinesUseCase,
} from './application/line-review.use-cases.js';
import { GetDrawingBackgroundUseCase } from './application/drawing-background.use-cases.js';
import { Phase2UnavailableCapabilities } from './application/phase2-capabilities.js';
import {
  DiscardIdleUploadsUseCase,
  GetPhotoUploadStatusUseCase,
  PutPhotoChunkUseCase,
} from './application/photo-upload.use-cases.js';
import type {
  ElementGroupAdmin,
  ExecutionCapabilities,
  ExecutionReadQueries,
  ExecutionUnitOfWork,
  PhotoUploadUnitOfWork,
  UpdateListQueries,
} from './application/ports.js';
import { PushSyncUseCase } from './application/push-sync.use-case.js';
import { GetUpdatePhotoUseCase, ListUpdatesUseCase } from './application/update-list.use-cases.js';
import {
  GetOfflineBundleUseCase,
  GetRevisionViewUseCase,
  GetSyncChangesUseCase,
} from './application/sync-queries.use-cases.js';
import {
  ELEMENT_GROUP_ADMIN,
  EXECUTION_CAPABILITIES,
  EXECUTION_CLOCK,
  EXECUTION_READ_QUERIES,
  EXECUTION_UNIT_OF_WORK,
  LINE_REVIEW_UNIT_OF_WORK,
  PHOTO_UPLOAD_UNIT_OF_WORK,
  SYNC_RATE_LIMITER,
  SYNC_RATE_LIMITS,
  UPDATE_LIST_QUERIES,
} from './execution.tokens.js';
import { DrizzleElementGroupAdmin } from './infrastructure/drizzle-element-group-admin.js';
import { DrizzleExecutionReadQueries } from './infrastructure/drizzle-execution-read.queries.js';
import { DrizzleExecutionUnitOfWork } from './infrastructure/drizzle-execution.repository.js';
import { DrizzleLineReviewUnitOfWork } from './infrastructure/drizzle-line-review.repository.js';
import { DrizzlePhotoUploadUnitOfWork } from './infrastructure/drizzle-photo-upload.repository.js';
import { DrizzleUpdateListQueries } from './infrastructure/drizzle-update-list.queries.js';
import { AdminElementGroupsController } from './interface/admin-element-groups.controller.js';
import { ExecutionReviewController } from './interface/execution-review.controller.js';
import { ExecutionUpdatesController } from './interface/execution-updates.controller.js';
import { SyncController } from './interface/sync.controller.js';
import { SyncRateLimitGuard, type SyncRateLimits } from './interface/sync-rate-limit.guard.js';

const providers: Provider[] = [
  PermissionGuard,
  SyncRateLimitGuard,
  {
    provide: SYNC_RATE_LIMITER,
    useFactory: () => new FixedWindowRateLimiter(systemClock, 60_000),
  },
  {
    provide: SYNC_RATE_LIMITS,
    inject: [APP_ENV],
    useFactory: (env: ApiEnv): SyncRateLimits => ({
      sync: env.SYNC_RATE_LIMIT,
      upload: env.SYNC_UPLOAD_RATE_LIMIT,
    }),
  },
  { provide: EXECUTION_CLOCK, useValue: systemClock },
  // Phase 2 replaces this provider with one backed by type_rules (ADR-023).
  { provide: EXECUTION_CAPABILITIES, useClass: Phase2UnavailableCapabilities },
  {
    provide: EXECUTION_UNIT_OF_WORK,
    inject: [DB, APP_ENV],
    useFactory: (db: Database, env: ApiEnv) =>
      new DrizzleExecutionUnitOfWork(db, env.SYNC_LOCK_TIMEOUT_MS),
  },
  {
    provide: EXECUTION_READ_QUERIES,
    inject: [DB],
    useFactory: (db: Database) => new DrizzleExecutionReadQueries(db),
  },
  {
    provide: ELEMENT_GROUP_ADMIN,
    inject: [DB],
    useFactory: (db: Database) => new DrizzleElementGroupAdmin(db),
  },
  {
    provide: GetElementGroupsUseCase,
    inject: [ELEMENT_GROUP_ADMIN],
    useFactory: (admin: ElementGroupAdmin) => new GetElementGroupsUseCase(admin),
  },
  {
    provide: ReplaceElementGroupsUseCase,
    inject: [ELEMENT_GROUP_ADMIN, EXECUTION_CLOCK, GetElementGroupsUseCase],
    useFactory: (admin: ElementGroupAdmin, clock: Clock, get: GetElementGroupsUseCase) =>
      new ReplaceElementGroupsUseCase(admin, clock, get),
  },
  {
    provide: PHOTO_UPLOAD_UNIT_OF_WORK,
    inject: [DB],
    useFactory: (db: Database) => new DrizzlePhotoUploadUnitOfWork(db),
  },
  {
    provide: PushSyncUseCase,
    inject: [EXECUTION_UNIT_OF_WORK, EXECUTION_CAPABILITIES, EXECUTION_CLOCK],
    useFactory: (uow: ExecutionUnitOfWork, caps: ExecutionCapabilities, clock: Clock) =>
      new PushSyncUseCase(uow, caps, clock, uuidGenerator),
  },
  {
    provide: GetOfflineBundleUseCase,
    inject: [EXECUTION_READ_QUERIES, EXECUTION_CAPABILITIES, EXECUTION_CLOCK, ASBUILT_STATE_READER],
    useFactory: (
      queries: ExecutionReadQueries,
      caps: ExecutionCapabilities,
      clock: Clock,
      asBuilt: AsBuiltStateReader,
    ) => new GetOfflineBundleUseCase(queries, caps, clock, asBuilt),
  },
  {
    provide: GetRevisionViewUseCase,
    inject: [EXECUTION_READ_QUERIES, OBJECT_STORAGE],
    useFactory: (queries: ExecutionReadQueries, storage: ObjectStorage) =>
      new GetRevisionViewUseCase(queries, storage),
  },
  {
    provide: GetSyncChangesUseCase,
    inject: [EXECUTION_READ_QUERIES, EXECUTION_CLOCK, ASBUILT_EDIT_FEED],
    useFactory: (queries: ExecutionReadQueries, clock: Clock, feed: AsBuiltEditFeed) =>
      new GetSyncChangesUseCase(queries, clock, feed),
  },
  {
    provide: GetDrawingBackgroundUseCase,
    inject: [EXECUTION_READ_QUERIES, OBJECT_STORAGE],
    useFactory: (queries: ExecutionReadQueries, storage: ObjectStorage) =>
      new GetDrawingBackgroundUseCase(queries, storage),
  },
  {
    provide: GetPhotoUploadStatusUseCase,
    inject: [PHOTO_UPLOAD_UNIT_OF_WORK],
    useFactory: (uow: PhotoUploadUnitOfWork) => new GetPhotoUploadStatusUseCase(uow),
  },
  {
    provide: PutPhotoChunkUseCase,
    inject: [PHOTO_UPLOAD_UNIT_OF_WORK, OBJECT_STORAGE, EXECUTION_CLOCK, APP_ENV],
    useFactory: (uow: PhotoUploadUnitOfWork, storage: ObjectStorage, clock: Clock, env: ApiEnv) =>
      new PutPhotoChunkUseCase(uow, storage, clock, env.SYNC_UPLOAD_BACKLOG_MB * 1024 * 1024),
  },
  // ADR-059: the read-only web list of recorded updates.
  {
    provide: UPDATE_LIST_QUERIES,
    inject: [DB],
    useFactory: (db: Database) => new DrizzleUpdateListQueries(db),
  },
  {
    provide: ListUpdatesUseCase,
    inject: [UPDATE_LIST_QUERIES],
    useFactory: (queries: UpdateListQueries) => new ListUpdatesUseCase(queries),
  },
  {
    provide: GetUpdatePhotoUseCase,
    inject: [UPDATE_LIST_QUERIES, OBJECT_STORAGE],
    useFactory: (queries: UpdateListQueries, storage: ObjectStorage) =>
      new GetUpdatePhotoUseCase(queries, storage),
  },
  // ADR-063: per-line QC review and the supervisor's correction of a returned line.
  {
    provide: LINE_REVIEW_UNIT_OF_WORK,
    inject: [DB, APP_ENV],
    useFactory: (db: Database, env: ApiEnv) =>
      new DrizzleLineReviewUnitOfWork(db, env.SYNC_LOCK_TIMEOUT_MS),
  },
  {
    provide: ReviewLinesUseCase,
    inject: [LINE_REVIEW_UNIT_OF_WORK, EXECUTION_CLOCK],
    useFactory: (uow: LineReviewUnitOfWork, clock: Clock) => new ReviewLinesUseCase(uow, clock),
  },
  {
    provide: CorrectReturnedLineUseCase,
    inject: [LINE_REVIEW_UNIT_OF_WORK, EXECUTION_CLOCK],
    useFactory: (uow: LineReviewUnitOfWork, clock: Clock) =>
      new CorrectReturnedLineUseCase(uow, clock, uuidGenerator),
  },
  {
    provide: DiscardIdleUploadsUseCase,
    inject: [PHOTO_UPLOAD_UNIT_OF_WORK, EXECUTION_CLOCK, APP_ENV],
    useFactory: (uow: PhotoUploadUnitOfWork, clock: Clock, env: ApiEnv) =>
      new DiscardIdleUploadsUseCase(uow, clock, env.SYNC_STALE_UPLOAD_HOURS * 3_600_000),
  },
];

/** Phase 3: offline execution updates, idempotent sync and resumable photos (ADR-024). */
@Module({
  imports: [IdentityModule, AsBuiltModule],
  controllers: [
    SyncController,
    ExecutionUpdatesController,
    ExecutionReviewController,
    AdminElementGroupsController,
  ],
  providers,
  // The cabinet materials route (ADR-065) counts on the same per-user budget.
  exports: [SYNC_RATE_LIMITER, SYNC_RATE_LIMITS],
})
export class ExecutionModule implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ExecutionModule.name);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    @Inject(DiscardIdleUploadsUseCase) private readonly discardIdle: DiscardIdleUploadsUseCase,
  ) {}

  /** Hourly sweep of abandoned partial uploads (security review M3). */
  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      this.discardIdle
        .execute()
        .then((count) => {
          if (count > 0) this.logger.log(`Discarded ${count} idle photo upload(s)`);
        })
        .catch((error: unknown) => this.logger.error(`Idle upload sweep failed: ${String(error)}`));
    }, 3_600_000);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
