import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  CertificateDocumentStatusSchema,
  CertificateDocumentTemplateSchema,
  CertificateDocumentTemplatesResponseSchema,
  CertificateDocumentsResponseSchema,
  CertificateSchema,
  type Certificate,
  type CertificateDocumentType,
} from '@ftth/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { AppError } from '../src/common/app-error.js';
import { DOCUMENT_PDF_CONVERTER } from '../src/modules/finance/finance.tokens.js';
import { SofficePdfConverter } from '../src/modules/finance/infrastructure/soffice-pdf-converter.js';
import {
  buildDocx,
  FIXTURES,
  paragraph,
  paragraphTexts,
  readPart,
  WARRANTY_WITHOUT_GOVERNORATE,
} from '../src/modules/finance/testing/document-template-fixture.js';
import {
  createApprovedContract,
  createProjectIn,
  createWorkOrderFrom,
} from './support/contract-fixtures.js';
import { E0, N0, publishRevision } from './support/execution-fixtures.js';
import { ensureMember, loginAs, SEED_LOGINS } from './support/helpers.js';
import { createTestContext, type ProviderOverride, type TestContext } from './support/test-app.js';

/**
 * ADR-064 part 5-C: the Word templates per contract and the Word / PDF documents of an issued
 * certificate version. Real PostGIS; the templates are synthetic (built in code, placeholder
 * texts). The endpoints run with a fake converter (no LibreOffice needed); the real one is
 * exercised by the last blocks, skipped when `soffice` is not installed.
 * Drawings and updates are SQL as in invoice-excel.int-spec.ts; decisions, certificates and
 * files go through the API.
 */

