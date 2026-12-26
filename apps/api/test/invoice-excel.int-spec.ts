import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import {
  CertificateSchema,
  INVOICE_PLANNING_SECTION_TITLE,
  InvoiceTemplateResponseSchema,
  InvoiceTemplateSchema,
  type Certificate,
} from '@ftth/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  FIXTURE_SHEET,
  invoiceTemplateFixture,
  type TemplateFixtureOptions,
} from '../src/modules/finance/testing/invoice-template-fixture.js';
import { evaluateCell } from '../src/modules/finance/testing/evaluate-cell.js';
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
 * ADR-063 part 5-A: the client's invoice template per contract and the invoice file of an issued
 * certificate version. Real PostGIS; the template is synthetic (built in code, placeholder texts).
 * Drawings and updates are SQL as in client-certificate.int-spec.ts; decisions, certificates and
 * files go through the API.
 */

let ctx: TestContext;
const tag = randomUUID().slice(0, 8);
const http = () => request(ctx.app.getHttpServer());
const as = (token: string) => (req: request.Test) => req.set('Authorization', `Bearer ${token}`);
const logins = {
  pm: { email: `inv-pm-${tag}@ftth.local`, password: 'InvPm#123', role: 'pm' as const },
  qc: { email: `inv-qc-${tag}@ftth.local`, password: 'InvQc#123', role: 'qc' as const },
  sup: { email: `inv-sup-${tag}@ftth.local`, password: 'InvSup#123', role: 'supervisor' as const },
};
const tokens = { admin: '', pm: '', qc: '' };
let supervisorId = '';

interface World {
  contractId: string;
  projectId: string;
  workOrderId: string;
  workOrderNumber: string;
  siteId: string;
  drawingId: string;
  revisionId: string;
  cabinet: string;
  box: string;
  items: { C01: string; C02: string; I01: string; P01: string };
}
let w: World;

async function newWorld(): Promise<World> {
  const pool = ctx.pool;
  const contract = await createApprovedContract(pool, [
    { code: 'C-01', unit: 'م', quantity: '100000', unitPrice: '12.5', workType: 'civil' },
    { code: 'C-02', unit: 'عدد', quantity: '100000', unitPrice: '3.123456', workType: 'civil' },
    { code: 'I-01', unit: 'عدد', quantity: '100000', unitPrice: '7', workType: 'installation' },
    { code: 'P-01', unit: 'م', quantity: '100000', unitPrice: '50', workType: 'planning' },
  ]);
  await pool.query('UPDATE contracts SET vat_percent = 14 WHERE id = $1', [contract.contractId]);
  const projectId = await createProjectIn(pool, contract.contractId, `Invoice ${randomUUID()}`);
  const order = await createWorkOrderFrom(pool, projectId, contract, {
    'C-01': '100',
    'C-02': '100',
    'I-01': '100',
    'P-01': '100',
  });
  await pool.query(
    `UPDATE work_orders SET central = 'سنترال تجريبي', governorate = 'محافظة تجريبية'
     WHERE id = $1`,
    [order.workOrderId],
  );
  const { rows } = await pool.query<{ number: string }>(
    'SELECT number FROM work_orders WHERE id = $1',
    [order.workOrderId],
  );
  const siteId = randomUUID();
  await pool.query(
    `INSERT INTO work_order_sites (id, project_id, work_order_id, name, name_key, position)
     VALUES ($1, $2, $3, $4, $4, 1)`,
    [siteId, projectId, order.workOrderId, `موقع تجريبي ${tag}`],
  );
  const cabinet = randomUUID();
  const box = randomUUID();
  const revisionId = await publishRevision(
    pool,
    projectId,
    [
      { id: cabinet, type: 'cabinet', wkt: `POINT(${E0 + 1} ${N0})`, code: 'K-1', isNew: true },
      { id: box, type: 'box', wkt: `POINT(${E0 + 2} ${N0})`, code: 'K-1/1', isNew: true },
    ],
    1,
    'secondary',
    { siteId, existing: true },
  );
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    await client.query(
      'UPDATE design_features SET attrs = attrs || $3::jsonb WHERE revision_id = $1 AND feature_id = $2',
      [revisionId, box, JSON.stringify({ reading: { of: 'box', cabinet: 'K-1', number: '1' } })],
    );
    await client.query('COMMIT');
  } finally {
    client.release();
  }
  const drawing = await pool.query<{ drawing_id: string }>(
    'SELECT drawing_id FROM design_revisions WHERE id = $1',
    [revisionId],
  );
  for (const login of Object.values(logins)) {
    await ensureMember(pool, {
      ...login,
      projectId,
      siteIds: login.role === 'supervisor' ? [siteId] : [],
    });
  }
  w = {
    contractId: contract.contractId,
    projectId,
    workOrderId: order.workOrderId,
    workOrderNumber: rows[0]?.number ?? '',
    siteId,
    drawingId: drawing.rows[0]?.drawing_id ?? '',
    revisionId,
    cabinet,
    box,
    items: {
      C01: order.itemIdsByCode['C-01'] ?? '',
      C02: order.itemIdsByCode['C-02'] ?? '',
      I01: order.itemIdsByCode['I-01'] ?? '',
      P01: order.itemIdsByCode['P-01'] ?? '',
    },
  };
  return w;
}

