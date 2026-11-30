import { randomUUID } from 'node:crypto';
import {
  BOX_MAIN_GROUP,
  CertificateMaterialsResponseSchema,
  CertificateSchema,
  UpdateMaterialsResponseSchema,
  XLSX_CONTENT_TYPE,
  type Certificate,
  type CertificatePart,
  type CertificateScope,
} from '@ftth/shared';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { xlsxPackageProblems } from '../src/modules/finance/testing/xlsx-package-checks.js';
import {
  createApprovedContract,
  createProjectIn,
  createWorkOrderFrom,
} from './support/contract-fixtures.js';
import { E0, N0, publishRevision } from './support/execution-fixtures.js';
import { ensureMember, loginAs, SEED_LOGINS } from './support/helpers.js';
import { createTestContext, type TestContext } from './support/test-app.js';

/**
 * ADR-065 part 7-C: the materials of a client certificate. Real PostGIS. Drawings and updates are
 * written with SQL (as in client-certificate.int-spec.ts); materials, decisions and certificates
 * go through the API. Every test has its own work order; every name is a placeholder.
 */
let ctx: TestContext;
const tag = randomUUID().slice(0, 8);
const http = () => request(ctx.app.getHttpServer());
const as = (token: string) => (req: request.Test) => req.set('Authorization', `Bearer ${token}`);

const BUNDLE = 'HDPE Microduct Bundles (1x4Microduct 7\\3.5 mm)';
const BOX24 = 'بوكس فيبر 24 فرعه بسبلتير 1:4';
/** Contract item → its work type and works main group (ADR-048). */
const ITEMS = {
  CIV: ['civil', 'بنادل'],
  INST: ['installation', 'بنادل'],
  BOX: ['installation', BOX_MAIN_GROUP],
} as const;
type Code = keyof typeof ITEMS;

const ROLES = ['pm', 'qc', 'supervisor', 'contractor'] as const;
type Role = (typeof ROLES)[number];
const login = (role: Role) => ({
  email: `cm-${role}-${tag}@ftth.local`,
  password: `CertMat#${role}1`,
});
const tokens = { admin: '', pm: '', qc: '', supervisor: '', contractor: '' };
let supervisorId = '';

type Element = 'route' | 'cab14' | 'box14' | 'box15' | 'box21';
interface World {
  projectId: string;
  contractNumber: string;
  siteA: string;
  siteB: string;
  items: Record<string, string>;
  elements: Record<Element, { featureId: string; type: string; revisionId: string }>;
}
let w: World;

