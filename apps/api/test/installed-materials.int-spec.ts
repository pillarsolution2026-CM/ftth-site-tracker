import { randomUUID } from 'node:crypto';
import {
  BLOWING_MAIN_GROUP,
  BOX_MAIN_GROUP,
  CabinetMaterialWarningsResponseSchema,
  UpdateListResponseSchema,
  UpdateMaterialsResponseSchema,
  type UpdateMaterialsResponse,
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
 * ADR-065 part 7-B: materials installed with the recorded works. Real PostGIS; updates are written
 * with SQL (as in line-review.int-spec.ts), everything else goes through the API. Material names
 * are the system's own base list; every other name is a placeholder.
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

const TYPES = { route: 'route', cab: 'cabinet', box1: 'box', box2: 'box', boxOut: 'box' } as const;
type Element = keyof typeof TYPES;

interface Fixture {
  projectId: string;
  contractId: string;
  siteA: string;
  siteB: string;
  revisionId: string;
  revisionB: string;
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
    elements,
    cabB,
    items: order.itemIdsByCode,
    tokens: pick('token'),
    userIds: pick('id'),
  };
}

/** An update recorded on an element of site A (or on site B's cabinet), by `by`. */
async function makeUpdate(
  element: Element | 'cabB',
  lines: [code: string, quantity: string][],
  by: keyof Fixture['userIds'] = element === 'cabB' ? 'supB' : 'sup',
): Promise<string> {
  const op = randomUUID();
  const userId = fx.userIds[by];
  await ctx.pool.query(
    `INSERT INTO sync_operations (client_op_id, project_id, user_id, device_id, kind, payload_sha256, result)
     VALUES ($1, $2, $3, $4, 'execution_update.record', repeat('a', 64), '{}')`,
    [op, fx.projectId, userId, randomUUID()],
  );
  const { rows } = await ctx.pool.query<{ id: string }>(
    `INSERT INTO execution_updates (project_id, client_op_id, feature_id, feature_type,
                                    design_revision_id, work_type, user_id, device_id, captured_at,
                                    work_date)
     VALUES ($1, $2, $3, $4, $5, 'installation', $6, $7, now(), '2026-11-20') RETURNING id`,
    [
      fx.projectId,
      op,
      element === 'cabB' ? fx.cabB : fx.elements[element],
      element === 'cabB' ? 'cabinet' : TYPES[element],
      element === 'cabB' ? fx.revisionB : fx.revisionId,
      userId,
      randomUUID(),
    ],
  );
  const updateId = rows[0]?.id ?? '';
  let lineNo = 0;
  for (const [code, quantity] of lines) {
    lineNo += 1;
    await ctx.pool.query(
      `INSERT INTO execution_update_lines
         (update_id, project_id, line_no, role, work_order_item_id, quantity, performer)
       VALUES ($1, $2, $3, 'work', $4, $5, 'self')`,
      [updateId, fx.projectId, lineNo, fx.items[code], quantity],
    );
  }
  return updateId;
}

