import { and, asc, eq, getTableColumns, sql } from 'drizzle-orm';
import { AppError } from '../../../common/app-error.js';
import { toDecimalTextOrNull } from '../../../common/decimal-text.js';
import type { DbHandle } from '../../../db/db.module.js';
import {
  restrictingConstraint,
  triggerViolationMessage,
  uniqueViolation,
} from '../../../db/pg-errors.js';
import { workOrderAttachments, workOrderItems, workOrders } from '../../../db/schema.js';
import { belowInvoiced } from '../application/invoiced-floor.js';
import { Decimal } from '../domain/decimal.js';
import {
  WorkOrder,
  type HeaderPatch,
  type WorkOrderHeader,
  type WorkOrderItem,
} from '../domain/work-order.js';
import type { WorkOrderRepository, WorkOrderSummary } from '../domain/work-order.repository.js';

type OrderRow = typeof workOrders.$inferSelect;
type ItemRow = typeof workOrderItems.$inferSelect;

const INSERT_CHUNK = 500;

const toHeader = (row: OrderRow): WorkOrderHeader => ({
  id: row.id,
  projectId: row.projectId,
  number: row.number,
  title: row.title,
  issuedOn: row.issuedOn,
  notes: row.notes,
  central: row.central,
  governorate: row.governorate,
  allowancePercent: toDecimalTextOrNull(row.allowancePercent),
  currency: row.currency,
  source: row.source,
  version: row.version,
  createdById: row.createdBy,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const toItem = (row: ItemRow): WorkOrderItem => ({
  id: row.id,
  lineNo: row.lineNo,
  code: row.code,
  description: row.description,
  unit: row.unit,
  quantity: Decimal.parse(row.quantity),
  unitPrice: Decimal.parse(row.unitPrice),
  workType: row.workType ?? null,
  contractId: row.contractId,
  contractItemId: row.contractItemId,
  source: row.source,
  sourceRow: row.sourceRow,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const itemValues = (projectId: string, workOrderId: string, item: WorkOrderItem) => ({
  id: item.id,
  projectId,
  workOrderId,
  lineNo: item.lineNo,
  code: item.code,
  description: item.description,
  unit: item.unit,
  quantity: item.quantity.toString(),
  unitPrice: item.unitPrice.toString(),
  workType: item.workType,
  contractId: item.contractId,
  contractItemId: item.contractItemId,
  source: item.source,
  sourceRow: item.sourceRow,
});

/** Trigger messages of migration 0008 → the conflict reason a client understands. */
function triggerReason(message: string): string | null {
  if (message.includes('quantity above the contract')) return 'QUANTITY_EXCEEDS_CONTRACT';
  if (message.includes('approved contract')) return 'CONTRACT_NOT_APPROVED';
  if (
    message.includes('must come from a contract item') ||
    message.includes('another contract') ||
    message.includes('heading') ||
    message.includes('must equal its contract item') ||
    message.includes('contract link')
  ) {
    return 'NOT_IN_CONTRACT';
  }
  return null;
}

/**
 * Safety net: maps the constraints and the trigger of migration 0008 to client-visible conflicts
 * when the application checks were bypassed or raced.
 */
function translateConflict(error: unknown, item?: WorkOrderItem): never {
  const triggerMessage = triggerViolationMessage(error);
  if (triggerMessage !== null && item && triggerMessage.includes('below the contractors')) {
    // Migration 0013: "(contractors 10.0000, requested 5.0000)".
    const numbers = /contractors ([\d.]+), requested ([\d.]+)/.exec(triggerMessage);
    throw new AppError('CONFLICT', 'The quantity is below the contractors quantity', {
      reason: 'QUANTITY_BELOW_CONTRACTORS',
      workOrderItemId: item.id,
      code: item.code,
      contractorsQuantity: numbers?.[1] ? Decimal.parse(numbers[1]).toString() : null,
      requestedQuantity: item.quantity.toString(),
    });
  }
  if (triggerMessage !== null && item && triggerMessage.includes('below the invoiced')) {
    // Migration 0042: "(invoiced 10.0000, requested 5.0000)".
    const invoiced = /invoiced ([\d.]+), requested/.exec(triggerMessage)?.[1];
    throw belowInvoiced(item, invoiced ? Decimal.parse(invoiced).toString() : null, item.quantity);
  }
  if (triggerMessage !== null) {
    const reason = triggerReason(triggerMessage);
    if (reason) throw new AppError('CONFLICT', 'The line breaks a contract rule', { reason });
  }
  const constraint = uniqueViolation(error);
  if (constraint === 'work_orders_one_per_project') {
    throw new AppError('CONFLICT', 'The project already has a work order', {
      reason: 'WORK_ORDER_EXISTS',
    });
  }
  if (constraint === 'work_order_items_order_contract_item_key') {
    throw new AppError('CONFLICT', 'A contract item may appear only once in a work order', {
      reason: 'CONTRACT_ITEM_REPEATED',
    });
  }
  if (constraint === 'work_orders_project_number_key') {
    throw new AppError('CONFLICT', 'Work order number is already used in this project', {
      reason: 'NUMBER_TAKEN',
    });
  }
  if (constraint === 'work_order_items_line_no_key') {
    throw new AppError('CONFLICT', 'Line number is already used', { reason: 'LINE_TAKEN' });
  }
  throw error;
}

export class DrizzleWorkOrderRepository implements WorkOrderRepository {
  constructor(private readonly db: DbHandle) {}

  async listSummaries(projectId: string): Promise<WorkOrderSummary[]> {
    const rows = await this.db
      .select({
        order: getTableColumns(workOrders),
        itemCount: sql<number>`count(${workOrderItems.id})::int`,
        total: sql<string>`coalesce(sum(${workOrderItems.amount}), 0)::text`,
        attachmentCount: sql<number>`(
          select count(*)::int from ${workOrderAttachments}
          where ${workOrderAttachments.workOrderId} = ${workOrders.id})`,
      })
      .from(workOrders)
      .leftJoin(workOrderItems, eq(workOrderItems.workOrderId, workOrders.id))
      .where(eq(workOrders.projectId, projectId))
      .groupBy(workOrders.id)
      .orderBy(asc(workOrders.number));
    return rows.map((row) => ({
      header: toHeader(row.order),
      itemCount: row.itemCount,
      total: Decimal.parse(row.total),
      attachmentCount: row.attachmentCount,
    }));
  }

  async exists(projectId: string, workOrderId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: workOrders.id })
      .from(workOrders)
      .where(and(eq(workOrders.projectId, projectId), eq(workOrders.id, workOrderId)));
    return row !== undefined;
  }

  async existsForProject(projectId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: workOrders.id })
      .from(workOrders)
      .where(eq(workOrders.projectId, projectId))
      .limit(1);
    return row !== undefined;
  }

  async findLinesOfProject(projectId: string): Promise<{
    exists: boolean;
    lines: { id: string; code: string; description: string }[];
  }> {
    const lines = await this.db
      .select({
        id: workOrderItems.id,
        code: workOrderItems.code,
        description: workOrderItems.description,
      })
      .from(workOrderItems)
      .innerJoin(workOrders, eq(workOrders.id, workOrderItems.workOrderId))
      .where(eq(workOrders.projectId, projectId))
      .orderBy(asc(workOrderItems.lineNo), asc(workOrderItems.id));
    return { exists: lines.length > 0 || (await this.existsForProject(projectId)), lines };
  }

  async lineIdsByContractItem(projectId: string): Promise<Map<string, string>> {
    const rows = await this.db
      .select({ id: workOrderItems.id, contractItemId: workOrderItems.contractItemId })
      .from(workOrderItems)
      .where(eq(workOrderItems.projectId, projectId));
    const ids = new Map<string, string>();
    for (const row of rows) if (row.contractItemId !== null) ids.set(row.contractItemId, row.id);
    return ids;
  }

  async findById(
    projectId: string,
    workOrderId: string,
    options?: { lock?: boolean },
  ): Promise<WorkOrder | null> {
    const query = this.db
      .select()
      .from(workOrders)
      .where(and(eq(workOrders.projectId, projectId), eq(workOrders.id, workOrderId)));
    const [row] = await (options?.lock ? query.for('update') : query);
    if (!row) return null;
    const items = await this.db
      .select()
      .from(workOrderItems)
      .where(
        and(eq(workOrderItems.projectId, projectId), eq(workOrderItems.workOrderId, workOrderId)),
      )
      .orderBy(asc(workOrderItems.lineNo));
    return new WorkOrder(toHeader(row), items.map(toItem));
  }

  async insert(order: WorkOrder): Promise<void> {
    const { header } = order;
    try {
      await this.db.insert(workOrders).values({
        id: header.id,
        projectId: header.projectId,
        number: header.number,
        title: header.title,
        issuedOn: header.issuedOn,
        notes: header.notes,
        central: header.central,
        governorate: header.governorate,
        allowancePercent: header.allowancePercent,
        currency: header.currency,
        source: header.source,
        version: header.version,
        createdBy: header.createdById,
      });
      for (let start = 0; start < order.items.length; start += INSERT_CHUNK) {
        const chunk = order.items.slice(start, start + INSERT_CHUNK);
        await this.db
          .insert(workOrderItems)
          .values(chunk.map((item) => itemValues(header.projectId, header.id, item)));
      }
    } catch (error) {
      translateConflict(error);
    }
  }

  async updateHeader(
    projectId: string,
    workOrderId: string,
    patch: HeaderPatch,
  ): Promise<WorkOrderHeader> {
    try {
      const [row] = await this.db
        .update(workOrders)
        .set({ ...patch, version: sql`${workOrders.version} + 1` })
        .where(and(eq(workOrders.projectId, projectId), eq(workOrders.id, workOrderId)))
        .returning();
      if (!row) throw new AppError('NOT_FOUND', 'Work order not found');
      return toHeader(row);
    } catch (error) {
      if (error instanceof AppError) throw error;
      return translateConflict(error);
    }
  }

  async delete(projectId: string, workOrderId: string): Promise<void> {
    try {
      await this.db
        .delete(workOrders)
        .where(and(eq(workOrders.projectId, projectId), eq(workOrders.id, workOrderId)));
    } catch (error) {
      const constraint = restrictingConstraint(error);
      if (
        constraint === 'contractor_registrations_order_fkey' ||
        constraint === 'contractor_lines_item_fkey'
      ) {
        throw new AppError('CONFLICT', 'Contractors are registered on this work order', {
          reason: 'WORK_ORDER_HAS_CONTRACTORS',
        });
      }
      throw error;
    }
  }

  async insertItem(projectId: string, workOrderId: string, item: WorkOrderItem): Promise<void> {
    try {
      await this.db.insert(workOrderItems).values(itemValues(projectId, workOrderId, item));
    } catch (error) {
      translateConflict(error);
    }
    await this.bumpVersion(projectId, workOrderId);
  }

  async updateItem(projectId: string, workOrderId: string, item: WorkOrderItem): Promise<void> {
    // Only the quantity is editable (ADR-028); the rest is the contract's.
    let updated: { id: string }[];
    try {
      updated = await this.db
        .update(workOrderItems)
        .set({ quantity: item.quantity.toString() })
        .where(
          and(
            eq(workOrderItems.projectId, projectId),
            eq(workOrderItems.workOrderId, workOrderId),
            eq(workOrderItems.id, item.id),
          ),
        )
        .returning({ id: workOrderItems.id });
    } catch (error) {
      translateConflict(error, item);
    }
    if (updated.length === 0) throw new AppError('NOT_FOUND', 'Work order item not found');
    await this.bumpVersion(projectId, workOrderId);
  }

  async deleteItem(projectId: string, workOrderId: string, itemId: string): Promise<void> {
    let deleted: { id: string }[];
    try {
      deleted = await this.db
        .delete(workOrderItems)
        .where(
          and(
            eq(workOrderItems.projectId, projectId),
            eq(workOrderItems.workOrderId, workOrderId),
            eq(workOrderItems.id, itemId),
          ),
        )
        .returning({ id: workOrderItems.id });
    } catch (error) {
      if (restrictingConstraint(error) === 'contractor_lines_item_fkey') {
        throw new AppError('CONFLICT', 'The line is given to a contractor', {
          reason: 'LINE_HAS_CONTRACTORS',
          workOrderItemId: itemId,
        });
      }
      throw error;
    }
    if (deleted.length === 0) throw new AppError('NOT_FOUND', 'Work order item not found');
    await this.bumpVersion(projectId, workOrderId);
  }

  private async bumpVersion(projectId: string, workOrderId: string): Promise<void> {
    await this.db
      .update(workOrders)
      .set({ version: sql`${workOrders.version} + 1` })
      .where(and(eq(workOrders.projectId, projectId), eq(workOrders.id, workOrderId)));
  }
}
