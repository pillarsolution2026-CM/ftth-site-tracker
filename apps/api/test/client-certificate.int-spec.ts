import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  CertificateListResponseSchema,
  CertificateOptionsResponseSchema,
  CertificateSchema,
  certificateTotals,
  TakeoffResponseSchema,
  type Certificate,
  type CertificateScope,
} from '@ftth/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  createApprovedContract,
  createProjectIn,
  createWorkOrderFrom,
} from './support/contract-fixtures.js';
import { E0, N0, publishRevision } from './support/execution-fixtures.js';
import { ensureMember, loginAs, SEED_LOGINS } from './support/helpers.js';
import { createTestContext, type TestContext } from './support/test-app.js';

/**
 * ADR-063 part 4: the client certificate. Real PostGIS. Drawings are published with SQL (as in the
 * other execution tests) and the worker's zone attrs are written straight into design_features;
 * updates and lines are SQL, decisions and certificates go through the API. Every test builds its
 * own work order so the figures are exact.
 */

let ctx: TestContext;
const tag = randomUUID().slice(0, 8);
const http = () => request(ctx.app.getHttpServer());
const as = (token: string) => (req: request.Test) => req.set('Authorization', `Bearer ${token}`);

const logins = {
  pm: { email: `cert-pm-${tag}@ftth.local`, password: 'CertPm#123', role: 'pm' as const },
  qc: { email: `cert-qc-${tag}@ftth.local`, password: 'CertQc#123', role: 'qc' as const },
  sup: {
    email: `cert-sup-${tag}@ftth.local`,
    password: 'CertSup#123',
    role: 'supervisor' as const,
  },
  con: {
    email: `cert-con-${tag}@ftth.local`,
    password: 'CertCon#123',
    role: 'contractor' as const,
  },
};
const tokens = { admin: '', pm: '', qc: '', sup: '', con: '' };
let supervisorId = '';

interface World {
  projectId: string;
  workOrderId: string;
  contractId: string;
  siteA: string;
  siteB: string;
  items: { C01: string; C02: string; I01: string; P01: string };
  generalA: { drawingId: string; revisionId: string; route: string; joint: string };
  secondaryA: {
    drawingId: string;
    revisionId: string;
    cab14: string;
    cab15: string;
    box14: string;
    box15: string;
    route14: string;
    routeOut: string;
    boxNoCab: string;
  };
  secondaryB: { drawingId: string; revisionId: string; cab21: string; box21: string };
}

let w: World;

async function drawingOf(revisionId: string): Promise<string> {
  const { rows } = await ctx.pool.query<{ drawing_id: string }>(
    'SELECT drawing_id FROM design_revisions WHERE id = $1',
    [revisionId],
  );
  return rows[0]?.drawing_id ?? '';
}

