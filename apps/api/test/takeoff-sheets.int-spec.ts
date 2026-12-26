import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { CertificateSchema, type Certificate } from '@ftth/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { xlsxPackageProblems } from '../src/modules/finance/testing/xlsx-package-checks.js';
import {
  createApprovedContract,
  createProjectIn,
  createWorkOrderFrom,
} from './support/contract-fixtures.js';
import { E0, N0, publishRevision } from './support/execution-fixtures.js';
import { ensureMember, loginAs } from './support/helpers.js';
import { createTestContext, type TestContext } from './support/test-app.js';

function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error('missing value');
  return value;
}

/**
 * ADR-063 part 5-B: the civil / installations takeoff sheets of an issued certificate version.
 * Real PostGIS: route ends are matched to the elements within 1 m in SQL. Drawings and updates are
 * SQL as in invoice-excel.int-spec.ts; decisions, certificates and files go through the API.
 *
 *   Cab K-1 ─r1─ CN-1 ─r2─ Box 1
 *                CN-1 ─r3─ Box 2      (ends drawn 0.4 m off the symbols)
 */

let ctx: TestContext;
const tag = randomUUID().slice(0, 8);
const http = () => request(ctx.app.getHttpServer());
const as = (token: string) => (req: request.Test) => req.set('Authorization', `Bearer ${token}`);
const logins = {
  pm: { email: `sheet-pm-${tag}@ftth.local`, password: 'SheetPm#123', role: 'pm' as const },
  sup: {
    email: `sheet-sup-${tag}@ftth.local`,
    password: 'SheetSup#123',
    role: 'supervisor' as const,
  },
};
let pmToken = '';
let supervisorId = '';

const f = {
  cab: randomUUID(),
  cn: randomUUID(),
  b1: randomUUID(),
  b2: randomUUID(),
  r1: randomUUID(),
  r2: randomUUID(),
  r3: randomUUID(),
};
let projectId = '';
let siteId = '';
let revisionId = '';
let items: Record<string, string> = {};

async function world(): Promise<void> {
  const pool = ctx.pool;
  const contract = await createApprovedContract(pool, [
    { code: 'C-01', unit: 'م3', quantity: '100000', unitPrice: '10', workType: 'civil' },
    { code: 'C-02', unit: 'م.ط', quantity: '100000', unitPrice: '2', workType: 'civil' },
    { code: 'C-03', unit: 'عدد', quantity: '100000', unitPrice: '5', workType: 'civil' },
    { code: 'I-01', unit: 'م.ط', quantity: '100000', unitPrice: '1', workType: 'installation' },
    { code: 'I-02', unit: 'عدد', quantity: '100000', unitPrice: '9', workType: 'installation' },
    { code: 'I-03', unit: 'عدد', quantity: '100000', unitPrice: '50', workType: 'installation' },
  ]);
  await pool.query('UPDATE contracts SET vat_percent = 14 WHERE id = $1', [contract.contractId]);
  projectId = await createProjectIn(pool, contract.contractId, `Sheets ${randomUUID()}`);
  const order = await createWorkOrderFrom(pool, projectId, contract, {
    'C-01': '1000',
    'C-02': '1000',
    'C-03': '1000',
    'I-01': '1000',
    'I-02': '1000',
    'I-03': '1000',
  });
  items = order.itemIdsByCode;
  await pool.query(
    `UPDATE work_orders SET central = 'سنترال تجريبي', governorate = 'محافظة تجريبية' WHERE id = $1`,
    [order.workOrderId],
  );
  siteId = randomUUID();
  await pool.query(
    `INSERT INTO work_order_sites (id, project_id, work_order_id, name, name_key, position)
     VALUES ($1, $2, $3, $4, $4, 1)`,
    [siteId, projectId, order.workOrderId, `موقع تجريبي ${tag}`],
  );
  const at = (dx: number, dy = 0) => `${E0 + dx} ${N0 + dy}`;
  revisionId = await publishRevision(
    pool,
    projectId,
    [
      { id: f.cab, type: 'cabinet', wkt: `POINT(${at(0)})`, code: 'K-1', isNew: true },
      { id: f.cn, type: 'joint', wkt: `POINT(${at(50)})`, code: 'CN-1', isNew: true },
      { id: f.b1, type: 'box', wkt: `POINT(${at(80, 20)})`, code: 'K-1/1', isNew: true },
      { id: f.b2, type: 'box', wkt: `POINT(${at(80, -20)})`, code: 'K-1/2', isNew: true },
      // r1 drawn from CN-1 to the cabinet; ends 0.4 m off the symbols.
      { id: f.r1, type: 'route', wkt: `LINESTRING(${at(49.6)}, ${at(0.4)})`, isNew: true },
      { id: f.r2, type: 'route', wkt: `LINESTRING(${at(50.4)}, ${at(79.6, 20)})`, isNew: true },
      {
        id: f.r3,
        type: 'route',
        wkt: `LINESTRING(${at(80, -19.6)}, ${at(50.3, -0.2)})`,
        isNew: true,
      },
    ],
    1,
    'secondary',
    { siteId, existing: true },
  );
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    const setAttrs = (id: string, attrs: object) =>
      client.query(
        'UPDATE design_features SET attrs = attrs || $3::jsonb WHERE revision_id = $1 AND feature_id = $2',
        [revisionId, id, JSON.stringify(attrs)],
      );
    await setAttrs(f.b1, { reading: { of: 'box', cabinet: 'K-1', number: '1' } });
    await setAttrs(f.b2, { reading: { of: 'box', cabinet: 'K-1', number: '2' } });
    for (const id of [f.cn, f.r1, f.r2, f.r3]) await setAttrs(id, { zoneCabinet: 'K-1' });
    await client.query('COMMIT');
  } finally {
    client.release();
  }
  for (const login of Object.values(logins)) {
    await ensureMember(pool, {
      ...login,
      projectId,
      siteIds: login.role === 'supervisor' ? [siteId] : [],
    });
  }
}

