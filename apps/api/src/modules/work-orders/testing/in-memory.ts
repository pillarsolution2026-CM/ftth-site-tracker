import { AppError } from '../../../common/app-error.js';
import type { DomainEventInput, EventLog } from '../../../common/event-log.port.js';
import type { ProjectCurrencyLookup } from '../application/ports.js';
import {
  WorkOrder,
  type HeaderPatch,
  type WorkOrderHeader,
  type WorkOrderItem,
} from '../domain/work-order.js';
import type {
  ContractCatalog,
  ContractorHoldings,
  InvoicedHoldings,
  WorkOrderAttachment,
  WorkOrderAttachmentRepository,
  WorkOrderRepository,
  WorkOrderSiteRepository,
  WorkOrderSummary,
  WorkOrderTx,
  WorkOrderUnitOfWork,
} from '../domain/work-order.repository.js';
import { reservedOf, type ApprovedContract, type Reservations } from '../domain/contract-lines.js';
import { Decimal, sumDecimals } from '../domain/decimal.js';
import { itemAmount } from '../domain/work-order.js';
import type { SiteReplacement, WorkOrderSite } from '../domain/work-order-site.js';

export class InMemoryEvents implements EventLog {
  readonly events: DomainEventInput[] = [];
  async append(event: DomainEventInput): Promise<void> {
    this.events.push(event);
  }
  types(): string[] {
    return this.events.map((event) => event.type);
  }
}

export class InMemoryWorkOrders implements WorkOrderRepository {
  /** Row and project locks, in the order they were taken. */
  readonly trace: string[] = [];
  readonly orders = new Map<string, WorkOrder>();

  async listSummaries(projectId: string): Promise<WorkOrderSummary[]> {
    return [...this.orders.values()]
      .filter((order) => order.header.projectId === projectId)
      .map((order) => ({
        header: order.header,
        itemCount: order.items.length,
        total: sumDecimals(order.items.map(itemAmount)),
        attachmentCount: 0,
      }));
  }
  async exists(projectId: string, workOrderId: string): Promise<boolean> {
    return this.orders.get(workOrderId)?.header.projectId === projectId;
  }
  async existsForProject(projectId: string): Promise<boolean> {
    return [...this.orders.values()].some((order) => order.header.projectId === projectId);
  }
  async findLinesOfProject(projectId: string): Promise<{
    exists: boolean;
    lines: { id: string; code: string; description: string }[];
  }> {
    const order = [...this.orders.values()].find((o) => o.header.projectId === projectId);
    return {
      exists: order !== undefined,
      lines: (order?.items ?? []).map((i) => ({
        id: i.id,
        code: i.code,
        description: i.description,
      })),
    };
  }
  async lineIdsByContractItem(projectId: string): Promise<Map<string, string>> {
    const ids = new Map<string, string>();
    for (const order of this.orders.values()) {
      if (order.header.projectId !== projectId) continue;
      for (const item of order.items) {
        if (item.contractItemId !== null) ids.set(item.contractItemId, item.id);
      }
    }
    return ids;
  }
  async findById(
    projectId: string,
    workOrderId: string,
    options?: { lock?: boolean },
  ): Promise<WorkOrder | null> {
    if (options?.lock) this.trace.push(`order:${workOrderId}`);
    const order = this.orders.get(workOrderId);
    return order?.header.projectId === projectId ? order : null;
  }
  async insert(order: WorkOrder): Promise<void> {
    const taken = [...this.orders.values()].some(
      (other) =>
        other.header.projectId === order.header.projectId &&
        other.header.number === order.header.number,
    );
    if (taken) throw new AppError('CONFLICT', 'number taken', { reason: 'NUMBER_TAKEN' });
    this.orders.set(order.header.id, order);
  }
  async updateHeader(
    projectId: string,
    workOrderId: string,
    patch: HeaderPatch,
  ): Promise<WorkOrderHeader> {
    const order = await this.findById(projectId, workOrderId);
    if (!order) throw new AppError('NOT_FOUND', 'Work order not found');
    const header = { ...order.header, ...patch, version: order.header.version + 1 };
    this.orders.set(workOrderId, new WorkOrder(header, order.items));
    return header;
  }
  async delete(projectId: string, workOrderId: string): Promise<void> {
    if (await this.exists(projectId, workOrderId)) this.orders.delete(workOrderId);
  }
  async insertItem(projectId: string, workOrderId: string, item: WorkOrderItem): Promise<void> {
    await this.replaceItems(projectId, workOrderId, (items) => [...items, item]);
  }
  async updateItem(projectId: string, workOrderId: string, item: WorkOrderItem): Promise<void> {
    await this.replaceItems(projectId, workOrderId, (items) =>
      items.map((existing) => (existing.id === item.id ? item : existing)),
    );
  }
  async deleteItem(projectId: string, workOrderId: string, itemId: string): Promise<void> {
    await this.replaceItems(projectId, workOrderId, (items) =>
      items.filter((existing) => existing.id !== itemId),
    );
  }
  private async replaceItems(
    projectId: string,
    workOrderId: string,
    change: (items: readonly WorkOrderItem[]) => WorkOrderItem[],
  ): Promise<void> {
    const order = await this.findById(projectId, workOrderId);
    if (!order) throw new AppError('NOT_FOUND', 'Work order not found');
    const header = { ...order.header, version: order.header.version + 1 };
    this.orders.set(workOrderId, new WorkOrder(header, change(order.items)));
  }
}