const decideWork = async (
  updateId: string,
  lineNo: number,
  decision: 'approve' | 'reject' | 'return',
  counts: [number, number] = [0, 0],
) => {
  const res = await as(fx.tokens.qc)(
    http().post(`/projects/${fx.projectId}/execution-review/decisions`),
  ).send({
    decisions: [
      {
        updateId,
        lineNo,
        decision,
        reason: decision === 'approve' ? null : 'r',
        expectedDecisionCount: counts[0],
        expectedCorrectionCount: counts[1],
      },
    ],
    confirmAboveWorkOrder: true,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

const correctWork = async (updateId: string, lineNo: number, quantity: string) => {
  const res = await as(fx.tokens.sup)(
    http().put(
      `/projects/${fx.projectId}/execution-updates/${updateId}/lines/${lineNo}/correction`,
    ),
  ).send({ quantity, dimensions: null, note: null, expectedDecisionCount: 1 });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

const path = (updateId: string, projectId = fx.projectId) =>
  `/projects/${projectId}/execution-updates/${updateId}/materials`;
const getRaw = (updateId: string, token = fx.tokens.sup, projectId = fx.projectId) =>
  as(token)(http().get(path(updateId, projectId)));
const parsed = (res: { status: number; body: unknown }): UpdateMaterialsResponse => {
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return UpdateMaterialsResponseSchema.parse(res.body);
};
const get = async (updateId: string, token = fx.tokens.sup) =>
  parsed(await getRaw(updateId, token));

interface Line {
  id?: string | null;
  name: string;
  quantity: string;
  details?: Record<string, unknown>;
}
const save = (
  updateId: string,
  expectedVersion: number,
  lines: Line[],
  token = fx.tokens.sup,
  projectId = fx.projectId,
) =>
  as(token)(http().put(path(updateId, projectId))).send({
    expectedVersion,
    lines: lines.map((l) => ({ id: null, details: {}, ...l })),
  });
const review = (
  updateId: string,
  expectedVersion: number,
  decisions: { id: string; decision: string; reason?: string }[],
  token = fx.tokens.qc,
  projectId = fx.projectId,
) =>
  as(token)(
    http().post(`/projects/${projectId}/execution-review/updates/${updateId}/materials`),
  ).send({ expectedVersion, decisions });

const refused = (res: { status: number; body: { details?: unknown } }, expected: object) => {
  expect(res.status, JSON.stringify(res.body)).toBe(409);
  expect(res.body.details).toMatchObject(expected);
};
const idOf = (state: UpdateMaterialsResponse, index = 0): string => state.lines[index]?.id ?? '';
const rowCount = async (table: string, where: string, value: string): Promise<number> =>
  (
    await ctx.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM ${table} WHERE ${where} = $1`,
      [value],
    )
  ).rows[0]?.n ?? 0;
const warnings = async (token = fx.tokens.sup) => {
  const res = await as(token)(http().get(`/projects/${fx.projectId}/cabinet-materials`));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return CabinetMaterialWarningsResponseSchema.parse(res.body).cabinets;
};

beforeAll(async () => {
  ctx = await createTestContext(inject('databaseUrl'));
  adminToken = await loginAs(ctx, ...SEED_LOGINS.admin);
  fx = await createFixture();
}, 180_000);

afterAll(async () => {
  await ctx?.close();
});

describe('recording and reviewing', () => {
  it('records, reads, changes, removes and reviews; every step is evented', async () => {
    const id = await makeUpdate('route', [
      ['BLOW', '100.5'],
      ['BUND', '40'],
    ]);
    expect(await get(id)).toMatchObject({
      version: 0,
      canEdit: true,
      canReview: false,
      hasCabinet: false,
      lines: [],
      blowingQuantity: '100.5',
      cableMismatch: null,
      patchCords: null,
    });

    // Two capacities together equal the blowing; the name is matched by its key.
    const first = parsed(
      await save(id, 0, [
        { name: ' abf  36', quantity: '60.50', details: { drumStart: '10', drumEnd: '70.5' } },
        { name: ABF144, quantity: '40' },
        { name: BUNDLE, quantity: '40', details: { drumStart: '500', drumEnd: '460' } },
      ]),
    );
    expect(first.version).toBe(1);
    expect(first.lines.map((l) => [l.name, l.unit, l.kind, l.main, l.quantity, l.status])).toEqual([
      [ABF36, 'متر', 'abf', BLOWING_MAIN_GROUP, '60.5', 'pending'],
      [ABF144, 'متر', 'abf', BLOWING_MAIN_GROUP, '40', 'pending'],
      [BUNDLE, 'متر', 'bundle', 'بنادل', '40', 'pending'],
    ]);
    expect(first.lines[0]).toMatchObject({
      specs: { cores: '36' },
      details: { drumStart: '10', drumEnd: '70.5', bundleNo: null },
      versions: [{ versionNo: 1, removed: false }],
      decisions: [],
    });

    // Nothing changed: no save row, same version. An existing line keeps its recorded name.
    const sent = first.lines.map((l) => ({
      id: l.id.toUpperCase(),
      name: 'anything',
      quantity: `${l.quantity}${l.quantity.includes('.') ? '0' : '.0'}`,
      details: l.details,
    }));
    expect(parsed(await save(id, 1, sent)).version).toBe(1);
    expect(await rowCount('update_material_saves', 'update_id', id)).toBe(1);

    // The bundle is taken out, the first cable split differently.
    const second = parsed(
      await save(id, 1, [
        { id: idOf(first, 0), name: ABF36, quantity: '50.5' },
        { id: idOf(first, 1), name: ABF144, quantity: '50' },
      ]),
    );
    expect(second.version).toBe(2);
    expect(second.lines.map((l) => [l.name, l.quantity, l.versions.length])).toEqual([
      [ABF36, '50.5', 2],
      [ABF144, '50', 2],
    ]);

    const reviewed = parsed(
      await review(id, 2, [
        { id: idOf(second, 0), decision: 'approve' },
        { id: idOf(second, 1), decision: 'return', reason: 'look again' },
      ]),
    );
    expect(reviewed).toMatchObject({
      version: 4,
      canEdit: false,
      canReview: true,
      offered: [],
      lines: [
        { status: 'approved', reason: null, decisions: [{ decisionNo: 1, decision: 'approve' }] },
        { status: 'returned', reason: 'look again' },
      ],
    });

    const { rows } = await ctx.pool.query<{ type: string; payload: Record<string, unknown> }>(
      `SELECT type, payload FROM events WHERE payload ->> 'updateId' = $1
       AND type LIKE 'update_material%' ORDER BY id`,
      [id],
    );
    expect(rows.map((r) => r.type)).toEqual([
      'update_materials.saved',
      'update_materials.saved',
      'update_material.decided',
      'update_material.decided',
    ]);
    expect(rows[1]?.payload).toMatchObject({
      saveNo: 2,
      added: [],
      changed: [{ name: ABF36, quantity: '50.5' }, { name: ABF144 }],
      removed: [{ name: BUNDLE, quantity: '40' }],
    });
    expect(rows[3]?.payload).toMatchObject({
      decisionNo: 1,
      versionNo: 2,
      decision: 'return',
      reason: 'look again',
      previousStatus: 'pending',
      quantity: '50',
    });
  });

  it('returned → saved unchanged → pending; approved and rejected lines are locked', async () => {
    const id = await makeUpdate('route', [['BUND', '1']]);
    const state = parsed(
      await save(id, 0, [
        { name: BUNDLE, quantity: '1' },
        { name: BUNDLE, quantity: '2' },
        { name: BUNDLE, quantity: '3' },
      ]),
    );
    const [a, b, c] = state.lines.map((l) => l.id) as [string, string, string];
    parsed(
      await review(id, 1, [
        { id: a, decision: 'return', reason: 'r' },
        { id: b, decision: 'approve' },
        { id: c, decision: 'reject', reason: 'no' },
      ]),
    );
    for (const locked of [b, c]) {
      refused(
        await save(id, 4, [
          { id: a, name: BUNDLE, quantity: '1' },
          { id: locked, name: BUNDLE, quantity: '9' },
        ]),
        { reason: 'LINE_LOCKED', index: 1 },
      );
    }
    const saved = parsed(await save(id, 4, [{ id: a, name: BUNDLE, quantity: '1' }]));
    expect(saved).toMatchObject({
      version: 5,
      lines: [
        { status: 'pending', versions: [{ versionNo: 1 }, { versionNo: 2 }] },
        { status: 'approved' },
        { status: 'rejected' },
      ],
    });
    // Pending again: approving needs no reason, and an unchanged save writes nothing.
    expect(parsed(await save(id, 5, [{ id: a, name: BUNDLE, quantity: '1.0' }])).version).toBe(5);
    expect(parsed(await review(id, 5, [{ id: a, decision: 'approve' }])).version).toBe(6);
  });

  it('asks for a reason to change a decision, refuses the same one and lines not there', async () => {
    const id = await makeUpdate('route', [['BUND', '1']]);
    const other = await makeUpdate('route', [['BUND', '1']]);
    const line = idOf(parsed(await save(id, 0, [{ name: BUNDLE, quantity: '1' }])));
    const foreign = idOf(parsed(await save(other, 0, [{ name: BUNDLE, quantity: '1' }])));
    refused(await review(id, 1, [{ id: foreign, decision: 'approve' }]), { reason: 'LINE_LOCKED' });
    refused(await save(id, 1, [{ id: foreign, name: BUNDLE, quantity: '1' }]), {
      reason: 'LINE_LOCKED',
    });
    parsed(await review(id, 1, [{ id: line, decision: 'approve' }]));
    refused(await review(id, 2, [{ id: line, decision: 'approve' }]), { reason: 'SAME_DECISION' });
    parsed(await review(id, 2, [{ id: line, decision: 'reject', reason: 'r' }]));
    refused(await review(id, 3, [{ id: line, decision: 'approve' }]), {
      reason: 'REASON_REQUIRED',
    });
    expect((await review(id, 3, [{ id: line, decision: 'return' }])).status).toBe(400);
    expect(
      (
        await review(id, 3, [
          { id: line, decision: 'approve', reason: 'r' },
          { id: line.toUpperCase(), decision: 'reject', reason: 'r' },
        ])
      ).status,
    ).toBe(400);
    expect(
      parsed(await review(id, 3, [{ id: line, decision: 'approve', reason: 'ok' }])).lines[0],
    ).toMatchObject({ status: 'approved', decisions: [{}, {}, { reason: 'ok' }] });

    // A removed line is not a line any more.
    const gone = await makeUpdate('route', [['BUND', '1']]);
    const removed = idOf(parsed(await save(gone, 0, [{ name: BUNDLE, quantity: '1' }])));
    expect(parsed(await save(gone, 1, [])).lines).toEqual([]);
    refused(await review(gone, 2, [{ id: removed, decision: 'approve' }]), {
      reason: 'LINE_LOCKED',
    });
    refused(await save(gone, 2, [{ id: removed, name: BUNDLE, quantity: '1' }]), {
      reason: 'LINE_LOCKED',
    });
  });

  it('refuses a stale version on both writes', async () => {
    const id = await makeUpdate('route', [['BUND', '1']]);
    const line = idOf(parsed(await save(id, 0, [{ name: BUNDLE, quantity: '1' }])));
    refused(await save(id, 0, []), { reason: 'MATERIALS_CHANGED' });
    refused(await review(id, 0, [{ id: line, decision: 'approve' }]), {
      reason: 'MATERIALS_CHANGED',
    });
    // A decision moves the version too.
    parsed(await review(id, 1, [{ id: line, decision: 'return', reason: 'r' }]));
    refused(await save(id, 1, []), { reason: 'MATERIALS_CHANGED' });
  });

  it('accepts one of two concurrent saves', async () => {
    const id = await makeUpdate('route', [['BUND', '1']]);
    const results = await Promise.all(
      ['1', '2', '3'].map((quantity) => save(id, 0, [{ name: BUNDLE, quantity }])),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(await rowCount('update_material_saves', 'update_id', id)).toBe(1);
    expect(await rowCount('update_materials', 'update_id', id)).toBe(1);
  });

  it('keeps every table append-only', async () => {
    const id = await makeUpdate('route', [['BUND', '1']]);
    const line = idOf(parsed(await save(id, 0, [{ name: BUNDLE, quantity: '1' }])));
    parsed(await review(id, 1, [{ id: line, decision: 'approve' }]));
    for (const [table, column, set, value] of [
      ['update_materials', 'id', "name = 'x'", line],
      ['update_material_saves', 'update_id', 'save_no = 9', id],
      ['update_material_versions', 'material_id', 'quantity = 9', line],
      ['update_material_decisions', 'material_id', "reason = 'x'", line],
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
});

describe('who may do what', () => {
  it('saves only the own update, inside the own sites', async () => {
    const id = await makeUpdate('route', [['BUND', '1']]);
    const line = { name: BUNDLE, quantity: '1' };
    // Another supervisor of the same site reads it and cannot save it.
    expect(await get(id, fx.tokens.sup2)).toMatchObject({ canEdit: false, offered: [] });
    refused(await save(id, 0, [line], fx.tokens.sup2), { reason: 'NOT_OWN_UPDATE' });
    refused(await save(id, 0, [line], fx.tokens.pm), { reason: 'NOT_OWN_UPDATE' });
    refused(await save(id, 0, [line], adminToken), { reason: 'NOT_OWN_UPDATE' });
    // Another site: it does not exist for him, like an unknown id.
    for (const updateId of [id, randomUUID()]) {
      expect((await getRaw(updateId, fx.tokens.supB)).status).toBe(404);
      expect((await save(updateId, 0, [line], fx.tokens.supB)).status).toBe(404);
    }
    // QC reads and decides, never saves; a supervisor never decides.
    expect(await get(id, fx.tokens.qc)).toMatchObject({ canEdit: false, canReview: true });
    expect((await save(id, 0, [line], fx.tokens.qc)).status).toBe(403);
    const material = idOf(parsed(await save(id, 0, [line])));
    const approve = [{ id: material, decision: 'approve' }];
    expect((await review(id, 1, approve, fx.tokens.sup)).status).toBe(403);
    // A contractor account and an anonymous caller are refused everywhere.
    const con = fx.tokens.contractor;
    const answers = [
      await getRaw(id, con),
      await save(id, 1, [line], con),
      await review(id, 1, approve, con),
      await as(con)(http().get(`/projects/${fx.projectId}/cabinet-materials`)),
    ];
    for (const res of answers) expect([403, 404]).toContain(res.status);
    expect((await http().get(path(id))).status).toBe(401);
    expect((await http().get(`/projects/${fx.projectId}/cabinet-materials`)).status).toBe(401);
    // PM and admin decide.
    expect(parsed(await review(id, 1, approve, fx.tokens.pm)).lines[0]?.status).toBe('approved');
    expect(
      parsed(await review(id, 2, [{ id: material, decision: 'reject', reason: 'r' }], adminToken))
        .lines[0]?.status,
    ).toBe('rejected');
  });

  it('lets a pm save the update he recorded himself', async () => {
    const id = await makeUpdate('route', [['BUND', '1']], 'pm');
    const saved = parsed(await save(id, 0, [{ name: BUNDLE, quantity: '1' }], fx.tokens.pm));
    expect(saved).toMatchObject({ canEdit: true, canReview: true });
    refused(await save(id, 1, [], fx.tokens.sup), { reason: 'NOT_OWN_UPDATE' });
  });

  it('never reaches an update through another project', async () => {
    const id = await makeUpdate('route', [['BUND', '1']]);
    const line = idOf(parsed(await save(id, 0, [{ name: BUNDLE, quantity: '1' }])));
    const other = await createProjectIn(ctx.pool, fx.contractId, `Installed other ${tag}`);
    expect((await getRaw(id, adminToken, other)).status).toBe(404);
    expect((await save(id, 1, [], adminToken, other)).status).toBe(404);
    expect(
      (await review(id, 1, [{ id: line, decision: 'approve' }], adminToken, other)).status,
    ).toBe(404);
    // Not a member of the other project.
    expect([403, 404]).toContain((await getRaw(id, fx.tokens.sup, other)).status);
    expect((await getRaw('not-a-uuid')).status).toBe(400);
  });
});

describe('what is offered', () => {
  const names = async (id: string) => (await get(id)).offered.map((o) => o.name);

  it('follows the works main groups of the lines that are not rejected', async () => {
    const id = await makeUpdate('route', [
      ['BLOW', '5'],
      ['BUND', '5'],
    ]);
    const offered = await names(id);
    expect(offered).toEqual(expect.arrayContaining([ABF36, ABF144, BUNDLE]));
    expect(offered).not.toContain('ODF 36');
    expect(offered).not.toContain(BOX24);
    refused(await save(id, 0, [{ name: 'ODF 36', quantity: '1' }]), {
      reason: 'MATERIAL_NOT_OFFERED',
      name: 'ODF 36',
    });
    await decideWork(id, 2, 'reject');
    expect(await names(id)).not.toContain(BUNDLE);
    refused(await save(id, 0, [{ name: BUNDLE, quantity: '1' }]), {
      reason: 'MATERIAL_NOT_OFFERED',
    });
  });

  it('gives a splitter and a patch cord by the place', async () => {
    const onCabinet = await names(await makeUpdate('cab', [['SPLIT', '1']]));
    expect(onCabinet).toEqual(expect.arrayContaining([SPLITTER, CORD]));
    expect(onCabinet).not.toContain(PLC);
    const onBox = await names(await makeUpdate('boxOut', [['SPLIT', '1']]));
    expect(onBox).toContain(PLC);
    expect(onBox).not.toContain(SPLITTER);
    expect(onBox).not.toContain(CORD);
    expect(await names(await makeUpdate('route', [['SPLIT', '1']]))).toEqual([]);
  });

  it('takes the contract sheet instead of the base list, and never touches recorded lines', async () => {
    const keep = fx;
    fx = await createFixture();
    try {
      const id = await makeUpdate('route', [['BLOW', '5']]);
      const line = idOf(parsed(await save(id, 0, [{ name: ABF36, quantity: '5' }])));
      const sheet = randomUUID();
      await ctx.pool.query(
        `INSERT INTO contract_material_sheets
           (id, contract_id, removed, storage_key, file_name, size_bytes, sha256, row_count)
         VALUES ($1, $2, false, $3, 'list.xlsx', 1, repeat('a', 64), 1)`,
        [sheet, fx.contractId, `k/${sheet}`],
      );
      await ctx.pool.query(
        `INSERT INTO contract_material_rows (sheet_id, position, name_key, name, unit)
         VALUES ($1, 1, 'abf 999', 'ABF 999', 'كم')`,
        [sheet],
      );
      expect(await names(id)).toEqual(['ABF 999']);
      refused(
        await save(id, 1, [
          { id: line, name: ABF36, quantity: '4' },
          { name: ABF36, quantity: '1' },
        ]),
        { reason: 'MATERIAL_NOT_OFFERED' },
      );
      const saved = parsed(
        await save(id, 1, [
          { id: line, name: ABF36, quantity: '4' },
          { name: 'ABF 999', quantity: '1' },
        ]),
      );
      expect(saved.lines.map((l) => [l.name, l.unit])).toEqual([
        [ABF36, 'متر'],
        ['ABF 999', 'كم'],
      ]);
    } finally {
      fx = keep;
    }
  });
});

describe('cable and drum', () => {
  it('asks for a cable equal to the blowing, all capacities together, with no tolerance', async () => {
    const id = await makeUpdate('route', [
      ['BLOW', '60'],
      ['BLOW2', '40.25'],
    ]);
    refused(await save(id, 0, [{ name: ABF36, quantity: '100' }]), {
      reason: 'CABLE_MISMATCH',
      materials: '100',
      works: '100.25',
    });
    expect(await rowCount('update_materials', 'update_id', id)).toBe(0);
    const state = parsed(
      await save(id, 0, [
        { name: ABF36, quantity: '0.25' },
        { name: ABF144, quantity: '100' },
      ]),
    );
    // Taking one cable out leaves them unequal; taking every cable out is fine.
    refused(await save(id, 1, [{ id: idOf(state), name: ABF36, quantity: '0.25' }]), {
      reason: 'CABLE_MISMATCH',
    });
    expect(parsed(await save(id, 1, [])).cableMismatch).toBeNull();
  });

  it('counts approved cables and not rejected ones', async () => {
    const id = await makeUpdate('route', [['BLOW', '10']]);
    const state = parsed(
      await save(id, 0, [
        { name: ABF36, quantity: '4' },
        { name: ABF144, quantity: '6' },
      ]),
    );
    const decided = parsed(
      await review(id, 1, [
        { id: idOf(state, 0), decision: 'approve' },
        { id: idOf(state, 1), decision: 'return', reason: 'r' },
      ]),
    );
    expect(decided.cableMismatch).toBeNull();
    parsed(await review(id, 3, [{ id: idOf(state, 1), decision: 'reject', reason: 'r' }]));
    expect((await get(id)).cableMismatch).toEqual({ materials: '4', works: '10' });
    refused(await save(id, 4, [{ name: ABF144, quantity: '5' }]), {
      reason: 'CABLE_MISMATCH',
      materials: '9',
      works: '10',
    });
    parsed(await save(id, 4, [{ name: ABF144, quantity: '6' }]));
  });

  it('blocks approving the cable when a blowing line was corrected later', async () => {
    const id = await makeUpdate('route', [
      ['BLOW', '10'],
      ['BUND', '10'],
    ]);
    const state = parsed(
      await save(id, 0, [
        { name: ABF36, quantity: '10' },
        { name: BUNDLE, quantity: '10' },
      ]),
    );
    await decideWork(id, 1, 'return');
    // Still equal while the line waits for its correction.
    expect((await get(id)).cableMismatch).toBeNull();
    await correctWork(id, 1, '8');
    expect(await get(id)).toMatchObject({
      blowingQuantity: '8',
      cableMismatch: { materials: '10', works: '8' },
    });
    refused(await review(id, 1, [{ id: idOf(state, 0), decision: 'approve' }]), {
      reason: 'CABLE_MISMATCH',
      materials: '10',
      works: '8',
    });
    // Other materials are approved, the cable may be returned and corrected.
    const decided = parsed(
      await review(id, 1, [
        { id: idOf(state, 1), decision: 'approve' },
        { id: idOf(state, 0), decision: 'return', reason: 'the length' },
      ]),
    );
    expect(decided.version).toBe(3);
    parsed(await save(id, 3, [{ id: idOf(state, 0), name: ABF36, quantity: '8' }]));
    expect(
      parsed(await review(id, 4, [{ id: idOf(state, 0), decision: 'approve' }])).lines[0]?.status,
    ).toBe('approved');
  });

  it('checks the drum with the index of the request', async () => {
    const id = await makeUpdate('route', [['BUND', '10']]);
    const bundle = (drumStart: string | null, drumEnd: string | null) => ({
      name: BUNDLE,
      quantity: '10.5',
      details: { drumStart, drumEnd },
    });
    refused(await save(id, 0, [bundle('0', '10.5'), bundle('0', '10')]), {
      reason: 'DRUM_MISMATCH',
      index: 1,
      drumLength: '10',
      quantity: '10.5',
    });
    expect((await save(id, 0, [bundle('0', null)])).status).toBe(400);
    parsed(await save(id, 0, [bundle('0', '10.5'), bundle('900.5', '890'), bundle(null, null)]));
  });
});

describe('details', () => {
  it('asks for the bundle number on an element of a cabinet, and for the box details', async () => {
    const onBox = await makeUpdate('box1', [
      ['BUND', '1'],
      ['BOX', '1'],
    ]);
    const state = await get(onBox);
    expect(state.hasCabinet).toBe(true);
    const box = { name: BOX24, quantity: '1', details: { bundleNo: 2, tubeColour: 'red' } };
    refused(await save(onBox, 0, [box, { name: BUNDLE, quantity: '1' }]), {
      reason: 'DETAIL_INVALID',
      index: 1,
      key: 'bundleNo',
      problem: 'required',
    });
    refused(await save(onBox, 0, [{ ...box, details: { bundleNo: 2 } }]), {
      reason: 'DETAIL_INVALID',
      index: 0,
      key: 'tubeColour',
      problem: 'required',
    });
    refused(
      await save(onBox, 0, [
        { name: BUNDLE, quantity: '1', details: { bundleNo: 1, address: 'an address' } },
      ]),
      { reason: 'DETAIL_INVALID', key: 'address', problem: 'not_allowed' },
    );
    const saved = parsed(
      await save(onBox, 0, [
        { ...box, details: { ...box.details, address: 'an address' } },
        { name: BUNDLE, quantity: '1', details: { bundleNo: 1 } },
      ]),
    );
    expect(saved.lines.map((l) => l.details)).toMatchObject([
      { bundleNo: 2, tubeColour: 'red', address: 'an address' },
      { bundleNo: 1 },
    ]);
    // Outside any cabinet the bundle number is optional.
    const outside = await makeUpdate('boxOut', [['BUND', '1']]);
    expect((await get(outside)).hasCabinet).toBe(false);
    parsed(await save(outside, 0, [{ name: BUNDLE, quantity: '1' }]));
  });
});

describe('patch cords of a cabinet', () => {
  it('holds a cumulative minimum, and warns when a box comes later', async () => {
    const keep = fx;
    fx = await createFixture();
    try {
      // A box is recorded first: the cabinet is short at once, with nothing of its own recorded.
      const box1 = await makeUpdate('box1', [['BOX', '1']]);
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
      expect((await get(box1)).patchCords).toEqual({ minimum: '1', recorded: '0', missing: '1' });

      // First update of the cabinet: 2 LGX + 1 box = 3.
      const first = await makeUpdate('cab', [['SPLIT', '2']]);
      refused(
        await save(first, 0, [
          { name: SPLITTER, quantity: '2' },
          { name: CORD, quantity: '2' },
        ]),
        { reason: 'PATCH_CORDS_BELOW_MIN', minimum: '3', recorded: '2' },
      );
      // Splitters alone are accepted: the warning shows what is missing.
      const splitters = parsed(await save(first, 0, [{ name: SPLITTER, quantity: '2' }]));
      expect(splitters.patchCords).toEqual({ minimum: '3', recorded: '0', missing: '3' });
      const withCords = parsed(
        await save(first, 1, [
          { id: idOf(splitters), name: SPLITTER, quantity: '2' },
          { name: CORD, quantity: '3' },
        ]),
      );
      expect(withCords.patchCords).toEqual({ minimum: '3', recorded: '3', missing: '0' });
      expect(await warnings()).toEqual([]);

      // Second update of the same cabinet: the totals run over both.
      const second = await makeUpdate('cab', [['SPLIT', '1']]);
      refused(
        await save(second, 0, [
          { name: SPLITTER, quantity: '2' },
          { name: CORD, quantity: '1' },
        ]),
        { reason: 'PATCH_CORDS_BELOW_MIN', minimum: '5', recorded: '4' },
      );
      const more = parsed(
        await save(second, 0, [
          { name: SPLITTER, quantity: '1' },
          { name: CORD, quantity: '1' },
        ]),
      );
      expect(more.patchCords).toEqual({ minimum: '4', recorded: '4', missing: '0' });

      // A second box comes later (recorded twice: one box): a warning, nothing refused.
      const box2 = await makeUpdate('box2', [['BOX', '1']]);
      await makeUpdate('box2', [['BOX', '1']]);
      expect(await warnings()).toMatchObject([{ minimum: '5', recorded: '4', missing: '1' }]);
      const details = { bundleNo: 1, tubeColour: 'red' };
      parsed(await save(box2, 0, [{ name: BOX24, quantity: '1', details }]));
      // Touching the patch cords now asks for the minimum; more than the minimum is fine.
      const [splitter, cord] = [idOf(more, 0), idOf(more, 1)];
      const resend = (quantity: string) => [
        { id: splitter, name: SPLITTER, quantity: '1' },
        { id: cord, name: CORD, quantity },
      ];
      refused(await save(second, 1, resend('1.5')), { reason: 'PATCH_CORDS_BELOW_MIN' });
      parsed(await save(second, 1, resend('7')));
      expect(await warnings()).toEqual([]);

      // Taking a cord line out below the minimum is refused while others are left.
      refused(await save(second, 2, resend('7').slice(0, 1)), {
        reason: 'PATCH_CORDS_BELOW_MIN',
        minimum: '5',
        recorded: '3',
      });
      // QC rejects it: the line and what it counted are out.
      parsed(await review(second, 2, [{ id: cord, decision: 'reject', reason: 'r' }]));
      expect(await warnings()).toMatchObject([{ minimum: '5', recorded: '3', missing: '2' }]);
      // Taking the last cord line of the cabinet out is accepted.
      const [own] = withCords.lines;
      parsed(await save(first, 2, [{ id: own?.id ?? '', name: SPLITTER, quantity: '2' }]));
      expect(await warnings()).toMatchObject([{ minimum: '5', recorded: '0', missing: '5' }]);
      // A rejected BOX work line frees its box.
      await decideWork(box1, 1, 'reject');
      expect(await warnings()).toMatchObject([{ minimum: '4', missing: '4' }]);
    } finally {
      fx = keep;
    }
  });

  it('keeps the cabinet of the same name in another site apart', async () => {
    const keep = fx;
    fx = await createFixture();
    try {
      await makeUpdate('box1', [['BOX', '1']]);
      const inB = await makeUpdate('cabB', [['SPLIT', '1']]);
      const saved = parsed(await save(inB, 0, [{ name: SPLITTER, quantity: '1' }], fx.tokens.supB));
      expect(saved.patchCords).toEqual({ minimum: '1', recorded: '0', missing: '1' });
      expect((await warnings(fx.tokens.pm)).map((c) => [c.siteId, c.missing])).toEqual([
        [fx.siteA, '1'],
        [fx.siteB, '1'],
      ]);
    } finally {
      fx = keep;
    }
  });

  it('counts two saves of two updates of one cabinet one after the other', async () => {
    const keep = fx;
    fx = await createFixture();
    try {
      const first = await makeUpdate('cab', [['SPLIT', '1']]);
      const second = await makeUpdate('cab', [['SPLIT', '1']]);
      const lines = [
        { name: SPLITTER, quantity: '1' },
        { name: CORD, quantity: '1' },
      ];
      const results = await Promise.all([save(first, 0, lines), save(second, 0, lines)]);
      expect(results.map((r) => r.status)).toEqual([200, 200]);
      expect((await get(first)).patchCords).toEqual({ minimum: '2', recorded: '2', missing: '0' });
    } finally {
      fx = keep;
    }
  });
});

describe('the updates list', () => {
  const list = async (query = '') => {
    const res = await as(fx.tokens.qc)(
      http().get(`/projects/${fx.projectId}/execution-updates?limit=100${query}`),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return UpdateListResponseSchema.parse(res.body).items;
  };

  it('counts the material lines of every row and filters by their state, removed ones out', async () => {
    const id = await makeUpdate('route', [['BUND', '1']]);
    const counts = async () => (await list()).find((item) => item.id === id)?.materials;
    const found = async (status: string) =>
      (await list(`&materialStatus=${status}`)).some((item) => item.id === id);
    expect(await counts()).toEqual({ total: 0, pending: 0, returned: 0 });
    expect(await found('pending')).toBe(false);
    const line = { name: BUNDLE, quantity: '1' };
    const state = parsed(await save(id, 0, [line, line, line]));
    expect(await counts()).toEqual({ total: 3, pending: 3, returned: 0 });
    parsed(
      await review(id, 1, [
        { id: idOf(state, 0), decision: 'return', reason: 'r' },
        { id: idOf(state, 1), decision: 'approve' },
      ]),
    );
    expect(await counts()).toEqual({ total: 3, pending: 1, returned: 1 });
    expect(await found('returned')).toBe(true);
    expect(await found('rejected')).toBe(false);
    // The pending and the returned line are taken out.
    parsed(await save(id, 3, []));
    expect(await counts()).toEqual({ total: 1, pending: 0, returned: 0 });
    expect([await found('pending'), await found('returned'), await found('approved')]).toEqual([
      false,
      false,
      true,
    ]);
    const bad = await as(fx.tokens.qc)(
      http().get(`/projects/${fx.projectId}/execution-updates?materialStatus=other`),
    );
    expect(bad.status).toBe(400);
  });
});
