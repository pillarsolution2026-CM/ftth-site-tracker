import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  BLOWING_MAIN_GROUP,
  BOX_MAIN_GROUP,
  CabinetMaterialWarningsResponseSchema,
  OfflineBundleSchema,
  offeredForLine,
  SyncPushResponseSchema,
  UpdateListResponseSchema,
  type InstalledMaterial,
  type OpResult,
} from '@ftth/shared';
import pg from 'pg';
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
 * ADR-066: a works line carries its materials (recording, review, correction, updates list,
 * bundle, cabinet warnings). Real PostGIS; everything recorded goes through the API. Material
 * names are the system's own base list; every other name is a placeholder.
 */
let ctx: TestContext;
const tag = randomUUID().slice(0, 8);
const http = () => request(ctx.app.getHttpServer());
const as = (token: string) => (req: request.Test) => req.set('Authorization', `Bearer ${token}`);

const ABF36 = 'ABF 36';
const ABF144 = 'ABF 144';
const BUNDLE = 'HDPE Microduct Bundles (1x4Microduct 7\\3.5 mm)';
const SPLITTER = 'مقسم اشارة 1:4 فرعه';
const PLC = 'PLC splitter 1:4';
const CORD = 'باتش كورد 2 متر';
const BOX24 = 'بوكس فيبر 24 فرعه بسبلتير 1:4';

/** Contract item code → its works main group (the admin's choice, ADR-048). */
const GROUPS: Record<string, string> = {
  BLOW: BLOWING_MAIN_GROUP,
  BLOW2: BLOWING_MAIN_GROUP,
  BOX: BOX_MAIN_GROUP,
  SPLIT: 'مقسم اشارة',
  BUND: 'بنادل',
};

type Element = 'route' | 'cab' | 'box1' | 'box2' | 'boxOut';

interface Fixture {
  projectId: string;
  contractId: string;
  siteA: string;
  siteB: string;
  revisionId: string;
  revisionB: string;
  drawingId: string;
  elements: Record<Element, string>;
  cabB: string;
  items: Record<string, string>;
  tokens: Record<'sup' | 'sup2' | 'supB' | 'qc' | 'pm' | 'contractor', string>;
  userIds: Record<'sup' | 'sup2' | 'supB' | 'qc' | 'pm' | 'contractor', string>;
}
let fx: Fixture;
let adminToken = '';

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

/** A fresh project: two sites, a Secondary drawing each; cabinet «k 1» with two boxes in site A. */
async function createFixture(): Promise<Fixture> {
  const { pool } = ctx;
  const name = randomUUID().slice(0, 8);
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
  const projectId = await createProjectIn(pool, contract.contractId, `Installed ${name}`);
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
      [id, projectId, order.workOrderId, `Site ${position} ${name}`, position],
    );
    return id;
  };
  const siteA = await site(1);
  const siteB = await site(2);
  const elements = {
    route: randomUUID(),
    cab: randomUUID(),
    box1: randomUUID(),
    box2: randomUUID(),
    boxOut: randomUUID(),
  };
  const point = (n: number) => `POINT(${E0 + n} ${N0})`;
  const revisionId = await publishRevision(
    pool,
    projectId,
    [
      {
        id: elements.route,
        type: 'route',
        wkt: `LINESTRING(${E0} ${N0 + 9}, ${E0 + 9} ${N0 + 9})`,
        isNew: true,
      },
      { id: elements.cab, type: 'cabinet', wkt: point(1), code: 'k 1', isNew: true },
      { id: elements.box1, type: 'box', wkt: point(2), code: 'k1/1', isNew: true },
      { id: elements.box2, type: 'box', wkt: point(3), code: 'k1/2', isNew: true },
      { id: elements.boxOut, type: 'box', wkt: point(4), code: 'x/1', isNew: true },
    ],
    1,
    'secondary',
    { siteId: siteA },
  );
  // Spaces and case are folded: the boxes are of the cabinet drawn «k 1».
  await setAttrs(revisionId, {
    [elements.box1]: { reading: { of: 'box', cabinet: 'K1', number: '1' } },
    [elements.box2]: { reading: { of: 'box', cabinet: ' k1 ', number: '2' } },
    [elements.boxOut]: { reading: { of: 'box', cabinet: null, number: '1' } },
    [elements.route]: { zoneCabinet: null },
  });
  // A cabinet of the same name in site B is another cabinet.
  const cabB = randomUUID();
  const revisionB = await publishRevision(
    pool,
    projectId,
    [{ id: cabB, type: 'cabinet', wkt: point(500), code: 'k 1', isNew: true }],
    1,
    'secondary',
    { siteId: siteB },
  );
  const { rows: drawings } = await pool.query<{ drawing_id: string }>(
    'SELECT drawing_id FROM design_revisions WHERE id = $1',
    [revisionId],
  );
  const member = async (
    key: string,
    role: 'pm' | 'qc' | 'supervisor' | 'contractor',
    siteIds: string[] = [],
  ) => {
    const email = `im-${key}-${name}@ftth.local`;
    const password = `Inst#${key}123`;
    await ensureMember(pool, { email, password, role, projectId, siteIds });
    const { rows } = await pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [
      email,
    ]);
    return { token: await loginAs(ctx, email, password), id: rows[0]?.id ?? '' };
  };
  const members = {
    sup: await member('sup', 'supervisor', [siteA]),
    sup2: await member('sup2', 'supervisor', [siteA]),
    supB: await member('supb', 'supervisor', [siteB]),
    qc: await member('qc', 'qc'),
    pm: await member('pm', 'pm'),
    contractor: await member('con', 'contractor'),
  };
  const pick = <K extends 'token' | 'id'>(key: K) =>
    Object.fromEntries(
      Object.entries(members).map(([who, m]) => [who, m[key]]),
    ) as Fixture['tokens'];
  return {
    projectId,
    contractId: contract.contractId,
    siteA,
    siteB,
    revisionId,
    revisionB,
    drawingId: drawings[0]?.drawing_id ?? '',
    elements,
    cabB,
    items: order.itemIdsByCode,
    tokens: pick('token'),
    userIds: pick('id'),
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
  performer?: object;
}
const line = (item: string, quantity: string, materials?: Material[]): Line => ({
  item,
  quantity,
  ...(materials ? { materials } : {}),
});
const m = (name: string, quantity: string, details?: Record<string, unknown>): Material => ({
  name,
  quantity,
  ...(details ? { details } : {}),
});

