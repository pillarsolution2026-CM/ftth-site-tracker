import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  ContractorCertificateListResponseSchema,
  ContractorCertificateOptionsResponseSchema,
  ContractorCertificateSchema,
  ContractorOwnCertificateListResponseSchema,
  ContractorOwnCertificateSchema,
  ContractorPortalResponseSchema,
  scopeKeyOf,
  type ContractorCertificate,
  type ContractorCertificateScope,
} from '@ftth/shared';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { DOCUMENT_PDF_CONVERTER } from '../src/modules/finance/finance.tokens.js';
import { SofficePdfConverter } from '../src/modules/finance/infrastructure/soffice-pdf-converter.js';
import {
  createApprovedContract,
  createProjectIn,
  createWorkOrderFrom,
  type FixtureContract,
} from './support/contract-fixtures.js';
import { E0, N0, publishRevision } from './support/execution-fixtures.js';
import { ensureMember, eventTypes, loginAs, SEED_LOGINS } from './support/helpers.js';
import { createTestContext, type TestContext } from './support/test-app.js';

/**
 * ADR-063 part 6: the contractor certificate. Real PostGIS. Drawings, registrations, updates and
 * lines are SQL (as in client-certificate.int-spec.ts); decisions, prices and certificates go
 * through the API. Every test builds its own work order so the figures are exact.
 */

let ctx: TestContext;
const tag = randomUUID().slice(0, 8);
const http = () => request(ctx.app.getHttpServer());
const as = (token: string) => (req: request.Test) => req.set('Authorization', `Bearer ${token}`);
const PASSWORD = 'Portal#12345';

const login = (key: string, role: 'pm' | 'qc' | 'supervisor') => ({
  email: `kcert-${key}-${tag}@ftth.local`,
  password: 'Kcert#12345',
  role,
});
const logins = {
  pm: login('pm', 'pm'),
  qc: login('qc', 'qc'),
  sup: login('sup', 'supervisor'),
  sup2: login('sup2', 'supervisor'),
};
const tokens = { admin: '', pm: '', qc: '', sup: '', otherPm: '' };
const userIds = { sup: '', sup2: '' };

/** The fake converter of the app: what it was given, and an optional side effect. */
const converter = {
  calls: 0,
  async toPdf(file: Buffer, extension?: string): Promise<Buffer> {
    this.calls += 1;
    return Buffer.from(`%PDF ${extension ?? 'docx'} ${file.length} ${this.calls}`);
  },
};

interface Party {
  contractorId: string;
  registrationId: string;
  name: string;
  /** Contractor line by item code. */
  lines: Record<string, string>;
}

interface World {
  contract: FixtureContract;
  projectId: string;
  workOrderId: string;
  workOrderNumber: string;
  siteA: string;
  siteB: string;
  items: Record<string, string>;
  generalA: { drawingId: string; revisionId: string; route: string; cab14: string };
  secondaryA: {
    drawingId: string;
    revisionId: string;
    cab14: string;
    cab15: string;
    box14: string;
    box15: string;
    routeOut: string;
  };
  secondaryB: { drawingId: string; revisionId: string; box21: string };
  alpha: Party;
  beta: Party;
}
let w: World;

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

async function drawingOf(revisionId: string): Promise<string> {
  const { rows } = await ctx.pool.query<{ drawing_id: string }>(
    'SELECT drawing_id FROM design_revisions WHERE id = $1',
    [revisionId],
  );
  return rows[0]?.drawing_id ?? '';
}

const PRICES: Record<string, string> = {
  'C-01': '10',
  'C-02': '3.123456',
  'I-01': '7',
  'P-01': '40',
};

