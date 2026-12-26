import { randomUUID } from 'node:crypto';
import {
  AsBuiltDrawingListResponseSchema,
  buildDrawingState,
  DrawingStateSourceSchema,
  OfflineBundleSchema,
  SyncChangesResponseSchema,
  SyncPushResponseSchema,
  UpdateListResponseSchema,
  type DrawingState,
  type DrawingStateSource,
  type OpResult,
} from '@ftth/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import {
  createApprovedContract,
  createProjectIn,
  createWorkOrderFrom,
  type FixtureContract,
} from './support/contract-fixtures.js';
import { E0, N0, publishRevision } from './support/execution-fixtures.js';
import { ensureMember, eventTypes, loginAs } from './support/helpers.js';
import { createTestContext, type TestContext } from './support/test-app.js';

/**
 * ADR-097 end to end on PostGIS: one cabinet of a Secondary (trial names, lengths and places) with a
 * 7-way bundle, one box on it and the route's marks as the CAD worker reads them. Work is recorded
 * with the part of the route it was done on, elements are cancelled, turned into a رينج, changed
 * and added, and the drawing of the site shows it.
 */
let ctx: TestContext;
let contract: FixtureContract;
const http = () => request(ctx.app.getHttpServer());
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const DEVICE = randomUUID();

const GROUPS: Record<string, { main: string; sub: string | null; kind: 'civil' | 'installation' }> =
  {
    DIG: { main: 'حفر', sub: 'ميكرو ترنش', kind: 'civil' },
    SEVEN: { main: 'بنادل', sub: '7 انبوبة', kind: 'civil' },
    SINGLE: { main: 'بنادل', sub: 'ماسورة مفردة', kind: 'civil' },
    CONN: { main: 'كونيكتور', sub: null, kind: 'civil' },
    CAPS: { main: 'طبات', sub: null, kind: 'civil' },
    BASE: { main: 'قاعدة كابينة', sub: 'قاعدة جديدة', kind: 'civil' },
    /** An installation that asks for no material; what a box line needs is tested apart. */
    INST: { main: 'لحام في الغرف', sub: null, kind: 'installation' },
  };

beforeAll(async () => {
  ctx = await createTestContext(inject('databaseUrl'));
  contract = await createApprovedContract(
    ctx.pool,
    Object.entries(GROUPS).map(([code, group]) => ({
      code,
      unit: ['DIG', 'SEVEN', 'SINGLE'].includes(code) ? 'م.ط' : 'عدد',
      quantity: '100000',
      workType: group.kind,
    })),
  );
  for (const [code, group] of Object.entries(GROUPS)) {
    await ctx.pool.query(
      `INSERT INTO contract_item_group_choices (id, contract_id, contract_item_id, main_group, sub_group)
       VALUES ($1, $2, $3, $4, $5)`,
      [randomUUID(), contract.contractId, contract.itemIds[code], group.main, group.sub],
    );
  }
}, 180_000);
afterAll(async () => {
  await ctx?.close();
});

type Pt = [number, number];
const at = (x: number, y: number): Pt => [E0 + x, N0 + y];
const wkt = (...points: Pt[]) =>
  points.length === 1
    ? `POINT(${points[0]?.join(' ')})`
    : `LINESTRING(${points.map((p) => p.join(' ')).join(', ')})`;
const route = (ways: number, writtenLengthM: string, start?: string) => ({
  status: 'new',
  zoneCabinet: '1-1',
  reading: {
    of: 'route',
    ways,
    labelWays: null,
    ductSize: null,
    writtenLengthM,
    cableCores: null,
    cableLengthM: null,
    spareCores: null,
    spares: [],
    connectors: 0,
    texts: {},
    ...(start === undefined ? {} : { start }),
  },
});
const boxed = (number: string) => ({
  status: 'new',
  kind: '144',
  reading: {
    of: 'box',
    cabinet: '1-1',
    number,
    cableCores: null,
    cableLengthM: '120',
    shape: null,
    boxType: null,
    texts: {},
  },
});

interface World {
  projectId: string;
  siteId: string;
  drawingId: string;
  revisionId: string;
  cabinet: string;
  bundle: string;
  single: string;
  box: string;
  items: Record<string, string>;
  tokens: { supervisor: string; other: string; qc: string };
}
let w: World;

