import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ContractorPortalResponseSchema,
  LineReviewStateSchema,
  ReviewLinesResponseSchema,
  UpdateListResponseSchema,
  type LineReviewState,
  type UpdateListItem,
} from '@ftth/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createExecutionFixture, type ExecutionFixture } from './support/execution-fixtures.js';
import { ensureMember, loginAs } from './support/helpers.js';
import { createTestContext, type TestContext } from './support/test-app.js';

/**
 * ADR-063 part 2: per-line QC review, the supervisor's correction of a returned line, the update
 * status derived from its lines, and the quantities that count (contractor cap, portal totals).
 * Real PostGIS. Updates are written with SQL so each test controls exactly what is recorded.
 */

let ctx: TestContext;
let fx: ExecutionFixture;
let qcOfOtherProject: string;
const tag = randomUUID().slice(0, 8);

const http = () => request(ctx.app.getHttpServer());
const as = (token: string) => (req: request.Test) => req.set('Authorization', `Bearer ${token}`);

interface LineSpec {
  item: string;
  quantity: string;
  dims?: { l: string; w: string; d: string };
  contractorLineId?: string;
}

/** Site A (supervisor A) unless `site: 'B'`. Returns the update id. */
async function makeUpdate(
  lines: LineSpec[],
  site: 'A' | 'B' = 'A',
  recordedBy?: string,
): Promise<string> {
  const op = randomUUID();
  const userId = recordedBy ?? (site === 'A' ? fx.userIds.supervisorA : fx.userIds.supervisorB);
  await ctx.pool.query(
    `INSERT INTO sync_operations (client_op_id, project_id, user_id, device_id, kind, payload_sha256, result)
     VALUES ($1, $2, $3, $4, 'execution_update.record', repeat('a', 64), '{}')`,
    [op, fx.projectId, userId, randomUUID()],
  );
  const { rows } = await ctx.pool.query<{ id: string }>(
    `INSERT INTO execution_updates (project_id, client_op_id, feature_id, feature_type,
                                    design_revision_id, work_type, user_id, device_id, captured_at,
                                    work_date)
     VALUES ($1, $2, $3, 'box', $4, 'civil', $5, $6, now(), '2026-11-20') RETURNING id`,
    [
      fx.projectId,
      op,
      site === 'A' ? fx.boxA : fx.boxB,
      site === 'A' ? fx.revisionId : fx.revisionB,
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
          contractor_line_id, length_m, width_m, depth_m)
       VALUES ($1, $2, $3, 'work', $4, $5, $6, $7, $8, $9, $10)`,
      [
        updateId,
        fx.projectId,
        lineNo,
        line.item,
        line.quantity,
        line.contractorLineId ? 'contractor' : 'self',
        line.contractorLineId ?? null,
        line.dims?.l ?? null,
        line.dims?.w ?? null,
        line.dims?.d ?? null,
      ],
    );
  }
  return updateId;
}

interface Decision {
  updateId: string;
  lineNo: number;
  decision: 'approve' | 'reject' | 'return';
  reason?: string | null;
  expectedDecisionCount?: number;
  expectedCorrectionCount?: number;
}

const decide = (token: string, decisions: Decision[], confirm = false, projectId = fx.projectId) =>
  as(token)(http().post(`/projects/${projectId}/execution-review/decisions`)).send({
    decisions: decisions.map((d) => ({
      reason: null,
      expectedDecisionCount: 0,
      expectedCorrectionCount: 0,
      ...d,
    })),
    confirmAboveWorkOrder: confirm,
  });

const correct = (
  token: string,
  updateId: string,
  lineNo: number,
  body: Record<string, unknown>,
  projectId = fx.projectId,
) =>
  as(token)(
    http().put(`/projects/${projectId}/execution-updates/${updateId}/lines/${lineNo}/correction`),
  ).send({ dimensions: null, note: null, expectedDecisionCount: 1, ...body });

async function listItem(token: string, updateId: string): Promise<UpdateListItem> {
  const res = await as(token)(http().get(`/projects/${fx.projectId}/execution-updates?limit=100`));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const item = UpdateListResponseSchema.parse(res.body).items.find((i) => i.id === updateId);
  if (!item) throw new Error('update not in the list');
  return item;
}

async function updateRow(updateId: string) {
  const { rows } = await ctx.pool.query<{ status: string; sync_seq: string }>(
    'SELECT status, sync_seq::text FROM execution_updates WHERE id = $1',
    [updateId],
  );
  return rows[0] ?? { status: '', sync_seq: '' };
}

async function count(table: string, updateId: string): Promise<number> {
  const { rows } = await ctx.pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM ${table} WHERE update_id = $1`,
    [updateId],
  );
  return rows[0]?.n ?? 0;
}