/** A contractor registered from 2026-10-01 with 40 of every item. */
async function register(
  projectId: string,
  workOrderId: string,
  items: Record<string, string>,
  name: string,
  contractorId?: string,
): Promise<Party> {
  const client = await ctx.pool.connect();
  try {
    await client.query('BEGIN');
    let id = contractorId;
    if (!id) {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO contractors (name, contact_name, contact_phone)
         VALUES ($1, 'Contact', '01000000000') RETURNING id`,
        [name],
      );
      id = rows[0]?.id ?? '';
    }
    const registration = await client.query<{ id: string }>(
      `INSERT INTO contractor_registrations (project_id, work_order_id, contractor_id, registered_on)
       VALUES ($1, $2, $3, '2026-10-01') RETURNING id`,
      [projectId, workOrderId, id],
    );
    const registrationId = registration.rows[0]?.id ?? '';
    const lines: Record<string, string> = {};
    for (const [code, item] of Object.entries(items)) {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO contractor_lines (project_id, registration_id, work_order_item_id, quantity)
         VALUES ($1, $2, $3, 40) RETURNING id`,
        [projectId, registrationId, item],
      );
      lines[code] = rows[0]?.id ?? '';
      await client.query(
        `INSERT INTO contractor_line_prices (contractor_line_id, effective_from, unit_price)
         VALUES ($1, '2026-10-01', $2)`,
        [lines[code], PRICES[code]],
      );
    }
    await client.query('COMMIT');
    return { contractorId: id, registrationId, name, lines };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * A work order with site A (General: a route and the symbol of cabinet 1-4; Secondary: cabinets
 * 1-4 and 1-5 with a box each and a route outside every zone) and site B (Secondary: cabinet 2-1
 * and its box), and contractors Alpha and Beta registered on it (`from`: the same two again).
 */
async function newWorld(from?: World): Promise<World> {
  const pool = ctx.pool;
  const contract =
    from?.contract ??
    (await createApprovedContract(pool, [
      { code: 'C-01', unit: 'م', quantity: '100000', unitPrice: '12.5', workType: 'civil' },
      { code: 'C-02', unit: 'عدد', quantity: '100000', unitPrice: '3.123456', workType: 'civil' },
      { code: 'I-01', unit: 'عدد', quantity: '100000', unitPrice: '7', workType: 'installation' },
      { code: 'P-01', unit: 'م', quantity: '100000', unitPrice: '50', workType: 'planning' },
    ]));
  const projectId = await createProjectIn(pool, contract.contractId, `Kcert ${randomUUID()}`);
  const order = await createWorkOrderFrom(pool, projectId, contract, {
    'C-01': '100',
    'C-02': '100',
    'I-01': '100',
    'P-01': '100',
  });
  const { rows } = await pool.query<{ number: string }>(
    `UPDATE work_orders SET central = 'سنترال تجريبي', governorate = 'محافظة تجريبية'
     WHERE id = $1 RETURNING number`,
    [order.workOrderId],
  );
  const site = async (name: string, position: number) => {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO work_order_sites (id, project_id, work_order_id, name, name_key, position)
       VALUES ($1, $2, $3, $4, $4, $5)`,
      [id, projectId, order.workOrderId, name, position],
    );
    return id;
  };
  const siteA = await site('موقع أ', 1);
  const siteB = await site('موقع ب', 2);
  const id = () => randomUUID();
  const g = { route: id(), cab14: id() };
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
      { id: g.cab14, type: 'cabinet', wkt: `POINT(${E0 + 1} ${N0})`, code: '1-4', isNew: true },
    ],
    1,
    'general',
    { siteId: siteA },
  );
  const s = { cab14: id(), cab15: id(), box14: id(), box15: id(), routeOut: id() };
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
        id: s.routeOut,
        type: 'route',
        wkt: `LINESTRING(${E0} ${N0 + 70}, ${E0 + 40} ${N0 + 70})`,
        isNew: true,
      },
    ],
    1,
    'secondary',
    // The client's certificate takes its cabinets too: nothing of them is left (ADR-097).
    { siteId: siteA, existing: true },
  );
  await setAttrs(secondaryRevision, {
    [s.box14]: { reading: { of: 'box', cabinet: '1-4', number: '1' } },
    [s.box15]: { reading: { of: 'box', cabinet: ' 1 - 5 ', number: '1' } },
    [s.routeOut]: { zoneCabinet: null },
  });
  const b = { cab21: id(), box21: id() };
  const revisionB = await publishRevision(
    pool,
    projectId,
    [
      { id: b.cab21, type: 'cabinet', wkt: `POINT(${E0 + 2000} ${N0})`, code: '2-1', isNew: true },
      { id: b.box21, type: 'box', wkt: `POINT(${E0 + 2001} ${N0})`, code: '2-1/1', isNew: true },
    ],
    1,
    'secondary',
    { siteId: siteB },
  );
  await setAttrs(revisionB, { [b.box21]: { reading: { of: 'box', cabinet: '2-1' } } });
  for (const member of Object.values(logins)) {
    await ensureMember(pool, {
      ...member,
      projectId,
      siteIds: member.role === 'supervisor' ? [siteA, siteB] : [],
    });
  }
  const party = (key: string, same?: Party) =>
    register(
      projectId,
      order.workOrderId,
      order.itemIdsByCode,
      same?.name ?? `${key} ${randomUUID().slice(0, 8)}`,
      same?.contractorId,
    );
  w = {
    contract,
    projectId,
    workOrderId: order.workOrderId,
    workOrderNumber: rows[0]?.number ?? '',
    siteA,
    siteB,
    items: order.itemIdsByCode,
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
    secondaryB: { drawingId: await drawingOf(revisionB), revisionId: revisionB, box21: b.box21 },
    alpha: await party('Alpha', from?.alpha),
    beta: await party('Beta', from?.beta),
  };
  return w;
}

type Target = { featureId: string; featureType: string } | 'planning';
interface Work {
  drawing: { drawingId: string; revisionId: string };
  target: Target;
  workType?: 'civil' | 'installation' | 'planning';
  /** [item code, quantity] */
  lines: [string, string][];
  /** null = own crew (self). */
  by?: Party | null;
  supervisor?: string;
  workDate?: string;
}

/** An update with its lines, written as the sync does. */
async function record(work: Work): Promise<string> {
  const op = randomUUID();
  const userId = work.supervisor ?? userIds.sup;
  await ctx.pool.query(
    `INSERT INTO sync_operations (client_op_id, project_id, user_id, device_id, kind, payload_sha256, result)
     VALUES ($1, $2, $3, $4, 'execution_update.record', repeat('a', 64), '{}')`,
    [op, w.projectId, userId, randomUUID()],
  );
  const planning = work.target === 'planning';
  const target = work.target === 'planning' ? null : work.target;
  const { rows } = await ctx.pool.query<{ id: string }>(
    `INSERT INTO execution_updates (project_id, client_op_id, feature_id, feature_type, drawing_id,
                                    design_revision_id, work_type, user_id, device_id, captured_at,
                                    work_date)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), $10) RETURNING id`,
    [
      w.projectId,
      op,
      target?.featureId ?? null,
      target?.featureType ?? null,
      planning ? work.drawing.drawingId : null,
      work.drawing.revisionId,
      work.workType ?? (planning ? 'planning' : 'civil'),
      userId,
      randomUUID(),
      work.workDate ?? '2026-11-10',
    ],
  );
  const updateId = rows[0]?.id ?? '';
  const by = work.by === undefined ? w.alpha : work.by;
  for (const [index, [code, quantity]] of work.lines.entries()) {
    await ctx.pool.query(
      `INSERT INTO execution_update_lines
         (update_id, project_id, line_no, role, work_order_item_id, quantity, performer,
          contractor_line_id)
       VALUES ($1, $2, $3, 'work', $4, $5, $6, $7)`,
      [
        updateId,
        w.projectId,
        index + 1,
        w.items[code],
        quantity,
        by ? 'contractor' : 'self',
        by?.lines[code] ?? null,
      ],
    );
  }
  return updateId;
}

const box14 = (): Pick<Work, 'drawing' | 'target'> => ({
  drawing: w.secondaryA,
  target: { featureId: w.secondaryA.box14, featureType: 'box' },
});
const box15 = (): Pick<Work, 'drawing' | 'target'> => ({
  drawing: w.secondaryA,
  target: { featureId: w.secondaryA.box15, featureType: 'box' },
});
const route = (): Pick<Work, 'drawing' | 'target'> => ({
  drawing: w.generalA,
  target: { featureId: w.generalA.route, featureType: 'route' },
});

const decide = (
  updateId: string,
  lineNos: number[],
  decision: 'approve' | 'reject' | 'return' = 'approve',
  expectedDecisionCount = 0,
) =>
  as(tokens.pm)(http().post(`/projects/${w.projectId}/execution-review/decisions`)).send({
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

/** Recorded and approved. */
async function accepted(work: Work): Promise<string> {
  const id = await record(work);
  const res = await decide(
    id,
    work.lines.map((_, index) => index + 1),
  );
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return id;
}

const base = (projectId = w.projectId) => `/projects/${projectId}/contractor-certificates`;
const cabinets = (...names: string[]): Partial<ContractorCertificateScope> => ({
  cabinets: names.map((cabinetName) => ({ siteId: w.siteA, cabinetName })),
});
const scope = (
  over: Partial<ContractorCertificateScope> = cabinets('1-4'),
): ContractorCertificateScope => ({
  siteIds: [w.siteA],
  cabinets: [],
  mainElementFeatureIds: [],
  ...over,
});
const create = (s = scope(), by: Party = w.alpha, token = tokens.pm) =>
  as(token)(http().post(base())).send({ contractorId: by.contractorId, scope: s });

async function draft(s = scope(), by: Party = w.alpha): Promise<ContractorCertificate> {
  const res = await create(s, by);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return ContractorCertificateSchema.parse(res.body);
}

const issue = (
  certificate: Pick<ContractorCertificate, 'id' | 'version'>,
  body: Record<string, unknown> = {},
) =>
  as(tokens.pm)(http().post(`${base()}/${certificate.id}/issue`)).send({
    issueDate: '2026-11-29',
    expectedVersion: certificate.version,
    ...body,
  });

async function issued(
  certificate: Pick<ContractorCertificate, 'id' | 'version'>,
): Promise<ContractorCertificate> {
  const res = await issue(certificate);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return ContractorCertificateSchema.parse(res.body);
}

const revise = (
  certificate: Pick<ContractorCertificate, 'id' | 'version'>,
  s: ContractorCertificateScope,
) =>
  as(tokens.pm)(http().post(`${base()}/${certificate.id}/revisions`)).send({
    scope: s,
    reason: 'تعديل',
    expectedVersion: certificate.version,
  });

async function read(id: string): Promise<ContractorCertificate> {
  const res = await as(tokens.pm)(http().get(`${base()}/${id}`));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return ContractorCertificateSchema.parse(res.body);
}

async function list() {
  const res = await as(tokens.pm)(http().get(base()));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return ContractorCertificateListResponseSchema.parse(res.body).items;
}

const reasonOf = (res: request.Response): unknown =>
  (res.body as { details?: { reason?: string } }).details?.reason;

const figures = (certificate: Pick<ContractorCertificate, 'lines'>) =>
  certificate.lines.map((l) => [l.code, l.quantity, l.unitPrice, l.lineTotal]);

const addPrice = (by: Party, code: string, effectiveFrom: string, unitPrice: string) =>
  as(tokens.admin)(
    http().post(
      `/admin/projects/${w.projectId}/contractors/${by.registrationId}/lines/${by.lines[code]}/prices`,
    ),
  ).send({ effectiveFrom, unitPrice });

async function account(by: Party): Promise<{ email: string; token: string; userId: string }> {
  const email = `kcert-${randomUUID().slice(0, 8)}@ftth.local`;
  const res = await as(tokens.admin)(
    http().post(`/admin/projects/${w.projectId}/contractors/${by.registrationId}/accounts`),
  ).send({ email, displayName: 'Contractor Person', password: PASSWORD, locale: 'ar' });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const { rows } = await ctx.pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [
    email,
  ]);
  return { email, token: await loginAs(ctx, email, PASSWORD), userId: rows[0]?.id ?? '' };
}

const download = (req: request.Test) =>
  req.buffer(true).parse((res, done) => {
    const chunks: Buffer[] = [];
    res.on('data', (chunk: Buffer) => chunks.push(chunk));
    res.on('end', () => done(null, Buffer.concat(chunks)));
  });

beforeAll(async () => {
  ctx = await createTestContext(inject('databaseUrl'), {}, [
    { token: DOCUMENT_PDF_CONVERTER, value: converter },
  ]);
  const seedProject = await createProjectIn(ctx.pool, null, `Kcert logins ${tag}`);
  for (const member of Object.values(logins)) {
    await ensureMember(ctx.pool, { ...member, projectId: seedProject });
  }
  const other = login('other-pm', 'pm');
  await ensureMember(ctx.pool, { ...other, projectId: seedProject });
  tokens.admin = await loginAs(ctx, ...SEED_LOGINS.admin);
  tokens.pm = await loginAs(ctx, logins.pm.email, logins.pm.password);
  tokens.qc = await loginAs(ctx, logins.qc.email, logins.qc.password);
  tokens.sup = await loginAs(ctx, logins.sup.email, logins.sup.password);
  tokens.otherPm = await loginAs(ctx, other.email, other.password);
  for (const key of ['sup', 'sup2'] as const) {
    const { rows } = await ctx.pool.query<{ id: string }>(
      'UPDATE users SET display_name = $2 WHERE email = $1 RETURNING id',
      [logins[key].email, key === 'sup' ? 'المشرف الأول' : 'المشرف الثاني'],
    );
    userIds[key] = rows[0]?.id ?? '';
  }
}, 180_000);

beforeEach(async () => {
  await newWorld();
});

afterAll(async () => {
  await ctx?.close();
});

describe('draft', () => {
  it('takes only his approved work of the picked cabinet, all work types, live', async () => {
    await accepted({ ...box14(), lines: [['C-01', '2.5']] });
    await accepted({ ...box14(), workType: 'installation', lines: [['I-01', '1']] });
    await accepted({ ...box14(), lines: [['C-01', '9']], by: w.beta });
    await accepted({ ...box14(), lines: [['C-01', '8']], by: null });
    await accepted({ ...box15(), lines: [['C-01', '7']] });
    await record({ ...box14(), lines: [['C-01', '6']] });
    const rejected = await record({ ...box14(), lines: [['C-01', '5']] });
    expect((await decide(rejected, [1], 'reject')).status).toBe(200);
    const returned = await record({ ...box14(), lines: [['C-01', '4']] });
    expect((await decide(returned, [1], 'return')).status).toBe(200);

    const cert = await draft(scope(cabinets(' 1 - 4 ')));
    expect(cert).toMatchObject({ status: 'draft', number: null, version: 1, issueDate: null });
    expect(figures(cert)).toEqual([
      ['C-01', '2.5', '10', '25'],
      ['I-01', '1', '7', '7'],
    ]);
    expect(cert.total).toBe('32');
    expect(cert.sections).toEqual([
      { workType: 'civil', total: '25' },
      { workType: 'installation', total: '7' },
    ]);
    expect(cert.header).toEqual({
      contractNumber: w.contract.number,
      contractName: 'Test contract',
      contractorName: w.alpha.name,
      workOrderNumber: w.workOrderNumber,
      central: 'سنترال تجريبي',
      governorate: 'محافظة تجريبية',
      siteNames: ['موقع أ'],
      cabinetNames: ['1 - 4'],
      supervisorNames: ['المشرف الأول'],
    });
    await accepted({ ...box14(), lines: [['C-01', '1']] });
    expect((await read(cert.id)).total).toBe('42');
  });

  it('uses the corrected quantity in force', async () => {
    const id = await record({ ...box14(), lines: [['C-01', '9']] });
    expect((await decide(id, [1], 'return')).status).toBe(200);
    const corrected = await as(tokens.sup)(
      http().put(`/projects/${w.projectId}/execution-updates/${id}/lines/1/correction`),
    ).send({ quantity: '3.25', dimensions: null, note: null, expectedDecisionCount: 1 });
    expect(corrected.status, JSON.stringify(corrected.body)).toBe(200);
    const approved = await as(tokens.pm)(
      http().post(`/projects/${w.projectId}/execution-review/decisions`),
    ).send({
      decisions: [
        {
          updateId: id,
          lineNo: 1,
          decision: 'approve',
          reason: null,
          expectedDecisionCount: 1,
          expectedCorrectionCount: 1,
        },
      ],
      confirmAboveWorkOrder: true,
    });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(figures(await draft())).toEqual([['C-01', '3.25', '10', '32.5']]);
  });

  it('edits, refuses stale versions, refuses overlaps of the same contractor, deletes', async () => {
    await accepted({ ...box14(), lines: [['C-01', '1']] });
    await accepted({ ...box15(), lines: [['C-01', '2']] });
    await accepted({ ...box14(), lines: [['C-01', '3']], by: w.beta });
    const cert = await draft();
    const overlap = await create(scope(cabinets('1-4', '1-5')));
    expect(overlap.status).toBe(409);
    expect(overlap.body.details).toMatchObject({
      reason: 'OVERLAPS_DRAFT',
      certificateId: cert.id,
      cabinets: [`${w.siteA}:1-4`],
    });
    // Another contractor's draft of the same cabinet is independent.
    await draft(scope(), w.beta);

    const put = (expectedVersion: number) =>
      as(tokens.pm)(http().put(`${base()}/${cert.id}/scope`)).send({
        scope: scope(cabinets('1-4', '1-5')),
        expectedVersion,
      });
    expect(reasonOf(await put(2))).toBe('VERSION_CHANGED');
    const edited = ContractorCertificateSchema.parse((await put(1)).body);
    expect(edited).toMatchObject({ version: 2, total: '30' });
    expect(edited.history.map((h) => [h.version, h.reason])).toEqual([
      [1, null],
      [2, null],
    ]);
    const remove = (expectedVersion: number) =>
      as(tokens.pm)(http().delete(`${base()}/${cert.id}?expectedVersion=${expectedVersion}`));
    expect(reasonOf(await remove(1))).toBe('VERSION_CHANGED');
    expect((await remove(2)).status).toBe(204);
    expect((await as(tokens.pm)(http().get(`${base()}/${cert.id}`))).status).toBe(404);
    expect(await eventTypes(ctx.pool, cert.id)).toEqual([
      'contractor_certificate.created',
      'contractor_certificate.draft_changed',
      'contractor_certificate.draft_deleted',
    ]);
  });

  it('refuses what is not there, and a scope with nothing to certify', async () => {
    const reason = async (s: ContractorCertificateScope, by = w.alpha) => {
      const res = await create(s, by);
      expect(res.status).toBe(409);
      return reasonOf(res);
    };
    expect(await reason(scope())).toBe('NOTHING_TO_INVOICE');
    expect(await reason(scope(), { ...w.alpha, contractorId: randomUUID() })).toBe(
      'CONTRACTOR_NOT_REGISTERED',
    );
    const foreign = randomUUID();
    expect(await reason(scope({ ...cabinets('1-4'), siteIds: [w.siteA, foreign] }))).toBe(
      'SITE_NOT_IN_WORK_ORDER',
    );
    expect(await reason(scope(cabinets('9-9')))).toBe('CABINET_NOT_FOUND');
    expect(await reason(scope({ mainElementFeatureIds: [w.secondaryA.box14] }))).toBe(
      'ELEMENT_NOT_FOUND',
    );
    expect((await create(scope({}))).status).toBe(400);
  });

  it('lists the options of the asked contractor only', async () => {
    await accepted({ ...box14(), lines: [['C-01', '1']] });
    await accepted({ ...route(), workType: 'installation', lines: [['I-01', '1']] });
    await accepted({ drawing: w.secondaryB, target: 'planning', lines: [['P-01', '1']] });
    await accepted({ ...box15(), lines: [['C-01', '1']], by: w.beta });
    const options = async (query: string) => {
      const res = await as(tokens.pm)(http().get(`${base()}/options${query}`));
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return ContractorCertificateOptionsResponseSchema.parse(res.body);
    };
    const flags = (o: Awaited<ReturnType<typeof options>>) =>
      [...o.cabinets, ...o.mainElements].map((x) =>
        [x.civilOpen, x.installationOpen, x.planningOpen].map(Number).join(''),
      );
    const none = await options('');
    expect(none.contractors.map((c) => c.id).sort()).toEqual(
      [w.alpha.contractorId, w.beta.contractorId].sort(),
    );
    expect(none.cabinets.map((c) => c.cabinetName)).toEqual(['1-4', '1-5', '2-1']);
    expect(flags(none).join(' ')).toBe('000 000 000 000 000');
    const mine = await options(`?contractorId=${w.alpha.contractorId}`);
    expect(flags(mine).slice(0, 3)).toEqual(['100', '000', '001']);
    expect(mine.mainElements.find((e) => e.featureId === w.generalA.route)).toMatchObject({
      civilOpen: false,
      installationOpen: true,
      planningOpen: false,
    });
    const unknown = await as(tokens.pm)(
      http().get(`${base()}/options?contractorId=${randomUUID()}`),
    );
    expect(reasonOf(unknown)).toBe('CONTRACTOR_NOT_REGISTERED');
  });
});

describe('price, supervisors and places', () => {
  it('has two rows when his price changed inside the certificate, as his portal shows', async () => {
    expect((await addPrice(w.alpha, 'C-01', '2026-11-15', '12.345678')).status).toBeLessThan(300);
    await accepted({ ...box14(), lines: [['C-01', '1.2345']], workDate: '2026-11-14' });
    await accepted({ ...box14(), lines: [['C-01', '1.2345']], workDate: '2026-11-15' });
    await accepted({ ...box14(), lines: [['C-01', '2']], workDate: '2026-11-20' });
    const cert = await issued(await draft());
    expect(figures(cert)).toEqual([
      ['C-01', '1.2345', '10', '12.345'],
      // 3.2345 × 12.345678, every digit kept.
      ['C-01', '3.2345', '12.345678', '39.932095491'],
    ]);
    expect(cert.total).toBe('52.277095491');
    const { token } = await account(w.alpha);
    const portal = ContractorPortalResponseSchema.parse(
      (await as(token)(http().get('/contractor/me'))).body,
    );
    const prices = await ctx.pool.query<{ update_id: string; unit_price: string }>(
      'SELECT update_id, unit_price::text FROM contractor_certificate_sources WHERE certificate_id = $1',
      [cert.id],
    );
    expect(prices.rows).toHaveLength(3);
    for (const row of prices.rows) {
      const entry = portal.work.find((x) => x.key === `${row.update_id}:1`);
      expect(Number(row.unit_price)).toBe(Number(entry?.unitPrice));
    }
  });

  it('pays each scope of an item on its own named row, frozen with the version (ADR-093)', async () => {
    // User test 2026-12-23, item 15: a splice row read «تركيب بوكسيات …» with no «لحام البوكس».
    // I-01 is split by scope here: the whole lines of Alpha and Beta go first (nothing recorded).
    await ctx.pool.query('DELETE FROM contractor_lines WHERE id = ANY($1::uuid[])', [
      [w.alpha.lines['I-01'], w.beta.lines['I-01']],
    ]);
    const gamma = await register(
      w.projectId,
      w.workOrderId,
      {},
      `Gamma ${randomUUID().slice(0, 8)}`,
    );
    const holding = async (scopeText: string): Promise<Party> => {
      const client = await ctx.pool.connect();
      try {
        await client.query('BEGIN');
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO contractor_lines
             (project_id, registration_id, work_order_item_id, quantity, scope, scope_key)
           VALUES ($1, $2, $3, 40, $4, $5) RETURNING id`,
          [w.projectId, gamma.registrationId, w.items['I-01'], scopeText, scopeKeyOf(scopeText)],
        );
        const id = rows[0]?.id ?? '';
        await client.query(
          `INSERT INTO contractor_line_prices (contractor_line_id, effective_from, unit_price)
           VALUES ($1, '2026-10-01', 3)`,
          [id],
        );
        await client.query('COMMIT');
        return { ...gamma, lines: { 'I-01': id } };
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    };
    const install = await holding('تركيب البوكس');
    const splice = await holding('لحام البوكس');
    const box = { ...box14(), workType: 'installation' as const };
    await accepted({ ...box, lines: [['I-01', '2']], by: install });
    await accepted({ ...box, lines: [['I-01', '1']], by: splice });
    await accepted({ ...box, lines: [['I-01', '1']], by: splice, supervisor: userIds.sup2 });

    const named = (c: Pick<ContractorCertificate, 'lines'>) =>
      c.lines.map((l) => [l.code, l.scope, l.quantity, l.lineTotal]);
    const live = await draft(scope(), gamma);
    // Same price, two scopes: two rows, never 4 boxes in one.
    expect(named(live)).toEqual([
      ['I-01', 'تركيب البوكس', '2', '6'],
      ['I-01', 'لحام البوكس', '2', '6'],
    ]);
    const done = await issued(live);
    expect(named(done)).toEqual(named(live));
    expect(done.detail.map((d) => [d.scope, d.supervisorName, d.quantity])).toEqual([
      ['تركيب البوكس', 'المشرف الأول', '2'],
      ['لحام البوكس', 'المشرف الأول', '1'],
      ['لحام البوكس', 'المشرف الثاني', '1'],
    ]);
    // The frozen rows read back with their scope.
    const again = await read(done.id);
    expect(named(again)).toEqual(named(done));
    expect(again.detail).toEqual(done.detail);
    const file = await download(as(tokens.pm)(http().get(`${base()}/${done.id}/certificate.xlsx`)));
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(file.body as ArrayBuffer);
    const cells: string[] = [];
    book.worksheets[0]?.eachRow((row) => row.eachCell((cell) => cells.push(String(cell.value))));
    expect(cells.map((text) => text.replace(/[\u200e\u200f]/g, ''))).toContain(
      'Test item I-01 — نطاق العمل: لحام البوكس',
    );
  });

  it('splits the detail by place and supervisor, and puts each line in one place', async () => {
    await accepted({ ...box14(), lines: [['C-01', '1']] });
    await accepted({ ...box14(), lines: [['C-01', '2']], supervisor: userIds.sup2 });
    await accepted({ ...box14(), lines: [['C-01', '4']] });
    await accepted({ ...box15(), lines: [['C-01', '8']] });
    await accepted({ ...route(), lines: [['C-01', '16']] });
    // The cabinet's symbol on the General follows the cabinet pick (client rule): place main.
    await accepted({
      drawing: w.generalA,
      target: { featureId: w.generalA.cab14, featureType: 'cabinet' },
      lines: [['C-02', '1']],
    });
    const cert = await issued(
      await draft(
        scope({
          ...cabinets('1-5', '1-4'),
          mainElementFeatureIds: [w.generalA.route, w.generalA.cab14],
        }),
      ),
    );
    expect(figures(cert)).toEqual([
      ['C-01', '31', '10', '310'],
      ['C-02', '1', '3.123456', '3.123456'],
    ]);
    expect(
      cert.detail.map((d) => [d.place, d.cabinetName, d.code, d.supervisorName, d.quantity]),
    ).toEqual([
      ['cabinet', '1-4', 'C-01', 'المشرف الأول', '5'],
      ['cabinet', '1-4', 'C-01', 'المشرف الثاني', '2'],
      ['cabinet', '1-5', 'C-01', 'المشرف الأول', '8'],
      ['main', null, 'C-01', 'المشرف الأول', '16'],
      ['main', null, 'C-02', 'المشرف الأول', '1'],
    ]);
    expect(cert.header.supervisorNames).toEqual(['المشرف الأول', 'المشرف الثاني']);
    expect(cert.header.cabinetNames).toEqual(['1-4', '1-5']);
  });

  it('planning comes with its drawing: a taken line, or a cabinet / element drawn there', async () => {
    await accepted({ drawing: w.secondaryA, target: 'planning', lines: [['P-01', '4']] });
    await accepted({ drawing: w.generalA, target: 'planning', lines: [['P-01', '5']] });
    await accepted({ drawing: w.secondaryB, target: 'planning', lines: [['P-01', '6']] });
    const p = async (s: ContractorCertificateScope) => {
      const cert = await draft(s);
      await as(tokens.pm)(http().delete(`${base()}/${cert.id}?expectedVersion=1`));
      return figures(cert);
    };
    // He only planned: the picked cabinet's Secondary, not the General.
    expect(await p(scope(cabinets('1-5')))).toEqual([['P-01', '4', '40', '160']]);
    expect(await p(scope({ mainElementFeatureIds: [w.generalA.route] }))).toEqual([
      ['P-01', '5', '40', '200'],
    ]);
    // A line taken on the General (the cabinet's symbol) covers its planning too.
    await accepted({
      drawing: w.generalA,
      target: { featureId: w.generalA.cab14, featureType: 'cabinet' },
      lines: [['C-02', '1']],
    });
    const cert = await issued(await draft(scope(cabinets('1-4'))));
    expect(figures(cert)).toEqual([
      ['C-02', '1', '3.123456', '3.123456'],
      ['P-01', '9', '40', '360'],
    ]);
    expect(cert.detail.slice(1).map((d) => [d.place, d.cabinetName, d.quantity])).toEqual([
      ['planning', null, '9'],
    ]);
    // The whole planning of the drawing is certified once.
    expect(reasonOf(await create(scope(cabinets('1-5'))))).toBe('NOTHING_TO_INVOICE');
  });

  it('his work outside every zone stops the issue; nobody else’s does', async () => {
    const out = (by: Party | null): Work => ({
      drawing: w.secondaryA,
      target: { featureId: w.secondaryA.routeOut, featureType: 'route' },
      lines: [['C-01', '3']],
      by,
    });
    await accepted({ ...box14(), lines: [['C-01', '1']] });
    await accepted(out(w.beta));
    await accepted(out(null));
    const cert = await draft();
    expect(cert.checks.outsideZone).toEqual([]);
    const mine = await accepted(out(w.alpha));
    const res = await issue(cert);
    expect(res.status).toBe(409);
    expect(res.body.details).toMatchObject({
      reason: 'OUTSIDE_ZONE_WORK',
      elements: [{ featureId: w.secondaryA.routeOut, siteId: w.siteA, accepted: '3' }],
    });
    expect((await decide(mine, [1], 'reject', 1)).status).toBe(200);
    const done = await issued(cert);
    expect(done.number).toBe(1);
    await accepted(out(w.alpha));
    expect(reasonOf(await revise(done, scope()))).toBe('OUTSIDE_ZONE_WORK');
    expect((await read(done.id)).checks.outsideZone).toHaveLength(1);
  });
});