/** An approved update (written as the sync does, decided through the API). */
async function accepted(
  target: { featureId: string; featureType: string } | 'planning',
  workType: 'civil' | 'installation' | 'planning',
  lines: { item: string; quantity: string }[],
): Promise<void> {
  const op = randomUUID();
  await ctx.pool.query(
    `INSERT INTO sync_operations (client_op_id, project_id, user_id, device_id, kind, payload_sha256, result)
     VALUES ($1, $2, $3, $4, 'execution_update.record', repeat('a', 64), '{}')`,
    [op, w.projectId, supervisorId, randomUUID()],
  );
  const planning = target === 'planning';
  const { rows } = await ctx.pool.query<{ id: string }>(
    `INSERT INTO execution_updates (project_id, client_op_id, feature_id, feature_type, drawing_id,
                                    design_revision_id, work_type, user_id, device_id, captured_at,
                                    work_date)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), '2026-11-20') RETURNING id`,
    [
      w.projectId,
      op,
      planning ? null : target.featureId,
      planning ? null : target.featureType,
      planning ? w.drawingId : null,
      w.revisionId,
      workType,
      supervisorId,
      randomUUID(),
    ],
  );
  const updateId = rows[0]?.id ?? '';
  for (const [index, line] of lines.entries()) {
    await ctx.pool.query(
      `INSERT INTO execution_update_lines
         (update_id, project_id, line_no, role, work_order_item_id, quantity, performer)
       VALUES ($1, $2, $3, 'work', $4, $5, 'self')`,
      [updateId, w.projectId, index + 1, line.item, line.quantity],
    );
  }
  const res = await as(tokens.pm)(
    http().post(`/projects/${w.projectId}/execution-review/decisions`),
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

const certificates = () => `/projects/${w.projectId}/certificates`;
const templatePath = (contractId = w.contractId) =>
  `/admin/contracts/${contractId}/invoice-template`;

async function uploadTemplate(
  file: Buffer,
  token = tokens.admin,
  fileName = 'قالب الفاتورة.xlsx',
): Promise<request.Response> {
  return as(token)(http().put(templatePath())).attach('file', file, fileName);
}

async function issuedCertificate(part: 'both' | 'civil' = 'both'): Promise<Certificate> {
  const draft = await as(tokens.pm)(http().post(certificates())).send({
    scope: {
      siteIds: [w.siteId],
      cabinets: [{ siteId: w.siteId, cabinetName: 'K-1', part }],
      mainElements: [],
      addClientCuts: [],
    },
  });
  expect(draft.status, JSON.stringify(draft.body)).toBe(201);
  const issued = await as(tokens.pm)(http().post(`${certificates()}/${draft.body.id}/issue`)).send({
    issueDate: '2026-11-29',
    confirmNoPlanning: true,
    expectedVersion: draft.body.version,
  });
  expect(issued.status, JSON.stringify(issued.body)).toBe(200);
  return CertificateSchema.parse(issued.body);
}

async function download(certificateId: string, version?: number): Promise<request.Response> {
  return as(tokens.pm)(
    http().get(
      `${certificates()}/${certificateId}/invoice.xlsx${version ? `?version=${version}` : ''}`,
    ),
  )
    .buffer(true)
    .parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    });
}

