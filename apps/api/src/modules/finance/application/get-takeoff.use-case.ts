import { takeoffFigures, type TakeoffQuery, type TakeoffResponse } from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { InvoicedQuantitiesPort, TakeoffQueries } from './ports.js';

const NOTHING = { invoiced: '0', clientCutOpen: '0' } as const;

/** Takeoff of a work order: per item, the quantities kept apart and the derived figures. */
export class GetTakeoffUseCase {
  constructor(
    private readonly queries: TakeoffQueries,
    private readonly invoiced: InvoicedQuantitiesPort,
  ) {}

  async execute(
    projectId: string,
    workOrderId: string,
    filters: TakeoffQuery,
  ): Promise<TakeoffResponse> {
    const workOrder = await this.queries.findWorkOrder(projectId, workOrderId);
    if (!workOrder) throw new AppError('NOT_FOUND', 'Work order not found');
    const facts = await this.queries.itemFacts(projectId, workOrderId, filters);
    const previous = await this.invoiced.forItems(
      projectId,
      facts.map((f) => f.workOrderItemId),
    );
    return {
      workOrder,
      rows: facts.map((item) => {
        const { invoiced, clientCutOpen } = previous.get(item.workOrderItemId) ?? NOTHING;
        return {
          ...item,
          invoiced,
          clientCutOpen,
          // The only source of the derived columns (never re-implemented here).
          ...takeoffFigures({
            workOrderQuantity: item.workOrderQuantity,
            accepted: item.accepted,
            invoiced,
            clientCutOpen,
          }),
        };
      }),
    };
  }
}
