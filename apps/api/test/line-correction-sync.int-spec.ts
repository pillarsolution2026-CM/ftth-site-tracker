import { randomUUID } from 'node:crypto';
import {
  SyncChangesResponseSchema,
  SyncPushResponseSchema,
  type ExecutionUpdate,
  type OpResult,
} from '@ftth/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createExecutionFixture, type ExecutionFixture } from './support/execution-fixtures.js';
import { createTestContext, type TestContext } from './support/test-app.js';

/**
 * ADR-071 (mobile M2): the phone pulls the review of every line and corrects a returned line
 * offline through the sync push (`execution_line.correct`), with the web's rules. Real PostGIS.
 */

let ctx: TestContext;
let fx: ExecutionFixture;
const DEVICE = randomUUID();
/** One fixed device time: a resend is the same op byte for byte. */
const CAPTURED_AT = '2026-12-01T10:00:00.000Z';

const http = () => request(ctx.app.getHttpServer());
const as = (token: string) => (req: request.Test) => req.set('Authorization', `Bearer ${token}`);

/** An update of supervisor A on box A, written with SQL: line 1 civil pieces, line 2 civil metres. */
async function makeUpdate(quantities: string[]): Promise<string> {
  const op = randomUUID();
  await ctx.pool.query(
    `INSERT INTO sync_operations (client_op_id, project_id, user_id, device_id, kind, payload_sha256, result)
     VALUES ($1, $2, $3, $4, 'execution_update.record', repeat('a', 64), '{}')`,
    [op, fx.projectId, fx.userIds.supervisorA, DEVICE],
  );
  const { rows } = await ctx.pool.query<{ id: string }>(
    `INSERT INTO execution_updates (project_id, client_op_id, feature_id, feature_type,
                                    design_revision_id, work_type, user_id, device_id, captured_at,
                                    work_date)
     VALUES ($1, $2, $3, 'box', $4, 'civil', $5, $6, now(), '2026-11-20') RETURNING id`,
    [fx.projectId, op, fx.boxA, fx.revisionId, fx.userIds.supervisorA, DEVICE],
  );
  const updateId = rows[0]?.id ?? '';
  for (const [index, quantity] of quantities.entries()) {
    await ctx.pool.query(
      `INSERT INTO execution_update_lines
         (update_id, project_id, line_no, role, work_order_item_id, quantity, performer)
       VALUES ($1, $2, $3, 'work', $4, $5, 'self')`,
      [
        updateId,
        fx.projectId,
        index + 1,
        index === 0 ? fx.items.civilPieces : fx.items.civilMetres,
        quantity,
      ],
    );
  }
  return updateId;
}

