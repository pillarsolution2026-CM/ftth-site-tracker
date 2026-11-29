import { Module, type Provider } from '@nestjs/common';
import type { ApiEnv } from '@ftth/shared';
import { systemClock, uuidGenerator } from '../../common/clock.js';
import { PermissionGuard } from '../../common/permission.guard.js';
import { APP_ENV } from '../../config/config.module.js';
import { DB, type Database } from '../../db/db.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import type { CertificateUnitOfWork } from './application/certificate.ports.js';
import { ClientCertificateUseCases } from './application/certificate.use-cases.js';
import { GetTakeoffUseCase } from './application/get-takeoff.use-case.js';
import type { InvoicedQuantitiesPort, TakeoffQueries } from './application/ports.js';
import {
  CERTIFICATE_UNIT_OF_WORK,
  INVOICED_QUANTITIES,
  TAKEOFF_QUERIES,
} from './finance.tokens.js';
import { DrizzleCertificateUnitOfWork } from './infrastructure/drizzle-certificate.repository.js';
import { DrizzleInvoicedQuantities } from './infrastructure/drizzle-invoiced-quantities.js';
import { DrizzleTakeoffQueries } from './infrastructure/drizzle-takeoff.queries.js';
import { CertificatesController } from './interface/certificates.controller.js';
import { TakeoffController } from './interface/takeoff.controller.js';

const providers: Provider[] = [
  PermissionGuard,
  {
    provide: TAKEOFF_QUERIES,
    inject: [DB],
    useFactory: (db: Database) => new DrizzleTakeoffQueries(db),
  },
  // ADR-063 part 4: the issued client certificates (latest version of each).
  {
    provide: INVOICED_QUANTITIES,
    inject: [DB],
    useFactory: (db: Database) => new DrizzleInvoicedQuantities(db),
  },
  {
    provide: GetTakeoffUseCase,
    inject: [TAKEOFF_QUERIES, INVOICED_QUANTITIES],
    useFactory: (queries: TakeoffQueries, invoiced: InvoicedQuantitiesPort) =>
      new GetTakeoffUseCase(queries, invoiced),
  },
  {
    provide: CERTIFICATE_UNIT_OF_WORK,
    inject: [DB, APP_ENV],
    // The line review's per-project lock and timeout (ADR-063: decisions and certificates).
    useFactory: (db: Database, env: ApiEnv) =>
      new DrizzleCertificateUnitOfWork(db, env.SYNC_LOCK_TIMEOUT_MS),
  },
  {
    provide: ClientCertificateUseCases,
    inject: [CERTIFICATE_UNIT_OF_WORK],
    useFactory: (uow: CertificateUnitOfWork) =>
      new ClientCertificateUseCases(uow, systemClock, uuidGenerator),
  },
];

/** Phase 5: takeoff, client certificates and invoices (ADR-063). */
@Module({
  imports: [IdentityModule],
  controllers: [TakeoffController, CertificatesController],
  providers,
})
export class FinanceModule {}
