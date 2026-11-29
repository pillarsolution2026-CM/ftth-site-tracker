import { Module, type Provider } from '@nestjs/common';
import { PermissionGuard } from '../../common/permission.guard.js';
import { DB, type Database } from '../../db/db.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { GetTakeoffUseCase } from './application/get-takeoff.use-case.js';
import type { InvoicedQuantitiesPort, TakeoffQueries } from './application/ports.js';
import { INVOICED_QUANTITIES, TAKEOFF_QUERIES } from './finance.tokens.js';
import { DrizzleTakeoffQueries } from './infrastructure/drizzle-takeoff.queries.js';
import { ZeroInvoicedQuantities } from './infrastructure/zero-invoiced-quantities.js';
import { TakeoffController } from './interface/takeoff.controller.js';

const providers: Provider[] = [
  PermissionGuard,
  {
    provide: TAKEOFF_QUERIES,
    inject: [DB],
    useFactory: (db: Database) => new DrizzleTakeoffQueries(db),
  },
  // Part 4 (client certificates) swaps this provider for one reading the issued certificates.
  { provide: INVOICED_QUANTITIES, useClass: ZeroInvoicedQuantities },
  {
    provide: GetTakeoffUseCase,
    inject: [TAKEOFF_QUERIES, INVOICED_QUANTITIES],
    useFactory: (queries: TakeoffQueries, invoiced: InvoicedQuantitiesPort) =>
      new GetTakeoffUseCase(queries, invoiced),
  },
];

/** Phase 5: takeoff, client certificates and invoices (ADR-063). */
@Module({
  imports: [IdentityModule],
  controllers: [TakeoffController],
  providers,
})
export class FinanceModule {}
