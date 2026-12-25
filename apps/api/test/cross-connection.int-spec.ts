import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import {
  BLOWING_MAIN_GROUP,
  BOX_MAIN_GROUP,
  CrossConnectionListResponseSchema,
  CrossConnectionSheetResponseSchema,
  SyncPushResponseSchema,
  UpdateListResponseSchema,
  XLSX_CONTENT_TYPE,
  type CrossConnectionListResponse,
  type OdfPortRange,
  type OpResult,
} from '@ftth/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  createApprovedContract,
  createProjectIn,
  createWorkOrderFrom,
} from './support/contract-fixtures.js';
import { E0, N0, publishRevision, toWgs84 } from './support/execution-fixtures.js';
import { ensureMember, loginAs, SEED_LOGINS } from './support/helpers.js';
import { createTestContext, type TestContext } from './support/test-app.js';

/**
 * ADR-068: the cross-connection sheet of a cabinet. Real PostGIS; everything is recorded and
 * reviewed through the API. Material names are the system's own base list; any other name is a
 * placeholder.
 *
 *   Site A: Secondary «k 1» with boxes 1-4; General cabinet «k 1» and one feeder route.
 *   Site B: Secondary «k 1» (General: two routes end at it) and «k 2» (no route).
 */
let ctx: TestContext;
const tag = randomUUID().slice(0, 8);
const http = () => request(ctx.app.getHttpServer());
const as = (token: string) => (req: request.Test) => req.set('Authorization', `Bearer ${token}`);

const ABF4 = 'ABF 4';
const ABF36 = 'ABF 36';
const ODF36 = 'ODF 36';
const ODF144 = 'ODF 144';
const BUNDLE = 'HDPE Microduct Bundles (1x4Microduct 7\\3.5 mm)';
const LGX8 = 'مقسم اشارة 1:8 فرعه';
const BOX8 = 'بوكس فيبر 8 فرعه بسبليتر 1:4';
const CABINET22 = 'كابينة توزيع 22U';

const GROUPS: Record<string, string> = {
  BLOW: BLOWING_MAIN_GROUP,
  BOX: BOX_MAIN_GROUP,
  SPLIT: 'مقسم اشارة',
  BUND: 'بنادل',
  CAB: 'كابينه',
  ODF: 'ODF',
};

type Element = 'gcab' | 'feed' | 'cab' | 'box1' | 'box2' | 'box3' | 'box4';

interface Fixture {
  projectId: string;
  siteA: string;
  siteB: string;
  workOrderNumber: string;
  revisionA: string;
  generalA: string;
  ids: Record<Element, string>;
  coords: Record<Element, [number, number]>;
  items: Record<string, string>;
  tokens: Record<'sup' | 'supB' | 'qc' | 'pm' | 'contractor', string>;
}
let fx: Fixture;

async function setAttrs(revisionId: string, attrs: Record<string, unknown>): Promise<void> {
  const client = await ctx.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    for (const [featureId, value] of Object.entries(attrs)) {
      await client.query(
        'UPDATE design_features SET attrs = $3::jsonb WHERE revision_id = $1 AND feature_id = $2',
        [revisionId, featureId, JSON.stringify(value)],
      );
    }
    await client.query('COMMIT');
  } finally {
    client.release();
  }
}

const reading = (cabinet: string, number: string) => ({
  reading: { of: 'box', cabinet, number },
});

