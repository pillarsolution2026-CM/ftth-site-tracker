import { createHash, randomUUID } from 'node:crypto';
import {
  CertificateSchema,
  OfflineBundleSchema,
  SyncChangesResponseSchema,
  SyncPushResponseSchema,
  TakeoffResponseSchema,
  UpdateListResponseSchema,
  scopeKeyOf,
  type CertificateScope,
  type OpResult,
} from '@ftth/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  createExecutionFixture,
  makeExisting,
  type ExecutionFixture,
} from './support/execution-fixtures.js';
import { createTestContext, type TestContext } from './support/test-app.js';

/**
 * ADR-083 (owner 2026-12-23): a work-order line its contractors split by scope (تركيب / لحام)
 * counts for the client once per element, and only when every part is done on it; the own crew
 * names the part it did. Real PostGIS, as everywhere.
 */
let ctx: TestContext;
let fx: ExecutionFixture;
let installLine: string;
let spliceLine: string;
let installer: string;

const INSTALL = 'تركيب البوكس';
const SPLICE = 'لحام البوكس';

const http = () => request(ctx.app.getHttpServer());
const as = (token: string) => (req: request.Test) => req.set('Authorization', `Bearer ${token}`);
const DEVICE = randomUUID();
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

type Performer =
  { kind: 'self'; scope?: string } | { kind: 'contractor'; contractorLineId: string };

