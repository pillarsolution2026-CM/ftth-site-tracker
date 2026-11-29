import type { TakeoffResponse, TakeoffRow } from '@ftth/shared';
import { WORK_ORDER_ID } from './work-orders';

export function takeoffRow(overrides: Partial<TakeoffRow> = {}): TakeoffRow {
  return {
    workOrderItemId: 'b1000000-0000-4000-8000-000000000001',
    lineNo: 1,
    code: 'A-1',
    description: 'Trench',
    unit: 'm',
    workType: 'civil',
    contractQuantity: '100',
    workOrderQuantity: '50',
    executed: '30.5',
    accepted: '12.3456',
    invoiced: '2',
    clientCutOpen: '0',
    current: '10.3456',
    cumulative: '12.3456',
    remaining: '37.6544',
    percentDone: '24.69',
    aboveWorkOrder: '0',
    ...overrides,
  };
}

export function takeoffResponse(rows: TakeoffRow[] = [takeoffRow()]): TakeoffResponse {
  return { workOrder: { id: WORK_ORDER_ID, number: 'WO-7', title: null }, rows };
}