describe('issue, numbering and revisions', () => {
  it('freezes version 1; later names and prices change nothing', async () => {
    await accepted({ ...box14(), lines: [['C-01', '2']], workDate: '2026-11-20' });
    const cert = await draft();
    expect((await issue(cert, { issueDate: '2026-13-01' })).status).toBe(400);
    expect(reasonOf(await issue({ ...cert, version: 7 }))).toBe('VERSION_CHANGED');
    const done = await issued(cert);
    expect(done).toMatchObject({ status: 'issued', number: 1, version: 1, total: '20' });
    expect(done.issueDate).toBe('2026-11-29');
    expect(reasonOf(await issue(done))).toBe('NOT_DRAFT');
    expect(
      reasonOf(await as(tokens.pm)(http().delete(`${base()}/${done.id}?expectedVersion=1`))),
    ).toBe('NOT_DRAFT');

    expect((await addPrice(w.alpha, 'C-01', '2026-11-18', '12')).status).toBeLessThan(300);
    await ctx.pool.query('UPDATE contractors SET name = name || $2 WHERE id = $1', [
      w.alpha.contractorId,
      ' renamed',
    ]);
    await ctx.pool.query('UPDATE work_order_sites SET name = $2 WHERE id = $1', [
      w.siteA,
      'اسم جديد',
    ]);
    await ctx.pool.query(`UPDATE work_orders SET central = 'other' WHERE id = $1`, [w.workOrderId]);
    const again = await read(done.id);
    expect({ ...again, checks: null }).toEqual({ ...done, checks: null });
    expect(await list()).toEqual([
      expect.objectContaining({
        contractorName: w.alpha.name,
        number: 1,
        total: '20',
        lineCount: 1,
      }),
    ]);
    const file = await download(as(tokens.pm)(http().get(`${base()}/${done.id}/certificate.xlsx`)));
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(file.body as ArrayBuffer);
    expect(book.worksheets[0]?.getCell('G9').result).toBe(20);
    expect(await eventTypes(ctx.pool, done.id)).toEqual([
      'contractor_certificate.created',
      'contractor_certificate.issued',
    ]);
  });

  it('a second certificate takes only the new work, and both add up to the accepted work', async () => {
    await accepted({ ...box14(), lines: [['C-01', '2']] });
    const first = await issued(await draft());
    expect(reasonOf(await create())).toBe('NOTHING_TO_INVOICE');
    await accepted({ ...box14(), lines: [['C-01', '3']] });
    const second = await issued(await draft());
    expect([first.number, second.number]).toEqual([1, 2]);
    expect([first.total, second.total]).toEqual(['20', '30']);
  });

  it('the client certificate takes nothing from it', async () => {
    await ctx.pool.query('UPDATE contracts SET vat_percent = 14 WHERE id = $1', [
      w.contract.contractId,
    ]);
    await accepted({ ...box14(), lines: [['C-01', '2']] });
    const client = `/projects/${w.projectId}/certificates`;
    const made = await as(tokens.pm)(http().post(client)).send({
      scope: {
        siteIds: [w.siteA],
        cabinets: [{ siteId: w.siteA, cabinetName: '1-4', part: 'both' }],
        mainElements: [],
        addClientCuts: [],
      },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const done = await as(tokens.pm)(http().post(`${client}/${made.body.id as string}/issue`)).send(
      { issueDate: '2026-11-29', confirmNoPlanning: true, expectedVersion: 1 },
    );
    expect(done.status).toBe(200);
    expect((await issued(await draft())).total).toBe('20');
  });

  it('numbers per contractor and contract, gap-free, also under concurrent and failed issues', async () => {
    const first = w;
    const pair = async (by: Party) => {
      await accepted({ ...box14(), lines: [['C-01', '1']], by });
      await accepted({ ...box15(), lines: [['C-01', '1']], by });
      return [await draft(scope(), by), await draft(scope(cabinets('1-5')), by)] as const;
    };
    const [a1, a2] = await pair(w.alpha);
    const [b1, b2] = await pair(w.beta);
    // A failed issue gives its number back: the work of a2 is rejected, then approved again.
    const { rows } = await ctx.pool.query<{ update_id: string }>(
      `SELECT l.update_id FROM execution_update_lines l JOIN execution_updates u ON u.id = l.update_id
       WHERE u.feature_id = $1 AND l.contractor_line_id = $2`,
      [w.secondaryA.box15, w.alpha.lines['C-01']],
    );
    const updateId = rows[0]?.update_id ?? '';
    expect((await decide(updateId, [1], 'reject', 1)).status).toBe(200);
    expect(reasonOf(await issue(a2))).toBe('NOTHING_TO_INVOICE');
    expect((await decide(updateId, [1], 'approve', 2)).status).toBe(200);
    const results = await Promise.all([issue(a1), issue(b1), issue(a2), issue(b2)]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    const numbers = results.map((r) => r.body.number as number);
    expect([numbers[0], numbers[2]].sort()).toEqual([1, 2]);
    expect([numbers[1], numbers[3]].sort()).toEqual([1, 2]);

    // The same draft issued twice at once: one wins, no number is lost.
    await accepted({ ...box14(), lines: [['C-01', '1']] });
    const again = await draft();
    const twice = await Promise.all([issue(again), issue(again)]);
    expect(twice.map((r) => r.status).sort()).toEqual([200, 409]);

    // A database failure after the counter was taken gives the number back as well.
    await accepted({ ...box14(), lines: [['C-01', '1']] });
    const failing = await draft();
    await ctx.pool.query(
      `CREATE FUNCTION kcert_fail() RETURNS trigger LANGUAGE plpgsql AS
       $$ BEGIN RAISE EXCEPTION 'boom'; END $$;
       CREATE TRIGGER kcert_fail BEFORE INSERT ON contractor_certificate_sources
       FOR EACH ROW EXECUTE FUNCTION kcert_fail()`,
    );
    try {
      expect((await issue(failing)).status).toBe(500);
    } finally {
      await ctx.pool.query(
        `DROP TRIGGER kcert_fail ON contractor_certificate_sources; DROP FUNCTION kcert_fail()`,
      );
    }
    expect((await issued(failing)).number).toBe(4);

    // Another work order of the contract goes on with the same contractor's numbers.
    await newWorld(first);
    await accepted({ ...box14(), lines: [['C-01', '1']] });
    expect((await issued(await draft())).number).toBe(5);
    await accepted({ ...box14(), lines: [['C-01', '1']], by: w.beta });
    expect((await issued(await draft(scope(), w.beta))).number).toBe(3);
    // Another contract starts again.
    await newWorld();
    await accepted({ ...box14(), lines: [['C-01', '1']] });
    expect((await issued(await draft())).number).toBe(1);
  });

  it('a revision keeps the number and version 1, and a dropped line is open again', async () => {
    const u14 = await accepted({ ...box14(), lines: [['C-01', '2']] });
    const u15 = await accepted({ ...box15(), lines: [['C-01', '3']] });
    const first = await issued(await draft(scope(cabinets('1-4', '1-5'))));
    expect(first.total).toBe('50');
    const res = await revise(first, scope(cabinets('1-4')));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const second = ContractorCertificateSchema.parse(res.body);
    expect(second).toMatchObject({ number: 1, version: 2, total: '20', issueDate: '2026-11-29' });
    expect(second.history.map((h) => [h.version, h.reason])).toEqual([
      [1, null],
      [2, 'تعديل'],
    ]);
    expect(reasonOf(await revise(first, scope()))).toBe('VERSION_CHANGED');
    const frozen = await ctx.pool.query<{ version: number; total: string }>(
      `SELECT version, total::text FROM contractor_certificate_versions
       WHERE certificate_id = $1 ORDER BY version`,
      [first.id],
    );
    expect(frozen.rows).toEqual([
      { version: 1, total: '50.0000000000' },
      { version: 2, total: '20.0000000000' },
    ]);
    // Dropped: its decision is free again and another certificate can take it.
    expect(reasonOf(await decide(u14, [1], 'reject', 1))).toBe('LINE_IN_CERTIFICATE');
    const next = await issued(await draft(scope(cabinets('1-5'))));
    expect(next).toMatchObject({ number: 2, total: '30' });
    expect(reasonOf(await decide(u15, [1], 'reject', 1))).toBe('LINE_IN_CERTIFICATE');
    // It cannot take it back: the other certificate holds it.
    const back = ContractorCertificateSchema.parse(
      (await revise(second, scope(cabinets('1-4', '1-5')))).body,
    );
    expect(back).toMatchObject({ version: 3, total: '20' });
    const v1 = await download(
      as(tokens.pm)(http().get(`${base()}/${first.id}/certificate.xlsx?version=1`)),
    );
    expect(v1.headers['content-disposition']).toContain('contractor-certificate-1-v1.xlsx');
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(v1.body as ArrayBuffer);
    expect(book.worksheets[0]?.getCell('G9').result).toBe(50);
    const missing = await as(tokens.pm)(
      http().get(`${base()}/${first.id}/certificate.xlsx?version=4`),
    );
    expect(reasonOf(missing)).toBe('VERSION_NOT_FOUND');
    expect((await eventTypes(ctx.pool, first.id)).at(-1)).toBe('contractor_certificate.revised');
  });

  it('a revision of a draft is refused, and one that overlaps an open draft', async () => {
    await accepted({ ...box14(), lines: [['C-01', '1']] });
    await accepted({ ...box15(), lines: [['C-01', '1']] });
    const one = await draft();
    expect(reasonOf(await revise(one, scope()))).toBe('NOT_ISSUED');
    const done = await issued(one);
    await draft(scope(cabinets('1-5')));
    expect(reasonOf(await revise(done, scope(cabinets('1-4', '1-5'))))).toBe('OVERLAPS_DRAFT');
  });
});

describe('what an issued certificate locks', () => {
  it('the review decision of its lines (the list shows it), not of the others', async () => {
    const taken = await accepted({
      ...box14(),
      lines: [
        ['C-01', '1'],
        ['C-02', '1'],
      ],
    });
    // Line 2 is out of the certificate: it is rejected before the issue.
    expect((await decide(taken, [2], 'reject', 1)).status).toBe(200);
    await issued(await draft());
    for (const decision of ['reject', 'return'] as const) {
      const res = await decide(taken, [1], decision, 1);
      expect(res.status).toBe(409);
      expect(reasonOf(res)).toBe('LINE_IN_CERTIFICATE');
    }
    expect((await decide(taken, [2], 'approve', 2)).status).toBe(200);
    const res = await as(tokens.pm)(http().get(`/projects/${w.projectId}/execution-updates`));
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).toContain('"inCertificate":true');
  });

  it('an issue and a decision never both win', async () => {
    for (let round = 0; round < 4; round += 1) {
      const id = await accepted({ ...box14(), lines: [['C-01', '1']] });
      const cert = await draft();
      const [issueRes, decisionRes] = await Promise.all([
        issue(cert),
        decide(id, [1], 'reject', 1),
      ]);
      expect([issueRes.status, decisionRes.status].sort()).toEqual([200, 409]);
      if (issueRes.status !== 200) {
        expect(reasonOf(issueRes)).toBe('NOTHING_TO_INVOICE');
        await as(tokens.pm)(http().delete(`${base()}/${cert.id}?expectedVersion=1`));
      } else {
        expect(reasonOf(decisionRes)).toBe('LINE_IN_CERTIFICATE');
      }
    }
  });

  it('the contractor line, his registration, the item, the site and the update stay', async () => {
    const updateId = await accepted({ ...box14(), lines: [['C-01', '2']] });
    await issued(await draft());
    const admin = `/admin/projects/${w.projectId}/contractors/${w.alpha.registrationId}`;
    expect((await as(tokens.admin)(http().delete(admin))).status).toBe(409);
    expect(
      (await as(tokens.admin)(http().delete(`${admin}/lines/${w.alpha.lines['C-01']}`))).status,
    ).toBe(409);
    for (const [sqlText, params] of [
      ['DELETE FROM contractor_registrations WHERE id = $1', [w.alpha.registrationId]],
      ['DELETE FROM contractor_lines WHERE id = $1', [w.alpha.lines['C-01']]],
      ['DELETE FROM contractors WHERE id = $1', [w.alpha.contractorId]],
      ['DELETE FROM work_order_items WHERE id = $1', [w.items['C-01']]],
      ['DELETE FROM work_order_sites WHERE id = $1', [w.siteA]],
      ['DELETE FROM execution_update_lines WHERE update_id = $1', [updateId]],
      ['DELETE FROM users WHERE id = $1', [userIds.sup]],
    ] as [string, unknown[]][]) {
      await expect(ctx.pool.query(sqlText, params), sqlText).rejects.toThrow();
    }
  });
});

describe('database guards', () => {
  it('frozen rows are append-only and a version in force is sealed', async () => {
    await accepted({ ...box14(), lines: [['C-01', '2']] });
    const cert = await issued(await draft());
    await download(as(tokens.pm)(http().get(`${base()}/${cert.id}/certificate.pdf`)));
    for (const table of ['versions', 'lines', 'details', 'sources', 'pdfs']) {
      const name = `contractor_certificate_${table}`;
      const where = `WHERE certificate_id = '${cert.id}'`;
      await expect(ctx.pool.query(`UPDATE ${name} SET version = version ${where}`)).rejects.toThrow(
        /append-only/,
      );
      await expect(ctx.pool.query(`DELETE FROM ${name} ${where}`)).rejects.toThrow(/append-only/);
      await expect(ctx.pool.query(`TRUNCATE ${name} CASCADE`)).rejects.toThrow(/append-only/);
    }
    await expect(
      ctx.pool.query(
        `INSERT INTO contractor_certificate_lines
           SELECT certificate_id, project_id, version, 2, $2, code, description, unit, work_type,
                  1, 1, 1 FROM contractor_certificate_lines WHERE certificate_id = $1`,
        [cert.id, w.items['C-02']],
      ),
    ).rejects.toThrow(/sealed/);
    for (const set of [
      `status = 'draft', number = NULL, issued_at = NULL`,
      'number = 9',
      'version = 3',
      `scope = '{}'`,
      'issued_at = now()',
      `contractor_id = '${w.beta.contractorId}'`,
      `currency = 'USD'`,
      'version = 2',
    ]) {
      await expect(
        ctx.pool.query(`UPDATE contractor_certificates SET ${set} WHERE id = $1`, [cert.id]),
        set,
      ).rejects.toThrow();
    }
    await expect(
      ctx.pool.query('DELETE FROM contractor_certificates WHERE id = $1', [cert.id]),
    ).rejects.toThrow(/never removed/);
    await expect(ctx.pool.query('TRUNCATE contractor_certificates CASCADE')).rejects.toThrow(
      /append-only/,
    );
  });

  it('the first PDF has its event and actor; the counter only moves forward (ADR-069)', async () => {
    await accepted({ ...box14(), lines: [['C-01', '2']] });
    const cert = await issued(await draft());
    const get = () => download(as(tokens.pm)(http().get(`${base()}/${cert.id}/certificate.pdf`)));
    await get();
    await get();
    const { rows } = await ctx.pool.query<{ created_by: string; email: string; sha256: string }>(
      `SELECT p.created_by, u.email, p.sha256 FROM contractor_certificate_pdfs p
       JOIN users u ON u.id = p.created_by WHERE p.certificate_id = $1`,
      [cert.id],
    );
    expect(rows).toHaveLength(1);
    const events = await ctx.pool.query(
      `SELECT actor_id, project_id, payload FROM events
       WHERE entity = 'contractor_certificate' AND entity_id = $1
         AND type = 'contractor_certificate.pdf_frozen'`,
      [cert.id],
    );
    expect(events.rows).toEqual([
      {
        actor_id: rows[0]?.created_by,
        project_id: w.projectId,
        payload: expect.objectContaining({ number: 1, version: 1, sha256: rows[0]?.sha256 }),
      },
    ]);
    const counter = 'contractor_certificate_counters';
    const mine = `WHERE contractor_id = '${w.alpha.contractorId}'`;
    for (const sqlText of [
      `UPDATE ${counter} SET last_number = 0 ${mine}`,
      `UPDATE ${counter} SET last_number = last_number + 2 ${mine}`,
      `DELETE FROM ${counter} ${mine}`,
    ]) {
      await expect(ctx.pool.query(sqlText), sqlText).rejects.toThrow(/counter/);
    }
  });

  /** Writes version 1 of a draft by hand and puts it in force, all in one transaction. */
  async function forge(
    cert: ContractorCertificate,
    source: { updateId: string; quantity: string },
    over: { lineQty?: string; total?: string; detailQty?: string } = {},
  ): Promise<void> {
    const qty = over.lineQty ?? source.quantity;
    const client = await ctx.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO contractor_certificate_versions
           (certificate_id, project_id, version, number, scope, header, issue_date, currency, total,
            created_by)
         VALUES ($1, $2, 1, 99, '{}', '{}', '2026-11-29', 'EGP', COALESCE($3, $4::numeric * 10), $5)`,
        [cert.id, w.projectId, over.total ?? null, qty, userIds.sup],
      );
      await client.query(
        `INSERT INTO contractor_certificate_lines
         VALUES ($1, $2, 1, 1, $3, 'C-01', 'd', 'm', 'civil', $4, 10, $4::numeric * 10)`,
        [cert.id, w.projectId, w.items['C-01'], qty],
      );
      const detailQty = over.detailQty ?? qty;
      await client.query(
        `INSERT INTO contractor_certificate_details
         VALUES ($1, $2, 1, 1, 'main', $3, 's', NULL, $4, 10, $5, 'n', $6, $6::numeric * 10)`,
        [cert.id, w.projectId, w.siteA, w.items['C-01'], userIds.sup, detailQty],
      );
      await client.query(
        `INSERT INTO contractor_certificate_sources VALUES ($1, $2, 1, $3, 1, $4, $5, 10)`,
        [cert.id, w.projectId, source.updateId, w.items['C-01'], source.quantity],
      );
      await client.query(
        `UPDATE contractor_certificates SET status = 'issued', number = 99, issued_at = now()
         WHERE id = $1`,
        [cert.id],
      );
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }

  it('refuses another contractor’s work, more than accepted, and figures that do not add up', async () => {
    const mine = await accepted({ ...box14(), lines: [['C-01', '2']] });
    const theirs = await accepted({ ...box14(), lines: [['C-01', '2']], by: w.beta });
    const own = await accepted({ ...box14(), lines: [['C-01', '2']], by: null });
    const pending = await record({ ...box14(), lines: [['C-01', '2']] });
    const cert = await draft();
    const ok = { updateId: mine, quantity: '2' };
    await expect(forge(cert, ok)).resolves.toBeUndefined();
    for (const updateId of [theirs, own]) {
      await expect(forge(cert, { updateId, quantity: '2' })).rejects.toThrow(
        /not work of the certificate/,
      );
    }
    await expect(forge(cert, { updateId: pending, quantity: '2' })).rejects.toThrow(/beyond/);
    await expect(forge(cert, { updateId: mine, quantity: '2.0001' })).rejects.toThrow(/beyond/);
    await expect(forge(cert, ok, { total: '20.5' })).rejects.toThrow(/does not add up/);
    await expect(forge(cert, ok, { lineQty: '3' })).rejects.toThrow(/do not add up/);
    await expect(forge(cert, ok, { detailQty: '1' })).rejects.toThrow(/do not add up/);
    // Once taken, the same quantity cannot be in force twice.
    await issued(cert);
    const extra = await accepted({ ...box14(), lines: [['C-01', '1']] });
    expect(extra).not.toBe('');
    const second = await draft();
    await expect(forge(second, ok)).rejects.toThrow(/beyond/);
  });
});

describe('permissions', () => {
  it('admin and PM of the project only; another project’s id finds nothing', async () => {
    await accepted({ ...box14(), lines: [['C-01', '1']] });
    const cert = await issued(await draft());
    const contractor = await account(w.alpha);
    const body = { contractorId: w.alpha.contractorId, scope: scope() };
    const calls: ((t: string) => request.Test)[] = [
      (t) => as(t)(http().get(base())),
      (t) => as(t)(http().get(`${base()}/options`)),
      (t) => as(t)(http().get(`${base()}/${cert.id}`)),
      (t) => as(t)(http().get(`${base()}/${cert.id}/certificate.xlsx`)),
      (t) => as(t)(http().get(`${base()}/${cert.id}/certificate.pdf`)),
      (t) => as(t)(http().post(base())).send(body),
      (t) =>
        as(t)(http().put(`${base()}/${cert.id}/scope`)).send({
          scope: scope(),
          expectedVersion: 1,
        }),
      (t) => as(t)(http().delete(`${base()}/${cert.id}?expectedVersion=1`)),
      (t) =>
        as(t)(http().post(`${base()}/${cert.id}/issue`)).send({
          issueDate: '2026-11-29',
          expectedVersion: 1,
        }),
      (t) =>
        as(t)(http().post(`${base()}/${cert.id}/revisions`)).send({
          scope: scope(),
          reason: 'x',
          expectedVersion: 1,
        }),
    ];
    for (const token of [tokens.sup, tokens.qc, tokens.otherPm, contractor.token]) {
      for (const call of calls) {
        const res = await call(token);
        expect([403, 404], res.request.url).toContain(res.status);
      }
    }
    expect((await http().get(base())).status).toBe(401);
    expect((await as(tokens.admin)(http().get(`${base()}/${cert.id}`))).status).toBe(200);
    // IDOR: the PM of another project too, with a certificate id of this one.
    const here = w;
    await newWorld();
    for (const path of ['', '/certificate.xlsx', '/certificate.pdf']) {
      expect((await as(tokens.pm)(http().get(`${base()}/${cert.id}${path}`))).status).toBe(404);
    }
    expect((await issue(cert)).status).toBe(404);
    expect((await revise(cert, scope())).status).toBe(404);
    // A contractor of another work order cannot be certified here.
    expect(reasonOf(await create(scope(), here.alpha))).toBe('CONTRACTOR_NOT_REGISTERED');
  });

  it('a contractor sees his issued certificates only, latest version, nothing internal', async () => {
    await accepted({ ...box14(), lines: [['C-01', '1']] });
    await accepted({ ...box15(), lines: [['C-01', '4']] });
    await accepted({ ...box14(), lines: [['C-01', '2']], by: w.beta });
    const mine = await account(w.alpha);
    const theirs = await account(w.beta);
    const url = '/contractor/me/certificates';
    const cert = await draft();
    const get = (token: string, path = '') => as(token)(http().get(`${url}${path}`));
    const files = ['', '/certificate.xlsx', '/certificate.pdf'];
    // A draft is hidden.
    expect((await get(mine.token)).body).toEqual({ items: [] });
    for (const path of files) {
      expect((await get(mine.token, `/${cert.id}${path}`)).status).toBe(404);
    }
    const first = await issued(cert);
    expect((await revise(first, scope(cabinets('1-4', '1-5')))).status).toBe(200);
    const listed = ContractorOwnCertificateListResponseSchema.parse((await get(mine.token)).body);
    expect(listed.items).toEqual([
      {
        id: cert.id,
        number: 1,
        version: 2,
        issueDate: '2026-11-29',
        contractNumber: w.contract.number,
        workOrderNumber: w.workOrderNumber,
        currency: 'EGP',
        total: '50',
      },
    ]);
    const res = await get(mine.token, `/${cert.id}`);
    expect(res.status).toBe(200);
    const body = ContractorOwnCertificateSchema.parse(res.body);
    expect(res.body).toEqual(body);
    expect(body.header.supervisorNames).toEqual(['المشرف الأول']);
    // The certificate's picked sites and cabinets stay internal; the scope of his own line
    // («نطاق العمل», ADR-093) is his and is shown on each row.
    expect(res.body).not.toHaveProperty('scope');
    for (const hidden of [
      'siteIds',
      '"cabinets"',
      'mainElementFeatureIds',
      'checks',
      'history',
      'supervisorId',
      'projectId',
      'تعديل',
    ]) {
      expect(JSON.stringify(res.body)).not.toContain(hidden);
    }
    const xlsx = await download(get(mine.token, `/${cert.id}/certificate.xlsx?version=1`));
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers['content-disposition']).toContain('contractor-certificate-1-v2.xlsx');
    expect((await download(get(mine.token, `/${cert.id}/certificate.pdf`))).status).toBe(200);

    // Another contractor, an unknown id.
    expect((await get(theirs.token)).body).toEqual({ items: [] });
    for (const path of files) {
      expect((await get(theirs.token, `/${cert.id}${path}`)).status).toBe(404);
      expect((await get(mine.token, `/${randomUUID()}${path}`)).status).toBe(404);
      // Nobody else has this door, not even the admin; no token is 401.
      expect((await get(tokens.admin, `/${cert.id}${path}`)).status).toBe(403);
      expect((await get(tokens.pm, `/${cert.id}${path}`)).status).toBe(403);
      expect((await http().get(`${url}/${cert.id}${path}`)).status).toBe(401);
    }
    // A stopped account is refused at once, with its old token.
    await ctx.pool.query('UPDATE users SET is_active = false WHERE id = $1', [mine.userId]);
    for (const path of ['', ...files.map((f) => `/${cert.id}${f}`)]) {
      expect([401, 403]).toContain((await get(mine.token, path)).status);
    }
  });
});

describe('files', () => {
  const marks = /[‎‏]/g;

  it('the workbook holds the frozen figures, the detail and the texts as strings', async () => {
    // A name that would be a formula stays a text.
    await ctx.pool.query('UPDATE users SET display_name = $2 WHERE id = $1', [
      userIds.sup2,
      '=1+1',
    ]);
    await accepted({
      ...box14(),
      lines: [
        ['C-01', '2'],
        ['C-02', '1.2345'],
      ],
    });
    await accepted({
      ...route(),
      workType: 'installation',
      lines: [['I-01', '1']],
      supervisor: userIds.sup2,
    });
    await accepted({ drawing: w.secondaryA, target: 'planning', lines: [['P-01', '1']] });
    const cert = await issued(
      await draft(scope({ ...cabinets('1-4'), mainElementFeatureIds: [w.generalA.route] })),
    );
    const res = await download(as(tokens.pm)(http().get(`${base()}/${cert.id}/certificate.xlsx`)));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(res.body as ArrayBuffer);
    const column = (sheet: number, col: string) => {
      const ws = book.worksheets[sheet];
      const values: string[] = [];
      ws?.eachRow((_, n) => {
        const cell = ws.getCell(`${col}${n}`);
        values.push(String(cell.formula ? cell.result : (cell.value ?? '')).replace(marks, ''));
      });
      return values;
    };
    const first = column(0, 'A');
    expect(first[0]).toBe('مستخلص مقاول');
    expect(first[1]).toBe(`العقد : عقد رقم (${w.contract.number}) – (Test contract)`);
    expect(first).toContain(`المقاول : ${w.alpha.name}`);
    expect(first).toContain('المشرفين : =1+1 ، المشرف الأول');
    expect(first).toEqual(
      expect.arrayContaining([
        'أولاً : الأعمال المدنية',
        'ثانياً : التركيبات',
        'ثالثاً : أعمال التخطيط',
      ]),
    );
    expect(column(1, 'D')).toContain('=1+1');
    const total = String(Number(cert.total));
    expect(column(0, 'G')).toContain(total);
    expect(column(1, 'H').at(-1)).toBe(total);
    expect(column(1, 'A')).toEqual(
      expect.arrayContaining(['كابينة 1-4', 'رئيسي', 'التخطيط', 'الإجمالي (نفس إجمالي المستخلص)']),
    );
    expect(column(1, 'D')).toContain('المشرف الأول');
    const draftFile = await as(tokens.pm)(
      http().get(`${base()}/${(await reopened()).id}/certificate.xlsx`),
    );
    expect(reasonOf(draftFile)).toBe('NOT_ISSUED');
  });

  async function reopened(): Promise<ContractorCertificate> {
    await accepted({ ...box14(), lines: [['C-01', '1']] });
    return draft();
  }

  it('the PDF is made once per version from the workbook, stored with its sha256', async () => {
    await accepted({ ...box14(), lines: [['C-01', '2']] });
    const cert = await issued(await draft());
    const before = converter.calls;
    const pdf = () => download(as(tokens.pm)(http().get(`${base()}/${cert.id}/certificate.pdf`)));
    const together = await Promise.all([pdf(), pdf(), pdf()]);
    const later = await pdf();
    const bodies = [...together, later].map((r) => (r.body as Buffer).toString());
    expect(new Set(bodies).size).toBe(1);
    expect(bodies[0]).toMatch(/^%PDF xlsx /);
    expect(converter.calls).toBe(before + 1);
    expect(later.headers['content-type']).toContain('application/pdf');
    expect(later.headers['content-disposition']).toContain('contractor-certificate-1-v1.pdf');
    const { rows } = await ctx.pool.query<{ sha256: string; storage_key: string }>(
      'SELECT sha256, storage_key FROM contractor_certificate_pdfs WHERE certificate_id = $1',
      [cert.id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.sha256).toBe(
      createHash('sha256')
        .update(later.body as Buffer)
        .digest('hex'),
    );
    // A revision has its own PDF; version 1 still serves the stored one.
    expect((await revise(cert, scope())).status).toBe(200);
    const second = await pdf();
    expect(second.headers['content-disposition']).toContain('-1-v2.pdf');
    const old = await download(
      as(tokens.pm)(http().get(`${base()}/${cert.id}/certificate.pdf?version=1`)),
    );
    expect((old.body as Buffer).toString()).toBe(bodies[0]);
    expect(converter.calls).toBe(before + 2);
  });

  const sofficePath = process.env['SOFFICE_PATH'] || 'soffice';
  const hasSoffice = spawnSync(sofficePath, ['--version']).status === 0;

  it.skipIf(!hasSoffice)(
    'real LibreOffice turns the workbook into a PDF',
    async () => {
      await accepted({ ...box14(), lines: [['C-01', '2']] });
      const cert = await issued(await draft());
      const xlsx = await download(
        as(tokens.pm)(http().get(`${base()}/${cert.id}/certificate.xlsx`)),
      );
      const pdf = await new SofficePdfConverter(sofficePath).toPdf(xlsx.body as Buffer, 'xlsx');
      expect(pdf.subarray(0, 4).toString('latin1')).toBe('%PDF');
      expect(pdf.length).toBeGreaterThan(1000);
    },
    180_000,
  );
});