const returnLine = async (updateId: string, lineNo: number) => {
  const res = await as(fx.tokens.qc)(
    http().post(`/projects/${fx.projectId}/execution-review/decisions`),
  ).send({
    decisions: [
      {
        updateId,
        lineNo,
        decision: 'return',
        reason: 'العدد في الطبيعة أقل',
        expectedDecisionCount: 0,
        expectedCorrectionCount: 0,
      },
    ],
    confirmAboveWorkOrder: false,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

async function pull(
  token: string,
  cursor = '0',
): Promise<{ cursor: string; updates: ExecutionUpdate[] }> {
  const updates: ExecutionUpdate[] = [];
  let next = cursor;
  for (;;) {
    const res = await as(token)(
      http().get(`/projects/${fx.projectId}/sync/changes?cursor=${next}&limit=200`),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const page = SyncChangesResponseSchema.parse(res.body);
    updates.push(...page.updates);
    next = page.cursor;
    if (!page.hasMore) return { cursor: next, updates };
  }
}

async function pushCorrection(
  token: string,
  payload: Record<string, unknown>,
  clientOpId = randomUUID(),
): Promise<OpResult> {
  const res = await as(token)(http().post(`/projects/${fx.projectId}/sync/push`)).send({
    deviceId: DEVICE,
    ops: [
      {
        kind: 'execution_line.correct',
        clientOpId,
        capturedAt: CAPTURED_AT,
        payload: { dimensions: null, note: null, materials: null, ...payload },
      },
    ],
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const [result] = SyncPushResponseSchema.parse(res.body).results;
  if (!result) throw new Error('no result');
  return result;
}

beforeAll(async () => {
  ctx = await createTestContext(inject('databaseUrl'));
  fx = await createExecutionFixture(ctx);
}, 180_000);

afterAll(async () => {
  await ctx?.close();
});

describe('the pull carries the review of every line (ADR-071)', () => {
  it('pulls a line returned among pending ones, though the update stays pending', async () => {
    const updateId = await makeUpdate(['3', '4']);
    const { cursor } = await pull(fx.tokens.supervisorA);
    await returnLine(updateId, 2);
    const { updates } = await pull(fx.tokens.supervisorA, cursor);
    const update = updates.find((u) => u.id === updateId);
    expect(update?.status).toBe('pending');
    expect(update?.lines.map((line) => line.review)).toEqual([
      {
        lineNo: 1,
        status: 'pending',
        quantity: '3',
        decisionCount: 0,
        correctionCount: 0,
        reason: null,
        materials: [],
        odfPorts: [],
      },
      {
        lineNo: 2,
        status: 'returned',
        quantity: '4',
        decisionCount: 1,
        correctionCount: 0,
        reason: 'العدد في الطبيعة أقل',
        materials: [],
        odfPorts: [],
      },
    ]);
  });
});

describe('a returned line corrected through the sync push (ADR-071)', () => {
  it('applies once with the web rules; a resend is a duplicate; the phone pulls the new state', async () => {
    const updateId = await makeUpdate(['5']);
    await returnLine(updateId, 1);
    const { cursor } = await pull(fx.tokens.supervisorA);
    const clientOpId = randomUUID();
    const payload = {
      updateId: updateId.toUpperCase(),
      lineNo: 1,
      quantity: '2',
      expectedDecisionCount: 1,
    };
    expect(await pushCorrection(fx.tokens.supervisorA, payload, clientOpId)).toEqual({
      clientOpId,
      outcome: 'applied',
      updateId,
    });
    expect(await pushCorrection(fx.tokens.supervisorA, payload, clientOpId)).toEqual({
      clientOpId,
      outcome: 'duplicate',
      updateId,
    });
    const { rows } = await ctx.pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM execution_line_corrections WHERE update_id = $1',
      [updateId],
    );
    expect(rows[0]?.n).toBe(1);
    const { updates } = await pull(fx.tokens.supervisorA, cursor);
    expect(updates.find((u) => u.id === updateId)?.lines[0]?.review).toMatchObject({
      status: 'pending',
      quantity: '2',
      correctionCount: 1,
      reason: null,
    });
  });

  it('refuses another supervisor, a stale return, a line not returned and a line out of reach', async () => {
    const updateId = await makeUpdate(['5', '1']);
    await returnLine(updateId, 1);
    const base = { updateId, lineNo: 1, quantity: '2', expectedDecisionCount: 1 };
    expect(await pushCorrection(fx.tokens.supervisorA2, base)).toMatchObject({
      outcome: 'rejected',
      code: 'NOT_OWN_LINE',
    });
    expect(
      await pushCorrection(fx.tokens.supervisorA, { ...base, expectedDecisionCount: 2 }),
    ).toMatchObject({ outcome: 'rejected', code: 'DECISION_CHANGED' });
    expect(await pushCorrection(fx.tokens.supervisorA, { ...base, lineNo: 2 })).toMatchObject({
      outcome: 'rejected',
      code: 'LINE_NOT_RETURNED',
    });
    // Site B's supervisor: the line is outside his sites, exactly like an unknown one.
    expect(await pushCorrection(fx.tokens.supervisorB, base)).toMatchObject({
      outcome: 'rejected',
      code: 'LINE_NOT_FOUND',
    });
    expect(
      await pushCorrection(fx.tokens.supervisorA, { ...base, updateId: randomUUID() }),
    ).toMatchObject({ outcome: 'rejected', code: 'LINE_NOT_FOUND' });
    // Nothing of the refusals stayed: the line is still returned and uncorrected.
    const { rows } = await ctx.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM sync_operations WHERE kind = 'execution_line.correct'
         AND result->>'updateId' = $1`,
      [updateId],
    );
    expect(rows[0]?.n).toBe(0);
  });
});