/** The worker's attrs, written into a published revision (triggers off for this transaction). */
async function setAttrs(revisionId: string, attrs: Record<string, unknown>): Promise<void> {
  const client = await ctx.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    for (const [featureId, value] of Object.entries(attrs)) {
      await client.query(
        'UPDATE design_features SET attrs = attrs || $3::jsonb WHERE revision_id = $1 AND feature_id = $2',
        [revisionId, featureId, JSON.stringify(value)],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * A project of a fresh contract (C-01 civil m 12.5, C-02 civil pcs 3.123456, I-01 installation
 * pcs 7, P-01 planning 50; VAT 14 unless `vat` is null) with two sites: A holds a General
 * (route, joint) and a Secondary (cabinets 1-4 and 1-5 with their boxes, a route in zone 1-4, a
 * route outside every zone, a box without a cabinet), B a Secondary (cabinet 2-1 and its box).
 */
async function newWorld(
  quantities: Partial<Record<'C-01' | 'C-02' | 'I-01' | 'P-01', string>> = {},
  options: { vat?: string | null; contractId?: string } = {},
): Promise<World> {
  const pool = ctx.pool;
  let contractId = options.contractId;
  let contract;
  if (!contractId) {
    contract = await createApprovedContract(pool, [
      { code: 'C-01', unit: 'م', quantity: '100000', unitPrice: '12.5', workType: 'civil' },
      { code: 'C-02', unit: 'عدد', quantity: '100000', unitPrice: '3.123456', workType: 'civil' },
      { code: 'I-01', unit: 'عدد', quantity: '100000', unitPrice: '7', workType: 'installation' },
      { code: 'P-01', unit: 'م', quantity: '100000', unitPrice: '50', workType: 'planning' },
    ]);
    contractId = contract.contractId;
    const vat = options.vat === undefined ? '14' : options.vat;
    await pool.query('UPDATE contracts SET vat_percent = $2 WHERE id = $1', [contractId, vat]);
  } else {
    const items = await pool.query<{ code: string; id: string }>(
      'SELECT code, id FROM contract_items WHERE contract_id = $1',
      [contractId],
    );
    contract = {
      contractId,
      number: '',
      itemIds: Object.fromEntries(items.rows.map((row) => [row.code, row.id])),
    };
  }
  const projectId = await createProjectIn(pool, contractId, `Certificates ${randomUUID()}`);
  const order = await createWorkOrderFrom(pool, projectId, contract, {
    'C-01': quantities['C-01'] ?? '100',
    'C-02': quantities['C-02'] ?? '100',
    'I-01': quantities['I-01'] ?? '100',
    'P-01': quantities['P-01'] ?? '10',
  });
  const site = async (name: string, position: number) => {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO work_order_sites (id, project_id, work_order_id, name, name_key, position)
       VALUES ($1, $2, $3, $4, $4, $5)`,
      [id, projectId, order.workOrderId, name, position],
    );
    return id;
  };
  const siteA = await site(`Site A ${tag}`, 1);
  const siteB = await site(`Site B ${tag}`, 2);
  const id = () => randomUUID();
  const g = { route: id(), joint: id() };
  const generalRevision = await publishRevision(
    pool,
    projectId,
    [
      {
        id: g.route,
        type: 'route',
        wkt: `LINESTRING(${E0} ${N0}, ${E0 + 500} ${N0})`,
        isNew: true,
      },
      { id: g.joint, type: 'joint', wkt: `POINT(${E0 + 500} ${N0})`, code: 'J1', isNew: true },
    ],
    1,
    'general',
    { siteId: siteA, existing: true },
  );
  const s = {
    cab14: id(),
    cab15: id(),
    box14: id(),
    box15: id(),
    route14: id(),
    routeOut: id(),
    boxNoCab: id(),
  };
  const point = (dx: number) => `POINT(${E0 + dx} ${N0 + 50})`;
  const secondaryRevision = await publishRevision(
    pool,
    projectId,
    [
      { id: s.cab14, type: 'cabinet', wkt: point(1), code: '1-4', isNew: true },
      { id: s.cab15, type: 'cabinet', wkt: point(2), code: '1-5', isNew: true },
      { id: s.box14, type: 'box', wkt: point(3), code: '1-4/1', isNew: true },
      { id: s.box15, type: 'box', wkt: point(4), code: '1-5/1', isNew: true },
      {
        id: s.route14,
        type: 'route',
        wkt: `LINESTRING(${E0} ${N0 + 60}, ${E0 + 40} ${N0 + 60})`,
        isNew: true,
      },
      {
        id: s.routeOut,
        type: 'route',
        wkt: `LINESTRING(${E0} ${N0 + 70}, ${E0 + 40} ${N0 + 70})`,
        isNew: true,
      },
      { id: s.boxNoCab, type: 'box', wkt: point(5), code: 'x/1', isNew: true },
    ],
    1,
    'secondary',
    { siteId: siteA, existing: true },
  );
  await setAttrs(secondaryRevision, {
    [s.cab14]: { reading: { of: 'cabinet', name: '1-4' } },
    [s.box14]: { reading: { of: 'box', cabinet: '1-4', number: '1' } },
    // Spaces and case are folded (cabinetNameKey).
    [s.box15]: { reading: { of: 'box', cabinet: ' 1 - 5 ', number: '1' } },
    [s.route14]: { zoneCabinet: '1-4' },
    [s.routeOut]: { zoneCabinet: null },
    [s.boxNoCab]: { reading: { of: 'box', cabinet: null, number: '1' } },
  });
  const b = { cab21: id(), box21: id() };
  const secondaryB = await publishRevision(
    pool,
    projectId,
    [
      { id: b.cab21, type: 'cabinet', wkt: `POINT(${E0 + 2000} ${N0})`, code: '2-1', isNew: true },
      { id: b.box21, type: 'box', wkt: `POINT(${E0 + 2001} ${N0})`, code: '2-1/1', isNew: true },
    ],
    1,
    'secondary',
    { siteId: siteB, existing: true },
  );
  await setAttrs(secondaryB, { [b.box21]: { reading: { of: 'box', cabinet: '2-1' } } });

  for (const login of Object.values(logins)) {
    await ensureMember(pool, {
      email: login.email,
      password: login.password,
      role: login.role,
      projectId,
      siteIds: login.role === 'supervisor' ? [siteA, siteB] : [],
    });
  }
  w = {
    projectId,
    workOrderId: order.workOrderId,
    contractId,
    siteA,
    siteB,
    items: {
      C01: order.itemIdsByCode['C-01'] ?? '',
      C02: order.itemIdsByCode['C-02'] ?? '',
      I01: order.itemIdsByCode['I-01'] ?? '',
      P01: order.itemIdsByCode['P-01'] ?? '',
    },
    generalA: {
      drawingId: await drawingOf(generalRevision),
      revisionId: generalRevision,
      ...g,
    },
    secondaryA: {
      drawingId: await drawingOf(secondaryRevision),
      revisionId: secondaryRevision,
      ...s,
    },
    secondaryB: { drawingId: await drawingOf(secondaryB), revisionId: secondaryB, ...b },
  };
  return w;
}

type Line = { item: string; quantity: string };

/** An update with its lines, written as the sync does; `planning` = on a drawing. */
async function record(
  target:
    | { featureId: string; featureType: string; revisionId: string }
    | { planningDrawing: string; revisionId: string },
  workType: 'civil' | 'installation' | 'planning',
  lines: Line[],
  workDate = '2026-11-20',
): Promise<string> {
  const op = randomUUID();
  await ctx.pool.query(
    `INSERT INTO sync_operations (client_op_id, project_id, user_id, device_id, kind, payload_sha256, result)
     VALUES ($1, $2, $3, $4, 'execution_update.record', repeat('a', 64), '{}')`,
    [op, w.projectId, supervisorId, randomUUID()],
  );
  const planning = 'planningDrawing' in target;
  const { rows } = await ctx.pool.query<{ id: string }>(
    `INSERT INTO execution_updates (project_id, client_op_id, feature_id, feature_type, drawing_id,
                                    design_revision_id, work_type, user_id, device_id, captured_at,
                                    work_date)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), $10) RETURNING id`,
    [
      w.projectId,
      op,
      planning ? null : target.featureId,
      planning ? null : target.featureType,
      planning ? target.planningDrawing : null,
      target.revisionId,
      workType,
      supervisorId,
      randomUUID(),
      workDate,
    ],
  );
  const updateId = rows[0]?.id ?? '';
  let lineNo = 0;
  for (const line of lines) {
    lineNo += 1;
    await ctx.pool.query(
      `INSERT INTO execution_update_lines
         (update_id, project_id, line_no, role, work_order_item_id, quantity, performer)
       VALUES ($1, $2, $3, 'work', $4, $5, 'self')`,
      [updateId, w.projectId, lineNo, line.item, line.quantity],
    );
  }
  return updateId;
}

const on = (featureId: string, featureType: string, revisionId: string) => ({
  featureId,
  featureType,
  revisionId,
});

async function decide(
  updateId: string,
  lineNos: number[],
  decision: 'approve' | 'reject' = 'approve',
  expectedDecisionCount = 0,
) {
  return as(tokens.pm)(http().post(`/projects/${w.projectId}/execution-review/decisions`)).send({
    decisions: lineNos.map((lineNo) => ({
      updateId,
      lineNo,
      decision,
      reason: decision === 'approve' && expectedDecisionCount === 0 ? null : 'because',
      expectedDecisionCount,
      expectedCorrectionCount: 0,
    })),
    confirmAboveWorkOrder: true,
  });
}

/** Recorded and approved. */
async function accepted(...args: Parameters<typeof record>): Promise<string> {
  const id = await record(...args);
  const res = await decide(
    id,
    args[2].map((_, index) => index + 1),
  );
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return id;
}

const base = () => `/projects/${w.projectId}/certificates`;

function scope(over: Partial<CertificateScope>): CertificateScope {
  return {
    siteIds: [w.siteA],
    cabinets: [],
    mainElements: [],
    addClientCuts: [],
    ...over,
  };
}

async function createDraft(s: CertificateScope, expected = 201): Promise<request.Response> {
  const res = await as(tokens.pm)(http().post(base())).send({ scope: s });
  expect(res.status, JSON.stringify(res.body)).toBe(expected);
  return res;
}

async function draft(s: CertificateScope): Promise<Certificate> {
  return CertificateSchema.parse((await createDraft(s)).body);
}

async function issue(
  certificate: Pick<Certificate, 'id' | 'version'>,
  body: Record<string, unknown> = {},
  token = tokens.pm,
): Promise<request.Response> {
  return as(token)(http().post(`${base()}/${certificate.id}/issue`)).send({
    issueDate: '2026-11-29',
    confirmNoPlanning: true,
    expectedVersion: certificate.version,
    ...body,
  });
}

async function issued(certificate: Pick<Certificate, 'id' | 'version'>): Promise<Certificate> {
  const res = await issue(certificate);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return CertificateSchema.parse(res.body);
}

const lineOf = (certificate: Certificate, item: string) =>
  certificate.lines.find((line) => line.workOrderItemId === item);

const reasonOf = (res: request.Response): unknown =>
  (res.body as { details?: { reason?: string } }).details?.reason;

async function takeoffRow(item: string) {
  const res = await as(tokens.pm)(
    http().get(`/projects/${w.projectId}/work-orders/${w.workOrderId}/takeoff`),
  );
  expect(res.status).toBe(200);
  return TakeoffResponseSchema.parse(res.body).rows.find((row) => row.workOrderItemId === item);
}

beforeAll(async () => {
  ctx = await createTestContext(inject('databaseUrl'));
  // Users first (a member of a throw-away project), then each world adds them to its project.
  const seedProject = await createProjectIn(ctx.pool, null, `Cert logins ${tag}`);
  for (const login of Object.values(logins)) {
    await ensureMember(ctx.pool, { ...login, projectId: seedProject });
  }
  tokens.admin = await loginAs(ctx, ...SEED_LOGINS.admin);
  tokens.pm = await loginAs(ctx, logins.pm.email, logins.pm.password);
  tokens.qc = await loginAs(ctx, logins.qc.email, logins.qc.password);
  tokens.sup = await loginAs(ctx, logins.sup.email, logins.sup.password);
  tokens.con = await loginAs(ctx, logins.con.email, logins.con.password);
  const { rows } = await ctx.pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [
    logins.sup.email,
  ]);
  supervisorId = rows[0]?.id ?? '';
}, 180_000);

afterAll(async () => {
  await ctx?.close();
});

describe('contract VAT % and work-order governorate', () => {
  it('saves and presents both', async () => {
    await newWorld({}, { vat: null });
    const contract = await as(tokens.admin)(http().get(`/admin/contracts/${w.contractId}`));
    expect(contract.status).toBe(200);
    expect(contract.body.vatPercent).toBeNull();
    const patched = await as(tokens.admin)(http().patch(`/admin/contracts/${w.contractId}`)).send({
      vatPercent: '14.50',
      expectedVersion: contract.body.version,
    });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(patched.body.vatPercent).toBe('14.5');
    const listed = await as(tokens.admin)(http().get('/admin/contracts'));
    const summary = (listed.body.items as { id: string; vatPercent: string | null }[]).find(
      (c) => c.id === w.contractId,
    );
    expect(summary?.vatPercent).toBe('14.5');
    const options = await as(tokens.pm)(http().get(`${base()}/options`));
    expect(CertificateOptionsResponseSchema.parse(options.body).vatPercent).toBe('14.5');
    // A PM cannot edit a contract (admin only).
    const byPm = await as(tokens.pm)(http().patch(`/admin/contracts/${w.contractId}`)).send({
      vatPercent: '10',
      expectedVersion: patched.body.version,
    });
    expect(byPm.status).toBe(403);
    const above = await as(tokens.admin)(http().patch(`/admin/contracts/${w.contractId}`)).send({
      vatPercent: '100.5',
      expectedVersion: patched.body.version,
    });
    expect(above.status).toBe(400);

    const wo = await as(tokens.pm)(
      http().get(`/projects/${w.projectId}/work-orders/${w.workOrderId}`),
    );
    expect(wo.status).toBe(200);
    expect(wo.body.governorate).toBeNull();
    const withGovernorate = await as(tokens.pm)(
      http().patch(`/projects/${w.projectId}/work-orders/${w.workOrderId}`),
    ).send({ governorate: '  القليوبية ', expectedVersion: wo.body.version });
    expect(withGovernorate.status, JSON.stringify(withGovernorate.body)).toBe(200);
    expect(withGovernorate.body.governorate).toBe('القليوبية');
    const again = await as(tokens.pm)(
      http().get(`/projects/${w.projectId}/work-orders/${w.workOrderId}`),
    );
    expect(again.body.governorate).toBe('القليوبية');
    const cleared = await as(tokens.pm)(
      http().patch(`/projects/${w.projectId}/work-orders/${w.workOrderId}`),
    ).send({ governorate: '', expectedVersion: again.body.version });
    expect(cleared.status, JSON.stringify(cleared.body)).toBe(200);
    expect(cleared.body.governorate).toBeNull();
  });
});

describe('scope', () => {
  it('a cabinet takes its boxes, itself and its zone, not other cabinets; part filters', async () => {
    await newWorld();
    const a = w.secondaryA;
    await accepted(on(a.box14, 'box', a.revisionId), 'civil', [
      { item: w.items.C02, quantity: '2' },
    ]);
    await accepted(on(a.cab14, 'cabinet', a.revisionId), 'installation', [
      { item: w.items.I01, quantity: '1' },
    ]);
    await accepted(on(a.route14, 'route', a.revisionId), 'civil', [
      { item: w.items.C01, quantity: '30.5' },
    ]);
    await accepted(on(a.box15, 'box', a.revisionId), 'civil', [
      { item: w.items.C02, quantity: '7' },
    ]);
    // Pending work is never taken.
    await record(on(a.box14, 'box', a.revisionId), 'civil', [{ item: w.items.C01, quantity: '9' }]);

    const both = await draft(
      scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'both' }] }),
    );
    expect(both).toMatchObject({ status: 'draft', number: null, version: 1, issueDate: null });
    expect(both.lines.map((l) => [l.code, l.quantity])).toEqual([
      ['C-01', '30.5'],
      ['C-02', '2'],
      ['I-01', '1'],
    ]);
    expect(both.history).toHaveLength(1);
    expect(both.totals.vatPercent).toBe('14');

    const civil = await as(tokens.pm)(http().put(`${base()}/${both.id}/scope`)).send({
      scope: scope({ cabinets: [{ siteId: w.siteA, cabinetName: ' 1-4', part: 'civil' }] }),
      expectedVersion: 1,
    });
    expect(civil.status, JSON.stringify(civil.body)).toBe(200);
    const civilCert = CertificateSchema.parse(civil.body);
    expect(civilCert.version).toBe(2);
    expect(civilCert.lines.map((l) => l.code)).toEqual(['C-01', 'C-02']);
    expect(civilCert.history.map((h) => h.version)).toEqual([1, 2]);
    expect(civilCert.history[1]?.byName).toBe(logins.pm.email);

    const res = await createDraft(
      scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-5', part: 'installation' }] }),
      409,
    );
    expect(reasonOf(res)).toBe('NOTHING_TO_INVOICE');
    const box15 = await draft(
      scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-5', part: 'civil' }] }),
    );
    expect(box15.lines.map((l) => [l.code, l.quantity])).toEqual([['C-02', '7']]);
  });

  it('takes a General element by choice and refuses names the work order does not have', async () => {
    await newWorld();
    const g = w.generalA;
    await accepted(on(g.route, 'route', g.revisionId), 'civil', [
      { item: w.items.C01, quantity: '40' },
    ]);
    await accepted(on(g.route, 'route', g.revisionId), 'installation', [
      { item: w.items.I01, quantity: '3' },
    ]);
    const cert = await draft(
      scope({ mainElements: [{ featureId: g.route, part: 'installation' }] }),
    );
    expect(cert.lines.map((l) => [l.code, l.quantity])).toEqual([['I-01', '3']]);

    const secondary = await createDraft(
      scope({ mainElements: [{ featureId: w.secondaryA.route14, part: 'both' }] }),
      409,
    );
    expect(reasonOf(secondary)).toBe('ELEMENT_NOT_FOUND');
    const otherSite = await createDraft(
      scope({ siteIds: [w.siteB], mainElements: [{ featureId: g.route, part: 'both' }] }),
      409,
    );
    expect(reasonOf(otherSite)).toBe('ELEMENT_NOT_FOUND');
    const cabinet = await createDraft(
      scope({ cabinets: [{ siteId: w.siteA, cabinetName: '9-9', part: 'both' }] }),
      409,
    );
    expect(reasonOf(cabinet)).toBe('CABINET_NOT_FOUND');
    const site = randomUUID();
    const foreign = await createDraft(
      scope({
        siteIds: [site],
        cabinets: [{ siteId: site, cabinetName: '1-4', part: 'both' }],
      }),
      409,
    );
    expect(reasonOf(foreign)).toBe('SITE_NOT_IN_WORK_ORDER');
  });

  it('lists the options with what is open', async () => {
    await newWorld();
    const a = w.secondaryA;
    await accepted(on(a.box14, 'box', a.revisionId), 'civil', [
      { item: w.items.C02, quantity: '2' },
    ]);
    await accepted(on(w.generalA.joint, 'joint', w.generalA.revisionId), 'installation', [
      { item: w.items.I01, quantity: '1' },
    ]);
    const res = await as(tokens.pm)(http().get(`${base()}/options`));
    expect(res.status).toBe(200);
    const options = CertificateOptionsResponseSchema.parse(res.body);
    expect(options.sites.map((s) => s.id)).toEqual([w.siteA, w.siteB]);
    expect(options.cabinets).toEqual([
      {
        siteId: w.siteA,
        cabinetName: '1-4',
        civilOpen: true,
        installationOpen: false,
        // ADR-097: said for the stage that has something to invoice.
        civil: { ready: true, holding: [], holdingCount: 0 },
      },
      { siteId: w.siteA, cabinetName: '1-5', civilOpen: false, installationOpen: false },
      { siteId: w.siteB, cabinetName: '2-1', civilOpen: false, installationOpen: false },
    ]);
    expect(options.mainElements).toHaveLength(2);
    expect(options.mainElements.find((e) => e.featureId === w.generalA.joint)).toMatchObject({
      featureType: 'joint',
      featureCode: 'J1',
      civilOpen: false,
      installationOpen: true,
    });
    // ADR-091: a route option carries its design length and the codes at its ends (its name).
    const route = options.mainElements.find((e) => e.featureType === 'route');
    expect(route?.lengthM).toMatch(/^\d+(\.\d+)?$/);
    expect(route).toHaveProperty('routeEnds.fromCode');
    expect(route).toHaveProperty('routeEnds.toCode');
    expect(options.mainElements.find((e) => e.featureType === 'joint')).not.toHaveProperty(
      'routeEnds',
    );
    expect(options.clientCuts).toEqual([]);
    expect(options.vatPercent).toBe('14');
  });
});

describe('checks before issue', () => {
  it('takes all open planning of a drawing that gives a line, warns when there is none', async () => {
    await newWorld();
    const a = w.secondaryA;
    await accepted(on(a.box14, 'box', a.revisionId), 'civil', [
      { item: w.items.C02, quantity: '1' },
    ]);
    const planning = await accepted(
      { planningDrawing: a.drawingId, revisionId: a.revisionId },
      'planning',
      [{ item: w.items.P01, quantity: '4' }],
    );
    await accepted(on(w.generalA.route, 'route', w.generalA.revisionId), 'civil', [
      { item: w.items.C01, quantity: '5' },
    ]);
    const cert = await draft(
      scope({
        cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'civil' }],
        mainElements: [{ featureId: w.generalA.route, part: 'civil' }],
      }),
    );
    expect(cert.lines.map((l) => [l.code, l.quantity, l.workType])).toEqual([
      ['C-01', '5', 'civil'],
      ['C-02', '1', 'civil'],
      ['P-01', '4', 'planning'],
    ]);
    expect(cert.checks.planningMissing).toEqual([
      { drawingId: w.generalA.drawingId, siteId: w.siteA, kind: 'general' },
    ]);
    const refused = await issue(cert, { confirmNoPlanning: false });
    expect(refused.status).toBe(409);
    expect(reasonOf(refused)).toBe('PLANNING_MISSING');
    const done = await issued(cert);
    expect(done.number).toBe(1);
    expect(done.totals.sections.map((s) => s.workType)).toEqual(['civil', 'planning']);
    const event = await ctx.pool.query<{ payload: { confirmedNoPlanning: boolean } }>(
      `SELECT payload FROM events WHERE entity_id = $1 AND type = 'certificate.issued'`,
      [cert.id],
    );
    expect(event.rows[0]?.payload.confirmedNoPlanning).toBe(true);
    // The planning line is in the certificate now: its decision is locked.
    const change = await decide(planning, [1], 'reject', 1);
    expect(change.status).toBe(409);
    expect(reasonOf(change)).toBe('LINE_IN_CERTIFICATE');
  });

  it('refuses the issue while accepted work lies outside every zone', async () => {
    await newWorld();
    const a = w.secondaryA;
    await accepted(on(a.box14, 'box', a.revisionId), 'civil', [
      { item: w.items.C02, quantity: '1' },
    ]);
    await accepted(on(a.routeOut, 'route', a.revisionId), 'civil', [
      { item: w.items.C01, quantity: '3' },
    ]);
    await accepted(on(a.boxNoCab, 'box', a.revisionId), 'civil', [
      { item: w.items.C02, quantity: '2' },
      { item: w.items.C01, quantity: '1.5' },
    ]);
    const cert = await draft(
      scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'both' }] }),
    );
    const outside = cert.checks.outsideZone.map((o) => [o.featureId, o.accepted]).sort();
    expect(outside).toEqual(
      [
        [a.routeOut, '3'],
        [a.boxNoCab, '3.5'],
      ].sort(),
    );
    const res = await issue(cert);
    expect(res.status).toBe(409);
    expect(reasonOf(res)).toBe('OUTSIDE_ZONE_WORK');
  });

  it('refuses the issue without a VAT % on the contract', async () => {
    await newWorld({}, { vat: null });
    const a = w.secondaryA;
    await accepted(on(a.box14, 'box', a.revisionId), 'civil', [
      { item: w.items.C02, quantity: '1' },
    ]);
    const cert = await draft(
      scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'both' }] }),
    );
    expect(cert.totals.vatPercent).toBeNull();
    expect(cert.totals.vat).toBeNull();
    const res = await issue(cert);
    expect(res.status).toBe(409);
    expect(reasonOf(res)).toBe('VAT_PERCENT_MISSING');
  });
});

describe('quantities and money', () => {
  it('caps at the work-order quantity; what is above waits', async () => {
    await newWorld({ 'C-01': '10' });
    const a = w.secondaryA;
    await accepted(on(a.route14, 'route', a.revisionId), 'civil', [
      { item: w.items.C01, quantity: '8' },
    ]);
    await accepted(on(a.box14, 'box', a.revisionId), 'civil', [
      { item: w.items.C01, quantity: '5' },
    ]);
    const cert = await issued(
      await draft(scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'civil' }] })),
    );
    expect(lineOf(cert, w.items.C01)?.quantity).toBe('10');
    const sources = await ctx.pool.query<{ quantity: string }>(
      `SELECT quantity::text FROM client_certificate_sources WHERE certificate_id = $1
       ORDER BY quantity DESC`,
      [cert.id],
    );
    expect(sources.rows.map((r) => r.quantity)).toEqual(['8.0000', '2.0000']);
    expect(await takeoffRow(w.items.C01)).toMatchObject({
      accepted: '13',
      invoiced: '10',
      current: '0',
      aboveWorkOrder: '3',
    });
    // Nothing is left to invoice until the work-order quantity is raised.
    const res = await createDraft(
      scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'civil' }] }),
      409,
    );
    expect(reasonOf(res)).toBe('NOTHING_TO_INVOICE');
  });

  it('keeps every digit: 4-decimal quantity × 6-decimal price, totals = certificateTotals', async () => {
    await newWorld();
    const a = w.secondaryA;
    await accepted(on(a.box14, 'box', a.revisionId), 'civil', [
      { item: w.items.C02, quantity: '1.2345' },
    ]);
    await accepted(on(a.cab14, 'cabinet', a.revisionId), 'installation', [
      { item: w.items.I01, quantity: '0.0001' },
    ]);
    const cert = await issued(
      await draft(scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'both' }] })),
    );
    expect(lineOf(cert, w.items.C02)).toMatchObject({
      quantity: '1.2345',
      unitPrice: '3.123456',
      lineTotal: '3.855906432',
    });
    expect(lineOf(cert, w.items.I01)?.lineTotal).toBe('0.0007');
    expect(cert.totals).toEqual(
      certificateTotals({ lines: cert.lines, allowancePercent: null, vatPercent: '14' }),
    );
    expect(cert.totals.grandTotal).toBe('4.39653133248');
    const stored = await ctx.pool.query<{ line_total: string }>(
      `SELECT line_total::text FROM client_certificate_lines WHERE certificate_id = $1
       AND work_order_item_id = $2`,
      [cert.id, w.items.C02],
    );
    expect(stored.rows[0]?.line_total).toBe('3.8559064320');
  });

  it('the work order علاوة %: live in drafts, frozen at issue, kept when the work order changes', async () => {
    await newWorld();
    const a = w.secondaryA;
    const workOrder = `/projects/${w.projectId}/work-orders/${w.workOrderId}`;
    const setAllowance = async (allowancePercent: string | null) => {
      const current = await as(tokens.pm)(http().get(workOrder));
      const res = await as(tokens.pm)(http().patch(workOrder)).send({
        allowancePercent,
        expectedVersion: current.body.version,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    };
    await setAllowance('15');
    await accepted(on(a.box14, 'box', a.revisionId), 'civil', [
      { item: w.items.C02, quantity: '2' },
    ]);
    await accepted(on(a.cab14, 'cabinet', a.revisionId), 'installation', [
      { item: w.items.I01, quantity: '1' },
    ]);
    const civil = await draft(
      scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'civil' }] }),
    );
    expect(civil.totals).toEqual(
      certificateTotals({ lines: civil.lines, allowancePercent: '15', vatPercent: '14' }),
    );
    expect(civil.totals.allowance).not.toBeNull();
    // A draft follows the work order.
    await setAllowance('12.5');
    const live = await as(tokens.pm)(http().get(`${base()}/${civil.id}`));
    expect(live.body.totals.allowancePercent).toBe('12.5');
    const cert = await issued(live.body as Certificate);
    expect(cert.totals).toEqual(
      certificateTotals({ lines: cert.lines, allowancePercent: '12.5', vatPercent: '14' }),
    );
    const frozen = async () =>
      (
        await ctx.pool.query<{
          version: number;
          allowance_percent: string | null;
          totals: unknown;
        }>(
          `SELECT version, allowance_percent::text, totals FROM client_certificate_versions
           WHERE certificate_id = $1 ORDER BY version`,
          [cert.id],
        )
      ).rows;
    expect((await frozen())[0]).toMatchObject({
      allowance_percent: '12.5000',
      totals: cert.totals,
    });
    const event = await ctx.pool.query<{ payload: { allowancePercent: string } }>(
      `SELECT payload FROM events WHERE entity_id = $1 AND type = 'certificate.issued'`,
      [cert.id],
    );
    expect(event.rows[0]?.payload.allowancePercent).toBe('12.5');

    // The work order changes: the issued version keeps its frozen % and totals.
    await setAllowance(null);
    const read = CertificateSchema.parse(
      (await as(tokens.pm)(http().get(`${base()}/${cert.id}`))).body,
    );
    expect(read.totals).toEqual(cert.totals);
    // A revision freezes the work order's % of its day (none now).
    const res = await as(tokens.pm)(http().post(`${base()}/${cert.id}/revisions`)).send({
      scope: scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'both' }] }),
      reason: 'Installations added',
      confirmNoPlanning: true,
      expectedVersion: 1,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const revised = CertificateSchema.parse(res.body);
    expect(revised.totals).toMatchObject({ allowancePercent: null, allowance: null });
    expect(revised.totals.grandTotal).toBe(
      certificateTotals({ lines: revised.lines, allowancePercent: null, vatPercent: '14' })
        .grandTotal,
    );
    expect((await frozen()).map((row) => row.allowance_percent)).toEqual(['12.5000', null]);
  });
});

describe('lifecycle', () => {
  it('numbers per contract without gaps, also when two issues run at once', async () => {
    const first = await newWorld();
    const a = w.secondaryA;
    await accepted(on(a.box14, 'box', a.revisionId), 'civil', [
      { item: w.items.C02, quantity: '1' },
    ]);
    await accepted(on(a.box15, 'box', a.revisionId), 'civil', [
      { item: w.items.C02, quantity: '1' },
    ]);
    const one = await draft(
      scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'both' }] }),
    );
    const two = await draft(
      scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-5', part: 'both' }] }),
    );
    // A refused issue gives no number away.
    await ctx.pool.query('UPDATE contracts SET vat_percent = NULL WHERE id = $1', [w.contractId]);
    expect(reasonOf(await issue(one))).toBe('VAT_PERCENT_MISSING');
    await ctx.pool.query('UPDATE contracts SET vat_percent = 14 WHERE id = $1', [w.contractId]);
    const [r1, r2] = await Promise.all([issue(one), issue(two)]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    expect([r1.body.number, r2.body.number].sort()).toEqual([1, 2]);

    // Another work order of the same contract continues the contract's numbering.
    await newWorld({}, { contractId: first.contractId });
    await accepted(on(w.secondaryA.box14, 'box', w.secondaryA.revisionId), 'civil', [
      { item: w.items.C02, quantity: '1' },
    ]);
    const third = await issued(
      await draft(scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'both' }] })),
    );
    expect(third.number).toBe(3);
    const list = await as(tokens.pm)(http().get(base()));
    expect(CertificateListResponseSchema.parse(list.body).items).toEqual([
      expect.objectContaining({ id: third.id, number: 3, status: 'issued', lineCount: 1 }),
    ]);
  });

  it('a second certificate takes only what was accepted later', async () => {
    await newWorld();
    const a = w.secondaryA;
    await accepted(on(a.route14, 'route', a.revisionId), 'civil', [
      { item: w.items.C01, quantity: '6' },
    ]);
    const pick = scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'both' }] });
    const first = await issued(await draft(pick));
    expect(lineOf(first, w.items.C01)?.quantity).toBe('6');
    await accepted(on(a.route14, 'route', a.revisionId), 'civil', [
      { item: w.items.C01, quantity: '2.5' },
    ]);
    const second = await issued(await draft(pick));
    expect(second.number).toBe(2);
    expect(second.lines.map((l) => [l.code, l.quantity])).toEqual([['C-01', '2.5']]);
    expect(await takeoffRow(w.items.C01)).toMatchObject({ invoiced: '8.5', current: '0' });
  });

  it('revises under the same number with a new version and a reason', async () => {
    await newWorld();
    const a = w.secondaryA;
    await accepted(on(a.box14, 'box', a.revisionId), 'civil', [
      { item: w.items.C02, quantity: '2' },
    ]);
    await accepted(on(a.cab14, 'cabinet', a.revisionId), 'installation', [
      { item: w.items.I01, quantity: '1' },
    ]);
    const cert = await issued(
      await draft(scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'civil' }] })),
    );
    expect(cert).toMatchObject({ status: 'issued', version: 1, issueDate: '2026-11-29' });
    const res = await as(tokens.pm)(http().post(`${base()}/${cert.id}/revisions`)).send({
      scope: scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'both' }] }),
      reason: 'Installations added',
      confirmNoPlanning: true,
      expectedVersion: 1,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const revised = CertificateSchema.parse(res.body);
    expect(revised).toMatchObject({ number: cert.number, version: 2, issueDate: '2026-11-29' });
    // Its own earlier version does not count as taken.
    expect(revised.lines.map((l) => [l.code, l.quantity])).toEqual([
      ['C-02', '2'],
      ['I-01', '1'],
    ]);
    expect(revised.history.map((h) => [h.version, h.reason])).toEqual([
      [1, null],
      [2, 'Installations added'],
    ]);
    expect(await takeoffRow(w.items.C02)).toMatchObject({ invoiced: '2' });
    const stale = await as(tokens.pm)(http().post(`${base()}/${cert.id}/revisions`)).send({
      scope: scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'civil' }] }),
      reason: 'again',
      confirmNoPlanning: true,
      expectedVersion: 1,
    });
    expect(reasonOf(stale)).toBe('VERSION_CHANGED');
    // A frozen line never changes.
    await expect(
      ctx.pool.query('UPDATE client_certificate_lines SET quantity = 1 WHERE certificate_id = $1', [
        cert.id,
      ]),
    ).rejects.toThrow(/append-only/);
    await expect(
      ctx.pool.query('DELETE FROM client_certificates WHERE id = $1', [cert.id]),
    ).rejects.toThrow(/never removed/);
  });

  it('records the client approval; the cut stays open and comes back only when added', async () => {
    await newWorld();
    const a = w.secondaryA;
    await accepted(on(a.route14, 'route', a.revisionId), 'civil', [
      { item: w.items.C01, quantity: '10' },
    ]);
    await accepted(on(a.box14, 'box', a.revisionId), 'civil', [
      { item: w.items.C02, quantity: '3' },
    ]);
    const cert = await issued(
      await draft(scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'both' }] })),
    );
    const above = await as(tokens.pm)(http().post(`${base()}/${cert.id}/client-approval`)).send({
      approvedOn: '2026-12-01',
      lines: [{ workOrderItemId: w.items.C01, clientQuantity: '10.5' }],
      expectedVersion: 1,
    });
    expect(reasonOf(above)).toBe('CLIENT_QUANTITY_ABOVE_CERTIFICATE');
    const res = await as(tokens.pm)(http().post(`${base()}/${cert.id}/client-approval`)).send({
      approvedOn: '2026-12-01',
      lines: [{ workOrderItemId: w.items.C01, clientQuantity: '7.25' }],
      note: 'Measured on site',
      expectedVersion: 1,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const approved = CertificateSchema.parse(res.body);
    expect(approved).toMatchObject({ status: 'client_approved', clientApprovedOn: '2026-12-01' });
    expect(lineOf(approved, w.items.C01)).toMatchObject({
      quantity: '10',
      clientQuantity: '7.25',
      clientCut: '2.75',
    });
    expect(lineOf(approved, w.items.C02)).toMatchObject({ clientQuantity: '3', clientCut: '0' });
    expect(await takeoffRow(w.items.C01)).toMatchObject({
      invoiced: '7.25',
      clientCutOpen: '2.75',
      current: '0',
    });
    const options = CertificateOptionsResponseSchema.parse(
      (await as(tokens.pm)(http().get(`${base()}/options`))).body,
    );
    expect(options.clientCuts).toEqual([
      expect.objectContaining({ workOrderItemId: w.items.C01, open: '2.75' }),
    ]);

    const revise = await as(tokens.pm)(http().post(`${base()}/${cert.id}/revisions`)).send({
      scope: cert.scope,
      reason: 'late',
      confirmNoPlanning: true,
      expectedVersion: 1,
    });
    expect(reasonOf(revise)).toBe('FINAL');
    const twice = await as(tokens.pm)(http().post(`${base()}/${cert.id}/client-approval`)).send({
      approvedOn: '2026-12-02',
      expectedVersion: 1,
    });
    expect(reasonOf(twice)).toBe('FINAL');

    const tooMuch = await createDraft(
      scope({ addClientCuts: [{ workOrderItemId: w.items.C01, quantity: '3' }] }),
      409,
    );
    expect(reasonOf(tooMuch)).toBe('CUT_NOT_AVAILABLE');
    const back = await issued(
      await draft(scope({ addClientCuts: [{ workOrderItemId: w.items.C01, quantity: '2' }] })),
    );
    expect(lineOf(back, w.items.C01)).toMatchObject({
      quantity: '2',
      addedBackCut: '2',
      lineTotal: '25',
    });
    expect(await takeoffRow(w.items.C01)).toMatchObject({
      invoiced: '9.25',
      clientCutOpen: '0.75',
    });

    // A revision may keep its own added-back cut, and raise it by what is still open (2 + 0.75).
    const revised = await as(tokens.pm)(http().post(`${base()}/${back.id}/revisions`)).send({
      scope: { ...back.scope, addClientCuts: [{ workOrderItemId: w.items.C01, quantity: '2.75' }] },
      reason: 'rest of the cut',
      expectedVersion: 1,
    });
    expect(revised.status).toBe(200);
    expect(lineOf(CertificateSchema.parse(revised.body), w.items.C01)).toMatchObject({
      addedBackCut: '2.75',
    });
    expect(await takeoffRow(w.items.C01)).toMatchObject({ invoiced: '10', clientCutOpen: '0' });
  });

  it('locks the decision of a line in a certificate; the list says it cannot be reviewed', async () => {
    await newWorld();
    const a = w.secondaryA;
    const id = await accepted(on(a.box14, 'box', a.revisionId), 'civil', [
      { item: w.items.C02, quantity: '1' },
    ]);
    const cert = await draft(
      scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'both' }] }),
    );
    const lineOfList = async () => {
      const res = await as(tokens.pm)(http().get(`/projects/${w.projectId}/execution-updates`));
      expect(res.status).toBe(200);
      const item = (
        res.body.items as {
          id: string;
          lines: { canReview: boolean; review: { inCertificate: boolean } }[];
        }[]
      ).find((u) => u.id === id);
      return item?.lines[0];
    };
    // A draft locks nothing.
    expect(await lineOfList()).toMatchObject({ canReview: true, review: { inCertificate: false } });
    await issued(cert);
    expect(await lineOfList()).toMatchObject({ canReview: false, review: { inCertificate: true } });
    const res = await decide(id, [1], 'reject', 1);
    expect(res.status).toBe(409);
    expect(reasonOf(res)).toBe('LINE_IN_CERTIFICATE');
  });

  it('refuses a pick another open draft holds, a stale version, and deletes drafts only', async () => {
    await newWorld();
    const a = w.secondaryA;
    await accepted(on(a.box14, 'box', a.revisionId), 'civil', [
      { item: w.items.C02, quantity: '1' },
    ]);
    await accepted(on(a.cab14, 'cabinet', a.revisionId), 'installation', [
      { item: w.items.I01, quantity: '1' },
    ]);
    const civil = await draft(
      scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'civil' }] }),
    );
    const overlap = await createDraft(
      scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'both' }] }),
      409,
    );
    expect(reasonOf(overlap)).toBe('OVERLAPS_DRAFT');
    const installation = await draft(
      scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'installation' }] }),
    );
    expect(installation.lines.map((l) => l.code)).toEqual(['I-01']);

    const stale = await as(tokens.pm)(http().put(`${base()}/${civil.id}/scope`)).send({
      scope: civil.scope,
      expectedVersion: 7,
    });
    expect(stale.status).toBe(409);
    expect(reasonOf(stale)).toBe('VERSION_CHANGED');
    expect(reasonOf(await issue({ id: civil.id, version: 2 }))).toBe('VERSION_CHANGED');

    const notIssued = await as(tokens.pm)(http().post(`${base()}/${civil.id}/revisions`)).send({
      scope: civil.scope,
      reason: 'x',
      expectedVersion: 1,
    });
    expect(reasonOf(notIssued)).toBe('NOT_ISSUED');

    const done = await issued(installation);
    expect(reasonOf(await issue(done))).toBe('NOT_DRAFT');
    const deleteIssued = await as(tokens.pm)(
      http().delete(`${base()}/${done.id}?expectedVersion=1`),
    );
    expect(reasonOf(deleteIssued)).toBe('NOT_DRAFT');
    const staleDelete = await as(tokens.pm)(
      http().delete(`${base()}/${civil.id}?expectedVersion=2`),
    );
    expect(reasonOf(staleDelete)).toBe('VERSION_CHANGED');
    const deleted = await as(tokens.pm)(http().delete(`${base()}/${civil.id}?expectedVersion=1`));
    expect(deleted.status).toBe(204);
    expect((await as(tokens.pm)(http().get(`${base()}/${civil.id}`))).status).toBe(404);
    const events = await ctx.pool.query<{ type: string }>(
      'SELECT type FROM events WHERE entity_id = $1 ORDER BY id',
      [civil.id],
    );
    expect(events.rows.map((r) => r.type)).toEqual([
      'certificate.created',
      'certificate.draft_deleted',
    ]);
  });
});

describe('security fixes (ADR-069)', () => {
  const pick = () => scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'both' }] });
  const item = (quantity: string, id = w.items.C01) =>
    as(tokens.pm)(
      http().patch(`/projects/${w.projectId}/work-orders/${w.workOrderId}/items/${id}`),
    ).send({ quantity });

  async function issuedOf(quantity: string): Promise<{ cert: Certificate; updateId: string }> {
    const a = w.secondaryA;
    const updateId = await accepted(on(a.route14, 'route', a.revisionId), 'civil', [
      { item: w.items.C01, quantity },
    ]);
    return { cert: await issued(await draft(pick())), updateId };
  }

  it('reads the ids of a scope in one case: a doubled cut is refused', async () => {
    await newWorld();
    const res = await createDraft(
      scope({
        addClientCuts: [
          { workOrderItemId: w.items.C01, quantity: '1' },
          { workOrderItemId: w.items.C01.toUpperCase(), quantity: '1' },
        ],
      }),
      400,
    );
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  it('a cut comes back only inside the work-order quantity', async () => {
    await newWorld();
    const { cert } = await issuedOf('10');
    const approval = await as(tokens.pm)(http().post(`${base()}/${cert.id}/client-approval`)).send({
      approvedOn: '2026-12-01',
      lines: [{ workOrderItemId: w.items.C01, clientQuantity: '7.25' }],
      expectedVersion: 1,
    });
    expect(approval.status, JSON.stringify(approval.body)).toBe(200);
    expect((await item('8')).status).toBe(200);
    const cut = (quantity: string) =>
      scope({ addClientCuts: [{ workOrderItemId: w.items.C01, quantity }] });
    const refused = await createDraft(cut('2.75'), 409);
    expect(refused.body.details).toMatchObject({
      reason: 'CUT_NOT_AVAILABLE',
      items: [{ workOrderItemId: w.items.C01, requested: '2.75', open: '0.75' }],
    });
    await issued(await draft(cut('0.75')));
    expect(await takeoffRow(w.items.C01)).toMatchObject({ invoiced: '8', clientCutOpen: '2' });
  });

  it('a work-order line never goes below what is invoiced, nor is it removed', async () => {
    await newWorld();
    await issuedOf('6.5');
    const details = (requestedQuantity: string) => ({
      reason: 'QUANTITY_BELOW_INVOICED',
      workOrderItemId: w.items.C01,
      code: 'C-01',
      invoicedQuantity: '6.5',
      requestedQuantity,
    });
    const low = await item('6.4999');
    expect(low.status).toBe(409);
    expect(low.body.details).toEqual(details('6.4999'));
    expect((await item('6.5')).status).toBe(200);
    const path = `/projects/${w.projectId}/work-orders/${w.workOrderId}`;
    const removed = await as(tokens.pm)(http().delete(`${path}/items/${w.items.C01}`));
    expect(removed.status).toBe(409);
    expect(removed.body.details).toEqual(details('0'));
    const deleted = await as(tokens.admin)(http().delete(path));
    expect(deleted.status).toBe(409);
    expect(deleted.body.details).toEqual(details('0'));
    // The database says the same.
    await expect(
      ctx.pool.query('UPDATE work_order_items SET quantity = 6.4 WHERE id = $1', [w.items.C01]),
    ).rejects.toThrow(/below the invoiced quantity/);
  });

  it('an issue and a lowering never both win', async () => {
    for (let round = 0; round < 3; round += 1) {
      await newWorld();
      const a = w.secondaryA;
      await accepted(on(a.route14, 'route', a.revisionId), 'civil', [
        { item: w.items.C01, quantity: '6' },
      ]);
      const d = await draft(pick());
      const [issue1, lowered] = await Promise.all([issue(d), item('5')]);
      expect(issue1.status).toBe(200);
      const line = lineOf(CertificateSchema.parse(issue1.body), w.items.C01);
      // Lowered first: the certificate takes 5. Issued first: the lowering is refused.
      expect([lowered.status, line?.quantity]).toEqual(
        lowered.status === 200 ? [200, '5'] : [409, '6'],
      );
    }
  });

  it('freezes the printed header with each version and the backfill gives the same', async () => {
    await newWorld();
    await ctx.pool.query(
      `UPDATE work_orders SET central = 'central 1', governorate = 'gov 1' WHERE id = $1`,
      [w.workOrderId],
    );
    const { cert } = await issuedOf('6');
    const headers = async () =>
      (
        await ctx.pool.query<{ header: Record<string, unknown> }>(
          'SELECT header FROM client_certificate_versions WHERE certificate_id = $1 ORDER BY version',
          [cert.id],
        )
      ).rows.map((row) => row.header);
    const { rows } = await ctx.pool.query(
      `SELECT c.number AS "contractNumber", c.name AS "contractName", o.number AS "workOrderNumber"
       FROM work_orders o JOIN projects p ON p.id = o.project_id
       JOIN contracts c ON c.id = p.contract_id WHERE o.id = $1`,
      [w.workOrderId],
    );
    const expected = {
      ...rows[0],
      central: 'central 1',
      governorate: 'gov 1',
      sites: [{ id: w.siteA, name: `Site A ${tag}` }],
    };
    expect(await headers()).toEqual([expected]);

    // The 0042 backfill statement, run on a version without a header.
    const migration = readFileSync(
      fileURLToPath(
        new URL('../src/db/migrations/0042_phase5_security_fixes.sql', import.meta.url),
      ),
      'utf8',
    );
    const backfill = /UPDATE client_certificate_versions v\s+SET header[\s\S]*?;/.exec(
      migration,
    )?.[0];
    expect(backfill).toBeTruthy();
    const client = await ctx.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL session_replication_role = replica');
      await client.query(`UPDATE client_certificate_versions SET header = '{}'`);
      await client.query(backfill ?? '');
      const done = await client.query(
        'SELECT header FROM client_certificate_versions WHERE certificate_id = $1',
        [cert.id],
      );
      expect(done.rows).toEqual([{ header: expected }]);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }

    await ctx.pool.query(
      `UPDATE work_orders SET central = NULL, governorate = 'gov 2' WHERE id = $1`,
      [w.workOrderId],
    );
    const revised = await as(tokens.pm)(http().post(`${base()}/${cert.id}/revisions`)).send({
      scope: pick(),
      reason: 'header',
      confirmNoPlanning: true,
      expectedVersion: 1,
    });
    expect(revised.status, JSON.stringify(revised.body)).toBe(200);
    expect(await headers()).toEqual([
      expected,
      { ...expected, central: null, governorate: 'gov 2' },
    ]);
  });

  it('seals a version in force; header, counter and tables hold', async () => {
    await newWorld();
    const { cert, updateId } = await issuedOf('6');
    const insertLine = (version: number) =>
      ctx.pool.query(
        `INSERT INTO client_certificate_lines
           SELECT certificate_id, project_id, $3, $2, 9, code, description, unit, work_type,
                  1, 0, 1, 1 FROM client_certificate_lines WHERE certificate_id = $1`,
        [cert.id, w.items.C02, version],
      );
    await expect(insertLine(1)).rejects.toThrow(/sealed/);
    await expect(
      ctx.pool.query(
        `INSERT INTO client_certificate_sources
         VALUES ($1, $2, 1, $3, 1, $4, 1)`,
        [cert.id, w.projectId, updateId, w.items.C01],
      ),
    ).rejects.toThrow(/sealed/);
    await expect(
      ctx.pool.query(
        `INSERT INTO client_certificate_materials
         VALUES ($1, $2, 1, 9, $3, 1, 'k', 'n', 'u', 'box', 1)`,
        [cert.id, w.projectId, randomUUID()],
      ),
    ).rejects.toThrow(/sealed/);
    await expect(
      ctx.pool.query(
        `INSERT INTO client_certificate_versions
           SELECT certificate_id, project_id, 3, number, scope, issue_date, 'r', vat_percent,
                  currency, totals, created_by, created_at, NULL, NULL, header
           FROM client_certificate_versions WHERE certificate_id = $1`,
        [cert.id],
      ),
    ).rejects.toThrow(/sealed/);
    for (const set of [
      `status = 'draft', number = NULL, issued_at = NULL`,
      'number = 9',
      'version = 2',
      'version = 3',
      `scope = '{}'`,
      'issued_at = now()',
      `id = gen_random_uuid()`,
      // Approved without a client quantity on every line.
      `status = 'client_approved', client_approved_on = now(), client_approved_at = now()`,
    ]) {
      await expect(
        ctx.pool.query(`UPDATE client_certificates SET ${set} WHERE id = $1`, [cert.id]),
        set,
      ).rejects.toThrow();
    }
    await expect(ctx.pool.query('TRUNCATE client_certificates CASCADE')).rejects.toThrow(
      /append-only/,
    );
    await expect(
      ctx.pool.query(
        `INSERT INTO client_certificates (id, project_id, work_order_id, contract_id, status, number,
           version, scope, currency, created_by, issued_at)
         SELECT gen_random_uuid(), project_id, work_order_id, contract_id, 'issued', 77, 1, scope,
                currency, created_by, now() FROM client_certificates WHERE id = $1`,
        [cert.id],
      ),
    ).rejects.toThrow(/starts as a draft/);
    for (const sqlText of [
      'UPDATE client_certificate_counters SET last_number = 0 WHERE contract_id = $1',
      'UPDATE client_certificate_counters SET last_number = last_number + 2 WHERE contract_id = $1',
      'DELETE FROM client_certificate_counters WHERE contract_id = $1',
    ]) {
      await expect(ctx.pool.query(sqlText, [w.contractId]), sqlText).rejects.toThrow(/counter/);
    }
    await expect(ctx.pool.query('TRUNCATE client_certificate_counters')).rejects.toThrow();
  });

  it('putting a version in force checks that it adds up', async () => {
    await newWorld({ 'C-01': '10' });
    const a = w.secondaryA;
    const target = on(a.route14, 'route', a.revisionId);
    const good = await accepted(target, 'civil', [{ item: w.items.C01, quantity: '8' }]);
    const more = await accepted(target, 'civil', [{ item: w.items.C01, quantity: '8' }]);
    const d = await draft(pick());
    const pending = await record(target, 'civil', [{ item: w.items.C01, quantity: '4' }]);
    const forge = async (over: {
      line?: string;
      source?: string;
      updateId?: string;
      cut?: string;
      total?: string;
      second?: string;
    }) => {
      const line = over.line ?? '8';
      const client = await ctx.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `INSERT INTO client_certificate_versions
             (certificate_id, project_id, version, number, scope, issue_date, vat_percent,
              currency, totals, created_by, header)
           SELECT id, project_id, 1, 99, scope, '2026-11-29', 14, currency,
                  jsonb_build_object('worksTotal', COALESCE($2::text, ($3::numeric * 12.5)::text)),
                  created_by, '{}'
           FROM client_certificates WHERE id = $1`,
          [d.id, over.total ?? null, line],
        );
        await client.query(
          `INSERT INTO client_certificate_lines
             (certificate_id, project_id, version, work_order_item_id, position, code, description,
              unit, work_type, quantity, added_back_cut, unit_price, line_total)
           VALUES ($1, $2, 1, $3, 1, 'C-01', 'd', 'm', 'civil', $4, $5, 12.5, $4::numeric * 12.5)`,
          [d.id, w.projectId, w.items.C01, line, over.cut ?? '0'],
        );
        for (const [updateId, quantity] of [
          [over.updateId ?? good, over.source ?? line],
          ...(over.second ? [[more, over.second]] : []),
        ]) {
          await client.query(
            `INSERT INTO client_certificate_sources VALUES ($1, $2, 1, $3, 1, $4, $5)`,
            [d.id, w.projectId, updateId, w.items.C01, quantity],
          );
        }
        await client.query(
          `UPDATE client_certificates SET status = 'issued', number = 99, issued_at = now()
           WHERE id = $1`,
          [d.id],
        );
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
    };
    await expect(forge({})).resolves.toBeUndefined();
    await expect(forge({ total: '1' })).rejects.toThrow(/does not add up/);
    await expect(forge({ source: '7' })).rejects.toThrow(/do not add up/);
    await expect(forge({ cut: '1' })).rejects.toThrow(/do not add up/);
    await expect(forge({ updateId: pending, line: '4' })).rejects.toThrow(/accepted quantity/);
    await expect(forge({ line: '8.5' })).rejects.toThrow(/accepted quantity/);
    await expect(forge({ line: '11', source: '8', second: '3' })).rejects.toThrow(
      /work-order quantity/,
    );
    await expect(forge({ line: '9', source: '8', cut: '1' })).rejects.toThrow(/cut/);
  });
});

describe('access', () => {
  it('lets admin and pm in, nobody else', async () => {
    await newWorld();
    await accepted(on(w.secondaryA.box14, 'box', w.secondaryA.revisionId), 'civil', [
      { item: w.items.C02, quantity: '1' },
    ]);
    const cert = await draft(
      scope({ cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'both' }] }),
    );
    expect((await as(tokens.admin)(http().get(`${base()}/${cert.id}`))).status).toBe(200);
    for (const token of [tokens.qc, tokens.sup, tokens.con]) {
      expect((await as(token)(http().get(base()))).status).toBe(403);
      expect((await as(token)(http().get(`${base()}/options`))).status).toBe(403);
      expect((await as(token)(http().get(`${base()}/${cert.id}`))).status).toBe(403);
      const write = await as(token)(http().post(base())).send({ scope: cert.scope });
      expect(write.status).toBe(403);
      expect((await issue(cert, {}, token)).status).toBe(403);
    }
    expect((await http().get(base())).status).toBe(401);
    expect((await as(tokens.pm)(http().get(`${base()}/${randomUUID()}`))).status).toBe(404);
  });
});