beforeAll(async () => {
  ctx = await createTestContext(inject('databaseUrl'));
  fx = await createExecutionFixture(ctx);
  const email = `lr-qc-other-${tag}@ftth.local`;
  await ensureMember(ctx.pool, {
    email,
    password: 'Qc#123456',
    role: 'qc',
    projectId: fx.otherProjectId,
  });
  qcOfOtherProject = await loginAs(ctx, email, 'Qc#123456');
}, 180_000);

afterAll(async () => {
  await ctx?.close();
});

describe('the list carries the line review state', () => {
  it('shows lineNo, a pending review and what each caller may do', async () => {
    const id = await makeUpdate([
      { item: fx.items.civilPieces, quantity: '2' },
      { item: fx.items.civilMetres, quantity: '5' },
    ]);
    const qc = await listItem(fx.tokens.qc, id);
    expect(qc.lines.map((l) => l.lineNo)).toEqual([1, 2]);
    expect(qc.lines[0]).toMatchObject({
      canReview: true,
      canCorrect: false,
      review: { status: 'pending', quantity: '2', decisionCount: 0, inCertificate: false },
    });
    const supervisor = await listItem(fx.tokens.supervisorA, id);
    expect(supervisor.lines.every((l) => !l.canReview && !l.canCorrect)).toBe(true);
    const pm = await listItem(fx.tokens.pm, id);
    expect(pm.lines.every((l) => l.canReview)).toBe(true);
  });

  it('filters by line status', async () => {
    const id = await makeUpdate([{ item: fx.items.civilPieces, quantity: '1' }]);
    const asked = async (status: string) =>
      UpdateListResponseSchema.parse(
        (
          await as(fx.tokens.qc)(
            http().get(
              `/projects/${fx.projectId}/execution-updates?lineStatus=${status}&limit=100`,
            ),
          )
        ).body,
      ).items.map((i) => i.id);
    expect(await asked('pending')).toContain(id);
    expect(await asked('returned')).not.toContain(id);
    expect(
      (await decide(fx.tokens.qc, [{ updateId: id, lineNo: 1, decision: 'approve' }])).status,
    ).toBe(200);
    expect(await asked('pending')).not.toContain(id);
    expect(await asked('approved')).toContain(id);
  });
});