async function createFixture(): Promise<Fixture> {
  const { pool } = ctx;
  const contract = await createApprovedContract(
    pool,
    Object.keys(GROUPS).map((code) => ({
      code,
      quantity: '10000',
      unitPrice: '0',
      workType: 'installation' as const,
    })),
  );
  for (const [code, main] of Object.entries(GROUPS)) {
    await pool.query(
      `INSERT INTO contract_item_group_choices
         (id, contract_id, contract_item_id, main_group, sub_group) VALUES ($1, $2, $3, $4, NULL)`,
      [randomUUID(), contract.contractId, contract.itemIds[code], main],
    );
  }
  const projectId = await createProjectIn(pool, contract.contractId, `Cross ${tag}`);
  const order = await createWorkOrderFrom(
    pool,
    projectId,
    contract,
    Object.fromEntries(Object.keys(GROUPS).map((code) => [code, '10000'])),
  );
  const site = async (position: number) => {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO work_order_sites (id, project_id, work_order_id, name, name_key, position)
       VALUES ($1, $2, $3, $4, $4, $5)`,
      [id, projectId, order.workOrderId, `Site ${position} ${tag}`, position],
    );
    return id;
  };
  const siteA = await site(1);
  const siteB = await site(2);
  const ids: Record<Element, string> = {
    gcab: randomUUID(),
    feed: randomUUID(),
    cab: randomUUID(),
    box1: randomUUID(),
    box2: randomUUID(),
    box3: randomUUID(),
    box4: randomUUID(),
  };
  const coords: Record<Element, [number, number]> = {
    gcab: [E0 + 100, N0 + 100],
    feed: [E0 + 120, N0 + 100],
    cab: [E0 + 1, N0],
    box1: [E0 + 2, N0],
    box2: [E0 + 3, N0],
    box3: [E0 + 4, N0],
    box4: [E0 + 5, N0],
  };
  const pt = ([e, n]: [number, number]) => `POINT(${e} ${n})`;
  const revisionA = await publishRevision(
    pool,
    projectId,
    [
      { id: ids.cab, type: 'cabinet', wkt: pt(coords.cab), code: 'k 1', isNew: true },
      { id: ids.box1, type: 'box', wkt: pt(coords.box1), code: 'k1/1', isNew: true },
      { id: ids.box2, type: 'box', wkt: pt(coords.box2), code: 'k1/2', isNew: true },
      { id: ids.box3, type: 'box', wkt: pt(coords.box3), code: 'k1/3', isNew: true },
      { id: ids.box4, type: 'box', wkt: pt(coords.box4), code: 'k1/4', isNew: true },
    ],
    1,
    'secondary',
    { siteId: siteA },
  );
  await setAttrs(revisionA, {
    [ids.box1]: reading('K1', '1'),
    [ids.box2]: reading(' k1 ', '2'),
    [ids.box3]: reading('K1', '3'),
    [ids.box4]: reading('K1', '4'),
  });
  // The feeder route starts 0.4 m off the General cabinet symbol.
  const generalA = await publishRevision(
    pool,
    projectId,
    [
      { id: ids.gcab, type: 'cabinet', wkt: pt(coords.gcab), code: 'k 1', isNew: true },
      {
        id: ids.feed,
        type: 'route',
        wkt: `LINESTRING(${E0 + 100.4} ${N0 + 100}, ${E0 + 150} ${N0 + 100})`,
        isNew: true,
      },
    ],
    1,
    'general',
    { siteId: siteA },
  );
  // Site B: «k 1» with two routes, «k 2» with none.
  const bCab = randomUUID();
  const bCab2 = randomUUID();
  const bBox1 = randomUUID();
  const bBox2 = randomUUID();
  const revisionB = await publishRevision(
    pool,
    projectId,
    [
      { id: bCab, type: 'cabinet', wkt: pt([E0 + 500, N0]), code: 'k 1', isNew: true },
      { id: bCab2, type: 'cabinet', wkt: pt([E0 + 510, N0]), code: 'k 2', isNew: true },
      { id: bBox1, type: 'box', wkt: pt([E0 + 501, N0]), code: 'b/1', isNew: true },
      { id: bBox2, type: 'box', wkt: pt([E0 + 511, N0]), code: 'b/2', isNew: true },
    ],
    1,
    'secondary',
    { siteId: siteB },
  );
  await setAttrs(revisionB, {
    [bBox1]: reading('K1', '1'),
    [bBox2]: reading('K2', '1'),
  });
  const gCabB = randomUUID();
  await publishRevision(
    pool,
    projectId,
    [
      { id: gCabB, type: 'cabinet', wkt: pt([E0 + 600, N0]), code: 'k 1', isNew: true },
      {
        id: randomUUID(),
        type: 'route',
        wkt: `LINESTRING(${E0 + 600.3} ${N0}, ${E0 + 650} ${N0})`,
        isNew: true,
      },
      {
        id: randomUUID(),
        type: 'route',
        wkt: `LINESTRING(${E0 + 600} ${N0 + 0.3}, ${E0 + 600} ${N0 + 50})`,
        isNew: true,
      },
    ],
    1,
    'general',
    { siteId: siteB },
  );
  const member = async (
    key: string,
    role: 'pm' | 'qc' | 'supervisor' | 'contractor',
    siteIds: string[] = [],
  ) => {
    const email = `cc-${key}-${tag}@ftth.local`;
    const password = `Cross#${key}123`;
    await ensureMember(pool, { email, password, role, projectId, siteIds });
    return loginAs(ctx, email, password);
  };
  const numbers = await pool.query<{ number: string }>(
    'SELECT number FROM work_orders WHERE project_id = $1',
    [projectId],
  );
  return {
    projectId,
    siteA,
    siteB,
    workOrderNumber: numbers.rows[0]?.number ?? '',
    revisionA,
    generalA,
    ids,
    coords,
    items: order.itemIdsByCode,
    tokens: {
      sup: await member('sup', 'supervisor', [siteA]),
      supB: await member('supb', 'supervisor', [siteB]),
      qc: await member('qc', 'qc'),
      pm: await member('pm', 'pm'),
      contractor: await member('con', 'contractor'),
    },
  };
}