/** Site A: a General route and a Secondary (cabinets 1-4, 1-5); site B: its own cabinet 1-4. */
async function newWorld(): Promise<World> {
  const { pool } = ctx;
  const name = randomUUID().slice(0, 8);
  const codes = Object.keys(ITEMS) as Code[];
  const contract = await createApprovedContract(
    pool,
    codes.map((code) => ({
      code,
      quantity: '100000',
      unitPrice: '10',
      workType: ITEMS[code][0],
    })),
  );
  await pool.query('UPDATE contracts SET vat_percent = 14 WHERE id = $1', [contract.contractId]);
  for (const code of codes) {
    await pool.query(
      `INSERT INTO contract_item_group_choices
         (id, contract_id, contract_item_id, main_group, sub_group) VALUES ($1, $2, $3, $4, NULL)`,
      [randomUUID(), contract.contractId, contract.itemIds[code], ITEMS[code][1]],
    );
  }
  const projectId = await createProjectIn(pool, contract.contractId, `Cert materials ${name}`);
  const order = await createWorkOrderFrom(
    pool,
    projectId,
    contract,
    Object.fromEntries(codes.map((code) => [code, '10000'])),
  );
  const site = async (position: number) => {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO work_order_sites (id, project_id, work_order_id, name, name_key, position)
       VALUES ($1, $2, $3, $4, $4, $5)`,
      [id, projectId, order.workOrderId, `Site ${position} ${name}`, position],
    );
    return id;
  };
  const siteA = await site(1);
  const siteB = await site(2);
  const id = {
    route: randomUUID(),
    cab14: randomUUID(),
    cab15: randomUUID(),
    box14: randomUUID(),
    box15: randomUUID(),
    cab21: randomUUID(),
    box21: randomUUID(),
  };
  const point = (dx: number) => `POINT(${E0 + dx} ${N0 + 50})`;
  const general = await publishRevision(
    pool,
    projectId,
    [
      {
        id: id.route,
        type: 'route',
        wkt: `LINESTRING(${E0} ${N0}, ${E0 + 500} ${N0})`,
        isNew: true,
      },
    ],
    1,
    'general',
    { siteId: siteA },
  );
  const secondary = await publishRevision(
    pool,
    projectId,
    [
      { id: id.cab14, type: 'cabinet', wkt: point(1), code: '1-4', isNew: true },
      { id: id.cab15, type: 'cabinet', wkt: point(2), code: '1-5', isNew: true },
      { id: id.box14, type: 'box', wkt: point(3), code: '1-4/1', isNew: true },
      { id: id.box15, type: 'box', wkt: point(4), code: '1-5/1', isNew: true },
    ],
    1,
    'secondary',
    { siteId: siteA },
  );
  const secondaryB = await publishRevision(
    pool,
    projectId,
    [
      { id: id.cab21, type: 'cabinet', wkt: point(2000), code: '1-4', isNew: true },
      { id: id.box21, type: 'box', wkt: point(2001), code: '1-4/1', isNew: true },
    ],
    1,
    'secondary',
    { siteId: siteB },
  );
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    for (const [revisionId, featureId, cabinetName] of [
      [secondary, id.box14, ' 1 - 4'],
      [secondary, id.box15, '1-5'],
      [secondaryB, id.box21, '1-4'],
    ]) {
      await client.query(
        'UPDATE design_features SET attrs = $3::jsonb WHERE revision_id = $1 AND feature_id = $2',
        [
          revisionId,
          featureId,
          JSON.stringify({ reading: { of: 'box', cabinet: cabinetName, number: '1' } }),
        ],
      );
    }
    await client.query('COMMIT');
  } finally {
    client.release();
  }
  for (const role of ROLES) {
    await ensureMember(pool, {
      ...login(role),
      role,
      projectId,
      siteIds: role === 'supervisor' ? [siteA, siteB] : [],
    });
  }
  return {
    projectId,
    contractNumber: contract.number,
    siteA,
    siteB,
    items: order.itemIdsByCode,
    elements: {
      route: { featureId: id.route, type: 'route', revisionId: general },
      cab14: { featureId: id.cab14, type: 'cabinet', revisionId: secondary },
      box14: { featureId: id.box14, type: 'box', revisionId: secondary },
      box15: { featureId: id.box15, type: 'box', revisionId: secondary },
      box21: { featureId: id.box21, type: 'box', revisionId: secondaryB },
    },
  };
}

/** An update with one work line of quantity 1, approved. */
async function work(element: Element, code: Code, workDate = '2026-11-20'): Promise<string> {
  const op = randomUUID();
  const target = w.elements[element];
  await ctx.pool.query(
    `INSERT INTO sync_operations (client_op_id, project_id, user_id, device_id, kind, payload_sha256, result)
     VALUES ($1, $2, $3, $4, 'execution_update.record', repeat('a', 64), '{}')`,
    [op, w.projectId, supervisorId, randomUUID()],
  );
  const { rows } = await ctx.pool.query<{ id: string }>(
    `INSERT INTO execution_updates (project_id, client_op_id, feature_id, feature_type,
                                    design_revision_id, work_type, user_id, device_id, captured_at,
                                    work_date)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), $9) RETURNING id`,
    [
      w.projectId,
      op,
      target.featureId,
      target.type,
      target.revisionId,
      ITEMS[code][0],
      supervisorId,
      randomUUID(),
      workDate,
    ],
  );
  const updateId = rows[0]?.id ?? '';
  await ctx.pool.query(
    `INSERT INTO execution_update_lines
       (update_id, project_id, line_no, role, work_order_item_id, quantity, performer)
     VALUES ($1, $2, 1, 'work', $3, 1, 'self')`,
    [updateId, w.projectId, w.items[code]],
  );
  await decideWork(updateId, 'approve', 0);
  return updateId;
}

async function decideWork(
  updateId: string,
  decision: 'approve' | 'return',
  expectedDecisionCount: number,
): Promise<void> {
  const res = await as(tokens.pm)(
    http().post(`/projects/${w.projectId}/execution-review/decisions`),
  ).send({
    decisions: [
      {
        updateId,
        lineNo: 1,
        decision,
        reason: decision === 'approve' ? null : 'r',
        expectedDecisionCount,
        expectedCorrectionCount: 0,
      },
    ],
    confirmAboveWorkOrder: true,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

const materialsPath = (updateId: string) =>
  `/projects/${w.projectId}/execution-updates/${updateId}/materials`;
const materialsOf = async (updateId: string) => {
  const res = await as(tokens.supervisor)(http().get(materialsPath(updateId)));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return UpdateMaterialsResponseSchema.parse(res.body);
};
/** Records material lines on an update (its editable lines out); returns every line's id. */
async function record(
  updateId: string,
  lines: { name: string; quantity: string }[],
): Promise<string[]> {
  const { version, hasCabinet } = await materialsOf(updateId);
  const res = await as(tokens.supervisor)(http().put(materialsPath(updateId))).send({
    expectedVersion: version,
    lines: lines.map((line) => ({
      id: null,
      ...line,
      details: {
        bundleNo: hasCabinet || line.name === BOX24 ? 1 : null,
        tubeColour: line.name === BOX24 ? 'blue' : null,
      },
    })),
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return UpdateMaterialsResponseSchema.parse(res.body).lines.map((line) => line.id);
}
const review = async (
  updateId: string,
  materialId: string,
  decision: 'approve' | 'reject' | 'return',
  reason: string | null = decision === 'approve' ? null : 'r',
) => {
  const { version } = await materialsOf(updateId);
  return as(tokens.qc)(
    http().post(`/projects/${w.projectId}/execution-review/updates/${updateId}/materials`),
  ).send({ expectedVersion: version, decisions: [{ id: materialId, decision, reason }] });
};
const ok = (res: request.Response) => expect(res.status, JSON.stringify(res.body)).toBe(200);

interface Installed {
  updateId: string;
  materialId: string;
}
/** An approved work update with one approved material line. */
async function installed(
  element: Element,
  code: Code,
  quantity: string,
  workDate?: string,
): Promise<Installed> {
  const updateId = await work(element, code, workDate);
  const [materialId = ''] = await record(updateId, [
    { name: code === 'BOX' ? BOX24 : BUNDLE, quantity },
  ]);
  ok(await review(updateId, materialId, 'approve'));
  return { updateId, materialId };
}

const base = () => `/projects/${w.projectId}/certificates`;
const cabinet = (cabinetName: string, part: CertificatePart = 'both') => ({
  siteId: w.siteA,
  cabinetName,
  part,
});
const scope = (over: Partial<CertificateScope>): CertificateScope => ({
  siteIds: [w.siteA],
  cabinets: [],
  mainElements: [],
  addClientCuts: [],
  ...over,
});
const cabinets = (...picked: ReturnType<typeof cabinet>[]) => scope({ cabinets: picked });

async function draft(s: CertificateScope): Promise<Certificate> {
  const res = await as(tokens.pm)(http().post(base())).send({ scope: s });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return CertificateSchema.parse(res.body);
}
const issue = async (certificate: Pick<Certificate, 'id' | 'version'>) =>
  as(tokens.pm)(http().post(`${base()}/${certificate.id}/issue`)).send({
    issueDate: '2026-11-29',
    confirmNoPlanning: true,
    expectedVersion: certificate.version,
  });
async function issued(s: CertificateScope): Promise<Certificate> {
  const res = await issue(await draft(s));
  ok(res);
  return CertificateSchema.parse(res.body);
}
async function revised(certificate: Certificate, s: CertificateScope): Promise<Certificate> {
  const res = await as(tokens.pm)(http().post(`${base()}/${certificate.id}/revisions`)).send({
    scope: s,
    reason: 'fix',
    confirmNoPlanning: true,
    expectedVersion: certificate.version,
  });
  ok(res);
  return CertificateSchema.parse(res.body);
}
const getRaw = async (id: string, query = '', token = tokens.pm) =>
  as(token)(http().get(`${base()}/${id}/materials${query}`));
async function sheet(id: string, query = '') {
  const res = await getRaw(id, query);
  ok(res);
  return CertificateMaterialsResponseSchema.parse(res.body);
}
const download = async (id: string, query = '', token = tokens.pm) =>
  as(token)(http().get(`${base()}/${id}/materials.xlsx${query}`))
    .buffer(true)
    .parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    });
const read = async (res: request.Response): Promise<ExcelJS.Worksheet> => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(res.body as ArrayBuffer);
  const [first] = book.worksheets;
  if (!first) throw new Error('no sheet');
  return first;
};
const refused = (res: request.Response, reason: string) => {
  const body: unknown = res.body instanceof Buffer ? JSON.parse(res.body.toString()) : res.body;
  expect(res.status, JSON.stringify(body)).toBe(409);
  expect(body).toMatchObject({ details: { reason } });
};
const taken = async (certificateId: string, version: number) =>
  (
    await ctx.pool.query<{ material_id: string }>(
      `SELECT material_id FROM client_certificate_materials
       WHERE certificate_id = $1 AND version = $2 ORDER BY position`,
      [certificateId, version],
    )
  ).rows.map((r) => r.material_id);
const eventsOf = async (certificateId: string, type: string) =>
  (
    await ctx.pool.query<{ payload: unknown }>(
      'SELECT payload FROM events WHERE entity_id = $1 AND type = $2 ORDER BY id',
      [certificateId, type],
    )
  ).rows.map((r) => r.payload);
const lockedOf = async ({ updateId, materialId }: Installed) =>
  (await materialsOf(updateId)).lines.find((line) => line.id === materialId)?.inCertificate;
const row = (quantity: string, name = BUNDLE): unknown =>
  expect.objectContaining({ name, quantity });

beforeAll(async () => {
  ctx = await createTestContext(inject('databaseUrl'));
  const seedProject = await createProjectIn(ctx.pool, null, `Cert material logins ${tag}`);
  for (const role of ROLES) {
    await ensureMember(ctx.pool, { ...login(role), role, projectId: seedProject });
    tokens[role] = await loginAs(ctx, login(role).email, login(role).password);
  }
  tokens.admin = await loginAs(ctx, ...SEED_LOGINS.admin);
  const { rows } = await ctx.pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [
    login('supervisor').email,
  ]);
  supervisorId = rows[0]?.id ?? '';
}, 180_000);

beforeEach(async () => {
  w = await newWorld();
});

afterAll(async () => {
  await ctx?.close();
});

describe('what a certificate takes', () => {
  it('shows a draft live and freezes the lines at issue, with their event', async () => {
    const b = await installed('box14', 'INST', '10.5', '2026-11-21');
    const a = await installed('box14', 'CIV', '2.25', '2026-11-20');
    const box = await installed('box14', 'BOX', '1', '2026-11-19');
    const d = await draft(cabinets(cabinet('1-4')));
    const live = await sheet(d.id);
    expect(live).toMatchObject({ version: null, notAccepted: 0 });
    // Kinds in order, one row per name and unit, summed exactly.
    expect(live.rows).toEqual([row('12.75'), row('1', BOX24)]);
    refused(await getRaw(d.id, '?version=1'), 'VERSION_NOT_FOUND');
    refused(await download(d.id), 'NOT_ISSUED');
    expect(await taken(d.id, 1)).toEqual([]);

    ok(await issue(d));
    // In the order of the work dates.
    expect(await taken(d.id, 1)).toEqual([box.materialId, a.materialId, b.materialId]);
    const units = new Map(live.rows.map((r) => [r.name, r.unit]));
    const fact = (materialId: string, name: string, quantity: string) => ({
      materialId,
      versionNo: 1,
      name,
      unit: units.get(name),
      quantity,
    });
    expect(await eventsOf(d.id, 'certificate.issued')).toEqual([
      expect.objectContaining({
        materials: [
          fact(box.materialId, BOX24, '1'),
          fact(a.materialId, BUNDLE, '2.25'),
          fact(b.materialId, BUNDLE, '10.5'),
        ],
      }),
    ]);
    // Materials accepted later do not enter the frozen version.
    await installed('box14', 'INST', '99');
    expect(await sheet(d.id)).toEqual({ ...live, version: 1 });
    expect(await sheet(d.id, '?version=1')).toEqual({ ...live, version: 1 });
    refused(await getRaw(d.id, '?version=2'), 'VERSION_NOT_FOUND');
  });

  it('never gives the same line to two certificates', async () => {
    const first = await installed('box14', 'INST', '5');
    const c1 = await issued(cabinets(cabinet('1-4')));
    const second = await installed('box14', 'INST', '7');
    const d2 = await draft(cabinets(cabinet('1-4')));
    expect((await sheet(d2.id)).rows).toEqual([row('7')]);
    ok(await issue(d2));
    expect(await taken(c1.id, 1)).toEqual([first.materialId]);
    expect(await taken(d2.id, 1)).toEqual([second.materialId]);
    // Revising the first one takes back its own line only.
    await revised(c1, cabinets(cabinet('1-4')));
    expect(await taken(c1.id, 2)).toEqual([first.materialId]);
  });

  it('follows the civil / installation part by the update’s work type', async () => {
    const civil = await installed('box14', 'CIV', '2');
    const inst = await installed('box14', 'INST', '3');
    const c1 = await issued(cabinets(cabinet('1-4', 'civil')));
    expect(await taken(c1.id, 1)).toEqual([civil.materialId]);
    expect(await lockedOf(inst)).toBe(false);
    const c2 = await issued(cabinets(cabinet('1-4', 'installation')));
    expect(await taken(c2.id, 1)).toEqual([inst.materialId]);
  });

  it('takes the materials of a picked Main element', async () => {
    const main = await installed('route', 'CIV', '40');
    await installed('box14', 'CIV', '2');
    const { featureId } = w.elements.route;
    const c = await issued(scope({ mainElements: [{ featureId, part: 'both' }] }));
    expect(await taken(c.id, 1)).toEqual([main.materialId]);
  });

  it('leaves out other cabinets and other sites', async () => {
    const mine = await installed('cab14', 'INST', '1');
    const others = [
      await installed('box15', 'INST', '2'),
      await installed('box21', 'INST', '4'),
      await installed('route', 'INST', '8'),
    ];
    const c = await issued(cabinets(cabinet('1-4')));
    expect(await taken(c.id, 1)).toEqual([mine.materialId]);
    for (const other of others) expect(await lockedOf(other)).toBe(false);
  });

  it('counts pending and returned lines without taking them; rejected and removed are out', async () => {
    const updateId = await work('box14', 'INST');
    const [approved = '', , returned = '', rejected = ''] = await record(
      updateId,
      ['1', '2', '4', '8'].map((quantity) => ({ name: BUNDLE, quantity })),
    );
    ok(await review(updateId, approved, 'approve'));
    ok(await review(updateId, returned, 'return'));
    ok(await review(updateId, rejected, 'reject'));
    // Not accepted, but not of the scope.
    await record(await work('box15', 'INST'), [{ name: BUNDLE, quantity: '3' }]);
    const gone = await work('box14', 'INST');
    await record(gone, [{ name: BUNDLE, quantity: '5' }]);
    expect(await record(gone, [])).toEqual([]);

    const c = await issued(cabinets(cabinet('1-4')));
    expect(await taken(c.id, 1)).toEqual([approved]);
    expect(await sheet(c.id)).toMatchObject({ version: 1, rows: [row('1')], notAccepted: 2 });
    // The count is live: the frozen rows stay.
    ok(await review(updateId, returned, 'reject'));
    expect(await sheet(c.id)).toMatchObject({ rows: [row('1')], notAccepted: 1 });
  });

  it('issues without any material', async () => {
    await work('box14', 'INST');
    const c = await issued(cabinets(cabinet('1-4')));
    expect(await sheet(c.id)).toEqual({ version: 1, rows: [], notAccepted: 0 });
    refused(await download(c.id), 'NOTHING_OF_KIND');
    expect(await eventsOf(c.id, 'certificate.issued')).toEqual([
      expect.objectContaining({ materials: [] }),
    ]);
  });

  it('materials alone are nothing to invoice', async () => {
    const { updateId } = await installed('box15', 'INST', '2');
    await decideWork(updateId, 'return', 1);
    const res = await as(tokens.pm)(http().post(base())).send({ scope: cabinets(cabinet('1-5')) });
    refused(res, 'NOTHING_TO_INVOICE');
  });
});

describe('revision', () => {
  it('recomputes the materials and keeps the old version; a line dropped is free again', async () => {
    const a = await installed('box14', 'INST', '1');
    const b = await installed('box15', 'INST', '2');
    const c = await issued(cabinets(cabinet('1-4'), cabinet('1-5')));
    expect(await taken(c.id, 1)).toEqual([a.materialId, b.materialId]);
    const late = await installed('box14', 'INST', '4');
    const v2 = await revised(c, cabinets(cabinet('1-4')));
    expect(await taken(c.id, 1)).toEqual([a.materialId, b.materialId]);
    expect(await taken(c.id, 2)).toEqual([a.materialId, late.materialId]);
    expect(await sheet(c.id)).toMatchObject({ version: 2, rows: [row('5')] });
    expect(await sheet(c.id, '?version=1')).toMatchObject({ version: 1, rows: [row('3')] });
    expect(await eventsOf(c.id, 'certificate.revised')).toEqual([
      expect.objectContaining({
        version: 2,
        materials: [a, late].map(({ materialId }): unknown =>
          expect.objectContaining({ materialId, versionNo: 1 }),
        ),
      }),
    ]);
    // Freed and unlocked: QC may decide again, another certificate may take it.
    expect(await lockedOf(b)).toBe(false);
    ok(await review(b.updateId, b.materialId, 'return'));
    ok(await review(b.updateId, b.materialId, 'approve', 'r'));
    const c2 = await issued(cabinets(cabinet('1-5')));
    expect(await taken(c2.id, 1)).toEqual([b.materialId]);
    // The first certificate cannot take it back.
    const last = await installed('box15', 'INST', '8');
    await revised(v2, cabinets(cabinet('1-4'), cabinet('1-5')));
    expect(await taken(c.id, 3)).toEqual([a.materialId, late.materialId, last.materialId]);
  });

  it('keeps the materials at the client’s approval', async () => {
    const a = await installed('box14', 'INST', '1');
    const c = await issued(cabinets(cabinet('1-4')));
    ok(
      await as(tokens.pm)(http().post(`${base()}/${c.id}/client-approval`)).send({
        approvedOn: '2026-11-30',
        lines: [{ workOrderItemId: w.items.INST, clientQuantity: '0' }],
        note: null,
        expectedVersion: 1,
      }),
    );
    expect(await sheet(c.id)).toMatchObject({ version: 1, rows: [row('1')] });
    expect(await lockedOf(a)).toBe(true);
  });
});

describe('lock', () => {
  it('refuses any decision on a line in a certificate in force', async () => {
    const a = await installed('box14', 'INST', '1');
    const d = await draft(cabinets(cabinet('1-4')));
    // A draft locks nothing.
    expect(await lockedOf(a)).toBe(false);
    ok(await issue(d));
    expect(await lockedOf(a)).toBe(true);
    for (const decision of ['approve', 'return', 'reject'] as const) {
      refused(await review(a.updateId, a.materialId, decision), 'LINE_IN_CERTIFICATE');
    }
    // Its neighbours of the same update are not locked.
    const lines = await record(a.updateId, [{ name: BUNDLE, quantity: '3' }]);
    expect(lines).toHaveLength(2);
    ok(await review(a.updateId, lines[1] ?? '', 'approve'));
  });

  it('a decision and an issue at the same moment never both win', async () => {
    const a = await installed('box14', 'INST', '1');
    const d = await draft(cabinets(cabinet('1-4')));
    const [issuing, decision] = await Promise.all([
      issue(d),
      review(a.updateId, a.materialId, 'reject'),
    ]);
    ok(issuing);
    if (decision.status === 200) {
      expect(await taken(d.id, 1)).toEqual([]);
    } else {
      refused(decision, 'LINE_IN_CERTIFICATE');
      expect(await taken(d.id, 1)).toEqual([a.materialId]);
    }
  });

  it('is append-only', async () => {
    await installed('box14', 'INST', '1');
    const c = await issued(cabinets(cabinet('1-4')));
    for (const statement of [
      `UPDATE client_certificate_materials SET quantity = 9 WHERE certificate_id = '${c.id}'`,
      `DELETE FROM client_certificate_materials WHERE certificate_id = '${c.id}'`,
      'TRUNCATE client_certificate_materials',
    ]) {
      await expect(ctx.pool.query(statement)).rejects.toThrow(/append-only/);
    }
  });

  it('a failed issue leaves nothing', async () => {
    const a = await installed('box14', 'INST', '1');
    const d = await draft(cabinets(cabinet('1-4')));
    const name = `fail_${randomUUID().replaceAll('-', '')}`;
    await ctx.pool.query(
      `CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS
         $$ BEGIN RAISE EXCEPTION 'test failure'; END $$;
       CREATE TRIGGER ${name} AFTER INSERT ON client_certificate_materials
         FOR EACH ROW WHEN (NEW.certificate_id = '${d.id}') EXECUTE FUNCTION ${name}();`,
    );
    try {
      expect((await issue(d)).status).toBe(500);
    } finally {
      await ctx.pool.query(
        `DROP TRIGGER ${name} ON client_certificate_materials; DROP FUNCTION ${name}();`,
      );
    }
    expect(await taken(d.id, 1)).toEqual([]);
    const { rows } = await ctx.pool.query(
      'SELECT 1 FROM client_certificate_versions WHERE certificate_id = $1',
      [d.id],
    );
    expect(rows).toEqual([]);
    expect(await eventsOf(d.id, 'certificate.issued')).toEqual([]);
    expect(await lockedOf(a)).toBe(false);
    expect(await sheet(d.id)).toMatchObject({ version: null, rows: [row('1')] });
    // The number was not used up.
    const again = await issue(d);
    ok(again);
    expect(CertificateSchema.parse(again.body).number).toBe(1);
    expect(await taken(d.id, 1)).toEqual([a.materialId]);
  });
});

describe('sheet file and access', () => {
  it('downloads the frozen sheet of any version', async () => {
    await installed('box14', 'INST', '1.25');
    await installed('route', 'CIV', '3');
    const { featureId } = w.elements.route;
    const c = await issued(
      scope({ cabinets: [cabinet('1-4')], mainElements: [{ featureId, part: 'both' }] }),
    );
    await revised(c, cabinets(cabinet('1-4')));
    const first = await download(c.id, '?version=1');
    expect(first.status).toBe(200);
    expect(first.headers['content-type']).toContain(XLSX_CONTENT_TYPE);
    expect(first.headers['content-disposition']).toContain('certificate-1-v1-materials.xlsx');
    expect(xlsxPackageProblems(first.body as Buffer)).toEqual([]);
    const v1 = await read(first);
    expect(v1.getCell('B3').value).toBe(w.contractNumber);
    expect(v1.getCell('B7').value).toBe('أعمال ثانوي ورئيسي : 1-4');
    expect([v1.getCell('B11').value, v1.getCell('D11').value]).toEqual([BUNDLE, 4.25]);
    const latest = await download(c.id);
    expect(latest.headers['content-disposition']).toContain('certificate-1-v2-materials.xlsx');
    const v2 = await read(latest);
    expect(v2.getCell('B7').value).toBe('أعمال ثانوي : 1-4');
    expect(v2.getCell('D11').value).toBe(1.25);
    refused(await download(c.id, '?version=3'), 'VERSION_NOT_FOUND');
    expect((await download(c.id, '?version=0')).status).toBe(400);
  });

  it('is read by PM and admin only, inside the project', async () => {
    await installed('box14', 'INST', '1');
    const c = await issued(cabinets(cabinet('1-4')));
    for (const token of [tokens.pm, tokens.admin]) {
      expect((await getRaw(c.id, '', token)).status).toBe(200);
      expect((await download(c.id, '', token)).status).toBe(200);
    }
    for (const token of [tokens.qc, tokens.supervisor, tokens.contractor]) {
      expect((await getRaw(c.id, '', token)).status).toBe(403);
      expect((await download(c.id, '', token)).status).toBe(403);
    }
    for (const path of ['materials', 'materials.xlsx']) {
      expect((await http().get(`${base()}/${c.id}/${path}`)).status).toBe(401);
    }
    // A certificate of another project does not exist there, like an unknown id.
    w = await newWorld();
    for (const id of [c.id, randomUUID()]) {
      expect((await getRaw(id)).status).toBe(404);
      expect((await download(id)).status).toBe(404);
    }
  });
});