describe('review decisions', () => {
  it('approves, keeps the history, writes one event per line and moves the update status', async () => {
    const id = await makeUpdate([
      { item: fx.items.civilPieces, quantity: '2' },
      { item: fx.items.civilMetres, quantity: '5' },
    ]);
    const before = await updateRow(id);
    const first = await decide(fx.tokens.qc, [{ updateId: id, lineNo: 1, decision: 'approve' }]);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const lines = ReviewLinesResponseSchema.parse(first.body).lines;
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      status: 'approved',
      decisionCount: 1,
      quantity: '2',
      decisions: [{ decisionNo: 1, decision: 'approve', reason: null }],
    });
    expect(lines[0]?.decisions[0]?.decidedByName).toBeTruthy();
    // One line still pending: the update (what the phone reads) stays pending.
    expect((await updateRow(id)).status).toBe('pending');

    const second = await decide(fx.tokens.pm, [
      { updateId: id, lineNo: 2, decision: 'reject', reason: 'wrong place' },
    ]);
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    const after = await updateRow(id);
    // Every line decided, one approved: approved. The sync cursor moved so the phone pulls it.
    expect(after.status).toBe('approved');
    expect(BigInt(after.sync_seq)).toBeGreaterThan(BigInt(before.sync_seq));

    const events = await ctx.pool.query<{ type: string; entity_id: string; actor_id: string }>(
      `SELECT type, entity_id, actor_id FROM events WHERE entity = 'execution_update_line'
       AND entity_id LIKE $1 ORDER BY id`,
      [`${id}:%`],
    );
    expect(events.rows.map((e) => [e.type, e.entity_id])).toEqual([
      ['execution_update_line.decided', `${id}:1`],
      ['execution_update_line.decided', `${id}:2`],
    ]);
  });

  it('derives the update status: all rejected is rejected, with the reason', async () => {
    const id = await makeUpdate([{ item: fx.items.civilPieces, quantity: '1' }]);
    const res = await decide(fx.tokens.qc, [
      { updateId: id, lineNo: 1, decision: 'reject', reason: 'duplicate' },
    ]);
    expect(res.status).toBe(200);
    expect(await updateRow(id)).toMatchObject({ status: 'rejected' });
    const row = await ctx.pool.query('SELECT review_reason FROM execution_updates WHERE id = $1', [
      id,
    ]);
    expect(row.rows[0]).toEqual({ review_reason: 'duplicate' });
    // Changed with a reason: approved again.
    const changed = await decide(fx.tokens.qc, [
      {
        updateId: id,
        lineNo: 1,
        decision: 'approve',
        reason: 'it was right after all',
        expectedDecisionCount: 1,
      },
    ]);
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect((await updateRow(id)).status).toBe('approved');
    expect(ReviewLinesResponseSchema.parse(changed.body).lines[0]?.decisions).toHaveLength(2);
  });

  it('answers DECISION_CHANGED when the reviewer saw an older state', async () => {
    const id = await makeUpdate([{ item: fx.items.civilPieces, quantity: '1' }]);
    const res = await decide(fx.tokens.qc, [
      { updateId: id, lineNo: 1, decision: 'approve', expectedDecisionCount: 3 },
    ]);
    expect(res.status).toBe(409);
    expect(res.body.details).toMatchObject({ reason: 'DECISION_CHANGED' });
    const wrongCorrections = await decide(fx.tokens.qc, [
      { updateId: id, lineNo: 1, decision: 'approve', expectedCorrectionCount: 1 },
    ]);
    expect(wrongCorrections.body.details).toMatchObject({ reason: 'DECISION_CHANGED' });
  });

  it('answers SAME_DECISION, and REASON_REQUIRED when an earlier decision is changed without one', async () => {
    const id = await makeUpdate([{ item: fx.items.civilPieces, quantity: '1' }]);
    expect(
      (await decide(fx.tokens.qc, [{ updateId: id, lineNo: 1, decision: 'approve' }])).status,
    ).toBe(200);
    const same = await decide(fx.tokens.qc, [
      { updateId: id, lineNo: 1, decision: 'approve', expectedDecisionCount: 1 },
    ]);
    expect(same.status).toBe(409);
    expect(same.body.details).toMatchObject({ reason: 'SAME_DECISION' });

    // Rejecting or returning without a reason is refused by the contract (400) ...
    const noReason = await decide(fx.tokens.qc, [
      { updateId: id, lineNo: 1, decision: 'reject', expectedDecisionCount: 1 },
    ]);
    expect(noReason.status).toBe(400);
    // ... and changing a rejection back to approved needs one too (409).
    expect(
      (
        await decide(fx.tokens.qc, [
          { updateId: id, lineNo: 1, decision: 'reject', reason: 'x', expectedDecisionCount: 1 },
        ])
      ).status,
    ).toBe(200);
    const bare = await decide(fx.tokens.qc, [
      { updateId: id, lineNo: 1, decision: 'approve', expectedDecisionCount: 2 },
    ]);
    expect(bare.status).toBe(409);
    expect(bare.body.details).toMatchObject({ reason: 'REASON_REQUIRED' });
  });

  it('is all or nothing: one bad line writes none', async () => {
    const id = await makeUpdate([
      { item: fx.items.civilPieces, quantity: '1' },
      { item: fx.items.civilMetres, quantity: '1' },
    ]);
    const before = await updateRow(id);
    const res = await decide(fx.tokens.qc, [
      { updateId: id, lineNo: 1, decision: 'approve' },
      { updateId: id, lineNo: 2, decision: 'approve', expectedDecisionCount: 7 },
    ]);
    expect(res.status).toBe(409);
    expect(await count('execution_line_decisions', id)).toBe(0);
    expect(await updateRow(id)).toEqual(before);
    // An unknown line anywhere in the request is 404 and writes nothing.
    const missing = await decide(fx.tokens.qc, [
      { updateId: id, lineNo: 1, decision: 'approve' },
      { updateId: id, lineNo: 9, decision: 'approve' },
    ]);
    expect(missing.status).toBe(404);
    expect(await count('execution_line_decisions', id)).toBe(0);
    // The good request works as a bulk approval.
    const bulk = await decide(fx.tokens.qc, [
      { updateId: id, lineNo: 1, decision: 'approve' },
      { updateId: id, lineNo: 2, decision: 'approve' },
    ]);
    expect(bulk.status).toBe(200);
    expect(await count('execution_line_decisions', id)).toBe(2);
    expect((await updateRow(id)).status).toBe('approved');
  });

  it('warns ABOVE_WORK_ORDER with the items and goes on once confirmed', async () => {
    // civilMetres: work order 100 m.
    const one = await makeUpdate([{ item: fx.items.civilMetres, quantity: '60' }]);
    const two = await makeUpdate([{ item: fx.items.civilMetres, quantity: '60' }]);
    // Earlier tests may have accepted some of this item already.
    const prior = await ctx.pool.query<{ n: string }>(
      `SELECT COALESCE(sum(quantity), 0)::text AS n FROM execution_line_state
       WHERE project_id = $1 AND work_order_item_id = $2 AND status = 'approved'`,
      [fx.projectId, fx.items.civilMetres],
    );
    const expected = String(Number(prior.rows[0]?.n ?? '0') + 120);
    expect(
      (await decide(fx.tokens.qc, [{ updateId: one, lineNo: 1, decision: 'approve' }])).status,
    ).toBe(200);
    const warn = await decide(fx.tokens.qc, [{ updateId: two, lineNo: 1, decision: 'approve' }]);
    expect(warn.status).toBe(409);
    expect(warn.body.details).toMatchObject({
      reason: 'ABOVE_WORK_ORDER',
      items: [
        {
          workOrderItemId: fx.items.civilMetres,
          code: 'C-01',
          workOrderQuantity: '100',
          acceptedQuantity: expected,
        },
      ],
    });
    expect(await count('execution_line_decisions', two)).toBe(0);
    const confirmed = await decide(
      fx.tokens.qc,
      [{ updateId: two, lineNo: 1, decision: 'approve' }],
      true,
    );
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    // Rejecting never warns.
    const three = await makeUpdate([{ item: fx.items.civilMetres, quantity: '60' }]);
    expect(
      (
        await decide(fx.tokens.qc, [
          { updateId: three, lineNo: 1, decision: 'reject', reason: 'no' },
        ])
      ).status,
    ).toBe(200);
  });

  it('keeps decisions append-only in the database', async () => {
    const id = await makeUpdate([{ item: fx.items.civilPieces, quantity: '1' }]);
    await decide(fx.tokens.qc, [{ updateId: id, lineNo: 1, decision: 'approve' }]);
    await expect(
      ctx.pool.query(`UPDATE execution_line_decisions SET reason = 'x' WHERE update_id = $1`, [id]),
    ).rejects.toThrow(/append-only/);
    await expect(
      ctx.pool.query(`DELETE FROM execution_line_decisions WHERE update_id = $1`, [id]),
    ).rejects.toThrow(/append-only/);
  });
});