/**
 * One approved contract shared by every project (set `state` to test the refusals). Reservations
 * are summed from the in-memory work orders, like the database does across projects.
 */
export class InMemoryContractCatalog implements ContractCatalog {
  state: 'approved' | 'draft' | 'none' = 'approved';
  /** Calls with `lock: true`, to assert the contract is locked before reservations are read. */
  readonly lockedLoads: string[] = [];

  constructor(
    private readonly contract: ApprovedContract,
    private readonly orders: InMemoryWorkOrders,
  ) {}

  async loadApproved(projectId: string, options?: { lock?: boolean }): Promise<ApprovedContract> {
    if (options?.lock) this.lockedLoads.push(projectId);
    if (this.state === 'none') {
      throw new AppError('CONFLICT', 'no contract', { reason: 'NO_CONTRACT' });
    }
    if (this.state === 'draft') {
      throw new AppError('CONFLICT', 'draft', { reason: 'CONTRACT_NOT_APPROVED' });
    }
    return this.contract;
  }

  async reservations(contractId: string): Promise<Reservations> {
    const reserved = new Map<string, Decimal>();
    for (const order of this.orders.orders.values()) {
      for (const item of order.items) {
        if (item.contractId !== contractId || item.contractItemId === null) continue;
        reserved.set(
          item.contractItemId,
          reservedOf(reserved, item.contractItemId).add(item.quantity),
        );
      }
    }
    return reserved;
  }
}

/** Contractor quantities per work-order line and registrations per work order, set by the test. */
export class InMemoryContractorHoldings implements ContractorHoldings {
  readonly held = new Map<string, Decimal>();
  readonly registrations = new Map<string, number>();

  async heldQuantity(workOrderItemId: string): Promise<Decimal> {
    return this.held.get(workOrderItemId) ?? Decimal.zero;
  }
  async lineCount(workOrderItemId: string): Promise<number> {
    return this.held.has(workOrderItemId) ? 1 : 0;
  }
  async registrationCount(workOrderId: string): Promise<number> {
    return this.registrations.get(workOrderId) ?? 0;
  }
}

/** What the client certificates hold of each line, set by the test. */
export class InMemoryInvoicedHoldings implements InvoicedHoldings {
  readonly quantities = new Map<string, Decimal>();

  async invoicedOf(): Promise<Map<string, Decimal>> {
    return this.quantities;
  }
}

export class InMemoryAttachments implements WorkOrderAttachmentRepository {
  readonly rows: WorkOrderAttachment[] = [];
  async listByWorkOrder(projectId: string, workOrderId: string): Promise<WorkOrderAttachment[]> {
    return this.rows.filter((a) => a.projectId === projectId && a.workOrderId === workOrderId);
  }
  async find(
    projectId: string,
    workOrderId: string,
    id: string,
  ): Promise<WorkOrderAttachment | null> {
    return (await this.listByWorkOrder(projectId, workOrderId)).find((a) => a.id === id) ?? null;
  }
  async insert(attachment: WorkOrderAttachment): Promise<void> {
    this.rows.push(attachment);
  }
  async delete(projectId: string, workOrderId: string, id: string): Promise<void> {
    const index = this.rows.findIndex(
      (a) => a.projectId === projectId && a.workOrderId === workOrderId && a.id === id,
    );
    if (index >= 0) this.rows.splice(index, 1);
  }
}

export class InMemoryWorkOrderSites implements WorkOrderSiteRepository {
  readonly byOrder = new Map<string, WorkOrderSite[]>();
  async list(_projectId: string, workOrderId: string): Promise<WorkOrderSite[]> {
    return [...(this.byOrder.get(workOrderId) ?? [])];
  }
  async listOfProject(): Promise<WorkOrderSite[]> {
    return [...this.byOrder.values()].flat();
  }
  async apply(_projectId: string, workOrderId: string, plan: SiteReplacement): Promise<void> {
    this.byOrder.set(workOrderId, [...plan.sites]);
  }
}

/** Not transactional; `failOnCommit` simulates a transaction that fails after the work was done. */
export class InMemoryWorkOrderUnitOfWork implements WorkOrderUnitOfWork {
  readonly orders = new InMemoryWorkOrders();
  readonly sites = new InMemoryWorkOrderSites();
  readonly attachments = new InMemoryAttachments();
  readonly contracts: InMemoryContractCatalog;
  readonly contractors = new InMemoryContractorHoldings();
  readonly invoiced = new InMemoryInvoicedHoldings();
  readonly events = new InMemoryEvents();
  /** The locks taken, in order. */
  readonly trace = this.orders.trace;
  failOnCommit: Error | null = null;

  constructor(contract: ApprovedContract) {
    this.contracts = new InMemoryContractCatalog(contract, this.orders);
  }

  async run<T>(work: (tx: WorkOrderTx) => Promise<T>): Promise<T> {
    const result = await work({
      orders: this.orders,
      sites: this.sites,
      attachments: this.attachments,
      contracts: this.contracts,
      contractors: this.contractors,
      invoiced: this.invoiced,
      lockProject: async (projectId) => void this.trace.push(`project:${projectId}`),
      events: this.events,
    });
    if (this.failOnCommit) throw this.failOnCommit;
    return result;
  }
}

export const fixedCurrency = (currency: string): ProjectCurrencyLookup => ({
  currencyOf: async () => currency,
});