let ctx: TestContext;
const tag = randomUUID().slice(0, 8);
const http = () => request(ctx.app.getHttpServer());
const as = (token: string) => (req: request.Test) => req.set('Authorization', `Bearer ${token}`);
const logins = {
  pm: { email: `doc-pm-${tag}@ftth.local`, password: 'InvPm#123', role: 'pm' as const },
  qc: { email: `doc-qc-${tag}@ftth.local`, password: 'InvQc#123', role: 'qc' as const },
  sup: { email: `doc-sup-${tag}@ftth.local`, password: 'InvSup#123', role: 'supervisor' as const },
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
  const projectId = await createProjectIn(pool, contract.contractId, `Documents ${randomUUID()}`);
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
const templatesPath = (contractId = w.contractId) =>
  `/admin/contracts/${contractId}/document-templates`;
const documentsPath = (certificateId: string) => `${certificates()}/${certificateId}/documents`;

/** Fake converter of the endpoint tests: a PDF-looking file numbered by conversion. */
const converted: Buffer[] = [];
let converterDown = false;
const fakeConverter = {
  toPdf: async (docx: Buffer): Promise<Buffer> => {
    if (converterDown) {
      throw new AppError('INTERNAL', 'x', { reason: 'CONVERTER_UNAVAILABLE' }, 503);
    }
    converted.push(docx);
    return Buffer.from(`%PDF-1.4 fake ${converted.length}`);
  },
};

const binary = (req: request.Test) =>
  req.buffer(true).parse((res, done) => {
    const chunks: Buffer[] = [];
    res.on('data', (chunk: Buffer) => chunks.push(chunk));
    res.on('end', () => done(null, Buffer.concat(chunks)));
  });

const reasonOf = (res: request.Response): unknown => {
  const body = res.body instanceof Buffer ? JSON.parse(res.body.toString()) : res.body;
  return (body as { details?: { reason?: string } }).details?.reason;
};

const uploadTemplate = async (
  type: CertificateDocumentType,
  file: Buffer,
  token = tokens.admin,
  fileName = `قالب ${type}.docx`,
) => as(token)(http().put(`${templatesPath()}/${type}`)).attach('file', file, fileName);

async function uploadAllTemplates(): Promise<void> {
  for (const type of ['warranty', 'sectorLetter', 'handover'] as const) {
    const res = await uploadTemplate(type, await buildDocx(FIXTURES[type]));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
}

async function draftCertificate(): Promise<{ id: string; version: number }> {
  const draft = await as(tokens.pm)(http().post(certificates())).send({
    scope: {
      siteIds: [w.siteId],
      cabinets: [{ siteId: w.siteId, cabinetName: 'K-1', part: 'both' }],
      mainElements: [],
      addClientCuts: [],
    },
  });
  expect(draft.status, JSON.stringify(draft.body)).toBe(201);
  return draft.body as { id: string; version: number };
}

async function issueDraft(draft: { id: string; version: number }): Promise<Certificate> {
  const issued = await as(tokens.pm)(http().post(`${certificates()}/${draft.id}/issue`)).send({
    issueDate: '2026-11-29',
    confirmNoPlanning: true,
    expectedVersion: draft.version,
  });
  expect(issued.status, JSON.stringify(issued.body)).toBe(200);
  return CertificateSchema.parse(issued.body);
}

async function acceptWork(): Promise<void> {
  await accepted({ featureId: w.box, featureType: 'box' }, 'civil', [
    { item: w.items.C01, quantity: '30.5' },
  ]);
  await accepted({ featureId: w.cabinet, featureType: 'cabinet' }, 'installation', [
    { item: w.items.I01, quantity: '1' },
  ]);
}

async function issuedWithWork(): Promise<Certificate> {
  await acceptWork();
  return issueDraft(await draftCertificate());
}

beforeAll(async () => {
  const overrides: ProviderOverride[] = [{ token: DOCUMENT_PDF_CONVERTER, value: fakeConverter }];
  ctx = await createTestContext(inject('databaseUrl'), {}, overrides);
  const seedProject = await createProjectIn(ctx.pool, null, `Documents logins ${tag}`);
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

describe('document templates of a contract', () => {
  it('uploads per type, reports found and missing labels, keeps every upload, records events', async () => {
    await newWorld();
    const none = await as(tokens.admin)(http().get(templatesPath()));
    expect(none.status).toBe(200);
    expect(CertificateDocumentTemplatesResponseSchema.parse(none.body).templates).toEqual({
      warranty: null,
      sectorLetter: null,
      handover: null,
    });

    const ok = await uploadTemplate('warranty', await buildDocx(FIXTURES.warranty));
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(CertificateDocumentTemplateSchema.parse(ok.body)).toMatchObject({
      contractId: w.contractId,
      type: 'warranty',
      fileName: 'قالب warranty.docx',
      found: ['certificateNumber', 'workOrder', 'governorate'],
      missing: [],
    });

    const incomplete = await uploadTemplate(
      'warranty',
      await buildDocx(WARRANTY_WITHOUT_GOVERNORATE),
    );
    expect(incomplete.status).toBe(200);
    expect(incomplete.body.missing).toEqual(['governorate']);

    await uploadTemplate('handover', await buildDocx(FIXTURES.handover));
    const read = await as(tokens.admin)(http().get(templatesPath()));
    const { templates } = CertificateDocumentTemplatesResponseSchema.parse(read.body);
    expect(templates.warranty?.id).toBe(incomplete.body.id);
    expect(templates.handover?.missing).toEqual([]);
    expect(templates.sectorLetter).toBeNull();

    const rows = await ctx.pool.query(
      `SELECT 1 FROM contract_document_templates WHERE contract_id = $1 AND type = 'warranty'`,
      [w.contractId],
    );
    expect(rows.rowCount).toBe(2);
    const events = await ctx.pool.query<{ payload: { type: string; missing: string[] } }>(
      `SELECT payload FROM events
       WHERE entity = 'contract' AND entity_id = $1 AND type = 'contract.document_template_uploaded'
       ORDER BY id`,
      [w.contractId],
    );
    expect(events.rows.map((r) => [r.payload.type, r.payload.missing])).toEqual([
      ['warranty', []],
      ['warranty', ['governorate']],
      ['handover', []],
    ]);
  });

  it('refuses a file that is not a Word document, non-admins, unknown contract and too large', async () => {
    await newWorld();
    const good = await buildDocx(FIXTURES.warranty);
    const wrongName = await uploadTemplate('warranty', good, tokens.admin, 'a.doc');
    expect(wrongName.status).toBe(400);
    expect(wrongName.body.code).toBe('VALIDATION_FAILED');
    expect(reasonOf(wrongName)).toBe('NOT_DOCX');
    const notZip = await uploadTemplate('warranty', Buffer.from('plain text'));
    expect(notZip.status).toBe(400);
    expect(reasonOf(notZip)).toBe('NOT_DOCX');
    const big = await uploadTemplate(
      'warranty',
      Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(5 * 1024 * 1024)]),
    );
    expect(big.status).toBe(413);
    expect((await uploadTemplate('warranty', good, tokens.pm)).status).toBe(403);
    expect((await uploadTemplate('warranty', good, tokens.qc)).status).toBe(403);
    expect((await as(tokens.pm)(http().get(templatesPath()))).status).toBe(403);
    const badType = await as(tokens.admin)(http().put(`${templatesPath()}/other`)).attach(
      'file',
      good,
      'a.docx',
    );
    expect(badType.status).toBe(400);
    const missing = await as(tokens.admin)(http().get(templatesPath(randomUUID())));
    expect(missing.status).toBe(404);
    const rows = await ctx.pool.query(
      'SELECT 1 FROM contract_document_templates WHERE contract_id = $1',
      [w.contractId],
    );
    expect(rows.rowCount).toBe(0);
  });

  it('is append-only in the database', async () => {
    await newWorld();
    await uploadTemplate('warranty', await buildDocx(FIXTURES.warranty));
    await expect(
      ctx.pool.query(
        `UPDATE contract_document_templates SET file_name = 'x' WHERE contract_id = $1`,
        [w.contractId],
      ),
    ).rejects.toThrow();
    await expect(
      ctx.pool.query('DELETE FROM contract_document_templates WHERE contract_id = $1', [
        w.contractId,
      ]),
    ).rejects.toThrow();
  });
});

describe('documents of an issued certificate version', () => {
  it('fills the Word from the frozen version, takes an edited upload, freezes PDFs', async () => {
    await newWorld();
    await uploadAllTemplates();
    const cert = await issuedWithWork();
    const base = documentsPath(cert.id);

    const list = await as(tokens.pm)(http().get(base));
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    const parsed = CertificateDocumentsResponseSchema.parse(list.body);
    expect(parsed.version).toBe(1);
    expect(parsed.documents.map((d) => [d.type, d.templateReady, d.edited, d.pdf])).toEqual([
      ['warranty', true, null, null],
      ['sectorLetter', true, null, null],
      ['handover', true, null, null],
    ]);

    const word = await binary(as(tokens.pm)(http().get(`${base}/sectorLetter.docx`)));
    expect(word.status).toBe(200);
    expect(word.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(decodeURIComponent(word.headers['content-disposition'] as string)).toContain(
      `الخطاب-لرئيس-القطاع-مستخلص-${cert.number}.docx`,
    );
    const texts = paragraphTexts(await readPart(word.body as Buffer, 'word/document.xml'));
    // One site: the template's «لمواقع» is written «لموقع» (ADR-076).
    expect(texts[1]).toBe(
      `بالإشارة الى مستخلص الأعمال رقم (${cert.number}) عن أعمال سنترال: (سنترال تجريبي) لموقع (موقع تجريبي ${tag})`,
    );
    expect(texts[2]).toMatch(/^بأجمالي قیمة \d{1,3}(,\d{3})*\.\d{3} جنيه مصري$/);
    expect(texts[3]).toMatch(/^بأجمالي قیمة \d{1,3}(,\d{3})*\.\d{3} جنيه$/);

    const handover = await binary(as(tokens.pm)(http().get(`${base}/handover.docx`)));
    expect(paragraphTexts(await readPart(handover.body as Buffer, 'word/header1.xml'))).toEqual([
      `العقد رقم (123) – مستخلص رقم (${cert.number})`,
    ]);

    // no PDF yet
    const noPdf = await as(tokens.pm)(http().get(`${base}/warranty.pdf`));
    expect(noPdf.status).toBe(409);
    expect(reasonOf(noPdf)).toBe('PDF_MISSING');

    // freeze from the system's Word
    const first = await as(tokens.pm)(http().post(`${base}/warranty/pdf`));
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const firstStatus = CertificateDocumentStatusSchema.parse(first.body);
    expect(firstStatus.pdf).toMatchObject({ fromEdited: false });
    expect(paragraphTexts(await readPart(converted[0] as Buffer, 'word/document.xml'))[1]).toBe(
      `نشهد بأن الاعمال الخاصة بأمر تكليف رقم (${w.workOrderNumber}) محافظة (محافظة تجريبية)`,
    );

    // an edited Word replaces the system's one from then on
    const edited = await buildDocx({ document: [paragraph('نص معدل بيد المستخدم')] });
    const up = await as(tokens.pm)(http().put(`${base}/warranty.docx`)).attach(
      'file',
      edited,
      'معدل.docx',
    );
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    expect(CertificateDocumentStatusSchema.parse(up.body).edited).toMatchObject({
      fileName: 'معدل.docx',
    });
    const again = await binary(as(tokens.pm)(http().get(`${base}/warranty.docx`)));
    expect((again.body as Buffer).equals(edited)).toBe(true);

    const second = await as(tokens.pm)(http().post(`${base}/warranty/pdf`));
    const secondStatus = CertificateDocumentStatusSchema.parse(second.body);
    expect(secondStatus.pdf?.fromEdited).toBe(true);
    expect(secondStatus.pdf?.sha256).not.toBe(firstStatus.pdf?.sha256);
    expect((converted[1] as Buffer).equals(edited)).toBe(true);

    const pdf = await binary(as(tokens.pm)(http().get(`${base}/warranty.pdf`)));
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).toString()).toBe('%PDF-1.4 fake 2');

    // rows and events are kept, one per upload and PDF
    const rows = await ctx.pool.query<{ kind: string; from_edited: boolean | null }>(
      `SELECT kind, from_edited FROM certificate_document_files
       WHERE certificate_id = $1 ORDER BY seq`,
      [cert.id],
    );
    expect(rows.rows).toEqual([
      { kind: 'pdf', from_edited: false },
      { kind: 'edited', from_edited: null },
      { kind: 'pdf', from_edited: true },
    ]);
    const events = await ctx.pool.query<{ type: string }>(
      `SELECT type FROM events WHERE entity = 'certificate' AND entity_id = $1
         AND type LIKE 'certificate.document_%' ORDER BY id`,
      [cert.id],
    );
    expect(events.rows.map((r) => r.type)).toEqual([
      'certificate.document_pdf_frozen',
      'certificate.document_edited',
      'certificate.document_pdf_frozen',
    ]);
    await expect(
      ctx.pool.query('DELETE FROM certificate_document_files WHERE certificate_id = $1', [cert.id]),
    ).rejects.toThrow();
  });

  it('answers the conflicts: draft, version, template missing or incomplete, not a Word, 503', async () => {
    await newWorld();
    await acceptWork();
    const draft = await draftCertificate();
    const onDraft = await as(tokens.pm)(http().get(documentsPath(draft.id)));
    expect(onDraft.status).toBe(409);
    expect(reasonOf(onDraft)).toBe('NOT_ISSUED');

    const cert = await issueDraft(draft);
    const base = documentsPath(cert.id);
    const noTemplate = await as(tokens.pm)(http().get(`${base}/warranty.docx`));
    expect(noTemplate.status).toBe(409);
    expect(reasonOf(noTemplate)).toBe('DOCUMENT_TEMPLATE_MISSING');
    const noTemplatePdf = await as(tokens.pm)(http().post(`${base}/warranty/pdf`));
    expect(reasonOf(noTemplatePdf)).toBe('DOCUMENT_TEMPLATE_MISSING');

    await uploadTemplate('warranty', await buildDocx(WARRANTY_WITHOUT_GOVERNORATE));
    const incomplete = await as(tokens.pm)(http().get(`${base}/warranty.docx`));
    expect(incomplete.status).toBe(409);
    expect(reasonOf(incomplete)).toBe('DOCUMENT_TEMPLATE_LABELS_MISSING');
    expect(incomplete.body.details.missing).toEqual(['governorate']);
    const status = await as(tokens.pm)(http().get(base));
    expect(CertificateDocumentsResponseSchema.parse(status.body).documents[0]).toMatchObject({
      templateReady: false,
      templateMissing: ['governorate'],
    });

    const badVersion = await as(tokens.pm)(http().get(`${base}?version=9`));
    expect(badVersion.status).toBe(409);
    expect(reasonOf(badVersion)).toBe('VERSION_NOT_FOUND');
    expect((await as(tokens.pm)(http().get(`${base}?version=0`))).status).toBe(400);

    await uploadTemplate('warranty', await buildDocx(FIXTURES.warranty));
    const notDocx = await as(tokens.pm)(http().put(`${base}/warranty.docx`)).attach(
      'file',
      Buffer.from('nope'),
      'x.docx',
    );
    expect(notDocx.status).toBe(400);
    expect(reasonOf(notDocx)).toBe('NOT_DOCX');
    const wrongName = await as(tokens.pm)(http().put(`${base}/warranty.docx`)).attach(
      'file',
      await buildDocx(FIXTURES.warranty),
      'x.doc',
    );
    expect(reasonOf(wrongName)).toBe('NOT_DOCX');

    converterDown = true;
    try {
      const down = await as(tokens.pm)(http().post(`${base}/warranty/pdf`));
      expect(down.status).toBe(503);
      expect(reasonOf(down)).toBe('CONVERTER_UNAVAILABLE');
    } finally {
      converterDown = false;
    }
    const rows = await ctx.pool.query(
      'SELECT 1 FROM certificate_document_files WHERE certificate_id = $1',
      [cert.id],
    );
    expect(rows.rowCount).toBe(0);
  });

  it('keeps the header and the template of the version (ADR-069)', async () => {
    await newWorld();
    await uploadAllTemplates();
    const cert = await issuedWithWork();
    const base = documentsPath(cert.id);
    const { rows } = await ctx.pool.query<{ pinned: boolean }>(
      `SELECT warranty_template_id IS NOT NULL AND sector_letter_template_id IS NOT NULL
              AND handover_template_id IS NOT NULL AS pinned
       FROM client_certificate_versions WHERE certificate_id = $1`,
      [cert.id],
    );
    expect(rows).toEqual([{ pinned: true }]);
    // Everything live changes after the issue.
    await ctx.pool.query(
      `UPDATE work_orders SET number = number || '-x', central = 'x', governorate = 'x' WHERE id = $1`,
      [w.workOrderId],
    );
    await ctx.pool.query(`UPDATE work_order_sites SET name = 'x', name_key = 'x' WHERE id = $1`, [
      w.siteId,
    ]);
    await uploadTemplate('warranty', await buildDocx(WARRANTY_WITHOUT_GOVERNORATE));
    const texts = async (type: string) => {
      const res = await binary(as(tokens.pm)(http().get(`${base}/${type}.docx`)));
      expect(res.status).toBe(200);
      return paragraphTexts(await readPart(res.body as Buffer, 'word/document.xml'));
    };
    expect((await texts('warranty'))[1]).toBe(
      `نشهد بأن الاعمال الخاصة بأمر تكليف رقم (${w.workOrderNumber}) محافظة (محافظة تجريبية)`,
    );
    expect((await texts('sectorLetter'))[1]).toContain(
      `(سنترال تجريبي) لموقع (موقع تجريبي ${tag})`,
    );
    // A revision takes what is there now; the incomplete warranty template is not pinned.
    const revised = await as(tokens.pm)(http().post(`${certificates()}/${cert.id}/revisions`)).send(
      {
        scope: cert.scope,
        reason: 'r',
        confirmNoPlanning: true,
        expectedVersion: 1,
      },
    );
    expect(revised.status, JSON.stringify(revised.body)).toBe(200);
    expect((await texts('sectorLetter'))[1]).toContain('(x) لموقع (x)');
    const incomplete = await as(tokens.pm)(http().get(`${base}/warranty.docx`));
    expect(reasonOf(incomplete)).toBe('DOCUMENT_TEMPLATE_LABELS_MISSING');
    await uploadTemplate('warranty', await buildDocx(FIXTURES.warranty));
    expect((await as(tokens.pm)(http().get(`${base}/warranty.docx`))).status).toBe(200);
  });

  it('needs the certificates permissions and the project', async () => {
    await newWorld();
    await uploadAllTemplates();
    const cert = await issuedWithWork();
    const base = documentsPath(cert.id);
    expect((await as(tokens.qc)(http().get(base))).status).toBe(403);
    expect((await as(tokens.qc)(http().post(`${base}/warranty/pdf`))).status).toBe(403);
    expect((await http().get(base)).status).toBe(401);
    expect((await as(tokens.admin)(http().get(base))).status).toBe(200);
    const other = await as(tokens.pm)(http().get(documentsPath(randomUUID())));
    expect(other.status).toBe(404);
    const badType = await as(tokens.pm)(http().get(`${base}/other.docx`));
    expect(badType.status).toBe(400);
  });
});

const sofficePath = process.env['SOFFICE_PATH'] || 'soffice';
const hasSoffice = spawnSync(sofficePath, ['--version']).status === 0;

describe.skipIf(!hasSoffice)('real LibreOffice converter', () => {
  it('turns a filled Word into a PDF, one conversion at a time', async () => {
    const converter = new SofficePdfConverter(sofficePath);
    const docx = await buildDocx(FIXTURES.sectorLetter);
    const [one, two] = await Promise.all([converter.toPdf(docx), converter.toPdf(docx)]);
    for (const pdf of [one, two]) {
      expect(pdf.subarray(0, 4).toString('latin1')).toBe('%PDF');
      expect(pdf.length).toBeGreaterThan(1000);
    }
  }, 180_000);
});

describe('converter without a binary', () => {
  it('is 503 CONVERTER_UNAVAILABLE', async () => {
    const converter = new SofficePdfConverter('definitely-not-a-soffice-binary');
    await expect(converter.toPdf(await buildDocx(FIXTURES.warranty))).rejects.toMatchObject({
      code: 'INTERNAL',
      details: { reason: 'CONVERTER_UNAVAILABLE' },
    });
  });
});
