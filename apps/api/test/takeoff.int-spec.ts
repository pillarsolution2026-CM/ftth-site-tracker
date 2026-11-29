import { randomUUID } from 'node:crypto';
import { TakeoffResponseSchema, type TakeoffResponse, type TakeoffRow } from '@ftth/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createExecutionFixture, type ExecutionFixture } from './support/execution-fixtures.js';
import { ensureMember, loginAs } from './support/helpers.js';
import { createTestContext, type TestContext } from './support/test-app.js';

/**
 * ADR-063 part 3: the takeoff of a work order. Real PostGIS. Updates and lines are written with SQL
 * (as in line-review.int-spec.ts), decisions go through the API; every test uses its own work order
 * so the figures are exact.
 */

let ctx: TestContext;
let fx: ExecutionFixture;
const tag = randomUUID().slice(0, 8);

const http = () => request(ctx.app.getHttpServer());
const as = (token: string) => (req: request.Test) => req.set('Authorization', `Bearer ${token}`);

/**
 * A fresh fixture (project with its single work order: C-01 100 m, C-02 10 pcs, I-01 5 pcs) so
 * every test has exact figures; `quantities` overrides the work-order quantity of an item.
 * The fixture is also what the helpers below read (`fx`).
 */
async function newWorkOrder(quantities: Record<string, string>) {
  fx = await createExecutionFixture(ctx);
  const itemIdsByCode: Record<string, string> = {
    'C-01': fx.items.civilMetres,
    'C-02': fx.items.civilPieces,
    'I-01': fx.items.installation,
  };
  for (const [code, quantity] of Object.entries(quantities)) {
    await ctx.pool.query('UPDATE work_order_items SET quantity = $2 WHERE id = $1', [
      itemIdsByCode[code],
      quantity,
    ]);
  }
  return { workOrderId: fx.workOrderId, itemIdsByCode };
}

interface LineSpec {
  item: string;
  quantity: string;
  contractorLineId?: string;
}

async function makeUpdate(
  lines: LineSpec[],
  options: { site?: 'A' | 'B'; workType?: 'civil' | 'installation' } = {},
): Promise<string> {
  const site = options.site ?? 'A';
  const op = randomUUID();
  const userId = site === 'A' ? fx.userIds.supervisorA : fx.userIds.supervisorB;
  await ctx.pool.query(
    `INSERT INTO sync_operations (client_op_id, project_id, user_id, device_id, kind, payload_sha256, result)
     VALUES ($1, $2, $3, $4, 'execution_update.record', repeat('a', 64), '{}')`,
    [op, fx.projectId, userId, randomUUID()],
  );
  const { rows } = await ctx.pool.query<{ id: string }>(
    `INSERT INTO execution_updates (project_id, client_op_id, feature_id, feature_type,
                                    design_revision_id, work_type, user_id, device_id, captured_at,
                                    work_date)
     VALUES ($1, $2, $3, 'box', $4, $5, $6, $7, now(), '2026-11-20') RETURNING id`,
    [
      fx.projectId,
      op,
      site === 'A' ? fx.boxA : fx.boxB,
      site === 'A' ? fx.revisionId : fx.revisionB,
      options.workType ?? 'civil',
      userId,
      randomUUID(),
    ],
  );
  const updateId = rows[0]?.id ?? '';
  let lineNo = 0;
  for (const line of lines) {
    lineNo += 1;
    await ctx.pool.query(
      `INSERT INTO execution_update_lines
         (update_id, project_id, line_no, role, work_order_item_id, quantity, performer,
          contractor_line_id)
       VALUES ($1, $2, $3, 'work', $4, $5, $6, $7)`,
      [
        updateId,
        fx.projectId,
        lineNo,
        line.item,
        line.quantity,
        line.contractorLineId ? 'contractor' : 'self',
        line.contractorLineId ?? null,
      ],
    );
  }
  return updateId;
}