async function sheetOf(res: request.Response): Promise<ExcelJS.Worksheet> {
  expect(res.status, res.body instanceof Buffer ? res.body.toString() : '').toBe(200);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(res.body as ArrayBuffer);
  const sheet = book.getWorksheet(FIXTURE_SHEET);
  if (!sheet) throw new Error('invoice sheet missing');
  return sheet;
}

const formulaAt = (sheet: ExcelJS.Worksheet, address: string) => {
  const value = sheet.getCell(address).value as { formula?: string; result?: unknown } | null;
  return { formula: value?.formula, result: value?.result };
};

const reasonOf = (res: request.Response): unknown => {
  const body = res.body instanceof Buffer ? JSON.parse(res.body.toString()) : res.body;
  return (body as { details?: { reason?: string } }).details?.reason;
};

beforeAll(async () => {
  ctx = await createTestContext(inject('databaseUrl'));
  const seedProject = await createProjectIn(ctx.pool, null, `Invoice logins ${tag}`);
  for (const login of Object.values(logins)) {
    await ensureMember(ctx.pool, { ...login, projectId: seedProject });
  }
  tokens.admin = await loginAs(ctx, ...SEED_LOGINS.admin);
  tokens.pm = await loginAs(ctx, logins.pm.email, logins.pm.password);
  tokens.qc = await loginAs(ctx, logins.qc.email, logins.qc.password);
  const { rows } = await ctx.pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [
    logins.sup.email,
  ]);
  supervisorId = rows[0]?.id ?? '';
}, 180_000);

afterAll(async () => {
  await ctx?.close();
});

describe('invoice template of a contract', () => {
  it('uploads, reads back and records an event; a new upload is the current one', async () => {
    await newWorld();
    const none = await as(tokens.admin)(http().get(templatePath()));
    expect(none.status).toBe(200);
    expect(InvoiceTemplateResponseSchema.parse(none.body)).toEqual({ template: null });

    const res = await uploadTemplate(await invoiceTemplateFixture());
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const template = InvoiceTemplateSchema.parse(res.body);
    expect(template).toMatchObject({
      contractId: w.contractId,
      fileName: 'قالب الفاتورة.xlsx',
      missing: [],
      uploadedByName: expect.any(String),
    });
    expect(template.found.map((place) => [place.label, place.cell])).toEqual([
      ['invoiceNumber', 'D3'],
      ['workOrder', 'A3'],
      ['site', 'A4'],
      ['date', 'D4'],
      ['central', 'D5'],
      ['civilSection', 'A7'],
      ['installationSection', 'A11'],
      ['total', 'A15'],
    ]);
    const read = await as(tokens.admin)(http().get(templatePath()));
    expect(InvoiceTemplateResponseSchema.parse(read.body).template).toEqual(template);
    const events = await ctx.pool.query<{ type: string; payload: { templateId: string } }>(
      `SELECT type, payload FROM events WHERE entity = 'contract' AND entity_id = $1
       ORDER BY id`,
      [w.contractId],
    );
    expect(events.rows.at(-1)).toMatchObject({
      type: 'contract.invoice_template_uploaded',
      payload: { templateId: template.id },
    });

    const incomplete = await uploadTemplate(
      await invoiceTemplateFixture({ without: ['workOrder', 'total'] }),
    );
    expect(incomplete.status).toBe(200);
    expect(InvoiceTemplateSchema.parse(incomplete.body).missing).toEqual(['workOrder', 'total']);
    const current = await as(tokens.admin)(http().get(templatePath()));
    expect(current.body.template.id).toBe(incomplete.body.id);
    // Append-only.
    await expect(
      ctx.pool.query('DELETE FROM contract_invoice_templates WHERE id = $1', [template.id]),
    ).rejects.toThrow();
  });

  it('refuses what is not an .xlsx, a file too big, and anyone but the admin', async () => {
    await newWorld();
    const text = await uploadTemplate(Buffer.from('just text'), tokens.admin, 'a.xlsx');
    expect(text.status).toBe(422);
    const zipNotExcel = await uploadTemplate(
      Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(64)]),
      tokens.admin,
      'a.xlsx',
    );
    expect(zipNotExcel.status).toBe(422);
    const wrongName = await uploadTemplate(await invoiceTemplateFixture(), tokens.admin, 'a.xls');
    expect(wrongName.status).toBe(422);
    const big = await uploadTemplate(
      Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(5 * 1024 * 1024)]),
    );
    expect(big.status).toBe(413);
    const template = await invoiceTemplateFixture();
    expect((await uploadTemplate(template, tokens.pm)).status).toBe(403);
    expect((await uploadTemplate(template, tokens.qc)).status).toBe(403);
    expect((await as(tokens.pm)(http().get(templatePath()))).status).toBe(403);
    const missing = await as(tokens.admin)(http().get(templatePath(randomUUID())));
    expect(missing.status).toBe(404);
    const rows = await ctx.pool.query(
      'SELECT 1 FROM contract_invoice_templates WHERE contract_id = $1',
      [w.contractId],
    );
    expect(rows.rowCount).toBe(0);
  });
});