interface Material {
  name: string;
  quantity: string;
  details?: Record<string, unknown>;
}
interface Line {
  item: string;
  quantity: string;
  materials?: Material[];
  odfPorts?: OdfPortRange[];
}
const line = (
  item: string,
  quantity: string,
  materials?: Material[],
  odfPorts?: OdfPortRange[],
): Line => ({
  item,
  quantity,
  ...(materials ? { materials } : {}),
  ...(odfPorts ? { odfPorts } : {}),
});
const m = (name: string, quantity: string, details?: Record<string, unknown>): Material => ({
  name,
  quantity,
  ...(details ? { details } : {}),
});

const device = randomUUID();
/** An update as a phone sends it; `fix` = report the element's own position as the GPS fix. */
async function push(
  element: Element,
  lines: Line[],
  fix: [number, number] | null | 'own' = 'own',
): Promise<OpResult | undefined> {
  const now = new Date().toISOString();
  const at = fix === 'own' ? fx.coords[element] : fix;
  const gps =
    at === null
      ? null
      : await toWgs84(ctx.pool, at[0], at[1]).then(([lon, lat]) => ({
          lon,
          lat,
          accuracyM: 4,
          at: now,
        }));
  const op = {
    kind: 'execution_update.record',
    clientOpId: randomUUID(),
    capturedAt: now,
    payload: {
      featureId: fx.ids[element],
      drawingId: null,
      designRevisionId: element === 'gcab' || element === 'feed' ? fx.generalA : fx.revisionA,
      workType: 'installation',
      lines: lines.map(({ item, ...rest }) => ({
        workOrderItemId: fx.items[item],
        role: 'work',
        performer: { kind: 'self' },
        ...rest,
      })),
      label: null,
      note: null,
      gps,
      photos: [
        {
          photoId: randomUUID(),
          requirementKey: 'general',
          sha256: 'a'.repeat(64),
          sizeBytes: 3000,
          contentType: 'image/jpeg',
          takenAt: now,
          gps: null,
        },
      ],
      acknowledgedWarnings: [],
      workDate: null,
    },
  };
  const res = await as(fx.tokens.sup)(http().post(`/projects/${fx.projectId}/sync/push`)).send({
    deviceId: device,
    ops: [op],
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const [result] = SyncPushResponseSchema.parse(res.body).results as OpResult[];
  return result;
}
async function record(
  element: Element,
  lines: Line[],
  fix: [number, number] | null | 'own' = 'own',
): Promise<string> {
  const result = await push(element, lines, fix);
  expect(result, JSON.stringify(result)).toMatchObject({ outcome: 'applied' });
  return result?.outcome === 'rejected' ? '' : (result?.updateId ?? '');
}

const updates = async () => {
  const res = await as(fx.tokens.qc)(
    http().get(`/projects/${fx.projectId}/execution-updates?limit=100`),
  );
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return UpdateListResponseSchema.parse(res.body).items;
};
const lineOf = async (updateId: string, lineNo: number) => {
  const found = (await updates())
    .find((entry) => entry.id === updateId)
    ?.lines.find((entry) => entry.lineNo === lineNo);
  if (!found) throw new Error('line not listed');
  return found;
};
const decide = async (
  updateId: string,
  lineNo: number,
  decision: 'approve' | 'reject' | 'return',
  reason: string | null = decision === 'approve' ? null : 'r',
) => {
  const { review } = await lineOf(updateId, lineNo);
  const res = await as(fx.tokens.qc)(
    http().post(`/projects/${fx.projectId}/execution-review/decisions`),
  ).send({
    decisions: [
      {
        updateId,
        lineNo,
        decision,
        reason,
        expectedDecisionCount: review?.decisionCount,
        expectedCorrectionCount: review?.correctionCount,
      },
    ],
    confirmAboveWorkOrder: true,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};
const approveAll = async (updateId: string) => {
  const item = (await updates()).find((entry) => entry.id === updateId);
  for (const entry of item?.lines ?? []) await decide(updateId, entry.lineNo, 'approve');
};
const correct = async (
  updateId: string,
  lineNo: number,
  quantity: string,
  materials: (Material & { id: string | null })[],
) => {
  const { review } = await lineOf(updateId, lineNo);
  const res = await as(fx.tokens.sup)(
    http().put(
      `/projects/${fx.projectId}/execution-updates/${updateId}/lines/${lineNo}/correction`,
    ),
  ).send({ quantity, expectedDecisionCount: Math.max(1, review?.decisionCount ?? 0), materials });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

const list = async (token = fx.tokens.qc): Promise<CrossConnectionListResponse['cabinets']> => {
  const res = await as(token)(http().get(`/projects/${fx.projectId}/cross-connection`));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return CrossConnectionListResponseSchema.parse(res.body).cabinets;
};
const cabinetA = async () => {
  const found = (await list()).find((c) => c.siteId === fx.siteA);
  if (!found) throw new Error('cabinet of site A not listed');
  return found;
};
const missingOf = async (boxName: string | null) =>
  (await cabinetA()).missing.filter((entry) => entry.boxName === boxName);

const fileRequest = (siteId: string, cabinet: string, token = fx.tokens.qc) =>
  as(token)(
    http()
      .get(`/projects/${fx.projectId}/cross-connection/${siteId}/sheet.xlsx`)
      .query({ cabinet })
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      }),
  );
/** ADR-089: the values of a cabinet's sheet for the web page. */
const valuesRequest = (siteId: string, cabinet: string, token = fx.tokens.qc) =>
  as(token)(
    http().get(`/projects/${fx.projectId}/cross-connection/${siteId}/sheet`).query({ cabinet }),
  );
const valuesOf = async (siteId = fx.siteA, cabinet = 'K1') => {
  const res = await valuesRequest(siteId, cabinet);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return CrossConnectionSheetResponseSchema.parse(res.body);
};
const sheetOf = async (siteId = fx.siteA, cabinet = 'K1') => {
  const res = await fileRequest(siteId, cabinet);
  expect(res.status).toBe(200);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(res.body as ArrayBuffer);
  const main = book.worksheets[0];
  const missing = book.worksheets[1];
  if (!main || !missing) throw new Error('sheets missing');
  return { main, missing };
};
const near = (value: ExcelJS.CellValue, expected: number) =>
  expect(Math.abs(Number(value) - expected)).toBeLessThan(1e-6);

beforeAll(async () => {
  ctx = await createTestContext(inject('databaseUrl'));
  await loginAs(ctx, ...SEED_LOGINS.admin);
  fx = await createFixture();
}, 180_000);

afterAll(async () => {
  await ctx?.close();
});

describe('scope', () => {
  it('lists the cabinets of the sites the caller may see, 404 for the rest', async () => {
    const all = await list(fx.tokens.qc);
    expect(all.map((c) => [c.siteId, c.cabinetKey]).sort()).toEqual(
      [
        [fx.siteA, 'K1'],
        [fx.siteB, 'K1'],
        [fx.siteB, 'K2'],
      ].sort(),
    );
    expect((await list(fx.tokens.pm)).length).toBe(3);
    expect((await list(fx.tokens.sup)).map((c) => c.siteId)).toEqual([fx.siteA]);
    expect((await list(fx.tokens.supB)).map((c) => c.siteId)).toEqual([fx.siteB, fx.siteB]);
    const a = all.find((c) => c.siteId === fx.siteA);
    expect(a).toMatchObject({ cabinetName: 'k 1', boxCount: 4 });

    const contractor = await as(fx.tokens.contractor)(
      http().get(`/projects/${fx.projectId}/cross-connection`),
    );
    expect(contractor.status).toBe(403);
    expect((await fileRequest(fx.siteA, 'K1', fx.tokens.contractor)).status).toBe(403);
    // A site that is not his is the same as a missing one.
    expect((await fileRequest(fx.siteB, 'K1', fx.tokens.sup)).status).toBe(404);
    expect((await fileRequest(fx.siteA, 'NOPE')).status).toBe(404);
    expect((await fileRequest(randomUUID(), 'K1')).status).toBe(404);
    // ADR-089: the values of the sheet are reached the same way.
    expect((await valuesRequest(fx.siteA, 'K1', fx.tokens.contractor)).status).toBe(403);
    expect((await valuesRequest(fx.siteB, 'K1', fx.tokens.sup)).status).toBe(404);
    expect((await valuesRequest(fx.siteA, 'NOPE')).status).toBe(404);
    expect((await valuesRequest(fx.siteA, ' k 1 ', fx.tokens.sup)).status).toBe(200);
  });

  it('downloads an xlsx with a plain ASCII name; the cabinet key is read folded', async () => {
    const res = await fileRequest(fx.siteA, ' k 1 ', fx.tokens.sup);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain(XLSX_CONTENT_TYPE);
    expect(res.headers['content-disposition']).toContain('cross-connection-K1.xlsx');
    expect(res.headers['content-disposition']).toMatch(/^attachment/);
    const { main, missing } = await sheetOf();
    expect(main.name).toBe('الكروس كونيكشن');
    expect(missing.name).toBe('النواقص');
    expect(main.getCell('A1').value).toBe('الكروس كونكشن – k 1');
  });

  it('has the same missing list on both endpoints and one row per box', async () => {
    const { main, missing } = await sheetOf();
    const a = await cabinetA();
    expect(missing.rowCount).toBe(1 + a.missing.length);
    expect(main.getCell('M8').value).toBe(4);
    expect([14, 15, 16, 17].map((r) => main.getCell(`V${String(r)}`).value)).toEqual([1, 2, 3, 4]);
  });
});

describe('what is recorded and approved', () => {
  const updateIds: string[] = [];
  it('is missing, pending then complete once QC approved the lines', async () => {
    const [lat, lon] = [0, 0];
    expect([lat, lon]).toEqual([0, 0]);
    updateIds.push(
      await record('gcab', [line('CAB', '1', [m(CABINET22, '1', { address: 'Cabinet Street' })])]),
      await record('feed', [
        line('BLOW', '950', [m(ABF36, '950', { drumStart: '4000', drumEnd: '3050' })]),
        line('BUND', '900', [m(BUNDLE, '900', { bundleNo: 7 })]),
      ]),
      await record('gcab', [
        line('SPLIT', '3', [m(LGX8, '3')]),
        line('ODF', '2', [m(ODF36, '1'), m(ODF144, '1')]),
      ]),
      await record('box1', [
        // ADR-085: the supervisor records where the box lands in the cabinet.
        line(
          'BOX',
          '1',
          [m(BOX8, '1', { bundleNo: 1, tubeColour: 'blue', address: 'Street 1' })],
          [{ odf: 2, cassette: 1, from: 1, to: 4 }],
        ),
        line('BLOW', '300', [m(ABF4, '300')]),
        line('BUND', '275', [m(BUNDLE, '275', { bundleNo: 1 })]),
      ]),
    );
    // Recorded, not yet reviewed.
    const pending = await missingOf('Box 1 (k1/1)');
    expect(pending.map((e) => [e.field, e.reason])).toEqual(
      expect.arrayContaining([
        ['box', 'pending_review'],
        ['box_gps', 'pending_review'],
        ['box_cable', 'pending_review'],
      ]),
    );
    expect(pending.every((e) => e.comment === null)).toBe(true);
    expect(pending.find((e) => e.field === 'box')?.workDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await missingOf(null)).map((e) => e.field)).toEqual(
      expect.arrayContaining(['cabinet_gps', 'feeder_cable', 'lgx', 'odf1']),
    );

    for (const id of updateIds) await approveAll(id);
    expect(await missingOf(null)).toEqual([]);
    expect(await missingOf('Box 1 (k1/1)')).toEqual([]);
    expect((await missingOf('Box 2 (k1/2)')).map((e) => e.reason)).toContain('not_recorded');
  });

  it('writes the values of the approved lines into the sheet', async () => {
    const { main, missing } = await sheetOf();
    expect(main.getCell('A8').value).toBe('k 1');
    expect(main.getCell('F8').value).toBe(`Site 1 ${tag}`);
    expect(main.getCell('G8').value).toBe(fx.workOrderNumber);
    const [lon, lat] = await toWgs84(ctx.pool, ...fx.coords.gcab);
    near(main.getCell('J8').value, lat);
    near(main.getCell('K8').value, lon);
    expect(main.getCell('L8').value).toBe('Cabinet Street');
    expect(main.getCell('M8').value).toBe(4);
    expect([18, 19, 20, 21].map((c) => main.getCell(8, c).value)).toEqual([36, 950, 4000, 3050]);
    expect(main.getCell('V8').value).toBe(7);
    expect(main.getCell('W8').value).toBe('1×4way 7/3.5');
    expect(main.getCell('Y8').value).toBe(900);
    expect(main.getCell('AB8').value).toBe('ODF1/C1');
    expect(main.getCell('AC8').value).toBe(36);
    expect(main.getCell('AD8').value).toBe('1:36');
    expect(main.getCell('AE8').value).toBe('3 × 1:8');
    expect(main.getCell('AF8').value).toBe(144);
    // Client columns stay empty.
    for (const address of ['B8', 'C8', 'D8', 'E8', 'H8', 'I8', 'N8', 'O8', 'P8', 'Q8']) {
      expect(main.getCell(address).value).toBeNull();
    }
    const row = (cols: string[]) => cols.map((c) => main.getCell(`${c}14`).value);
    expect(row(['B', 'C', 'D', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U'])).toEqual([
      'k 1',
      null,
      null,
      null,
      1,
      'ODF1/C1',
      1,
      1,
      '1:8',
      1,
      'ODF2/C1',
      1,
      '1-4',
    ]);
    expect(row(['V', 'W', 'X', 'Y', 'AB', 'AC', 'AF', 'AG', 'AH', 'AI'])).toEqual([
      1,
      '8 core + splitter 1:4',
      4,
      'Street 1',
      4,
      300,
      1,
      '1×4way 7/3.5',
      'blue',
      275,
    ]);
    expect(main.getCell('A18').value).toBeNull();
    // Box 2 has nothing recorded: its LGX port follows its number; no ODF2 ports, no cable.
    expect(main.getCell('R15').value).toBe(2);
    expect(main.getCell('S15').value).toBeNull();
    expect((await missingOf('Box 2 (k1/2)')).find((e) => e.field === 'box_ports')).toMatchObject({
      reason: 'not_recorded',
    });
    expect(missing.getCell('A2').value).not.toBe('لا توجد نواقص');
  });

  it('gives the web page the same values as the sheet (ADR-089)', async () => {
    const { main, missing } = await sheetOf();
    const values = await valuesOf();
    expect(values).toMatchObject({ siteId: fx.siteA, cabinetKey: 'K1', cabinetName: 'k 1' });
    near(main.getCell('J8').value, values.cabinet.lat ?? Number.NaN);
    expect(values.cabinet).toMatchObject({
      address: 'Cabinet Street',
      boxCount: 4,
      feeder: { cores: 36, length: '950', start: '4000', end: '3050' },
      feederBundle: { no: 7, type: '1×4way 7/3.5', length: '900' },
      odf1Cassette: 'ODF1/C1',
      odf1Capacity: 36,
      connection: '1:36',
      lgx: '3 × 1:8',
      odf2Capacity: 144,
    });
    expect(values.boxes.map((b) => b.name)).toEqual([
      'Box 1 (k1/1)',
      'Box 2 (k1/2)',
      'Box 3 (k1/3)',
      'Box 4 (k1/4)',
    ]);
    expect(values.boxes[0]).toMatchObject({
      numberText: '1',
      odf1Cassette: 'ODF1/C1',
      lgxCapacity: '1:8',
      odf2Cassette: 'ODF2/C1',
      odf2Port: 1,
      odf2Connection: '1-4',
      type: '8 core + splitter 1:4',
      capacity: 4,
      address: 'Street 1',
      cable: { cores: 4, length: '300' },
      bundle: { no: 1, type: '1×4way 7/3.5', length: '275' },
      tubeColour: 'blue',
    });
    expect(values.boxes[1]).toMatchObject({
      lgxPort: 2,
      odf2Cassette: null,
      cable: { cores: null },
    });
    expect(values.missingCount).toBe(missing.rowCount - 1);
  });
});

describe('review states and corrections', () => {
  it('shows a returned line with the reviewer comment and a rejected one', async () => {
    const boxUpdate = await record('box2', [
      line('BOX', '1', [m(BOX8, '1', { bundleNo: 1, tubeColour: 'red' })]),
    ]);
    const cableUpdate = await record('box2', [line('BLOW', '80', [m(ABF4, '80')])]);
    await decide(boxUpdate, 1, 'return', 'wrong box type');
    await decide(cableUpdate, 1, 'reject', 'cable not blown');
    const entries = await missingOf('Box 2 (k1/2)');
    expect(entries.find((e) => e.field === 'box')).toMatchObject({
      reason: 'returned',
      comment: 'wrong box type',
    });
    expect(entries.find((e) => e.field === 'box')?.workDate).toMatch(/^\d{4}-/);
    expect(entries.find((e) => e.field === 'box_cable')).toMatchObject({
      reason: 'rejected',
      comment: 'cable not blown',
    });
    const { missing } = await sheetOf();
    const texts: string[] = [];
    missing.eachRow((row) => texts.push(String(row.getCell(4).value ?? '')));
    expect(texts).toEqual(expect.arrayContaining(['wrong box type', 'cable not blown']));
  });

  it('uses the corrected quantity of a returned line once it is approved', async () => {
    const id = await record('box4', [line('BLOW', '300', [m(ABF4, '300')])]);
    await decide(id, 1, 'return', 'too long');
    const [material] = (await lineOf(id, 1)).materials;
    await correct(id, 1, '250', [{ id: material?.id ?? null, ...m(ABF4, '250') }]);
    await decide(id, 1, 'approve');
    const { main } = await sheetOf();
    expect(main.getCell('V17').value).toBe(4);
    expect(main.getCell('AB17').value).toBe(4);
    expect(main.getCell('AC17').value).toBe(250);
  });

  it('ignores a material the supervisor took out', async () => {
    const id = await record('box3', [line('BLOW', '100', [m(ABF4, '100')])]);
    await decide(id, 1, 'return', 'wrong');
    await correct(id, 1, '100', []);
    await decide(id, 1, 'approve');
    const entries = await missingOf('Box 3 (k1/3)');
    expect(entries.find((e) => e.field === 'box_cable')).toMatchObject({
      reason: 'not_recorded',
      comment: null,
      workDate: null,
    });
    const { main } = await sheetOf();
    expect(main.getCell('AB16').value).toBeNull();
    expect(main.getCell('AC16').value).toBeNull();
  });
});

describe('ODF ports recorded by hand (ADR-085)', () => {
  const boxLine = (odfPorts: OdfPortRange[]) =>
    line('BOX', '1', [m(BOX8, '1', { bundleNo: 1, tubeColour: 'red' })], odfPorts);

  it('refuses a port another box of the cabinet holds, and writes the recorded ones', async () => {
    expect(await push('box2', [boxLine([{ odf: 2, cassette: 1, from: 3, to: 6 }])])).toMatchObject({
      outcome: 'rejected',
      code: 'ODF_PORTS_TAKEN',
      details: { line: '0', box: 'Box 1 (k1/1)', odf: '2', cassette: '1', port: '3' },
    });
    // The same ports on another ODF, or ports of a rejected record, are free.
    const id = await record('box2', [
      boxLine([
        { odf: 2, cassette: 2, from: 1, to: 4 },
        { odf: 2, cassette: 1, from: 9, to: 12 },
      ]),
    ]);
    await approveAll(id);
    const { main } = await sheetOf();
    expect(['S15', 'T15', 'U15'].map((c) => main.getCell(c).value)).toEqual([
      'ODF2/C1 + ODF2/C2',
      9,
      '9-12 + 1-4',
    ]);
    expect((await missingOf('Box 2 (k1/2)')).some((e) => e.field === 'box_ports')).toBe(false);
    expect((await lineOf(id, 1)).recordsOdfPorts).toBe(true);
  });

  it('changes them on the correction of a returned line, refusing a port another box holds', async () => {
    const id = await record('box3', [boxLine([{ odf: 2, cassette: 3, from: 1, to: 4 }])]);
    await decide(id, 1, 'return', 'wrong cassette');
    const { review } = await lineOf(id, 1);
    const send = (odfPorts: OdfPortRange[]) =>
      as(fx.tokens.sup)(
        http().put(`/projects/${fx.projectId}/execution-updates/${id}/lines/1/correction`),
      ).send({ quantity: '1', expectedDecisionCount: review?.decisionCount, odfPorts });
    const taken = await send([{ odf: 2, cassette: 1, from: 4, to: 4 }]);
    expect(taken.status).toBe(409);
    expect(taken.body.details).toMatchObject({
      reason: 'ODF_PORTS_TAKEN',
      box: 'Box 1 (k1/1)',
      port: '4',
    });
    const moved = await send([{ odf: 2, cassette: 3, from: 5, to: 8 }]);
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect((await lineOf(id, 1)).odfPorts).toEqual([{ odf: 2, cassette: 3, from: 5, to: 8 }]);
    await decide(id, 1, 'approve');
    const { main } = await sheetOf();
    expect(['S16', 'T16', 'U16'].map((c) => main.getCell(c).value)).toEqual(['ODF2/C3', 5, '5-8']);
  });
});

describe('GPS', () => {
  it('takes the fix of the last approved line, and says when it has none', async () => {
    const first = await toWgs84(ctx.pool, E0 + 2, N0);
    const second = await toWgs84(ctx.pool, E0 + 2.5, N0);
    const { main } = await sheetOf();
    near(main.getCell('Z14').value, first[1]);
    near(main.getCell('AA14').value, first[0]);

    // ADR-084: each box installation carries its box material.
    const boxLine = () => line('BOX', '1', [m(BOX8, '1', { bundleNo: 1, tubeColour: 'blue' })]);
    const newer = await record('box1', [boxLine()], [E0 + 2.5, N0]);
    // Not yet approved: the approved one still counts.
    near((await sheetOf()).main.getCell('Z14').value, first[1]);
    await approveAll(newer);
    const after = (await sheetOf()).main;
    near(after.getCell('Z14').value, second[1]);
    near(after.getCell('AA14').value, second[0]);

    const noFix = await record('box1', [boxLine()], null);
    await approveAll(noFix);
    const last = (await sheetOf()).main;
    expect(last.getCell('Z14').value).toBeNull();
    expect((await missingOf('Box 1 (k1/1)')).find((e) => e.field === 'box_gps')).toMatchObject({
      reason: 'no_gps',
    });
    // The box type still comes from its approved box material.
    expect(last.getCell('W14').value).toBe('8 core + splitter 1:4');
  });
});

describe('a newer published revision', () => {
  it('reads boxes and numbers from it and keeps the work recorded on the same features', async () => {
    const pt = ([e, n]: [number, number]) => `POINT(${e} ${n})`;
    const revision = await publishRevision(
      ctx.pool,
      fx.projectId,
      [
        { id: fx.ids.cab, type: 'cabinet', wkt: pt(fx.coords.cab), code: 'k 1', isNew: false },
        { id: fx.ids.box1, type: 'box', wkt: pt(fx.coords.box1), code: 'k1/1', isNew: false },
        { id: fx.ids.box3, type: 'box', wkt: pt(fx.coords.box3), code: 'k1/3', isNew: false },
        { id: fx.ids.box4, type: 'box', wkt: pt(fx.coords.box4), code: 'k1/4', isNew: false },
      ],
      2,
      'secondary',
      { siteId: fx.siteA, publishedAgoSeconds: 0 },
    );
    await setAttrs(revision, {
      [fx.ids.box1]: reading('K1', '1'),
      [fx.ids.box3]: reading('K1', '3'),
      [fx.ids.box4]: reading('K1', '7'),
    });
    const a = await cabinetA();
    expect(a.boxCount).toBe(3);
    const { main } = await sheetOf();
    expect([14, 15, 16].map((r) => main.getCell(`V${String(r)}`).value)).toEqual([1, 3, 7]);
    // Box 1 keeps its recorded type; box 4 keeps its approved cable under its new number.
    expect(main.getCell('W14').value).toBe('8 core + splitter 1:4');
    expect(main.getCell('AC16').value).toBe(250);
    expect(main.getCell('R16').value).toBe(7);
    expect(a.missing.some((e) => e.boxName?.startsWith('Box 2 ') === true)).toBe(false);
  });
});

describe('feeder route', () => {
  it('reports several routes and no route', async () => {
    const cabinets = await list(fx.tokens.supB);
    const k1 = cabinets.find((c) => c.cabinetKey === 'K1');
    const k2 = cabinets.find((c) => c.cabinetKey === 'K2');
    const pairs = (c: typeof k1) =>
      (c?.missing ?? [])
        .filter((e) => e.field === 'feeder_cable' || e.field === 'feeder_bundle')
        .map((e) => [e.field, e.reason]);
    expect(pairs(k1)).toEqual([
      ['feeder_cable', 'several_routes'],
      ['feeder_bundle', 'several_routes'],
    ]);
    expect(pairs(k2)).toEqual([
      ['feeder_cable', 'no_route'],
      ['feeder_bundle', 'no_route'],
    ]);
    expect((await fileRequest(fx.siteB, 'K2', fx.tokens.supB)).status).toBe(200);
  });

  it('finds the one route that ends at the cabinet within 1 m', async () => {
    const { main } = await sheetOf();
    expect(main.getCell('R8').value).toBe(36);
    const a = await cabinetA();
    expect(a.missing.some((e) => e.field === 'feeder_cable')).toBe(false);
  });
});

describe('a box installed without its box material (ADR-088)', () => {
  /** TEST DATA: a record from before ADR-084, approved with no material under its line. */
  async function dropMaterials(updateId: string): Promise<void> {
    const client = await ctx.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL session_replication_role = replica');
      await client.query(
        `DELETE FROM update_material_versions
         WHERE material_id IN (SELECT id FROM update_materials WHERE update_id = $1)`,
        [updateId],
      );
      await client.query('DELETE FROM update_materials WHERE update_id = $1', [updateId]);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  }

  it('says the installation is approved without it, on the page and in the Excel', async () => {
    // Box 4 has only its cable so far; the newer revision above reads it as number 7.
    const boxOf = async () => (await missingOf('Box 7 (k1/4)')).find((e) => e.field === 'box');
    expect(await boxOf()).toMatchObject({ reason: 'not_recorded' });
    const id = await record('box4', [
      line('BOX', '1', [m(BOX8, '1', { bundleNo: 1, tubeColour: 'red' })]),
    ]);
    await approveAll(id);
    await dropMaterials(id);
    expect(await boxOf()).toMatchObject({ reason: 'no_box_material', comment: null });
    const { missing } = await sheetOf();
    const rows: string[] = [];
    missing.eachRow((row) =>
      rows.push([1, 2, 3].map((c) => String(row.getCell(c).value ?? '')).join(' | ')),
    );
    expect(rows).toContain(
      'Box 7 (k1/4) | البوكس (النوع والسعة) | التركيب معتمد بدون مهمة البوكس (النوع والسعة)',
    );
  });
});