async function accepted(
  featureId: string,
  featureType: string,
  workType: 'civil' | 'installation',
  lines: { code: string; quantity: string; dims?: [string, string, string] }[],
): Promise<void> {
  const op = randomUUID();
  await ctx.pool.query(
    `INSERT INTO sync_operations (client_op_id, project_id, user_id, device_id, kind, payload_sha256, result)
     VALUES ($1, $2, $3, $4, 'execution_update.record', repeat('a', 64), '{}')`,
    [op, projectId, supervisorId, randomUUID()],
  );
  const { rows } = await ctx.pool.query<{ id: string }>(
    `INSERT INTO execution_updates (project_id, client_op_id, feature_id, feature_type,
                                    design_revision_id, work_type, user_id, device_id, captured_at,
                                    work_date)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), '2026-11-20') RETURNING id`,
    [projectId, op, featureId, featureType, revisionId, workType, supervisorId, randomUUID()],
  );
  const updateId = rows[0]?.id ?? '';
  for (const [index, line] of lines.entries()) {
    await ctx.pool.query(
      `INSERT INTO execution_update_lines
         (update_id, project_id, line_no, role, work_order_item_id, quantity, performer,
          length_m, width_m, depth_m)
       VALUES ($1, $2, $3, 'work', $4, $5, 'self', $6, $7, $8)`,
      [
        updateId,
        projectId,
        index + 1,
        items[line.code],
        line.quantity,
        line.dims?.[0] ?? null,
        line.dims?.[1] ?? null,
        line.dims?.[2] ?? null,
      ],
    );
  }
  const res = await as(pmToken)(
    http().post(`/projects/${projectId}/execution-review/decisions`),
  ).send({
    decisions: lines.map((_, index) => ({
      updateId,
      lineNo: index + 1,
      decision: 'approve',
      reason: null,
      expectedDecisionCount: 0,
      expectedCorrectionCount: 0,
    })),
    confirmAboveWorkOrder: true,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

const certificates = () => `/projects/${projectId}/certificates`;

async function draft(): Promise<Certificate> {
  const res = await as(pmToken)(http().post(certificates())).send({
    scope: {
      siteIds: [siteId],
      cabinets: [{ siteId, cabinetName: 'K-1', part: 'both' }],
      mainElements: [],
      addClientCuts: [],
    },
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return CertificateSchema.parse(res.body);
}

async function issue(certificate: Certificate): Promise<Certificate> {
  const res = await as(pmToken)(http().post(`${certificates()}/${certificate.id}/issue`)).send({
    issueDate: '2026-11-29',
    confirmNoPlanning: true,
    expectedVersion: certificate.version,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return CertificateSchema.parse(res.body);
}

async function download(id: string, kind: string, query = ''): Promise<request.Response> {
  return as(pmToken)(http().get(`${certificates()}/${id}/sheets/${kind}.xlsx${query}`))
    .buffer(true)
    .parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    });
}

async function bookOf(res: request.Response): Promise<ExcelJS.Workbook> {
  expect(res.status, res.body instanceof Buffer ? res.body.toString() : '').toBe(200);
  expect(xlsxPackageProblems(res.body as Buffer)).toEqual([]);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(res.body as ArrayBuffer);
  return book;
}

/** Every row of a sheet as its non-empty cell texts. */
function rowsOf(sheet: ExcelJS.Worksheet): string[][] {
  const out: string[][] = [];
  sheet.eachRow((row) => {
    const values: string[] = [];
    row.eachCell((cell) => {
      if (cell.isMerged && cell.master.address !== cell.address) return;
      const v = cell.value;
      if (v !== null && v !== '') values.push(String(v));
    });
    out.push(values);
  });
  return out;
}

const reasonOf = (res: request.Response): unknown => {
  const body = res.body instanceof Buffer ? JSON.parse(res.body.toString()) : res.body;
  return (body as { details?: { reason?: string } }).details?.reason;
};

beforeAll(async () => {
  ctx = await createTestContext(inject('databaseUrl'));
  await world();
  pmToken = await loginAs(ctx, logins.pm.email, logins.pm.password);
  const { rows } = await ctx.pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [
    logins.sup.email,
  ]);
  supervisorId = rows[0]?.id ?? '';
}, 180_000);

afterAll(async () => {
  await ctx?.close();
});

describe('takeoff sheets of a certificate', () => {
  let issued: Certificate;

  it('refuses a draft', async () => {
    await accepted(f.r1, 'route', 'civil', [
      { code: 'C-01', quantity: '3.15', dims: ['10', '0.35', '0.9'] },
      { code: 'C-02', quantity: '50' },
    ]);
    await accepted(f.r2, 'route', 'civil', [{ code: 'C-02', quantity: '31' }]);
    await accepted(f.r3, 'route', 'civil', [{ code: 'C-02', quantity: '33' }]);
    await accepted(f.b2, 'box', 'civil', [{ code: 'C-03', quantity: '1' }]);
    await accepted(f.r2, 'route', 'installation', [{ code: 'I-01', quantity: '81' }]);
    await accepted(f.b1, 'box', 'installation', [{ code: 'I-02', quantity: '1' }]);
    await accepted(f.b2, 'box', 'installation', [{ code: 'I-02', quantity: '1' }]);
    await accepted(f.cab, 'cabinet', 'installation', [{ code: 'I-03', quantity: '1' }]);
    const d = await draft();
    const res = await download(d.id, 'civil');
    expect(res.status).toBe(409);
    expect(reasonOf(res)).toBe('NOT_ISSUED');
    issued = await issue(d);
  });

  it('civil: one route page from the cabinet, rows point to point, cabinet page and total', async () => {
    const res = await download(issued.id, 'civil');
    expect(res.headers['content-disposition']).toContain(
      `certificate-${issued.number}-v1-civil.xlsx`,
    );
    const book = await bookOf(res);
    expect(book.worksheets.map((s) => s.name)).toEqual(['الإجمالي', 'Cab K-1']);
    const cab = must(book.getWorksheet('Cab K-1'));
    expect(cab.views[0]).toMatchObject({ rightToLeft: true });
    expect(cab.pageSetup).toMatchObject({ paperSize: 9, fitToWidth: 1 });
    const rows = rowsOf(cab);
    const text = rows.map((r) => r.join(' | '));
    expect(text).toContain('مسار في الكابينة');
    expect(text).toContain('صفحة رقم 1 من 1');
    expect(text.some((t) => t.includes('المحافظة : محافظة تجريبية'))).toBe(true);
    // r1 (drawn from CN-1) is oriented from the cabinet; r3's box work sits on its row.
    expect(text).toContain('1 | Cab K-1 | CN-1 | 10 | 0.35 | 0.9 | 3.15 | 50');
    expect(text).toContain('2 | CN-1 | Box 1 | 31');
    expect(text).toContain('3 | CN-1 | Box 2 | 33 | 1');
    expect(text).toContain('الإجمالي | 3.15 | 114 | 1');
    expect(text).toContain('صفحة الكابينة');
    const total = rowsOf(must(book.getWorksheet('الإجمالي'))).map((r) => r.join(' | '));
    expect(total).toContain('1 | كابينة K-1 | 3.15 | 114 | 1');
    // Only the used item columns: no installation codes on the civil book.
    expect(text.some((t) => t.includes('I-01'))).toBe(false);
  });

  it('installations: the cabinet row, then Cab → Box with route and box work together', async () => {
    const book = await bookOf(await download(issued.id, 'installation'));
    const text = rowsOf(must(book.getWorksheet('Cab K-1'))).map((r) => r.join(' | '));
    expect(text).toContain('1 | الكابينة | 1');
    expect(text).toContain('2 | Cab K-1 | Box 1 | 81 | 1');
    expect(text).toContain('3 | Cab K-1 | Box 2 | 1');
    expect(text).toContain('الإجمالي | 81 | 2 | 1');
  });

  it('prints the header frozen with the version', async () => {
    await ctx.pool.query(`UPDATE work_orders SET governorate = 'x' WHERE project_id = $1`, [
      projectId,
    ]);
    const cab = must((await bookOf(await download(issued.id, 'civil'))).getWorksheet('Cab K-1'));
    const text = rowsOf(cab).map((r) => r.join(' | '));
    expect(text.some((t) => t.includes('المحافظة : محافظة تجريبية'))).toBe(true);
  });

  it('prints the dimensions of the latest correction, the quantities as taken', async () => {
    const op = randomUUID();
    await ctx.pool.query(
      `INSERT INTO sync_operations (client_op_id, project_id, user_id, device_id, kind, payload_sha256, result)
       VALUES ($1, $2, $3, $4, 'execution_update.record', repeat('a', 64), '{}')`,
      [op, projectId, supervisorId, randomUUID()],
    );
    const { rows } = await ctx.pool.query<{ id: string }>(
      `INSERT INTO execution_updates (project_id, client_op_id, feature_id, feature_type,
         design_revision_id, work_type, user_id, device_id, captured_at, work_date)
       VALUES ($1, $2, $3, 'route', $4, 'civil', $5, $6, now(), '2026-11-21') RETURNING id`,
      [projectId, op, f.r2, revisionId, supervisorId, randomUUID()],
    );
    const id = rows[0]?.id;
    await ctx.pool.query(
      `INSERT INTO execution_update_lines (update_id, project_id, line_no, role,
         work_order_item_id, quantity, performer, length_m, width_m, depth_m)
       VALUES ($1, $2, 1, 'work', $3, 8, 'self', 20, 0.5, 0.8)`,
      [id, projectId, items['C-01']],
    );
    await ctx.pool.query(
      `INSERT INTO execution_line_decisions VALUES ($1, $2, 1, 1, 'return', 'r', $3, now())`,
      [projectId, id, supervisorId],
    );
    const correct = (no: number, dims: string) =>
      ctx.pool.query(
        `INSERT INTO execution_line_corrections (project_id, update_id, line_no, correction_no,
           decision_no, quantity_before, quantity_after, length_m, width_m, depth_m, corrected_by, corrected_at)
         VALUES ($1, $2, 1, $3, 1, 8, 3, ${dims}, $4, '2026-11-22')`,
        [projectId, id, no, supervisorId],
      );
    await correct(1, '30, 0.5, 0.2');
    await correct(2, '12, 0.5, 0.5');
    await ctx.pool.query(
      `INSERT INTO execution_line_decisions VALUES ($1, $2, 1, 2, 'approve', NULL, $3, now())`,
      [projectId, id, supervisorId],
    );
    const next = await issue(await draft());
    const cab = must((await bookOf(await download(next.id, 'civil'))).getWorksheet('Cab K-1'));
    const text = rowsOf(cab).map((r) => r.join(' | '));
    expect(text.some((t) => t.endsWith('12 | 0.5 | 0.5 | 3'))).toBe(true);
  });

  it('answers 409 for a version above the latest and 400 for an unknown kind', async () => {
    const res = await download(issued.id, 'civil', '?version=2');
    expect(res.status).toBe(409);
    expect(reasonOf(res)).toBe('VERSION_NOT_FOUND');
    expect((await download(issued.id, 'planning')).status).toBe(400);
  });
});