beforeEach(async () => {
  const { pool } = ctx;
  const tag = randomUUID().slice(0, 8);
  const projectId = await createProjectIn(pool, contract.contractId, `Drawing state ${tag}`);
  const order = await createWorkOrderFrom(
    pool,
    projectId,
    contract,
    Object.fromEntries(Object.keys(GROUPS).map((code) => [code, '1000'])),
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
  const siteId = await site(`Site A ${tag}`, 1);
  const siteB = await site(`Site B ${tag}`, 2);
  const cabinet = randomUUID();
  const bundle = randomUUID();
  const single = randomUUID();
  const box = randomUUID();
  const revisionId = await publishRevision(
    pool,
    projectId,
    [
      { id: cabinet, type: 'cabinet', code: '1-1', wkt: wkt(at(-1, 0)), isNew: true },
      {
        id: bundle,
        type: 'route',
        wkt: wkt(at(0, 0), at(100, 0)),
        isNew: true,
        attrs: route(7, '100'),
      },
      {
        id: single,
        type: 'route',
        wkt: wkt(at(100, 0), at(100, 10)),
        isNew: true,
        attrs: route(1, '10', 'bundle_end'),
      },
      {
        id: box,
        type: 'box',
        code: '1-1/1',
        wkt: wkt(at(100, 11)),
        isNew: true,
        attrs: boxed('1'),
      },
    ],
    1,
    'secondary',
    {
      siteId,
      rules: [
        { source: 'layer', layer: 'KW-BOX', target: 'box', kind: '144', status: 'new' },
        { source: 'layer', layer: 'KW-7W', target: 'route', status: 'new', ways: 7 },
      ],
    },
  );
  const { rows } = await pool.query<{ drawing_id: string }>(
    'SELECT drawing_id FROM design_revisions WHERE id = $1',
    [revisionId],
  );
  const member = async (key: string, role: 'qc' | 'supervisor', siteIds: string[] = []) => {
    const email = `ds-${key}-${tag}@ftth.local`;
    const password = `Ds#${key}12345`;
    await ensureMember(pool, { email, password, role, projectId, siteIds });
    return loginAs(ctx, email, password);
  };
  w = {
    projectId,
    siteId,
    drawingId: rows[0]?.drawing_id ?? '',
    revisionId,
    cabinet,
    bundle,
    single,
    box,
    items: order.itemIdsByCode,
    tokens: {
      supervisor: await member('sup', 'supervisor', [siteId]),
      other: await member('oth', 'supervisor', [siteB]),
      qc: await member('qc', 'qc'),
    },
  };
});

const op = (kind: string, payload: Record<string, unknown>) => ({
  kind,
  clientOpId: randomUUID(),
  capturedAt: new Date().toISOString(),
  payload,
});
type Part = Record<string, unknown> | null;
const work = (featureId: string, code: string, quantity: string, part: Part = null) =>
  op('execution_update.record', {
    featureId,
    drawingId: null,
    designRevisionId: w.revisionId,
    workType: GROUPS[code]?.kind,
    lines: [
      {
        workOrderItemId: w.items[code],
        quantity,
        role: 'work',
        performer: { kind: 'self' },
        dimensions: null,
        part,
      },
    ],
    label: null,
    note: null,
    gps: null,
    photos: [
      {
        photoId: randomUUID(),
        requirementKey: 'general',
        sha256: 'a'.repeat(64),
        sizeBytes: 10,
        contentType: 'image/jpeg',
        takenAt: new Date().toISOString(),
        gps: null,
      },
    ],
    acknowledgedWarnings: [],
    workDate: null,
  });
const tick = (featureId: string, stage: string, more: Record<string, unknown> = {}) =>
  op('element_state.set', {
    featureId,
    designRevisionId: w.revisionId,
    stage,
    finished: true,
    ...more,
  });
const change = (kind: string, featureId: string, more: Record<string, unknown> = {}) =>
  op('asbuilt_edit.record', {
    kind,
    featureId,
    designRevisionId: w.revisionId,
    note: 'سبب تجريبي',
    gps: null,
    ...(kind.startsWith('add_') ? {} : { baseVersion: 0 }),
    ...more,
  });

async function push(
  operation: unknown,
  token = w.tokens.supervisor,
  asBuilt: '1' | '2' = '2',
): Promise<OpResult> {
  const res = await http()
    .post(`/projects/${w.projectId}/sync/push`)
    .set(auth(token))
    // An older phone says nothing.
    .send({ deviceId: DEVICE, ops: [operation], ...(asBuilt === '2' ? { asBuilt } : {}) });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const [result] = SyncPushResponseSchema.parse(res.body).results;
  if (!result) throw new Error('no result');
  return result;
}
async function done(operation: unknown): Promise<string> {
  const result = await push(operation);
  if (result.outcome !== 'applied') throw new Error(JSON.stringify(result));
  return result.updateId;
}
const refusal = (result: OpResult) => (result.outcome === 'rejected' ? result.code : null);

async function source(token = w.tokens.supervisor): Promise<DrawingStateSource> {
  const res = await http()
    .get(`/projects/${w.projectId}/sync/drawings/${w.drawingId}/state`)
    .set(auth(token));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return DrawingStateSourceSchema.parse(res.body);
}
const state = async (): Promise<DrawingState> => buildDrawingState(await source());
const review = (id: string, action: 'approve' | 'reject') =>
  http()
    .post(`/projects/${w.projectId}/asbuilt/edits/${id}/${action}`)
    .set(auth(w.tokens.qc))
    .send(action === 'reject' ? { reason: 'سبب تجريبي' } : {});
const accept = async (id: string) => {
  const res = await review(id, 'approve');
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};
const decide = (
  updateId: string,
  decision: 'approve' | 'reject' | 'return',
  expectedDecisionCount = 0,
) =>
  http()
    .post(`/projects/${w.projectId}/execution-review/decisions`)
    .set(auth(w.tokens.qc))
    .send({
      decisions: [
        {
          updateId,
          lineNo: 1,
          decision,
          reason: decision === 'approve' && expectedDecisionCount === 0 ? null : 'سبب تجريبي',
          expectedDecisionCount,
          expectedCorrectionCount: 0,
        },
      ],
      confirmAboveWorkOrder: true,
    });
const flagsOf = async (updateId: string): Promise<string[]> =>
  (
    await ctx.pool.query<{ flags: string[] }>('SELECT flags FROM execution_updates WHERE id = $1', [
      updateId,
    ])
  ).rows[0]?.flags ?? [];

const WHOLE = { kind: 'whole' };

/** All the civil of the way to the cabinet's only box. */
async function finishWay(): Promise<void> {
  await done(work(w.bundle, 'SEVEN', '100', WHOLE));
  await done(work(w.bundle, 'DIG', '100', WHOLE));
  await done(work(w.bundle, 'CAPS', '12', WHOLE));
  await done(work(w.single, 'SINGLE', '10', WHOLE));
  await done(work(w.single, 'DIG', '10', WHOLE));
  await done(work(w.single, 'CONN', '1', { kind: 'point', at: at(100, 0) }));
}

describe('the drawing of a site', () => {
  it('is offered to who sees it: the web list, the phone and nobody outside the site', async () => {
    const list = await http()
      .get(`/projects/${w.projectId}/asbuilt/drawings`)
      .set(auth(w.tokens.qc));
    expect(AsBuiltDrawingListResponseSchema.parse(list.body).items).toEqual([
      expect.objectContaining({
        drawingId: w.drawingId,
        siteId: w.siteId,
        kind: 'secondary',
        ordinal: 1,
        revisionId: w.revisionId,
        revNo: 1,
      }),
    ]);
    const web = await http()
      .get(`/projects/${w.projectId}/asbuilt/drawings/${w.drawingId}/state`)
      .set(auth(w.tokens.qc));
    expect(DrawingStateSourceSchema.parse(web.body).elements).toHaveLength(4);
    for (const path of ['sync', 'asbuilt']) {
      const other = await http()
        .get(`/projects/${w.projectId}/${path}/drawings/${w.drawingId}/state`)
        .set(auth(w.tokens.other));
      expect(other.status).toBe(404);
    }
    const none = await http()
      .get(`/projects/${w.projectId}/asbuilt/drawings`)
      .set(auth(w.tokens.other));
    expect(none.body).toEqual({ items: [] });
  });

  it('starts as the design with nothing done, read as the worker read it', async () => {
    const from = await source();
    expect(from.layers.map((l) => [l.layer, l.type, l.ways])).toEqual([
      ['KW-BOX', 'box', null],
      ['KW-7W', 'route', 7],
    ]);
    const built = buildDrawingState(from);
    expect(built.paths.get(w.box)).toMatchObject({ singleId: w.single, bundleId: w.bundle });
    expect([...built.elements.values()].some((e) => e.strong || e.waiting)).toBe(false);
    expect(built.cabinets.get('1-1')?.civil.finished).toBe(false);
  });
});

describe('the part of a route', () => {
  it('is kept, drawn, pulled by the phone and shown in the review list', async () => {
    const part = { kind: 'between', from: at(0, 0), to: at(40, 0) };
    const id = await done(work(w.bundle, 'SEVEN', '41.5', part));
    expect(await flagsOf(id)).toEqual(['GPS_MISSING']);
    const bundle = (await state()).elements.get(w.bundle);
    expect(bundle?.strongSpans).toEqual([{ fromM: 0, toM: 40, waiting: true }]);
    expect(bundle?.builtM).toBe('41.5');

    const pulled = await http()
      .get(`/projects/${w.projectId}/sync/changes?cursor=0&asBuilt=2`)
      .set(auth(w.tokens.supervisor));
    const [mine] = SyncChangesResponseSchema.parse(pulled.body).updates;
    expect([mine?.lines[0]?.part, mine?.lines[0]?.review?.part]).toEqual([part, part]);
    const list = await http()
      .get(`/projects/${w.projectId}/execution-updates`)
      .set(auth(w.tokens.qc));
    const [row] = UpdateListResponseSchema.parse(list.body).items;
    expect([row?.lines[0]?.part, row?.drawingId]).toEqual([part, w.drawingId]);
  });

  it('missing or far from the route is a flag, which an older phone is not sent', async () => {
    const without = await done(work(w.bundle, 'DIG', '10'));
    const far = await done(work(w.bundle, 'DIG', '10', { kind: 'point', at: at(50, 60) }));
    const near = await done(work(w.bundle, 'DIG', '10', { kind: 'point', at: at(50, 1.5) }));
    expect([await flagsOf(without), await flagsOf(far), await flagsOf(near)]).toEqual([
      ['GPS_MISSING', 'PART_MISSING'],
      ['GPS_MISSING', 'PART_OFF_ROUTE'],
      ['GPS_MISSING'],
    ]);
    const old = await http()
      .get(`/projects/${w.projectId}/sync/changes?cursor=0`)
      .set(auth(w.tokens.supervisor));
    const flags = SyncChangesResponseSchema.parse(old.body).updates.flatMap((u) => u.flags);
    expect(flags).toEqual(['GPS_MISSING', 'GPS_MISSING', 'GPS_MISSING']);
  });

  it('is accepted on the shape a waiting change gives the route', async () => {
    const geometry = { type: 'LineString', coordinates: [at(0, 0), at(50, 60), at(100, 0)] };
    await done(change('reshape', w.bundle, { geometry }));
    const id = await done(work(w.bundle, 'DIG', '10', { kind: 'point', at: at(50, 60) }));
    expect(await flagsOf(id)).toEqual(['GPS_MISSING']);
  });

  it('is refused on a box, and moved by the correction of a returned line', async () => {
    expect(refusal(await push(work(w.box, 'INST', '1', WHOLE)))).toBe('PART_INVALID');
    const id = await done(work(w.bundle, 'DIG', '30', WHOLE));
    expect((await decide(id, 'return')).status).toBe(200);
    const part = { kind: 'between', from: at(10, 0), to: at(40, 0) };
    await done(
      op('execution_line.correct', {
        updateId: id,
        lineNo: 1,
        quantity: '30',
        dimensions: null,
        note: null,
        expectedDecisionCount: 1,
        part,
      }),
    );
    expect((await source()).work).toMatchObject([{ key: `${id}:1`, status: 'pending', part }]);
    const { rows } = await ctx.pool.query(
      'SELECT part FROM execution_update_lines WHERE update_id = $1',
      [id],
    );
    expect(rows).toEqual([{ part: WHOLE }]);
  });
});

describe('what is finished', () => {
  it('is civil by its recorded parts, then installations; a certificate waits for approval', async () => {
    const early = await done(work(w.box, 'INST', '1'));
    expect(await flagsOf(early)).toContain('CIVIL_NOT_FINISHED');
    await finishWay();
    const late = await done(work(w.box, 'INST', '1'));
    expect(await flagsOf(late)).not.toContain('CIVIL_NOT_FINISHED');
    let cabinet = (await state()).cabinets.get('1-1');
    expect(cabinet?.civil.holding.map((h) => h.step)).toContain('CABINET_BASE');
    await done(work(w.cabinet, 'BASE', '1'));
    cabinet = (await state()).cabinets.get('1-1');
    expect([cabinet?.civil.finished, cabinet?.civil.ready]).toEqual([true, false]);
    const { rows } = await ctx.pool.query<{ id: string }>(
      `SELECT id FROM execution_updates WHERE project_id = $1 AND work_type = 'civil'`,
      [w.projectId],
    );
    for (const row of rows) expect((await decide(row.id, 'approve')).status).toBe(200);
    expect((await state()).cabinets.get('1-1')?.civil.ready).toBe(true);
  });

  it('«خلص» is judged on the server, kept with its event, and the last one counts', async () => {
    expect(refusal(await push(tick(w.cabinet, 'installation')))).toBe('STAGE_NOT_READY');
    const shared = tick(w.single, 'civil', { finished: false, sharedDig: true });
    const id = await done(shared);
    expect((await source()).ticks).toMatchObject([{ featureId: w.single, sharedDig: true }]);
    expect(await push(shared)).toEqual({
      clientOpId: shared.clientOpId,
      outcome: 'duplicate',
      updateId: id,
    });
    await done(tick(w.single, 'civil', { finished: false }));
    expect((await source()).ticks).toMatchObject([
      { featureId: w.single, stage: 'civil', finished: false, sharedDig: false },
    ]);
    expect(await eventTypes(ctx.pool, id)).toEqual(['element_state.set']);
    expect(refusal(await push(tick(w.single, 'civil'), w.tokens.other))).toBe(
      'FEATURE_OUT_OF_SCOPE',
    );
    await expect(
      ctx.pool.query('UPDATE element_stage_states SET finished = true WHERE id = $1', [id]),
    ).rejects.toThrow();
  });
});

describe('cancelling an element', () => {
  it('needs no recorded work, waits for the office, then takes nothing until it is put back', async () => {
    const recorded = await done(work(w.box, 'INST', '1'));
    expect(refusal(await push(change('cancel', w.box)))).toBe('ELEMENT_HAS_WORK');
    expect((await decide(recorded, 'reject')).status).toBe(200);
    const id = await done(change('cancel', w.box));
    expect((await state()).elements.get(w.box)?.cancelled).toBe('waiting');
    await accept(id);
    expect((await state()).elements.get(w.box)?.cancelled).toBe('yes');

    expect(refusal(await push(work(w.box, 'INST', '1')))).toBe('ELEMENT_CANCELLED');
    expect(refusal(await push(work(w.box, 'INST', '1'), w.tokens.supervisor, '1'))).toBe(
      'FEATURE_NOT_FOUND',
    );
    // A rejected line is not brought back on what is cancelled.
    const revive = await decide(recorded, 'approve', 1);
    expect([revive.status, revive.body.details?.reason]).toEqual([409, 'ELEMENT_NOT_ACCEPTED']);

    await accept(await done(change('restore', w.box, { baseVersion: 1 })));
    expect((await state()).elements.get(w.box)?.cancelled).toBe('no');
    await done(work(w.box, 'INST', '1'));
  });

  it('is judged again when it is approved: work may have arrived since', async () => {
    const id = await done(change('cancel', w.box));
    await done(work(w.box, 'INST', '1'));
    const answer = await review(id, 'approve');
    expect([answer.status, answer.body.details?.reason]).toEqual([409, 'ELEMENT_HAS_WORK']);
    expect((await review(id, 'reject')).status).toBe(200);
  });
});

describe('a box that became a رينج, and other values', () => {
  it('converts only without installations; its way stays, for civil alone', async () => {
    await accept(await done(change('convert', w.box, { to: 'ring' })));
    const built = await state();
    expect(built.elements.get(w.box)?.type).toBe('ring');
    expect(built.paths.get(w.box)).toMatchObject({ singleId: w.single, installation: null });
    // Recorded work meets it as the رينج it is.
    const recorded = await done(work(w.box, 'CONN', '1'));
    const { rows } = await ctx.pool.query(
      'SELECT feature_type FROM execution_updates WHERE id = $1',
      [recorded],
    );
    expect(rows).toEqual([{ feature_type: 'ring' }]);

    await accept(await done(change('convert', w.box, { to: 'box', baseVersion: 1 })));
    expect((await state()).elements.get(w.box)?.type).toBe('box');
    await done(work(w.box, 'INST', '1'));
    expect(refusal(await push(change('convert', w.box, { to: 'ring', baseVersion: 2 })))).toBe(
      'BOX_HAS_INSTALLATIONS',
    );
    expect(refusal(await push(change('convert', w.bundle, { to: 'ring' })))).toBe(
      'CONVERT_NOT_ALLOWED',
    );
  });

  it('a new number keeps the box in its cabinet, with the number of the plan beside it', async () => {
    await accept(await done(change('change', w.box, { changes: { code: '1-1/9', kind: '288' } })));
    expect((await state()).elements.get(w.box)).toMatchObject({
      code: '1-1/9',
      planCode: '1-1/1',
      kind: '288',
      planKind: '144',
      cabinetKey: '1-1',
    });
    await accept(await done(change('change', w.box, { baseVersion: 1, changes: { kind: '144' } })));
    expect((await state()).elements.get(w.box)).toMatchObject({ code: '1-1/9', kind: '144' });
    const { rows } = await ctx.pool.query(
      `SELECT code, attrs -> 'reading' ->> 'cabinet' AS cabinet,
              attrs -> 'reading' ->> 'number' AS number
       FROM revision_elements WHERE revision_id = $1 AND feature_id = $2`,
      [w.revisionId, w.box],
    );
    expect(rows).toEqual([{ code: '1-1/9', cabinet: '1-1', number: '9' }]);
  });
});

describe('a new element', () => {
  const addBox = (label: string | null = '2') =>
    change('add_symbol', randomUUID(), {
      featureType: 'box',
      geometry: { type: 'Point', coordinates: at(60, 5) },
      label,
      layer: 'KW-BOX',
    });
  const idOf = (operation: { payload: Record<string, unknown> }) =>
    String(operation.payload.featureId);

  it('takes work at once, and its work is approved after it', async () => {
    const add = addBox();
    const featureId = idOf(add);
    const editId = await done(add);
    expect((await state()).elements.get(featureId)).toMatchObject({
      code: '1-1/2',
      added: true,
      waiting: true,
      cabinetKey: '1-1',
    });
    const recorded = await done(work(featureId, 'INST', '1'));
    const early = await decide(recorded, 'approve');
    expect([early.status, early.body.details?.reason]).toEqual([409, 'ELEMENT_NOT_ACCEPTED']);
    const no = await review(editId, 'reject');
    expect([no.status, no.body.details?.reason]).toEqual([409, 'ELEMENT_HAS_WORK']);
    await accept(editId);
    expect((await decide(recorded, 'approve')).status).toBe(200);
  });

  it('is an element of the site for a phone that reads it, and not for an older one', async () => {
    const add = addBox();
    await done(add);
    const inBundle = async (query: string) => {
      const res = await http()
        .get(`/projects/${w.projectId}/sync/bootstrap?drawingId=${w.drawingId}${query}`)
        .set(auth(w.tokens.supervisor));
      expect(res.status).toBe(200);
      return JSON.stringify(OfflineBundleSchema.parse(res.body)).includes(idOf(add));
    };
    expect([await inBundle('&asBuilt=2'), await inBundle('')]).toEqual([true, false]);
  });

  it('rejected is gone: no work on it, and it is not on the drawing', async () => {
    const add = addBox(null);
    const editId = await done(add);
    expect((await review(editId, 'reject')).status).toBe(200);
    expect(refusal(await push(work(idOf(add), 'INST', '1')))).toBe('FEATURE_NOT_FOUND');
    expect((await state()).elements.has(idOf(add))).toBe(false);
    expect(refusal(await push({ ...add, clientOpId: randomUUID() }))).toBe('FEATURE_ID_REUSED');
  });

  it('is put on a layer of the drawing', async () => {
    const add = addBox();
    const wrong = { ...add, payload: { ...add.payload, layer: 'KW-7W' } };
    expect(refusal(await push(wrong))).toBe('LAYER_NOT_FOUND');
    const way = change('add_route', randomUUID(), {
      geometry: { type: 'LineString', coordinates: [at(0, 1), at(60, 1)] },
      label: null,
      layer: 'KW-7W',
    });
    await done(way);
    const drawn = (await source()).elements.find((e) => e.id === idOf(way));
    expect(drawn).toMatchObject({ ways: 7, cabinet: '1-1', layer: 'KW-7W', pendingAdd: true });
    await done(work(idOf(way), 'SEVEN', '60', WHOLE));
  });

  it('stays on the drawing under a newer revision of it', async () => {
    const add = addBox();
    await done(add);
    await publishRevision(
      ctx.pool,
      w.projectId,
      [{ id: w.cabinet, type: 'cabinet', code: '1-1', wkt: wkt(at(-1, 0)), isNew: false }],
      2,
      'secondary',
      { siteId: w.siteId },
    );
    const from = await source();
    expect(from.revision.revNo).toBe(2);
    expect(from.elements.map((e) => e.id).sort()).toEqual([w.cabinet, idOf(add)].sort());
  });
});