/** One contractor on the installation item (I-01) with one scope, for 2 pieces. */
async function registerScope(name: string, scope: string): Promise<{ id: string; line: string }> {
  // A contractor line needs its price in the same transaction (migration 0013).
  const client = await ctx.pool.connect();
  try {
    await client.query('BEGIN');
    const contractor = await client.query<{ id: string }>(
      `INSERT INTO contractors (name, contact_name, contact_phone)
       VALUES ($1, 'Contact', '0100000000') RETURNING id`,
      [`${name} ${randomUUID().slice(0, 8)}`],
    );
    const contractorId = contractor.rows[0]?.id ?? '';
    const registration = await client.query<{ id: string }>(
      `INSERT INTO contractor_registrations (project_id, work_order_id, contractor_id, registered_on)
       VALUES ($1, $2, $3, '2026-11-01') RETURNING id`,
      [fx.projectId, fx.workOrderId, contractorId],
    );
    const line = await client.query<{ id: string }>(
      `INSERT INTO contractor_lines (project_id, registration_id, work_order_item_id, scope,
                                     scope_key, quantity)
       VALUES ($1, $2, $3, $4, $5, 2) RETURNING id`,
      [fx.projectId, registration.rows[0]?.id, fx.items.installation, scope, scopeKeyOf(scope)],
    );
    const lineId = line.rows[0]?.id ?? '';
    await client.query(
      `INSERT INTO contractor_line_prices (contractor_line_id, effective_from, unit_price)
       VALUES ($1, '2026-11-01', 0)`,
      [lineId],
    );
    await client.query('COMMIT');
    return { id: contractorId, line: lineId };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

function op(
  featureId: string,
  lines: { item: string; quantity: string; performer: Performer }[],
  workType = 'installation',
) {
  const photo = Buffer.alloc(3000, 1);
  photo.set([0xff, 0xd8, 0xff, 0xe0], 0);
  photo.set([0xff, 0xd9], photo.length - 2);
  const now = new Date().toISOString();
  return {
    kind: 'execution_update.record',
    clientOpId: randomUUID(),
    capturedAt: now,
    payload: {
      featureId,
      designRevisionId: fx.revisionId,
      workType,
      lines: lines.map((line) => ({
        workOrderItemId: line.item,
        quantity: line.quantity,
        role: 'work',
        performer: line.performer,
      })),
      label: null,
      note: null,
      gps: null,
      photos: [
        {
          photoId: randomUUID(),
          requirementKey: 'general',
          sha256: sha(photo),
          sizeBytes: photo.length,
          contentType: 'image/jpeg',
          takenAt: now,
          gps: null,
        },
      ],
      acknowledgedWarnings: [],
      workDate: null,
    },
  };
}

async function push(operation: unknown): Promise<OpResult> {
  const res = await as(fx.tokens.supervisorA)(
    http().post(`/projects/${fx.projectId}/sync/push`),
  ).send({ deviceId: DEVICE, ops: [operation] });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const [result] = SyncPushResponseSchema.parse(res.body).results;
  if (!result) throw new Error('no result');
  return result;
}

/** Recorded through the push; returns the update id. */
async function recorded(
  featureId: string,
  lines: { item: string; quantity: string; performer: Performer }[],
): Promise<string> {
  const result = await push(op(featureId, lines));
  expect(result.outcome, JSON.stringify(result)).toBe('applied');
  return result.outcome === 'applied' ? result.updateId : '';
}

async function flagsOf(updateId: string): Promise<string[]> {
  const { rows } = await ctx.pool.query<{ flags: string[] }>(
    'SELECT flags FROM execution_updates WHERE id = $1',
    [updateId],
  );
  return rows[0]?.flags ?? [];
}

async function decide(updateId: string, confirmAboveWorkOrder = true) {
  return as(fx.tokens.pm)(http().post(`/projects/${fx.projectId}/execution-review/decisions`)).send(
    {
      decisions: [
        {
          updateId,
          lineNo: 1,
          decision: 'approve',
          reason: null,
          expectedDecisionCount: 0,
          expectedCorrectionCount: 0,
        },
      ],
      confirmAboveWorkOrder,
    },
  );
}

async function installationRow(query = '') {
  const res = await as(fx.tokens.pm)(
    http().get(`/projects/${fx.projectId}/work-orders/${fx.workOrderId}/takeoff${query}`),
  );
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const row = TakeoffResponseSchema.parse(res.body).rows.find(
    (r) => r.workOrderItemId === fx.items.installation,
  );
  if (!row) throw new Error('no installation row');
  return row;
}

async function catalogRecorded(): Promise<string | undefined> {
  const res = await as(fx.tokens.supervisorA)(
    http().get(`/projects/${fx.projectId}/sync/bootstrap`),
  );
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return OfflineBundleSchema.parse(res.body).catalog.find((c) => c.id === fx.items.installation)
    ?.recordedQuantity;
}

const viaLine = (contractorLineId: string): Performer => ({ kind: 'contractor', contractorLineId });

beforeAll(async () => {
  ctx = await createTestContext(inject('databaseUrl'));
  fx = await createExecutionFixture(ctx);
  const install = await registerScope('Installer', INSTALL);
  const splice = await registerScope('Splicer', SPLICE);
  installLine = install.line;
  spliceLine = splice.line;
  installer = install.id;
  // Each part may do the work order's 2 pieces; the parts together are still 2 boxes.
  await ctx.pool.query('UPDATE work_order_items SET quantity = 2 WHERE id = $1', [
    fx.items.installation,
  ]);
}, 180_000);

afterAll(async () => {
  await ctx?.close();
});

describe('the own crew on a line split by scope', () => {
  it('is refused without its part, with a part the line does not have, and on a line not split', async () => {
    const without = await push(
      op(fx.boxA, [{ item: fx.items.installation, quantity: '1', performer: { kind: 'self' } }]),
    );
    expect(without).toMatchObject({ outcome: 'rejected', code: 'OWN_CREW_PART_REQUIRED' });
    const unknown = await push(
      op(fx.boxA, [
        { item: fx.items.installation, quantity: '1', performer: { kind: 'self', scope: 'دهان' } },
      ]),
    );
    expect(unknown).toMatchObject({ outcome: 'rejected', code: 'OWN_CREW_PART_NOT_FOUND' });
    const notSplit = await push(
      op(
        fx.boxA,
        [{ item: fx.items.civilPieces, quantity: '1', performer: { kind: 'self', scope: SPLICE } }],
        'civil',
      ),
    );
    expect(notSplit).toMatchObject({ outcome: 'rejected', code: 'OWN_CREW_PART_NOT_FOUND' });
  });
});

describe('the client count of a split line', () => {
  let boxInstall: string;
  let boxSplice: string;
  let routeInstall: string;
  let routeSplice: string;

  it('counts an element once, and only when every part is done on it', async () => {
    boxInstall = await recorded(fx.boxA, [
      { item: fx.items.installation, quantity: '1', performer: viaLine(installLine) },
    ]);
    boxSplice = await recorded(fx.boxA, [
      { item: fx.items.installation, quantity: '1', performer: viaLine(spliceLine) },
    ]);
    routeInstall = await recorded(fx.routeA, [
      { item: fx.items.installation, quantity: '1', performer: viaLine(installLine) },
    ]);
    // Three lines, two elements; the route has no splice yet.
    expect(await installationRow()).toMatchObject({ executed: '1', accepted: '0' });
    expect(await catalogRecorded()).toBe('1');
    // A contractor's own takeoff counts his lines as they are.
    expect(await installationRow(`?contractorId=${installer}`)).toMatchObject({ executed: '2' });
  });

  it('takes the own crew on its part, stored as the line writes it', async () => {
    const operation = op(fx.routeA, [
      {
        item: fx.items.installation,
        quantity: '1',
        performer: { kind: 'self', scope: ' لحام  البوكس ' },
      },
    ]);
    const result = await push(operation);
    expect(result.outcome, JSON.stringify(result)).toBe('applied');
    routeSplice = result.outcome === 'applied' ? result.updateId : '';
    const stored = await ctx.pool.query<{ own_scope: string; own_scope_key: string }>(
      `SELECT own_scope, own_scope_key FROM execution_update_lines WHERE update_id = $1`,
      [routeSplice],
    );
    expect(stored.rows).toEqual([{ own_scope: SPLICE, own_scope_key: scopeKeyOf(SPLICE) }]);
    // Four lines of the work order's 2, but each part holds 2: no overrun.
    expect(await flagsOf(routeSplice)).not.toContain('ITEM_OVERRUN');

    const feed = SyncChangesResponseSchema.parse(
      (
        await as(fx.tokens.supervisorA)(
          http().get(`/projects/${fx.projectId}/sync/changes?cursor=0&limit=500`),
        )
      ).body,
    );
    const update = feed.updates.find((u) => u.clientOpId === operation.clientOpId);
    expect(update?.lines[0]?.performer).toEqual({ kind: 'self', scope: SPLICE });
    const list = UpdateListResponseSchema.parse(
      (await as(fx.tokens.pm)(http().get(`/projects/${fx.projectId}/execution-updates`))).body,
    );
    const listed = list.items.find((u) => u.id === routeSplice);
    expect(listed?.lines[0]?.performer).toEqual({ kind: 'self', scope: SPLICE });

    expect(await installationRow()).toMatchObject({ executed: '2', accepted: '0' });
    expect(await catalogRecorded()).toBe('2');
  });

  it('accepts an element when all its parts are approved, without a false above-work-order', async () => {
    // Two installs, then two splices: each part holds 2 of the work order's 2.
    for (const id of [boxInstall, routeInstall, boxSplice, routeSplice]) {
      const res = await decide(id, false);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
    expect(await installationRow()).toMatchObject({ executed: '2', accepted: '2' });
  });

  it('puts each element once on the client certificate', async () => {
    const scope: CertificateScope = {
      siteIds: [fx.siteA],
      cabinets: [],
      mainElements: [
        { featureId: fx.boxA, part: 'both' },
        { featureId: fx.routeA, part: 'both' },
      ],
      addClientCuts: [],
    };
    // ADR-097: the certificate takes finished elements only.
    await makeExisting(ctx.pool, fx.projectId, fx.revisionId, { box: fx.boxA, route: fx.routeA });
    const res = await as(fx.tokens.pm)(http().post(`/projects/${fx.projectId}/certificates`)).send({
      scope,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const certificate = CertificateSchema.parse(res.body);
    const line = certificate.lines.find((l) => l.workOrderItemId === fx.items.installation);
    expect(line?.quantity).toBe('2');
  });

  it('flags an overrun per part, not on the sum of the parts', async () => {
    const id = await recorded(fx.boxA, [
      { item: fx.items.installation, quantity: '1', performer: { kind: 'self', scope: SPLICE } },
    ]);
    // The splices now hold 3 of the work order's 2: an overrun of that part.
    expect(await flagsOf(id)).toContain('ITEM_OVERRUN');
  });
});