/** An op as a phone sends it, on an element of site A, on site B's cabinet or on the drawing. */
function opOf(element: Element | 'cabB' | 'planning', lines: Line[]) {
  const now = new Date().toISOString();
  return {
    kind: 'execution_update.record',
    clientOpId: randomUUID(),
    capturedAt: now,
    payload: {
      featureId:
        element === 'planning' ? null : element === 'cabB' ? fx.cabB : fx.elements[element],
      drawingId: element === 'planning' ? fx.drawingId : null,
      designRevisionId: element === 'cabB' ? fx.revisionB : fx.revisionId,
      workType: 'installation',
      lines: lines.map(({ item, ...rest }) => ({
        workOrderItemId: fx.items[item],
        role: 'work',
        performer: { kind: 'self' },
        ...rest,
      })),
      label: null,
      note: null,
      gps: null,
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
}
const device = randomUUID();
async function push(
  op: ReturnType<typeof opOf>,
  token = fx.tokens.sup,
  deviceId = device,
): Promise<OpResult> {
  const res = await as(token)(http().post(`/projects/${fx.projectId}/sync/push`)).send({
    deviceId,
    ops: [op],
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const [result] = SyncPushResponseSchema.parse(res.body).results;
  if (!result) throw new Error('no result');
  return result;
}
/** Records and returns the update id. */
async function record(
  element: Element | 'cabB' | 'planning',
  lines: Line[],
  by: keyof Fixture['tokens'] = element === 'cabB' ? 'supB' : 'sup',
): Promise<string> {
  const result = await push(opOf(element, lines), fx.tokens[by]);
  expect(result, JSON.stringify(result)).toMatchObject({ outcome: 'applied' });
  return result.outcome === 'rejected' ? '' : result.updateId;
}
const rows = async (query: string, ...values: unknown[]) =>
  (await ctx.pool.query<Record<string, unknown>>(query, values)).rows;
const TABLES = [
  'execution_updates',
  'update_materials',
  'sync_operations',
  'execution_photos',
] as const;
const counts = async () =>
  Promise.all(
    TABLES.map(
      async (table) =>
        (
          await rows(`SELECT count(*)::int AS n FROM ${table} WHERE project_id = $1`, fx.projectId)
        )[0]?.n,
    ),
  );
/** The op is refused with these details, and nothing at all is stored. */
async function refusedOp(
  element: Element | 'planning',
  lines: Line[],
  code: string,
  details: Record<string, string>,
): Promise<void> {
  const before = await counts();
  const op = opOf(element, lines);
  const expected = { clientOpId: op.clientOpId, outcome: 'rejected', code, details };
  expect(await push(op)).toEqual(expected);
  expect(await counts()).toEqual(before);
  expect(
    await rows('SELECT 1 FROM events WHERE payload->>$1 = $2', 'clientOpId', op.clientOpId),
  ).toEqual([]);
}

const list = async (token = fx.tokens.sup) => {
  const res = await as(token)(http().get(`/projects/${fx.projectId}/execution-updates?limit=100`));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return UpdateListResponseSchema.parse(res.body).items;
};
const itemOf = async (updateId: string, token = fx.tokens.sup) => {
  const item = (await list(token)).find((entry) => entry.id === updateId);
  if (!item) throw new Error('update not listed');
  return item;
};
const lineOf = async (updateId: string, lineNo = 1, token = fx.tokens.sup) => {
  const found = (await itemOf(updateId, token)).lines.find((entry) => entry.lineNo === lineNo);
  if (!found) throw new Error('line not listed');
  return found;
};
const materialsOf = async (updateId: string, lineNo = 1) =>
  (await lineOf(updateId, lineNo)).materials;
const quantities = (materials: InstalledMaterial[]) => materials.map((x) => [x.name, x.quantity]);

/** Decides on a line as it is now. */
const decide = async (
  updateId: string,
  lineNo: number,
  decision: 'approve' | 'reject' | 'return',
  reason: string | null = decision === 'approve' ? null : 'r',
) => {
  const { review } = await lineOf(updateId, lineNo, fx.tokens.qc);
  return as(fx.tokens.qc)(http().post(`/projects/${fx.projectId}/execution-review/decisions`)).send(
    {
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
    },
  );
};
const decided = async (...args: Parameters<typeof decide>) => {
  const res = await decide(...args);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

type Sent = Material & { id?: string | null };
const correct = async (
  updateId: string,
  lineNo: number,
  quantity: string,
  materials?: Sent[] | null,
  token = fx.tokens.sup,
  projectId = fx.projectId,
) => {
  const { review } = await lineOf(updateId, lineNo, fx.tokens.qc);
  return as(token)(
    http().put(`/projects/${projectId}/execution-updates/${updateId}/lines/${lineNo}/correction`),
  ).send({
    quantity,
    expectedDecisionCount: Math.max(1, review?.decisionCount ?? 0),
    ...(materials === undefined
      ? {}
      : { materials: materials?.map((x) => ({ id: null, ...x })) ?? null }),
  });
};
const corrected = async (...args: Parameters<typeof correct>) => {
  const res = await correct(...args);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};
const refused = (res: { status: number; body: { details?: unknown } }, expected: object) => {
  expect(res.status, JSON.stringify(res.body)).toBe(409);
  expect(res.body.details).toEqual(expected);
};
const rowCount = async (table: string, updateId: string) =>
  (await rows(`SELECT count(*)::int AS n FROM ${table} WHERE update_id = $1`, updateId))[0]?.n;
const warnings = async (token = fx.tokens.sup) => {
  const res = await as(token)(http().get(`/projects/${fx.projectId}/cabinet-materials`));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return CabinetMaterialWarningsResponseSchema.parse(res.body).cabinets;
};
/** Runs on a project of its own. */
const alone = async (work: () => Promise<void>) => {
  const keep = fx;
  fx = await createFixture();
  try {
    await work();
  } finally {
    fx = keep;
  }
};

beforeAll(async () => {
  ctx = await createTestContext(inject('databaseUrl'));
  adminToken = await loginAs(ctx, ...SEED_LOGINS.admin);
  fx = await createFixture();
}, 180_000);

afterAll(async () => {
  await ctx?.close();
});

describe('recording', () => {
  it('stores the materials of each line in one transaction, frozen, with their event', async () => {
    const op = opOf('route', [
      line('BLOW', '100.5', [
        m(' abf  36', '60.50', { drumStart: '10', drumEnd: '70.5' }),
        m(ABF144, '40'),
      ]),
      line('BLOW2', '5'),
      line('BUND', '40', [m(BUNDLE, '40', { drumStart: '500', drumEnd: '460' })]),
    ]);
    const result = await push(op);
    expect(result).toMatchObject({ outcome: 'applied' });
    const updateId = result.outcome === 'rejected' ? '' : result.updateId;
    const item = await itemOf(updateId);
    expect(item.hasCabinet).toBe(false);
    expect(item.lines.map((l) => [l.mainGroup, l.materialsMissing])).toEqual([
      [BLOWING_MAIN_GROUP, false],
      [BLOWING_MAIN_GROUP, true],
      ['بنادل', false],
    ]);
    const [cables, none, bundles] = item.lines.map((l) => l.materials);
    expect(cables?.map((x) => [x.name, x.unit, x.kind, x.main, x.quantity, x.specs])).toEqual([
      [ABF36, 'متر', 'abf', BLOWING_MAIN_GROUP, '60.5', { cores: '36' }],
      [ABF144, 'متر', 'abf', BLOWING_MAIN_GROUP, '40', { cores: '144' }],
    ]);
    expect(none).toEqual([]);
    expect(bundles).toMatchObject([
      {
        name: BUNDLE,
        details: { drumStart: '500', drumEnd: '460', bundleNo: null },
        versions: [{ versionNo: 1, removed: false, quantity: '40' }],
      },
    ]);
    expect(
      await rows(
        `SELECT v.save_no, v.decision_no, s.saved_by FROM update_material_versions v
         JOIN update_material_saves s ON s.update_id = v.update_id AND s.save_no = v.save_no
         WHERE v.update_id = $1`,
        updateId,
      ),
    ).toEqual(Array(3).fill({ save_no: 1, decision_no: 0, saved_by: fx.userIds.sup }));
    const [event] = await rows(
      "SELECT payload FROM events WHERE entity_id = $1 AND type = 'execution_update.recorded'",
      updateId,
    );
    expect(event?.payload).toMatchObject({
      lines: [
        { materials: cables?.map(({ id }) => ({ id })) },
        {},
        { materials: [{ id: bundles?.[0]?.id, quantity: '40' }] },
      ],
    });

    // A resend is a duplicate and stores nothing; other materials under its id are a reused id.
    const before = await counts();
    expect(await push(op)).toEqual({
      clientOpId: op.clientOpId,
      outcome: 'duplicate',
      updateId,
    });
    const [first, ...others] = op.payload.lines;
    const changed = { ...op.payload, lines: [{ ...first, materials: [] }, ...others] };
    expect(await push({ ...op, payload: changed } as typeof op)).toMatchObject({
      code: 'OP_ID_REUSED',
    });
    expect(await counts()).toEqual(before);
  });

  it('accepts an op without materials as before (an older phone)', async () => {
    for (const l of [line('BLOW', '7'), line('BLOW', '7', [])]) {
      const id = await record('route', [l]);
      expect(await rowCount('update_material_saves', id)).toBe(0);
      expect(await lineOf(id)).toMatchObject({ materials: [], materialsMissing: true });
    }
  });

  it('checks two blowing lines of one item by two performers each against its own cable', async () => {
    const contractorLine = await contractorOn('BLOW');
    const performer = { kind: 'contractor', contractorLineId: contractorLine };
    const lines = (own: string, his: string) => [
      line('BLOW', '4', [m(ABF36, own)]),
      { ...line('BLOW', '6', [m(ABF36, his)]), performer },
    ];
    // Right in total, wrong per line.
    await refusedOp('route', lines('5', '5'), 'CABLE_MISMATCH', {
      line: '0',
      materials: '5',
      works: '4',
    });
    await refusedOp('route', lines('4', '5.9999'), 'CABLE_MISMATCH', {
      line: '1',
      materials: '5.9999',
      works: '6',
    });
    const id = await record('route', lines('4', '6'));
    expect(quantities(await materialsOf(id, 1))).toEqual([[ABF36, '4']]);
    expect(quantities(await materialsOf(id, 2))).toEqual([[ABF36, '6']]);
  });

  it('refuses what is not offered under the line, by its main group and its place', async () => {
    await refusedOp(
      'route',
      [line('BLOW', '1', [m(ABF36, '1')]), line('BUND', '1', [m(BUNDLE, '1'), m(ABF36, '1')])],
      'MATERIAL_NOT_OFFERED',
      { line: '1', index: '1', name: ABF36 },
    );
    for (const [element, name] of [
      ['boxOut', SPLITTER],
      ['boxOut', CORD],
      ['cab', PLC],
      ['route', CORD],
    ] as const) {
      await refusedOp(element, [line('SPLIT', '1', [m(name, '1')])], 'MATERIAL_NOT_OFFERED', {
        line: '0',
        index: '0',
        name,
      });
    }
    await record('boxOut', [line('SPLIT', '1', [m(PLC, '1')])]);
    // Nothing on a «التخطيط» update.
    await refusedOp('planning', [line('BUND', '1', [m(BUNDLE, '1')])], 'MATERIAL_NOT_OFFERED', {
      line: '0',
      index: '0',
      name: BUNDLE,
    });
    expect(await lineOf(await record('planning', [line('BUND', '1')]))).toMatchObject({
      mainGroup: 'بنادل',
      materialsMissing: false,
    });
  });

  it('refuses a wrong detail, a wrong drum and, at the door, half a drum or a material line', async () => {
    const box = { bundleNo: 2, tubeColour: 'red' };
    await refusedOp(
      'box1',
      [line('BOX', '1', [m(BOX24, '1', box)]), line('BUND', '1', [m(BUNDLE, '1')])],
      'MATERIAL_DETAIL_INVALID',
      { line: '1', index: '0', key: 'bundleNo', problem: 'required' },
    );
    await refusedOp(
      'box1',
      [line('BOX', '1', [m(BOX24, '1', { bundleNo: 2 })])],
      'MATERIAL_DETAIL_INVALID',
      {
        line: '0',
        index: '0',
        key: 'tubeColour',
        problem: 'required',
      },
    );
    await refusedOp(
      'route',
      [line('BUND', '1', [m(BUNDLE, '1', { address: 'an address' })])],
      'MATERIAL_DETAIL_INVALID',
      { line: '0', index: '0', key: 'address', problem: 'not_allowed' },
    );
    await refusedOp(
      'route',
      [line('BUND', '1', [m(BUNDLE, '2'), m(BUNDLE, '10.5', { drumStart: '0', drumEnd: '10' })])],
      'DRUM_MISMATCH',
      { line: '0', index: '1', drumLength: '10', quantity: '10.5' },
    );
    const bad = async (lines: Line[]) => {
      const res = await as(fx.tokens.sup)(http().post(`/projects/${fx.projectId}/sync/push`)).send({
        deviceId: device,
        ops: [opOf('route', lines)],
      });
      expect(res.status).toBe(400);
    };
    await bad([line('BUND', '1', [m(BUNDLE, '1', { drumStart: '0', drumEnd: null })])]);
    await bad([line('BUND', '1', [m(BUNDLE, '0')])]);
    await bad([
      {
        ...line('BUND', '1', [m(BUNDLE, '1')]),
        role: 'material',
        performer: null,
      } as unknown as Line,
    ]);

    const id = await record('box1', [
      line('BOX', '1', [m(BOX24, '1', { ...box, address: 'an address' })]),
      line('BUND', '1', [m(BUNDLE, '1', { bundleNo: 1 })]),
    ]);
    expect((await itemOf(id)).hasCabinet).toBe(true);
    expect(await materialsOf(id)).toMatchObject([{ details: { ...box, address: 'an address' } }]);
    // Outside any cabinet the bundle number is optional.
    const outside = await record('boxOut', [line('BUND', '1', [m(BUNDLE, '1')])]);
    expect((await itemOf(outside)).hasCabinet).toBe(false);
  });

  it('refuses a box installation without its box material, at record and correction (ADR-084)', async () => {
    await refusedOp('box1', [line('BOX', '1')], 'BOX_MATERIAL_REQUIRED', { line: '0' });
    const id = await record('box1', [
      line('BOX', '1', [m(BOX24, '1', { bundleNo: 3, tubeColour: 'green' })]),
    ]);
    await decided(id, 1, 'return');
    // The box cannot be taken out of the line; kept as it is (nothing sent) it stays.
    refused(await correct(id, 1, '1', []), { reason: 'BOX_MATERIAL_REQUIRED' });
    await corrected(id, 1, '1');
    expect((await materialsOf(id)).map((x) => x.name)).toEqual([BOX24]);
  });

  it('a refused op does not stop the next one of the batch', async () => {
    const ops = [
      opOf('route', [line('BLOW', '1', [m(ABF36, '2')])]),
      opOf('route', [line('BLOW', '2', [m(ABF36, '2')])]),
    ];
    const res = await as(fx.tokens.sup)(http().post(`/projects/${fx.projectId}/sync/push`)).send({
      deviceId: device,
      ops,
    });
    expect(SyncPushResponseSchema.parse(res.body).results.map((result) => result.outcome)).toEqual([
      'rejected',
      'applied',
    ]);
  });

  it('two sends of the same op at once store it once', async () => {
    const op = opOf('route', [line('BLOW', '2', [m(ABF36, '2')])]);
    const outcomes = (await Promise.all([push(op), push(op)])).map((r) => r.outcome);
    expect(outcomes.sort()).toEqual(['applied', 'duplicate']);
    expect(
      await rows(
        `SELECT 1 FROM update_materials m JOIN execution_updates u ON u.id = m.update_id
         WHERE u.client_op_id = $1`,
        op.clientOpId,
      ),
    ).toHaveLength(1);
  });
});

/** A contractor of the work order with a large quantity on the item; returns his line. */
async function contractorOn(item: string): Promise<string> {
  const client = await ctx.pool.connect();
  try {
    await client.query('BEGIN');
    const one = async (query: string, values: unknown[]) =>
      (await client.query<{ id: string }>(query, values)).rows[0]?.id ?? '';
    const contractor = await one(
      `INSERT INTO contractors (name, contact_name, contact_phone)
       VALUES ($1, 'Contact', '0100000000') RETURNING id`,
      [`Contractor ${randomUUID().slice(0, 8)}`],
    );
    const registration = await one(
      `INSERT INTO contractor_registrations (project_id, work_order_id, contractor_id, registered_on)
       SELECT project_id, work_order_id, $2, '2026-01-01' FROM work_order_items WHERE id = $1
       RETURNING id`,
      [fx.items[item], contractor],
    );
    const id = await one(
      `INSERT INTO contractor_lines (project_id, registration_id, work_order_item_id, quantity)
       VALUES ($1, $2, $3, 5000) RETURNING id`,
      [fx.projectId, registration, fx.items[item]],
    );
    await client.query(
      `INSERT INTO contractor_line_prices (contractor_line_id, effective_from, unit_price)
       VALUES ($1, '2026-01-01', 0)`,
      [id],
    );
    await client.query('COMMIT');
    return id;
  } finally {
    client.release();
  }
}

describe('the contract’s list and the bundle', () => {
  const bundle = async () => {
    const res = await as(fx.tokens.sup)(
      http().get(`/projects/${fx.projectId}/sync/bootstrap?drawingId=${fx.drawingId}`),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return OfflineBundleSchema.parse(res.body);
  };

  it('carries the materials and the elements of a cabinet', async () => {
    const { materials = [], features } = await bundle();
    expect(materials.map((x) => x.name)).toEqual(expect.arrayContaining([ABF36, BOX24, CORD]));
    expect(materials.every((x) => x.state.kind !== null)).toBe(true);
    const names = offeredForLine(materials, 'مقسم اشارة', 'cabinet').map((x) => x.name);
    expect(names).toEqual(expect.arrayContaining([SPLITTER, CORD]));
    const has = Object.fromEntries(features.map((feature) => [feature.id, feature.hasCabinet]));
    expect(has).toEqual({
      [fx.elements.route]: false,
      [fx.elements.cab]: true,
      [fx.elements.box1]: true,
      [fx.elements.box2]: true,
      [fx.elements.boxOut]: false,
    });
  });

  it('takes the contract sheet instead of the base list, and never touches recorded ones', async () => {
    await alone(async () => {
      const id = await record('route', [line('BLOW', '5', [m(ABF36, '5')])]);
      const sheet = randomUUID();
      await ctx.pool.query(
        `INSERT INTO contract_material_sheets
           (id, contract_id, removed, storage_key, file_name, size_bytes, sha256, row_count)
         VALUES ($1, $2, false, $3, 'list.xlsx', 1, repeat('a', 64), 2)`,
        [sheet, fx.contractId, `k/${sheet}`],
      );
      await ctx.pool.query(
        `INSERT INTO contract_material_rows (sheet_id, position, name_key, name, unit)
         VALUES ($1, 1, 'abf 999', 'ABF 999', 'كم'), ($1, 2, 'unread thing', 'unread thing', 'u')`,
        [sheet],
      );
      // Names the system does not read are not in the bundle.
      expect((await bundle()).materials?.map((x) => x.name)).toEqual(['ABF 999']);
      await refusedOp('route', [line('BLOW', '5', [m(ABF36, '5')])], 'MATERIAL_NOT_OFFERED', {
        line: '0',
        index: '0',
        name: ABF36,
      });
      await decided(id, 1, 'return');
      const [recorded] = await materialsOf(id);
      expect((await lineOf(id)).offeredMaterials.map((x) => x.name)).toEqual(['ABF 999']);
      refused(
        await correct(id, 1, '5', [{ id: recorded?.id ?? '', ...m(ABF36, '4') }, m(ABF36, '1')]),
        { reason: 'MATERIAL_NOT_OFFERED', index: '1', name: ABF36 },
      );
      await corrected(id, 1, '5', [{ id: recorded?.id ?? '', ...m('x', '4') }, m('ABF 999', '1')]);
      expect((await materialsOf(id)).map((x) => [x.name, x.unit])).toEqual([
        [ABF36, 'متر'],
        ['ABF 999', 'كم'],
      ]);
    });
  });
});

describe('review and correction', () => {
  it('a material is decided with its line', async () => {
    const id = await record('route', [
      line('BLOW', '10', [m(ABF36, '10')]),
      line('BUND', '3', [m(BUNDLE, '3')]),
    ]);
    const states = async () =>
      (
        await rows(
          'SELECT line_no, status FROM update_material_state WHERE update_id = $1 ORDER BY seq',
          id,
        )
      ).map((row) => row.status);
    expect(await states()).toEqual(['pending', 'pending']);
    await decided(id, 1, 'approve');
    await decided(id, 2, 'reject');
    expect(await states()).toEqual(['approved', 'rejected']);
    await decided(id, 1, 'return');
    expect(await states()).toEqual(['returned', 'rejected']);
    expect(
      await rows(
        `SELECT 1 FROM update_material_decisions x JOIN update_materials m ON m.id = x.material_id
       WHERE m.update_id = $1`,
        id,
      ),
    ).toEqual([]);
  });

  it('changes the blowing and its cable together; the quantity alone is refused', async () => {
    const id = await record('route', [
      line('BLOW', '10', [m(ABF36, '6', { drumStart: '0', drumEnd: '6' }), m(ABF144, '4')]),
      line('BUND', '3', [m(BUNDLE, '3')]),
    ]);
    await decided(id, 1, 'return');
    const [a, b] = (await materialsOf(id)).map((x) => x.id) as [string, string];
    const mismatch = { reason: 'CABLE_MISMATCH', materials: '10', works: '8' };
    refused(await correct(id, 1, '8'), mismatch);
    refused(await correct(id, 1, '8', null), mismatch);
    const keepA = { id: a, ...m(ABF36, '6.0', { drumStart: '0.0', drumEnd: '6' }) };
    refused(await correct(id, 1, '8', [keepA, { id: b, ...m(ABF144, '4') }]), mismatch);
    refused(
      await correct(id, 1, '8', [
        { ...keepA, quantity: '4' },
        { id: b, ...m(ABF144, '4') },
      ]),
      {
        reason: 'DRUM_MISMATCH',
        index: '0',
        drumLength: '6',
        quantity: '4',
      },
    );
    refused(await correct(id, 1, '8', [{ id: a, ...m(ABF36, '8', { address: 'x' }) }]), {
      reason: 'MATERIAL_DETAIL_INVALID',
      index: '0',
      key: 'address',
      problem: 'not_allowed',
    });
    expect((await lineOf(id)).review).toMatchObject({ status: 'returned', quantity: '10' });
    expect(await rowCount('update_material_saves', id)).toBe(1);

    // Ids in another case are the same ids.
    await corrected(id, 1, '8', [keepA, { id: b.toUpperCase(), ...m('any name', '2') }]);
    const now = await lineOf(id);
    expect(now.review).toMatchObject({ status: 'pending', quantity: '8', correctionCount: 1 });
    expect(now.materials).toMatchObject([
      { id: a, name: ABF36, quantity: '6', versions: [{ versionNo: 1 }] },
      { id: b, name: ABF144, quantity: '2', versions: [{ quantity: '4' }, { quantity: '2' }] },
    ]);
    const events = await rows(
      `SELECT type, payload FROM events WHERE payload->>'updateId' = $1
       AND type IN ('execution_update_line.corrected', 'update_materials.saved') ORDER BY id`,
      id,
    );
    expect(events).toMatchObject([
      { type: 'execution_update_line.corrected', payload: { quantityAfter: '8' } },
      {
        type: 'update_materials.saved',
        payload: {
          lineNo: 1,
          saveNo: 2,
          added: [],
          changed: [{ id: b, name: ABF144, quantity: '2' }],
          removed: [],
        },
      },
    ]);
    await decided(id, 1, 'approve');
    // The other line was never touched.
    expect((await materialsOf(id, 2))[0]?.versions).toHaveLength(1);
  });

  it('keeps the materials when none are sent, with no new save', async () => {
    const id = await record('route', [
      line('BUND', '3', [m(BUNDLE, '3')]),
      line('BLOW', '5', [m(ABF36, '5')]),
    ]);
    await decided(id, 1, 'return');
    await decided(id, 2, 'return');
    await corrected(id, 1, '2');
    const [cable] = await materialsOf(id, 2);
    await corrected(id, 2, '5.0', [{ id: cable?.id ?? '', ...m(ABF36, '5.00') }]);
    expect(await rowCount('update_material_saves', id)).toBe(1);
    expect(quantities(await materialsOf(id))).toEqual([[BUNDLE, '3']]);
  });

  it('a material left out is removed, one added enters; a removed or foreign id is refused', async () => {
    const id = await record('route', [
      line('BLOW', '10', [m(ABF36, '10')]),
      line('BUND', '1', [m(BUNDLE, '1')]),
    ]);
    const [cable] = await materialsOf(id);
    const [bundle] = await materialsOf(id, 2);
    await decided(id, 1, 'return');
    for (const foreign of [bundle?.id ?? '', randomUUID()]) {
      const res = await correct(id, 1, '10', [{ id: foreign, ...m(ABF36, '10') }]);
      expect([res.status, res.body.code]).toEqual([400, 'VALIDATION_FAILED']);
    }
    await corrected(id, 1, '9', [m(ABF144, '9')]);
    expect(quantities(await materialsOf(id))).toEqual([[ABF144, '9']]);
    await decided(id, 1, 'return', 'again');
    const gone = await correct(id, 1, '9', [{ id: cable?.id ?? '', ...m(ABF36, '9') }]);
    expect([gone.status, gone.body.code]).toEqual([400, 'VALIDATION_FAILED']);
    // Every material out is accepted: the line has none.
    await corrected(id, 1, '4', []);
    expect(await lineOf(id)).toMatchObject({ materials: [], materialsMissing: true });
    const state = await rows(
      'SELECT removed FROM update_material_state WHERE update_id = $1 AND line_no = 1',
      id,
    );
    expect(state).toEqual([{ removed: true }, { removed: true }]);
    await decided(id, 1, 'approve');
    expect((await lineOf(id)).materialsMissing).toBe(false);
  });

  it('refuses approving a line whose recorded materials do not fit it', async () => {
    const id = await record('route', [line('BLOW', '10'), line('BLOW2', '5')]);
    // Trial data recorded before the rule: the cable of the whole update on its first line.
    await ctx.pool.query(
      `INSERT INTO update_material_saves (project_id, update_id, save_no, saved_by)
       VALUES ($1, $2, 1, $3)`,
      [fx.projectId, id, fx.userIds.sup],
    );
    const material = randomUUID();
    await ctx.pool.query(
      `INSERT INTO update_materials (id, project_id, update_id, line_no, name_key, name, unit, kind,
                                     specs, main_group)
       VALUES ($1, $2, $3, 1, 'abf 36', 'ABF 36', 'u', 'abf', '{"cores":"36"}', $4)`,
      [material, fx.projectId, id, BLOWING_MAIN_GROUP],
    );
    await ctx.pool.query(
      `INSERT INTO update_material_versions
         (material_id, version_no, update_id, save_no, decision_no, quantity)
       VALUES ($1, 1, $2, 1, 0, 15)`,
      [material, id],
    );
    refused(await decide(id, 1, 'approve'), {
      reason: 'CABLE_MISMATCH',
      updateId: id,
      lineNo: 1,
      materials: '15',
      works: '10',
    });
    await decided(id, 2, 'approve');
    await decided(id, 1, 'return');
    refused(await correct(id, 1, '10'), {
      reason: 'CABLE_MISMATCH',
      materials: '15',
      works: '10',
    });
    await corrected(id, 1, '10', [{ id: material, ...m(ABF36, '10') }]);
    await decided(id, 1, 'approve');
  });

  it('accepts one of two corrections at once', async () => {
    const id = await record('route', [line('BLOW', '10', [m(ABF36, '10')])]);
    await decided(id, 1, 'return');
    const results = await Promise.all(
      ['8', '9'].map((quantity) => correct(id, 1, quantity, [m(ABF36, quantity)])),
    );
    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await rowCount('update_material_saves', id)).toBe(2);
  });

  it('is the recording supervisor’s, in his sites, on a returned line', async () => {
    const id = await record('route', [line('BLOW', '10', [m(ABF36, '10')])]);
    const materials = [m(ABF36, '8')];
    const change = (token?: string, projectId?: string) =>
      correct(id, 1, '8', materials, token, projectId);
    // Pending, then approved, then rejected: never.
    refused(await change(), { reason: 'LINE_NOT_RETURNED' });
    await decided(id, 1, 'approve');
    refused(await change(), { reason: 'LINE_NOT_RETURNED' });
    await decided(id, 1, 'reject');
    refused(await change(), { reason: 'LINE_NOT_RETURNED' });
    await decided(id, 1, 'return');
    for (const token of [fx.tokens.sup2, fx.tokens.pm, adminToken]) {
      refused(await change(token), { reason: 'NOT_OWN_LINE' });
    }
    expect((await change(fx.tokens.supB)).status).toBe(404);
    expect((await change(fx.tokens.qc)).status).toBe(403);
    expect([403, 404]).toContain((await change(fx.tokens.contractor)).status);
    const other = await createProjectIn(ctx.pool, fx.contractId, `Installed other ${tag}`);
    expect((await change(adminToken, other)).status).toBe(404);
    expect(await lineOf(id, 1, fx.tokens.sup2)).toMatchObject({
      canCorrect: false,
      offeredMaterials: [],
    });
    const mine = await lineOf(id);
    expect(mine.canCorrect).toBe(true);
    expect(mine.offeredMaterials.map((x) => x.name)).toEqual(
      expect.arrayContaining([ABF36, ABF144]),
    );
    expect(mine.offeredMaterials.every((x) => x.state.main === BLOWING_MAIN_GROUP)).toBe(true);
    await corrected(id, 1, '8', [m(ABF36, '8')]);
    expect((await lineOf(id)).offeredMaterials).toEqual([]);
  });

  it('has no other way in: the separate save, read and review are gone', async () => {
    const id = await record('route', [line('BLOW', '10', [m(ABF36, '10')])]);
    const base = `/projects/${fx.projectId}`;
    for (const [method, path] of [
      ['get', `execution-updates/${id}/materials`],
      ['put', `execution-updates/${id}/materials`],
      ['post', `execution-review/updates/${id}/materials`],
    ] as const) {
      expect((await as(adminToken)(http()[method](`${base}/${path}`)).send({})).status).toBe(404);
    }
    expect((await http().get(`${base}/cabinet-materials`)).status).toBe(401);
    const contractor = as(fx.tokens.contractor)(http().get(`${base}/cabinet-materials`));
    expect([403, 404]).toContain((await contractor).status);
  });
});

describe('patch cords of a cabinet', () => {
  const cab = (splitters: string | null, cords: string | null, quantity = '1') =>
    line('SPLIT', quantity, [
      ...(splitters === null ? [] : [m(SPLITTER, splitters)]),
      ...(cords === null ? [] : [m(CORD, cords)]),
    ]);

  // ADR-084: a box installation carries its box material.
  const boxLine = () => line('BOX', '1', [m(BOX24, '1', { bundleNo: 1, tubeColour: 'red' })]);

  it('holds a cumulative minimum, and warns when a box comes later', async () => {
    await alone(async () => {
      // A box is recorded first: the cabinet is short at once, with nothing of its own recorded.
      const box1 = await record('box1', [boxLine()]);
      expect(await warnings()).toEqual([
        {
          siteId: fx.siteA,
          siteName: expect.any(String),
          cabinetName: 'k 1',
          minimum: '1',
          recorded: '0',
          missing: '1',
        },
      ]);
      expect(await warnings(fx.tokens.supB)).toEqual([]);
      expect(await warnings(fx.tokens.pm)).toHaveLength(1);

      // 2 LGX of this very op + 1 box = 3; nothing of the refused op is stored.
      await refusedOp('cab', [cab('2', '2')], 'PATCH_CORDS_BELOW_MIN', {
        line: '0',
        minimum: '3',
        recorded: '2',
      });
      const splitters = await record('cab', [cab('2', null)]);
      expect(await warnings()).toMatchObject([{ minimum: '3', recorded: '0', missing: '3' }]);
      const first = await record('cab', [cab(null, '3')]);
      expect(await warnings()).toEqual([]);
      // The second update of the same cabinet: the totals run over every update.
      await refusedOp('cab', [line('BUND', '1'), cab('2', '1')], 'PATCH_CORDS_BELOW_MIN', {
        line: '1',
        minimum: '5',
        recorded: '4',
      });
      const second = await record('cab', [cab('1', '1')]);

      // A second box comes later (recorded twice: one box): a warning, nothing refused.
      await record('box2', [boxLine()]);
      await record('box2', [boxLine()]);
      expect(await warnings()).toMatchObject([{ minimum: '5', recorded: '4', missing: '1' }]);

      // A correction that touches the cords is asked for the minimum; another one is not.
      await decided(second, 1, 'return');
      const [splitter, cord] = (await materialsOf(second)).map((x) => x.id) as [string, string];
      const resend = (quantity: string) => [
        { id: splitter, ...m(SPLITTER, '1') },
        { id: cord, ...m(CORD, quantity) },
      ];
      refused(await correct(second, 1, '1', resend('1.5')), {
        reason: 'PATCH_CORDS_BELOW_MIN',
        minimum: '5',
        recorded: '4.5',
      });
      refused(await correct(second, 1, '1', resend('1').slice(0, 1)), {
        reason: 'PATCH_CORDS_BELOW_MIN',
        minimum: '5',
        recorded: '3',
      });
      expect((await lineOf(second)).review?.status).toBe('returned');
      await corrected(second, 1, '1', resend('1.0'));
      await decided(second, 1, 'return', 'again');
      await corrected(second, 1, '1', resend('7'));
      expect(await warnings()).toEqual([]);

      // QC rejects the line: its splitter and its cords are out.
      await decided(second, 1, 'reject');
      expect(await warnings()).toMatchObject([{ minimum: '4', recorded: '3', missing: '1' }]);
      // Taking the last cord of the cabinet out is accepted.
      await decided(first, 1, 'return');
      await corrected(first, 1, '1', []);
      expect(await warnings()).toMatchObject([{ minimum: '4', recorded: '0', missing: '4' }]);
      // A rejected BOX line frees its box, a rejected splitter line its inputs.
      await decided(box1, 1, 'reject');
      await decided(splitters, 1, 'reject');
      expect(await warnings()).toMatchObject([{ minimum: '1', missing: '1' }]);
    });
  });

  it('keeps the cabinet of the same name in another site apart', async () => {
    await alone(async () => {
      await record('box1', [boxLine()]);
      await record('cabB', [cab('1', null)]);
      expect((await warnings(fx.tokens.pm)).map((c) => [c.siteId, c.missing])).toEqual([
        [fx.siteA, '1'],
        [fx.siteB, '1'],
      ]);
    });
  });

  it('counts two ops on one cabinet at once one after the other', async () => {
    await alone(async () => {
      const results = await Promise.all([
        push(opOf('cab', [cab('1', '1')]), fx.tokens.sup, randomUUID()),
        push(opOf('cab', [cab('1', '1')]), fx.tokens.sup, randomUUID()),
      ]);
      expect(results.map((r) => r.outcome)).toEqual(['applied', 'applied']);
      expect(await warnings()).toEqual([]);
    });
  });
});

describe('storage', () => {
  it('keeps every table append-only', async () => {
    const id = await record('route', [line('BUND', '1', [m(BUNDLE, '1')])]);
    const [material] = await materialsOf(id);
    for (const [table, column, set, value] of [
      ['update_materials', 'id', "name = 'x'", material?.id],
      ['update_materials', 'id', 'line_no = 2', material?.id],
      ['update_material_saves', 'update_id', 'save_no = 9', id],
      ['update_material_versions', 'material_id', 'quantity = 9', material?.id],
    ]) {
      await expect(
        ctx.pool.query(`UPDATE ${table} SET ${set} WHERE ${column} = $1`, [value]),
      ).rejects.toThrow(/append-only/);
      await expect(
        ctx.pool.query(`DELETE FROM ${table} WHERE ${column} = $1`, [value]),
      ).rejects.toThrow(/append-only/);
      await expect(ctx.pool.query(`TRUNCATE ${table} CASCADE`)).rejects.toThrow(/append-only/);
    }
  });

  it('migration 0041 gives the rows of 0039 to the first work line and its status', async () => {
    const dir = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
    const files = readdirSync(dir)
      .filter((file) => file.endsWith('.sql'))
      .sort();
    const name = `mig0041_${tag}`;
    const url = new URL(inject('databaseUrl'));
    url.pathname = `/${name}`;
    await ctx.pool.query(`CREATE DATABASE ${name}`);
    const client = new pg.Client({ connectionString: url.toString() });
    await client.connect();
    try {
      const apply = async (file: string) => {
        await client.query('BEGIN');
        await client.query(readFileSync(`${dir}/${file}`, 'utf8'));
        await client.query('COMMIT');
      };
      for (const file of files.filter((f) => f < '0041')) await apply(file);
      const [project, update, user, material] = Array.from({ length: 4 }, () => randomUUID());
      await client.query('SET session_replication_role = replica');
      for (const [lineNo, role, performer] of [
        [1, 'material', null],
        [2, 'work', 'self'],
        [3, 'work', 'self'],
      ]) {
        await client.query(
          `INSERT INTO execution_update_lines
             (update_id, project_id, line_no, role, work_order_item_id, quantity, performer)
           VALUES ($1, $2, $3, $4, $5, 10, $6)`,
          [update, project, lineNo, role, randomUUID(), performer],
        );
      }
      await client.query(
        `INSERT INTO update_materials (id, project_id, update_id, name_key, name, unit, kind, specs, main_group)
         VALUES ($1, $2, $3, 'n', 'n', 'u', 'abf', '{}', 'g')`,
        [material, project, update],
      );
      await client.query(
        `INSERT INTO update_material_saves (project_id, update_id, save_no, saved_by)
         VALUES ($1, $2, 1, $3)`,
        [project, update, user],
      );
      await client.query(
        `INSERT INTO update_material_versions
           (material_id, version_no, update_id, save_no, decision_no, quantity)
         VALUES ($1, 1, $2, 1, 0, 10)`,
        [material, update],
      );
      // Its own decision of 7-B is history and no longer read.
      await client.query(
        `INSERT INTO update_material_decisions
           (material_id, decision_no, version_no, decision, decided_by)
         VALUES ($1, 1, 1, 'approve', $2)`,
        [material, user],
      );
      await client.query(
        `INSERT INTO execution_line_decisions
           (project_id, update_id, line_no, decision_no, decision, reason, decided_by, decided_at)
         VALUES ($1, $2, 2, 1, 'reject', 'r', $3, now())`,
        [project, update, user],
      );
      await client.query('SET session_replication_role = origin');
      await apply('0041_line_materials.sql');
      const { rows: after } = await client.query(
        'SELECT id, line_no, status, quantity::text, removed FROM update_material_state',
      );
      expect(after).toEqual([
        { id: material, line_no: 2, status: 'rejected', quantity: '10.0000', removed: false },
      ]);
      await expect(client.query('UPDATE update_materials SET line_no = 3')).rejects.toThrow(
        /append-only/,
      );
      await expect(
        client.query(
          `INSERT INTO update_materials
             (id, project_id, update_id, line_no, name_key, name, unit, kind, specs, main_group)
           VALUES ($1, $2, $3, 9, 'n', 'n', 'u', 'abf', '{}', 'g')`,
          [randomUUID(), project, update],
        ),
      ).rejects.toThrow(/foreign key/);
    } finally {
      await client.end();
      await ctx.pool.query(`DROP DATABASE ${name}`);
    }
  }, 120_000);
});