async function decide(
  updateId: string,
  lineNo: number,
  decision: 'approve' | 'reject' | 'return',
  expectedDecisionCount = 0,
  expectedCorrectionCount = 0,
) {
  const res = await as(fx.tokens.pm)(
    http().post(`/projects/${fx.projectId}/execution-review/decisions`),
  ).send({
    decisions: [
      {
        updateId,
        lineNo,
        decision,
        reason: decision === 'approve' ? null : 'because',
        expectedDecisionCount,
        expectedCorrectionCount,
      },
    ],
    confirmAboveWorkOrder: true,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

async function takeoff(
  workOrderId: string,
  query = '',
  token = fx.tokens.pm,
  projectId = fx.projectId,
): Promise<TakeoffResponse> {
  const res = await as(token)(
    http().get(`/projects/${projectId}/work-orders/${workOrderId}/takeoff${query}`),
  );
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return TakeoffResponseSchema.parse(res.body);
}

const rowOf = (response: TakeoffResponse, item: string): TakeoffRow => {
  const row = response.rows.find((r) => r.workOrderItemId === item);
  if (!row) throw new Error('no row for the item');
  return row;
};

beforeAll(async () => {
  ctx = await createTestContext(inject('databaseUrl'));
}, 180_000);

afterAll(async () => {
  await ctx?.close();
});

describe('the figures of a row', () => {
  it('lists every item by line number, with zeros where nothing is recorded', async () => {
    const wo = await newWorkOrder({ 'C-01': '100', 'C-02': '10', 'I-01': '5' });
    const response = await takeoff(wo.workOrderId);
    expect(response.workOrder).toMatchObject({ id: wo.workOrderId, title: null });
    expect(response.rows.map((r) => r.lineNo)).toEqual([1, 2, 3]);
    expect(response.rows.map((r) => r.code)).toEqual(['C-01', 'C-02', 'I-01']);
    expect(response.rows[0]).toMatchObject({
      workType: 'civil',
      contractQuantity: '100',
      workOrderQuantity: '100',
      executed: '0',
      accepted: '0',
      invoiced: '0',
      clientCutOpen: '0',
      current: '0',
      cumulative: '0',
      remaining: '100',
      percentDone: '0',
      aboveWorkOrder: '0',
    });
    expect(response.rows[2]).toMatchObject({ workType: 'installation', contractQuantity: '5' });
  });

  it('counts pending and returned as executed only, rejected as neither, approved as both', async () => {
    const wo = await newWorkOrder({ 'C-01': '100' });
    const item = wo.itemIdsByCode['C-01'] ?? '';
    const pending = await makeUpdate([{ item, quantity: '1.5' }]);
    const returned = await makeUpdate([{ item, quantity: '2' }]);
    const rejected = await makeUpdate([{ item, quantity: '4' }]);
    const approved = await makeUpdate([{ item, quantity: '8' }]);
    expect(pending).toBeTruthy();
    await decide(returned, 1, 'return');
    await decide(rejected, 1, 'reject');
    await decide(approved, 1, 'approve');
    const row = rowOf(await takeoff(wo.workOrderId), item);
    expect(row).toMatchObject({
      executed: '11.5', // 1.5 pending + 2 returned + 8 approved
      accepted: '8',
      current: '8',
      cumulative: '8',
      remaining: '92',
      percentDone: '8',
      aboveWorkOrder: '0',
    });
  });

  it('uses the corrected quantity in force', async () => {
    const wo = await newWorkOrder({ 'C-01': '100' });
    const item = wo.itemIdsByCode['C-01'] ?? '';
    const id = await makeUpdate([{ item, quantity: '6' }]);
    await decide(id, 1, 'return');
    const corrected = await as(fx.tokens.supervisorA)(
      http().put(`/projects/${fx.projectId}/execution-updates/${id}/lines/1/correction`),
    ).send({ quantity: '4', dimensions: null, note: null, expectedDecisionCount: 1 });
    expect(corrected.status, JSON.stringify(corrected.body)).toBe(200);
    expect(rowOf(await takeoff(wo.workOrderId), item)).toMatchObject({
      executed: '4',
      accepted: '0',
    });
    await decide(id, 1, 'approve', 1, 1);
    expect(rowOf(await takeoff(wo.workOrderId), item)).toMatchObject({
      executed: '4',
      accepted: '4',
      current: '4',
    });
  });

  it('caps the current quantity at the work order and shows what is above it', async () => {
    const wo = await newWorkOrder({ 'C-02': '10' });
    const item = wo.itemIdsByCode['C-02'] ?? '';
    const id = await makeUpdate([{ item, quantity: '13' }]);
    await decide(id, 1, 'approve');
    expect(rowOf(await takeoff(wo.workOrderId), item)).toMatchObject({
      executed: '13',
      accepted: '13',
      current: '10',
      cumulative: '10',
      remaining: '0',
      percentDone: '100',
      aboveWorkOrder: '3',
    });
  });

  it('shows no percentage when the work-order quantity is zero', async () => {
    const wo = await newWorkOrder({ 'C-02': '0' });
    const item = wo.itemIdsByCode['C-02'] ?? '';
    const id = await makeUpdate([{ item, quantity: '2' }]);
    await decide(id, 1, 'approve');
    expect(rowOf(await takeoff(wo.workOrderId), item)).toMatchObject({
      workOrderQuantity: '0',
      accepted: '2',
      current: '0',
      percentDone: null,
      aboveWorkOrder: '2',
    });
  });

  it('shows no contract quantity or work type for a line without a contract item', async () => {
    const wo = await newWorkOrder({ 'C-01': '10' });
    // Lines from before ADR-028 have no contract item and the trigger forbids new ones: insert as
    // a legacy line (triggers off for this transaction only).
    const client = await ctx.pool.connect();
    let free: string;
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL session_replication_role = replica');
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO work_order_items (project_id, work_order_id, line_no, code, description, unit,
                                       quantity, unit_price)
         VALUES ($1, $2, 2, 'FREE-1', 'No contract item', 'م', 7, 0) RETURNING id`,
        [fx.projectId, wo.workOrderId],
      );
      free = inserted.rows[0]?.id ?? '';
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    const row = rowOf(await takeoff(wo.workOrderId), free);
    expect(row).toMatchObject({
      lineNo: 2,
      workType: null,
      contractQuantity: null,
      workOrderQuantity: '7',
    });
  });
});

describe('filters narrow executed and accepted only', () => {
  it('filters by work type', async () => {
    const wo = await newWorkOrder({ 'C-01': '100' });
    const item = wo.itemIdsByCode['C-01'] ?? '';
    const civil = await makeUpdate([{ item, quantity: '3' }]);
    const other = await makeUpdate([{ item, quantity: '5' }], { workType: 'installation' });
    await decide(civil, 1, 'approve');
    await decide(other, 1, 'approve');
    const all = rowOf(await takeoff(wo.workOrderId), item);
    expect(all).toMatchObject({ executed: '8', accepted: '8' });
    const civilOnly = rowOf(await takeoff(wo.workOrderId, '?workType=civil'), item);
    expect(civilOnly).toMatchObject({ executed: '3', accepted: '3', workOrderQuantity: '100' });
    const installation = rowOf(await takeoff(wo.workOrderId, '?workType=installation'), item);
    expect(installation).toMatchObject({ executed: '5', accepted: '5' });
  });

  it('filters by site', async () => {
    const wo = await newWorkOrder({ 'C-01': '100' });
    const item = wo.itemIdsByCode['C-01'] ?? '';
    const a = await makeUpdate([{ item, quantity: '2' }], { site: 'A' });
    const b = await makeUpdate([{ item, quantity: '7' }], { site: 'B' });
    await decide(a, 1, 'approve');
    await decide(b, 1, 'approve');
    expect(rowOf(await takeoff(wo.workOrderId, `?siteId=${fx.siteA}`), item)).toMatchObject({
      executed: '2',
      accepted: '2',
    });
    expect(rowOf(await takeoff(wo.workOrderId, `?siteId=${fx.siteB}`), item)).toMatchObject({
      executed: '7',
      accepted: '7',
      workOrderQuantity: '100',
    });
  });

  it('filters by contractor', async () => {
    const wo = await newWorkOrder({ 'C-02': '10' });
    const item = wo.itemIdsByCode['C-02'] ?? '';
    const contractor = await ctx.pool.query<{ id: string }>(
      `INSERT INTO contractors (name, contact_name, contact_phone)
       VALUES ($1, 'Contact', '01012345678') RETURNING id`,
      [`Takeoff contractor ${tag}`],
    );
    const contractorId = contractor.rows[0]?.id ?? '';
    const registration = await ctx.pool.query<{ id: string }>(
      `INSERT INTO contractor_registrations (project_id, work_order_id, contractor_id, registered_on)
       VALUES ($1, $2, $3, '2026-10-01') RETURNING id`,
      [fx.projectId, wo.workOrderId, contractorId],
    );
    const client = await ctx.pool.connect();
    let lineId: string;
    try {
      await client.query('BEGIN');
      const line = await client.query<{ id: string }>(
        `INSERT INTO contractor_lines (project_id, registration_id, work_order_item_id, quantity)
         VALUES ($1, $2, $3, 5) RETURNING id`,
        [fx.projectId, registration.rows[0]?.id, item],
      );
      lineId = line.rows[0]?.id ?? '';
      await client.query(
        `INSERT INTO contractor_line_prices (contractor_line_id, effective_from, unit_price)
         VALUES ($1, '2026-10-01', 0)`,
        [lineId],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    const byContractor = await makeUpdate([{ item, quantity: '3', contractorLineId: lineId }]);
    const bySelf = await makeUpdate([{ item, quantity: '4' }]);
    await decide(byContractor, 1, 'approve');
    await decide(bySelf, 1, 'approve');
    expect(rowOf(await takeoff(wo.workOrderId), item)).toMatchObject({
      executed: '7',
      accepted: '7',
    });
    expect(
      rowOf(await takeoff(wo.workOrderId, `?contractorId=${contractorId}`), item),
    ).toMatchObject({ executed: '3', accepted: '3', workOrderQuantity: '10' });
    expect(
      rowOf(await takeoff(wo.workOrderId, `?contractorId=${randomUUID()}`), item),
    ).toMatchObject({ executed: '0', accepted: '0' });
  });

  it('rejects a malformed filter', async () => {
    const res = await as(fx.tokens.pm)(
      http().get(
        `/projects/${fx.projectId}/work-orders/${fx.workOrderId}/takeoff?workType=nonsense`,
      ),
    );
    expect(res.status).toBe(400);
  });
});

describe('access', () => {
  it('lets admin and pm read, nobody else', async () => {
    await newWorkOrder({});
    const url = `/projects/${fx.projectId}/work-orders/${fx.workOrderId}/takeoff`;
    expect((await as(fx.tokens.admin)(http().get(url))).status).toBe(200);
    expect((await as(fx.tokens.pm)(http().get(url))).status).toBe(200);
    for (const token of [fx.tokens.qc, fx.tokens.supervisorA, fx.tokens.contractor]) {
      expect((await as(token)(http().get(url))).status).toBe(403);
    }
    expect((await http().get(url)).status).toBe(401);
  });

  it('answers 404 for an unknown work order and one of another project', async () => {
    await newWorkOrder({});
    const email = `takeoff-pm-other-${tag}@ftth.local`;
    await ensureMember(ctx.pool, {
      email,
      password: 'Pm#123456',
      role: 'pm',
      projectId: fx.otherProjectId,
    });
    const pmOfOtherProject = await loginAs(ctx, email, 'Pm#123456');
    const unknown = await as(fx.tokens.pm)(
      http().get(`/projects/${fx.projectId}/work-orders/${randomUUID()}/takeoff`),
    );
    expect(unknown.status).toBe(404);
    // The work order belongs to fx.projectId; asked through the other project it does not exist.
    const foreign = await as(pmOfOtherProject)(
      http().get(`/projects/${fx.otherProjectId}/work-orders/${fx.workOrderId}/takeoff`),
    );
    expect(foreign.status).toBe(404);
  });
});