describe('invoice file of a certificate', () => {
  it('fills the template from the frozen version', async () => {
    await newWorld();
    await uploadTemplate(await invoiceTemplateFixture());
    await accepted({ featureId: w.box, featureType: 'box' }, 'civil', [
      { item: w.items.C01, quantity: '30.5' },
      { item: w.items.C02, quantity: '2.1234' },
    ]);
    await accepted({ featureId: w.cabinet, featureType: 'cabinet' }, 'installation', [
      { item: w.items.I01, quantity: '1' },
    ]);
    const cert = await issuedCertificate();
    const res = await download(cert.id);
    expect(res.headers['content-disposition']).toContain(`certificate-${cert.number}-v1.xlsx`);
    expect(xlsxPackageProblems(res.body as Buffer)).toEqual([]);
    const sheet = await sheetOf(res);
    expect(sheet.getCell('A3').value).toBe(`أمر تكليف : ${w.workOrderNumber}`);
    expect(sheet.getCell('D3').value).toBe(`فاتورة  رقم ( ${cert.number} )`);
    expect(sheet.getCell('A4').value).toBe(`موقع : موقع تجريبي ${tag}`);
    expect(sheet.getCell('D4').value).toBe('بتاريخ : 29/11/2026');
    expect(sheet.getCell('D5').value).toBe('سنترال : سنترال تجريبي - محافظة محافظة تجريبية');

    expect(cert.lines.map((l) => l.code)).toEqual(['C-01', 'C-02', 'I-01']);
    expect([8, 9].map((r) => sheet.getCell(`B${r}`).value)).toEqual(['C-01', 'C-02']);
    expect(sheet.getCell('E9').value).toBe(2.1234);
    expect(sheet.getCell('F9').value).toBe(3.123456);
    expect(formulaAt(sheet, 'G9')).toEqual({ formula: 'E9*F9', result: 6.6323464704 });
    expect(sheet.getCell('B12').value).toBe('I-01');
    const section = (workType: string) =>
      cert.totals.sections.find((s) => s.workType === workType)?.total;
    expect(formulaAt(sheet, 'G10')).toEqual({
      formula: 'SUM(G8:G9)',
      result: Number(section('civil')),
    });
    expect(formulaAt(sheet, 'G13')).toEqual({
      formula: 'SUM(G12:G12)',
      result: Number(section('installation')),
    });
    expect(formulaAt(sheet, 'G14')).toEqual({
      formula: 'SUM(G10+G13)',
      result: Number(cert.totals.worksTotal),
    });
    expect(formulaAt(sheet, 'G15')).toEqual({
      formula: 'G14*14%',
      result: Number(cert.totals.vat),
    });
    expect(formulaAt(sheet, 'G16')).toEqual({
      formula: 'G15+G14',
      result: Number(cert.totals.grandTotal),
    });
    expect(evaluateCell(sheet, 'G16')).toBe(cert.totals.grandTotal);
    sheet.eachRow((row) =>
      row.eachCell((cell) => expect(cell.value).not.toBe(INVOICE_PLANNING_SECTION_TITLE)),
    );
  });

  it('adds the planning section only when the certificate has planning lines', async () => {
    await newWorld();
    await uploadTemplate(await invoiceTemplateFixture());
    await accepted({ featureId: w.box, featureType: 'box' }, 'civil', [
      { item: w.items.C01, quantity: '2' },
    ]);
    await accepted('planning', 'planning', [{ item: w.items.P01, quantity: '4' }]);
    const cert = await issuedCertificate('civil');
    expect(cert.lines.map((l) => [l.code, l.workType])).toEqual([
      ['C-01', 'civil'],
      ['P-01', 'planning'],
    ]);
    const sheet = await sheetOf(await download(cert.id));
    // civil 8, subtotal 9; installation title 10, empty row 11, subtotal 12; planning 13-15.
    expect(sheet.getCell('A11').value).toBeNull();
    expect(sheet.getCell('A13').value).toBe(INVOICE_PLANNING_SECTION_TITLE);
    expect(sheet.getCell('B14').value).toBe('P-01');
    expect(formulaAt(sheet, 'G15')).toEqual({ formula: 'SUM(G14:G14)', result: 200 });
    expect(formulaAt(sheet, 'G16')).toEqual({
      formula: 'SUM(G9+(G12+G15))',
      result: Number(cert.totals.worksTotal),
    });
    expect(formulaAt(sheet, 'G18').result).toBe(Number(cert.totals.grandTotal));
  });

  it('409 without a usable template, for drafts and unknown versions', async () => {
    await newWorld();
    await accepted({ featureId: w.box, featureType: 'box' }, 'civil', [
      { item: w.items.C01, quantity: '1' },
    ]);
    const cert = await issuedCertificate('civil');
    const missing = await download(cert.id);
    expect(missing.status).toBe(409);
    expect(reasonOf(missing)).toBe('TEMPLATE_MISSING');
    await uploadTemplate(await invoiceTemplateFixture({ without: ['total'] }));
    const incomplete = await download(cert.id);
    expect(incomplete.status).toBe(409);
    expect(reasonOf(incomplete)).toBe('TEMPLATE_LABELS_MISSING');
    expect(JSON.parse((incomplete.body as Buffer).toString()).details.missing).toEqual(['total']);
    const unknown = await download(cert.id, 5);
    expect(reasonOf(unknown)).toBe('VERSION_NOT_FOUND');
    // A version issued without a template uses the contract's current one once it is fixed.
    await uploadTemplate(await invoiceTemplateFixture());
    expect((await download(cert.id, 1)).status).toBe(200);

    await accepted({ featureId: w.cabinet, featureType: 'cabinet' }, 'installation', [
      { item: w.items.I01, quantity: '1' },
    ]);
    const draft = await as(tokens.pm)(http().post(certificates())).send({
      scope: {
        siteIds: [w.siteId],
        cabinets: [{ siteId: w.siteId, cabinetName: 'K-1', part: 'installation' }],
        mainElements: [],
        addClientCuts: [],
      },
    });
    expect(draft.status, JSON.stringify(draft.body)).toBe(201);
    const notIssued = await download(draft.body.id);
    expect(notIssued.status).toBe(409);
    expect(reasonOf(notIssued)).toBe('NOT_ISSUED');
    expect((await download(randomUUID())).status).toBe(404);
    const qc = await as(tokens.qc)(http().get(`${certificates()}/${cert.id}/invoice.xlsx`));
    expect(qc.status).toBe(403);
  });

  it('each version keeps the template it was issued with', async () => {
    await newWorld();
    const first = await uploadTemplate(await invoiceTemplateFixture());
    await accepted({ featureId: w.box, featureType: 'box' }, 'civil', [
      { item: w.items.C01, quantity: '1' },
    ]);
    await accepted({ featureId: w.cabinet, featureType: 'cabinet' }, 'installation', [
      { item: w.items.I01, quantity: '1' },
    ]);
    const cert = await issuedCertificate('civil');
    const options: TemplateFixtureOptions = { allowance: true };
    const second = await uploadTemplate(await invoiceTemplateFixture(options));
    const revised = await as(tokens.pm)(http().post(`${certificates()}/${cert.id}/revisions`)).send(
      {
        scope: {
          siteIds: [w.siteId],
          cabinets: [{ siteId: w.siteId, cabinetName: 'K-1', part: 'both' }],
          mainElements: [],
          addClientCuts: [],
        },
        reason: 'Installations added',
        confirmNoPlanning: true,
        expectedVersion: 1,
      },
    );
    expect(revised.status, JSON.stringify(revised.body)).toBe(200);
    const recorded = await ctx.pool.query<{ version: number; invoice_template_id: string }>(
      `SELECT version, invoice_template_id FROM client_certificate_versions
       WHERE certificate_id = $1 ORDER BY version`,
      [cert.id],
    );
    expect(recorded.rows).toEqual([
      { version: 1, invoice_template_id: first.body.id },
      { version: 2, invoice_template_id: second.body.id },
    ]);
    const v1 = await sheetOf(await download(cert.id, 1));
    const v2 = await sheetOf(await download(cert.id, 2));
    const labels = (sheet: ExcelJS.Worksheet) => {
      const texts: unknown[] = [];
      sheet.eachRow((row) => texts.push(row.getCell(1).value));
      return texts;
    };
    expect(labels(v1).some((text) => String(text).includes('علاوة'))).toBe(false);
    // The work order has no علاوة %: the client's row stays, at 0 %.
    expect(labels(v2)).toContain('قيمة 0% علاوة');
    expect(evaluateCell(v2, 'G17')).toBe(CertificateSchema.parse(revised.body).totals.grandTotal);
    const res = await download(cert.id);
    expect(res.headers['content-disposition']).toContain(`certificate-${cert.number}-v2.xlsx`);
  });

  it('writes the work order علاوة % and the contract VAT % into the client formulas', async () => {
    await newWorld();
    await ctx.pool.query('UPDATE contracts SET vat_percent = 12 WHERE id = $1', [w.contractId]);
    const workOrder = `/projects/${w.projectId}/work-orders/${w.workOrderId}`;
    const current = await as(tokens.pm)(http().get(workOrder));
    const patched = await as(tokens.pm)(http().patch(workOrder)).send({
      allowancePercent: '12.5',
      expectedVersion: current.body.version,
    });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    await accepted({ featureId: w.box, featureType: 'box' }, 'civil', [
      { item: w.items.C01, quantity: '30.5' },
      { item: w.items.C02, quantity: '2.1234' },
    ]);
    await accepted({ featureId: w.cabinet, featureType: 'cabinet' }, 'installation', [
      { item: w.items.I01, quantity: '3' },
    ]);
    const cert = await issuedCertificate();
    expect(cert.totals).toMatchObject({ allowancePercent: '12.5', vatPercent: '12' });
    // Issued before any template: the file uses the contract's current one. Without an allowance
    // row it cannot carry the version's علاوة.
    await uploadTemplate(await invoiceTemplateFixture());
    const refused = await download(cert.id);
    expect(refused.status).toBe(409);
    expect(JSON.parse((refused.body as Buffer).toString()).details).toMatchObject({
      reason: 'TEMPLATE_LABELS_MISSING',
      missing: ['allowance'],
    });

    await uploadTemplate(await invoiceTemplateFixture({ allowance: true }));
    const sheet = await sheetOf(await download(cert.id));
    // civil 8-9, subtotal 10, installation 12, subtotal 13, works 14, علاوة 15, + علاوة 16,
    // VAT 17, grand total 18.
    expect(formulaAt(sheet, 'G15')).toEqual({
      formula: 'G14*12.5/100',
      result: Number(cert.totals.allowance),
    });
    expect(sheet.getCell('A15').value).toBe('قيمة 12.5% علاوة');
    expect(formulaAt(sheet, 'G17')).toEqual({
      formula: 'G16*12%',
      result: Number(cert.totals.vat),
    });
    expect(sheet.getCell('A17').value).toBe('ضريبة القيمة المضافة 12% ');
    expect(formulaAt(sheet, 'G18')).toEqual({
      formula: 'G17+G16',
      result: Number(cert.totals.grandTotal),
    });
    expect(evaluateCell(sheet, 'G15')).toBe(cert.totals.allowance);
    expect(evaluateCell(sheet, 'G18')).toBe(cert.totals.grandTotal);

    // The work order changes later: the issued version's file keeps its frozen %.
    const again = await as(tokens.pm)(http().get(workOrder));
    await as(tokens.pm)(http().patch(workOrder)).send({
      allowancePercent: null,
      expectedVersion: again.body.version,
    });
    const later = await sheetOf(await download(cert.id));
    expect(formulaAt(later, 'G15').formula).toBe('G14*12.5/100');
    expect(evaluateCell(later, 'G18')).toBe(cert.totals.grandTotal);
  });
});
