import { describe, expect, it } from 'vitest';
import { GetTakeoffUseCase } from './get-takeoff.use-case.js';
import type { InvoicedQuantitiesPort, TakeoffQueries } from './ports.js';
import type { TakeoffItemFacts } from '../domain/takeoff.js';

const facts = (over: Partial<TakeoffItemFacts>): TakeoffItemFacts => ({
  workOrderItemId: '00000000-0000-4000-8000-000000000001',
  lineNo: 1,
  code: 'C-01',
  description: 'Trench',
  unit: 'm',
  workType: 'civil',
  contractQuantity: '100',
  workOrderQuantity: '10',
  executed: '12',
  accepted: '12',
  ...over,
});

const queries = (items: TakeoffItemFacts[], found = true): TakeoffQueries => ({
  findWorkOrder: async (_p, id) => (found ? { id, number: 'WO-1', title: null } : null),
  itemFacts: async () => items,
});

const zero: InvoicedQuantitiesPort = {
  forItems: async (_p, ids) =>
    new Map(ids.map((id) => [id, { invoiced: '0', clientCutOpen: '0' }])),
};

describe('GetTakeoffUseCase', () => {
  it('derives the figures from the shared formula and keeps the quantities apart', async () => {
    const result = await new GetTakeoffUseCase(queries([facts({})]), zero).execute('p', 'w', {});
    expect(result.rows[0]).toMatchObject({
      executed: '12',
      accepted: '12',
      invoiced: '0',
      clientCutOpen: '0',
      current: '10',
      remaining: '0',
      percentDone: '100',
      aboveWorkOrder: '2',
    });
  });

  it('takes invoiced and cut quantities from the port', async () => {
    const port: InvoicedQuantitiesPort = {
      forItems: async (_p, ids) =>
        new Map(ids.map((id) => [id, { invoiced: '4', clientCutOpen: '1' }])),
    };
    const result = await new GetTakeoffUseCase(queries([facts({ accepted: '8' })]), port).execute(
      'p',
      'w',
      {},
    );
    expect(result.rows[0]).toMatchObject({ current: '3', cumulative: '7', remaining: '3' });
  });

  it('is NOT_FOUND for an unknown work order', async () => {
    await expect(
      new GetTakeoffUseCase(queries([], false), zero).execute('p', 'w', {}),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