describe('who may review', () => {
  it('refuses the supervisor, a contractor user and anonymous callers', async () => {
    const id = await makeUpdate([{ item: fx.items.civilPieces, quantity: '1' }]);
    for (const token of [fx.tokens.supervisorA, fx.tokens.contractor]) {
      const res = await decide(token, [{ updateId: id, lineNo: 1, decision: 'approve' }]);
      expect(res.status).toBe(403);
    }
    const anonymous = await http()
      .post(`/projects/${fx.projectId}/execution-review/decisions`)
      .send({});
    expect(anonymous.status).toBe(401);
    expect(await count('execution_line_decisions', id)).toBe(0);
  });

  it('lets the PM and the admin decide on a line of their own recording', async () => {
    const pm = await ctx.pool.query<{ id: string }>(
      `SELECT id FROM users WHERE email = 'pm@ftth.local'`,
    );
    const id = await makeUpdate(
      [{ item: fx.items.civilPieces, quantity: '1' }],
      'A',
      pm.rows[0]?.id,
    );
    const res = await decide(fx.tokens.admin, [{ updateId: id, lineNo: 1, decision: 'approve' }]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('does not let the QC of another project touch this project', async () => {
    const id = await makeUpdate([{ item: fx.items.civilPieces, quantity: '1' }]);
    // Not a member of this project: refused by the project guard.
    const outsider = await decide(qcOfOtherProject, [
      { updateId: id, lineNo: 1, decision: 'approve' },
    ]);
    expect([403, 404]).toContain(outsider.status);
    // A member of the other project naming a line of this one: the line is not found there.
    const crossed = await decide(
      qcOfOtherProject,
      [{ updateId: id, lineNo: 1, decision: 'approve' }],
      false,
      fx.otherProjectId,
    );
    expect(crossed.status).toBe(404);
    expect(await count('execution_line_decisions', id)).toBe(0);
  });
});

describe('return, correction and review again', () => {
  it('returns a line, the supervisor corrects it, it is pending again and is approved at the new quantity', async () => {
    const id = await makeUpdate([
      { item: fx.items.civilPieces, quantity: '4' },
      { item: fx.items.civilMetres, quantity: '9' },
    ]);
    // Not returned yet.
    const early = await correct(fx.tokens.supervisorA, id, 1, { quantity: '3' });
    expect(early.status).toBe(409);
    expect(early.body.details).toMatchObject({ reason: 'LINE_NOT_RETURNED' });

    const returned = await decide(fx.tokens.qc, [
      { updateId: id, lineNo: 1, decision: 'return', reason: 'count again' },
    ]);
    expect(returned.status, JSON.stringify(returned.body)).toBe(200);
    expect(ReviewLinesResponseSchema.parse(returned.body).lines[0]).toMatchObject({
      status: 'returned',
      reason: 'count again',
    });
    expect((await updateRow(id)).status).toBe('pending');
    const seen = await listItem(fx.tokens.supervisorA, id);
    expect(seen.lines[0]).toMatchObject({ canCorrect: true, canReview: false });
    expect(seen.lines[1]?.canCorrect).toBe(false);
    // The QC cannot correct: the supervisor does.
    expect((await listItem(fx.tokens.qc, id)).lines[0]?.canCorrect).toBe(false);

    // Another supervisor of the same site: not his line. Another site: not found.
    const other = await correct(fx.tokens.supervisorA2, id, 1, { quantity: '3' });
    expect(other.status).toBe(409);
    expect(other.body.details).toMatchObject({ reason: 'NOT_OWN_LINE' });
    expect((await correct(fx.tokens.supervisorB, id, 1, { quantity: '3' })).status).toBe(404);
    // The QC / PM cannot use the correction (no execution:write for a reviewer role... they hold it as PM only).
    expect((await correct(fx.tokens.qc, id, 1, { quantity: '3' })).status).toBe(403);
    // A stale view of the return.
    const stale = await correct(fx.tokens.supervisorA, id, 1, {
      quantity: '3',
      expectedDecisionCount: 2,
    });
    expect(stale.body.details).toMatchObject({ reason: 'DECISION_CHANGED' });

    const done = await correct(fx.tokens.supervisorA, id, 1, { quantity: '3', note: 'recounted' });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const state: LineReviewState = LineReviewStateSchema.parse(done.body);
    expect(state).toMatchObject({
      status: 'pending',
      quantity: '3',
      recordedQuantity: '4',
      correctionCount: 1,
      decisionCount: 1,
      corrections: [
        { correctionNo: 1, quantityBefore: '4', quantityAfter: '3', note: 'recounted' },
      ],
    });
    // Corrected once: a second correction is refused (the line is pending now).
    expect((await correct(fx.tokens.supervisorA, id, 1, { quantity: '2' })).status).toBe(409);

    // The reviewer who still saw the return is told; with the fresh counts the approval needs no reason.
    const stalePick = await decide(fx.tokens.qc, [
      { updateId: id, lineNo: 1, decision: 'approve', expectedDecisionCount: 1 },
    ]);
    expect(stalePick.body.details).toMatchObject({ reason: 'DECISION_CHANGED' });
    const approved = await decide(fx.tokens.qc, [
      {
        updateId: id,
        lineNo: 1,
        decision: 'approve',
        expectedDecisionCount: 1,
        expectedCorrectionCount: 1,
      },
    ]);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(ReviewLinesResponseSchema.parse(approved.body).lines[0]).toMatchObject({
      status: 'approved',
      quantity: '3',
      decisionCount: 2,
    });
    // Line 2 is still pending, so is the update.
    expect((await updateRow(id)).status).toBe('pending');

    const corrected = await ctx.pool.query(
      `SELECT type FROM events WHERE entity_id = $1 ORDER BY id`,
      [`${id}:1`],
    );
    expect(corrected.rows.map((r: { type: string }) => r.type)).toEqual([
      'execution_update_line.decided',
      'execution_update_line.corrected',
      'execution_update_line.decided',
    ]);
    await expect(
      ctx.pool.query(`DELETE FROM execution_line_corrections WHERE update_id = $1`, [id]),
    ).rejects.toThrow(/append-only/);
  });

  it('a corrected line counts at its new quantity in the accepted total above the work order', async () => {
    // installation: work order 5. Record 4, return, correct to 2, approve; then 4 more is fine
    // only up to 5: 2 + 4 = 6 warns.
    const a = await makeUpdate([{ item: fx.items.installation, quantity: '4' }]);
    await decide(fx.tokens.qc, [{ updateId: a, lineNo: 1, decision: 'return', reason: 'less' }]);
    await correct(fx.tokens.supervisorA, a, 1, { quantity: '2' });
    expect(
      (
        await decide(fx.tokens.qc, [
          {
            updateId: a,
            lineNo: 1,
            decision: 'approve',
            expectedDecisionCount: 1,
            expectedCorrectionCount: 1,
          },
        ])
      ).status,
    ).toBe(200);
    const b = await makeUpdate([{ item: fx.items.installation, quantity: '4' }]);
    const warn = await decide(fx.tokens.qc, [{ updateId: b, lineNo: 1, decision: 'approve' }]);
    expect(warn.body.details).toMatchObject({
      reason: 'ABOVE_WORK_ORDER',
      items: [{ acceptedQuantity: '6', workOrderQuantity: '5' }],
    });
  });

  it('keeps quantity = L x W x D on a dimensioned line', async () => {
    const id = await makeUpdate([
      { item: fx.items.civilMetres, quantity: '3.15', dims: { l: '10', w: '0.35', d: '0.9' } },
    ]);
    await decide(fx.tokens.qc, [{ updateId: id, lineNo: 1, decision: 'return', reason: 'depth' }]);
    const dims = { lengthM: '10', widthM: '0.35', depthM: '0.8' };
    const wrong = await correct(fx.tokens.supervisorA, id, 1, {
      quantity: '3.15',
      dimensions: dims,
    });
    expect(wrong.status).toBe(409);
    expect(wrong.body.details).toMatchObject({ reason: 'QUANTITY_NOT_VOLUME', expected: '2.8' });
    const missing = await correct(fx.tokens.supervisorA, id, 1, { quantity: '2.8' });
    expect(missing.status).toBe(400);
    const ok = await correct(fx.tokens.supervisorA, id, 1, { quantity: '2.8', dimensions: dims });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const row = await ctx.pool.query(
      `SELECT length_m::text, depth_m::text FROM execution_line_corrections WHERE update_id = $1`,
      [id],
    );
    expect(row.rows[0]).toEqual({ length_m: '10.0000', depth_m: '0.8000' });
    // A line without dimensions refuses them.
    const plain = await makeUpdate([{ item: fx.items.civilPieces, quantity: '2' }]);
    await decide(fx.tokens.qc, [{ updateId: plain, lineNo: 1, decision: 'return', reason: 'r' }]);
    const extra = await correct(fx.tokens.supervisorA, plain, 1, {
      quantity: '1',
      dimensions: dims,
    });
    expect(extra.status).toBe(400);
  });

  it('lets a supervisor correct only on his own sites', async () => {
    const id = await makeUpdate([{ item: fx.items.civilPieces, quantity: '2' }], 'B');
    await decide(fx.tokens.qc, [{ updateId: id, lineNo: 1, decision: 'return', reason: 'r' }]);
    // Supervisor A (site A) reaches nothing of site B; supervisor B reaches his own line.
    expect((await correct(fx.tokens.supervisorA, id, 1, { quantity: '1' })).status).toBe(404);
    expect((await correct(fx.tokens.supervisorB, id, 1, { quantity: '1' })).status).toBe(200);
  });
});

describe('quantities that count use the line status and the quantity in force', () => {
  it('frees a rejected line from the contractor cap and counts a correction, and the portal shows it', async () => {
    // A contractor with 5 pieces on civilPieces at 10, work from 2026-10-01.
    const email = `lr-portal-${tag}@ftth.local`;
    // The fixture's contract price is 0, so is his price (totals of value are 0: quantities show).
    const client = await ctx.pool.connect();
    await client.query('BEGIN');
    let registrationId: string;
    let lineId: string;
    try {
      const contractor = await client.query<{ id: string }>(
        `INSERT INTO contractors (name, contact_name, contact_phone)
         VALUES ($1, 'Contact', '01012345678') RETURNING id`,
        [`LR contractor ${tag}`],
      );
      const registration = await client.query<{ id: string }>(
        `INSERT INTO contractor_registrations (project_id, work_order_id, contractor_id, registered_on)
         VALUES ($1, $2, $3, '2026-10-01') RETURNING id`,
        [fx.projectId, fx.workOrderId, contractor.rows[0]?.id],
      );
      registrationId = registration.rows[0]?.id ?? '';
      const line = await client.query<{ id: string }>(
        `INSERT INTO contractor_lines (project_id, registration_id, work_order_item_id, quantity)
         VALUES ($1, $2, $3, 5) RETURNING id`,
        [fx.projectId, registrationId, fx.items.civilPieces],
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
    const account = await as(fx.tokens.admin)(
      http().post(`/admin/projects/${fx.projectId}/contractors/${registrationId}/accounts`),
    ).send({ email, displayName: 'LR Contractor', password: 'Portal#12345', locale: 'ar' });
    expect(account.status, JSON.stringify(account.body)).toBe(201);
    const token = await loginAs(ctx, email, 'Portal#12345');
    const portal = async () => {
      const res = await as(token)(http().get('/contractor/me'));
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return ContractorPortalResponseSchema.parse(res.body);
    };

    const u1 = await makeUpdate([
      { item: fx.items.civilPieces, quantity: '3', contractorLineId: lineId },
    ]);
    const u2 = await makeUpdate([
      { item: fx.items.civilPieces, quantity: '2', contractorLineId: lineId },
    ]);
    // The cap (5) is full: another piece does not fit.
    await expect(
      makeUpdate([{ item: fx.items.civilPieces, quantity: '1', contractorLineId: lineId }]),
    ).rejects.toThrow(/contractor quantity exceeded/);

    // Earlier tests accepted pieces of this item: the warning is confirmed.
    const approvedFirst = await decide(
      fx.tokens.qc,
      [{ updateId: u1, lineNo: 1, decision: 'approve' }],
      true,
    );
    expect(approvedFirst.status, JSON.stringify(approvedFirst.body)).toBe(200);
    let me = await portal();
    const quantityOf = (status: string) =>
      me.work.filter((w) => w.status === status).reduce((sum, w) => sum + Number(w.quantity), 0);
    expect([quantityOf('approved'), quantityOf('pending'), quantityOf('rejected')]).toEqual([
      3, 2, 0,
    ]);

    // Rejecting u2 frees its 2 pieces for the cap and moves its value to rejected.
    await decide(fx.tokens.qc, [{ updateId: u2, lineNo: 1, decision: 'reject', reason: 'bad' }]);
    me = await portal();
    expect([quantityOf('approved'), quantityOf('pending'), quantityOf('rejected')]).toEqual([
      3, 0, 2,
    ]);
    const rejectedWork = me.work.find((w) => w.status === 'rejected');
    expect(rejectedWork).toMatchObject({ quantity: '2', reviewReason: 'bad' });
    const u3 = await makeUpdate([
      { item: fx.items.civilPieces, quantity: '2', contractorLineId: lineId },
    ]);

    // A returned line is still pending for him; its correction counts at the new quantity, and
    // it may not take the contractor over his cap (3 approved + 2 + more).
    await decide(fx.tokens.qc, [
      { updateId: u3, lineNo: 1, decision: 'return', reason: 'recount' },
    ]);
    me = await portal();
    expect([quantityOf('approved'), quantityOf('pending'), quantityOf('rejected')]).toEqual([
      3, 2, 2,
    ]);
    const over = await correct(fx.tokens.supervisorA, u3, 1, { quantity: '3' });
    expect(over.status).toBe(409);
    expect(over.body.details).toMatchObject({ reason: 'CONTRACTOR_QUANTITY_EXCEEDED' });
    expect((await correct(fx.tokens.supervisorA, u3, 1, { quantity: '1' })).status).toBe(200);
    me = await portal();
    expect([quantityOf('approved'), quantityOf('pending'), quantityOf('rejected')]).toEqual([
      3, 1, 2,
    ]);
    expect(
      me.registrations.flatMap((r) => r.lines).find((l) => l.contractorLineId === lineId)
        ?.recordedQuantity,
    ).toBe('4');
  });
});

describe('a rejected line that counts again (ADR-069)', () => {
  /** A fresh contractor holding `quantity` metres. */
  async function contractorLine(quantity: string): Promise<string> {
    const client = await ctx.pool.connect();
    try {
      await client.query('BEGIN');
      const contractor = await client.query<{ id: string }>(
        `INSERT INTO contractors (name, contact_name, contact_phone)
         VALUES ($1, 'Contact', '01012345678') RETURNING id`,
        [`LR contractor ${randomUUID()}`],
      );
      const registration = await client.query<{ id: string }>(
        `INSERT INTO contractor_registrations (project_id, work_order_id, contractor_id, registered_on)
         VALUES ($1, $2, $3, '2026-10-01') RETURNING id`,
        [fx.projectId, fx.workOrderId, contractor.rows[0]?.id],
      );
      const line = await client.query<{ id: string }>(
        `INSERT INTO contractor_lines (project_id, registration_id, work_order_item_id, quantity)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [fx.projectId, registration.rows[0]?.id, fx.items.civilMetres, quantity],
      );
      await client.query(
        `INSERT INTO contractor_line_prices (contractor_line_id, effective_from, unit_price)
         VALUES ($1, '2026-10-01', 0)`,
        [line.rows[0]?.id],
      );
      await client.query('COMMIT');
      return line.rows[0]?.id ?? '';
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  const work = (line: string, quantity: string) =>
    makeUpdate([{ item: fx.items.civilMetres, quantity, contractorLineId: line }]);
  const on = (updateId: string, decision: Decision['decision'], expectedDecisionCount: number) => ({
    updateId,
    lineNo: 1,
    decision,
    reason: 'again',
    expectedDecisionCount,
  });
  const send = async (...decisions: Decision[]) => {
    const res = await decide(fx.tokens.qc, decisions, true);
    return res.status === 200 ? 'ok' : (res.body.details?.reason as string);
  };

  it('is refused above the contractor quantity, with the request’s other decisions counted', async () => {
    const line = await contractorLine('10');
    const first = await work(line, '6');
    expect(await send(on(first, 'reject', 0))).toBe('ok');
    const second = await work(line, '6');
    for (const decision of ['approve', 'return'] as const) {
      expect(await send(on(first, decision, 1))).toBe('CONTRACTOR_QUANTITY_EXCEEDED');
    }
    expect(await count('execution_line_decisions', first)).toBe(1);
    // The rejection of the other line frees the room, whichever comes first in the request.
    expect(await send(on(first, 'approve', 1), on(second, 'reject', 0))).toBe('ok');
    expect(await send(on(first, 'reject', 2), on(second, 'return', 1))).toBe('ok');
    // Two rejected lines that do not fit together.
    expect(await send(on(second, 'reject', 2))).toBe('ok');
    expect(await send(on(first, 'approve', 3), on(second, 'approve', 3))).toBe(
      'CONTRACTOR_QUANTITY_EXCEEDED',
    );
    expect(await send(on(second, 'approve', 3))).toBe('ok');
  });

  it('two reviewers at once never take the contractor above his quantity', async () => {
    const line = await contractorLine('10');
    const one = await work(line, '6');
    expect(await send(on(one, 'reject', 0))).toBe('ok');
    const two = await work(line, '6');
    expect(await send(on(two, 'reject', 0))).toBe('ok');
    const results = await Promise.all([send(on(one, 'approve', 1)), send(on(two, 'approve', 1))]);
    expect(results.sort()).toEqual(['CONTRACTOR_QUANTITY_EXCEEDED', 'ok']);
  });

  it('the database refuses it at commit, in any order of the batch', async () => {
    const line = await contractorLine('10');
    const one = await work(line, '6');
    expect(await send(on(one, 'reject', 0))).toBe('ok');
    const two = await work(line, '6');
    const insert = `INSERT INTO execution_line_decisions
      (project_id, update_id, line_no, decision_no, decision, reason, decided_by)
      VALUES ($1, $2, 1, $3, $4, 'r', $5)`;
    const row = (id: string, no: number, decision: string) => [
      fx.projectId,
      id,
      no,
      decision,
      fx.userIds.supervisorA,
    ];
    await expect(ctx.pool.query(insert, row(one, 2, 'approve'))).rejects.toThrow(
      /contractor quantity exceeded/,
    );
    const client = await ctx.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(insert, row(one, 2, 'return'));
      await client.query(insert, row(two, 1, 'reject'));
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    expect(await count('execution_line_decisions', one)).toBe(2);
  });
});

describe('trial data approved or rejected as a whole before this change', () => {
  it('becomes that decision on every line (the 0032 backfill statement)', async () => {
    const approved = await makeUpdate([
      { item: fx.items.civilPieces, quantity: '1' },
      { item: fx.items.civilMetres, quantity: '1' },
    ]);
    const rejected = await makeUpdate([{ item: fx.items.civilPieces, quantity: '1' }]);
    // An update reviewed as a whole the old way (the guard lets the review fields change).
    await ctx.pool.query(`UPDATE execution_updates SET status = 'approved' WHERE id = $1`, [
      approved,
    ]);
    await ctx.pool.query(
      `UPDATE execution_updates SET status = 'rejected', review_reason = 'old reason' WHERE id = $1`,
      [rejected],
    );
    expect((await listItem(fx.tokens.qc, approved)).lines[0]?.review?.status).toBe('pending');

    // The migration's own INSERT, run for these two updates only.
    const migration = readFileSync(
      fileURLToPath(new URL('../src/db/migrations/0032_line_review.sql', import.meta.url)),
      'utf8',
    );
    const backfill =
      /INSERT INTO execution_line_decisions[\s\S]*?WHERE u\.status IN \('approved', 'rejected'\);/.exec(
        migration,
      )?.[0];
    expect(backfill).toBeTruthy();
    await ctx.pool.query(
      (backfill ?? '').replace(
        "WHERE u.status IN ('approved', 'rejected');",
        `WHERE u.status IN ('approved', 'rejected') AND u.id IN ('${approved}', '${rejected}');`,
      ),
    );
    const one = await listItem(fx.tokens.qc, approved);
    expect(one.lines.map((l) => l.review?.status)).toEqual(['approved', 'approved']);
    expect(one.lines[0]?.review?.decisions[0]).toMatchObject({
      decisionNo: 1,
      decision: 'approve',
    });
    const two = await listItem(fx.tokens.qc, rejected);
    expect(two.lines[0]?.review).toMatchObject({ status: 'rejected', reason: 'old reason' });
    // A decision can then be changed with a reason, from decision count 1.
    const changed = await decide(
      fx.tokens.qc,
      [
        {
          updateId: rejected,
          lineNo: 1,
          decision: 'approve',
          reason: 'ok',
          expectedDecisionCount: 1,
        },
      ],
      true,
    );
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
  });
});
