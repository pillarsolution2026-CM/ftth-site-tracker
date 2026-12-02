import { lockProjectForSync } from '../../../common/project-sync-lock.js';
import type { Database } from '../../../db/db.module.js';
import { DrizzleEventLog } from '../../../db/drizzle-event-log.js';
import type { WorkOrderTx, WorkOrderUnitOfWork } from '../domain/work-order.repository.js';
import { DrizzleContractCatalog } from './drizzle-contract-catalog.js';
import { DrizzleContractorHoldings } from './drizzle-contractor-holdings.js';
import { DrizzleInvoicedHoldings } from './drizzle-invoiced-holdings.js';
import { DrizzleWorkOrderAttachmentRepository } from './drizzle-work-order-attachment.repository.js';
import { DrizzleWorkOrderSiteRepository } from './drizzle-work-order-site.repository.js';
import { DrizzleWorkOrderRepository } from './drizzle-work-order.repository.js';

/** One database transaction: repositories and the event log share it, so state and event commit together. */
export class DrizzleWorkOrderUnitOfWork implements WorkOrderUnitOfWork {
  constructor(
    private readonly db: Database,
    private readonly lockTimeoutMs: number,
  ) {}

  run<T>(work: (tx: WorkOrderTx) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) =>
      work({
        orders: new DrizzleWorkOrderRepository(tx),
        sites: new DrizzleWorkOrderSiteRepository(tx),
        attachments: new DrizzleWorkOrderAttachmentRepository(tx),
        contracts: new DrizzleContractCatalog(tx),
        contractors: new DrizzleContractorHoldings(tx),
        invoiced: new DrizzleInvoicedHoldings(tx),
        lockProject: (projectId) => lockProjectForSync(tx, projectId, this.lockTimeoutMs),
        events: new DrizzleEventLog(tx),
      }),
    );
  }
}
