import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import ExcelJS from 'exceljs';
import {
  BASE_MATERIALS,
  ContractMaterialsResponseSchema,
  MATERIALS_SHEET_MAX_BYTES,
  MaterialsAdminResponseSchema,
  MaterialsSheetInvalidDetailsSchema,
  type ContractMaterialsResponse,
  type MaterialsAdminResponse,
} from '@ftth/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createApprovedContract, createProjectIn } from './support/contract-fixtures.js';
import { ensureMember, loginAs, SEED_LOGINS } from './support/helpers.js';
import { createTestContext, type TestContext } from './support/test-app.js';

/**
 * ADR-065 part 7-A: the materials lists (base list, admin choices, a sheet per contract).
 * Real PostGIS; names are plain material names of the system's own base list or invented
 * placeholders. Every list is checked relative to what other suites may have left (append-only
 * tables cannot be cleaned), except the 43-row base list, which is read before anything is changed.
 */
let ctx: TestContext;
const tag = randomUUID().slice(0, 8);
const http = () => request(ctx.app.getHttpServer());
const as = (token: string) => (req: request.Test) => req.set('Authorization', `Bearer ${token}`);
const tokens = { admin: '', pm: '' };
const pmLogin = { email: `mat-pm-${tag}@ftth.local`, password: 'MatPm#123', role: 'pm' as const };
/** The contract of most tests: its BOQ has an ODF line (the works main group «ODF»). */
let contractId = '';

const sheetPath = (id: string) => `/admin/contracts/${id}/materials/sheet`;
const materialsPath = (id: string) => `/admin/contracts/${id}/materials`;

async function workbook(rows: Array<[string | null, string | null]>, headerRow = 1) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Materials');
  sheet.getRow(headerRow).values = ['الصنف', 'الوحدة'];
  rows.forEach((row, index) => {
    sheet.getRow(headerRow + 1 + index).values = [row[0] ?? undefined, row[1] ?? undefined];
  });
  return Buffer.from(await book.xlsx.writeBuffer());
}

const upload = (id: string, file: Buffer, fileName = 'قائمة المهمات.xlsx', token = tokens.admin) =>
  as(token)(http().put(sheetPath(id))).attach('file', file, fileName);

const admin = async (): Promise<MaterialsAdminResponse> => {
  const res = await as(tokens.admin)(http().get('/admin/materials'));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return MaterialsAdminResponseSchema.parse(res.body);
};

const contractList = async (id = contractId): Promise<ContractMaterialsResponse> => {
  const res = await as(tokens.admin)(http().get(materialsPath(id)));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return ContractMaterialsResponseSchema.parse(res.body);
};

/** The stored object exists (on Windows the storage root resolves on the current drive). */
async function expectStored(key: string): Promise<void> {
  const candidates = [
    join(ctx.storageRoot, key),
    join(resolve(ctx.storageRoot.replace(/^[A-Za-z]:/, '')), key),
  ];
  const found = await Promise.all(
    candidates.map((path) =>
      access(path).then(
        () => true,
        () => false,
      ),
    ),
  );
  expect(found.some(Boolean), candidates.join(' | ')).toBe(true);
}

const eventsOf = async (entityId: string, type: string) =>
  (
    await ctx.pool.query<{ payload: Record<string, unknown>; actor_id: string | null }>(
      'SELECT payload, actor_id FROM events WHERE entity_id = $1 AND type = $2 ORDER BY id',
      [entityId, type],
    )
  ).rows;

beforeAll(async () => {
  ctx = await createTestContext(inject('databaseUrl'));
  const project = await createProjectIn(ctx.pool, null, `Materials logins ${tag}`);
  await ensureMember(ctx.pool, { ...pmLogin, projectId: project });
  tokens.admin = await loginAs(ctx, ...SEED_LOGINS.admin);
  tokens.pm = await loginAs(ctx, pmLogin.email, pmLogin.password);
  const contract = await createApprovedContract(ctx.pool, [
    { code: 'M-01', unit: 'عدد', quantity: '10', unitPrice: '1', workType: 'installation' },
  ]);
  contractId = contract.contractId;
  await ctx.pool.query(
    `INSERT INTO contract_item_group_choices
       (id, contract_id, contract_item_id, main_group, sub_group)
     VALUES ($1, $2, $3, 'ODF', NULL)`,
    [randomUUID(), contractId, contract.itemIds['M-01']],
  );
}, 180_000);

afterAll(async () => {
  await ctx?.close();
});

describe('access', () => {
  const calls: Array<[string, (token?: string) => request.Test]> = [
    ['GET /admin/materials', (t) => withToken(http().get('/admin/materials'), t)],
    [
      'PUT choice',
      (t) =>
        withToken(http().put('/admin/materials/choice'), t).send({
          name: 'x',
          choice: null,
          expectedVersion: 0,
        }),
    ],
    [
      'PUT base',
      (t) =>
        withToken(http().put('/admin/materials/base'), t).send({
          name: 'x',
          unit: 'u',
          active: true,
        }),
    ],
    ['GET contract', (t) => withToken(http().get(materialsPath(contractId)), t)],
    [
      'PUT sheet',
      (t) =>
        withToken(http().put(sheetPath(contractId)), t).attach('file', Buffer.from('x'), 'a.xlsx'),
    ],
    ['DELETE sheet', (t) => withToken(http().delete(sheetPath(contractId)), t)],
  ];
  function withToken(req: request.Test, token?: string): request.Test {
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  }

  it.each(calls)('%s: 401 without a token, 403 for a non-admin', async (_name, call) => {
    expect((await call()).status).toBe(401);
    expect((await call(tokens.pm)).status).toBe(403);
  });
});

describe('base list', () => {
  it('is the system list of 43 rows, with the unread ones and the picker mains', async () => {
    const response = await admin();
    expect(response.base).toHaveLength(43);
    expect(response.base.map((row) => row.name)).toEqual(BASE_MATERIALS.map((row) => row.name));
    expect(response.base.every((row) => row.choiceVersion === 0)).toBe(true);
    expect(response.base.every((row) => row.warning !== 'no_works_group')).toBe(true);
    expect(response.knownMains).toContain('ODF');
    expect(response.knownMains).toContain('بنادل');
    expect([...response.knownMains].sort()).toEqual(response.knownMains);
  });

  it('adds a material (last, event), refuses a second add, takes it out, 404 when not in', async () => {
    const name = `Added item ${tag}`;
    const body = { name: `  ${name}  `, unit: 'عدد', active: true };
    const added = await as(tokens.admin)(http().put('/admin/materials/base')).send(body);
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    const list = MaterialsAdminResponseSchema.parse(added.body);
    expect(list.base).toHaveLength(44);
    expect(list.base[43]).toMatchObject({ name, unit: 'عدد' });
    expect(list.unread.some((row) => row.name === name)).toBe(true);

    const again = await as(tokens.admin)(http().put('/admin/materials/base')).send({
      ...body,
      name: name.toUpperCase(),
    });
    expect(again.status).toBe(409);

    const out = await as(tokens.admin)(http().put('/admin/materials/base')).send({
      ...body,
      active: false,
    });
    expect(out.status).toBe(200);
    expect(MaterialsAdminResponseSchema.parse(out.body).base).toHaveLength(43);
    const missing = await as(tokens.admin)(http().put('/admin/materials/base')).send({
      ...body,
      active: false,
    });
    expect(missing.status).toBe(404);

    const events = await eventsOf(name.toLowerCase(), 'material.base_changed');
    expect(events.map((event) => event.payload['active'])).toEqual([true, false]);
    expect(events[0]?.actor_id).not.toBeNull();
  });

  it('takes a default out and puts it back in its place with a new unit', async () => {
    const target = BASE_MATERIALS.find((_, index) => index === 8) ?? { name: '', unit: '' };
    const out = await as(tokens.admin)(http().put('/admin/materials/base')).send({
      name: target.name,
      unit: target.unit,
      active: false,
    });
    expect(out.status).toBe(200);
    expect(MaterialsAdminResponseSchema.parse(out.body).base).toHaveLength(42);
    const back = await as(tokens.admin)(http().put('/admin/materials/base')).send({
      name: target.name,
      unit: 'وحدة جديدة',
      active: true,
    });
    const list = MaterialsAdminResponseSchema.parse(back.body).base;
    expect(list).toHaveLength(43);
    expect(list[8]).toMatchObject({ name: target.name, unit: 'وحدة جديدة' });
  });

  it('refuses a bad body', async () => {
    const res = await as(tokens.admin)(http().put('/admin/materials/base')).send({
      name: '',
      unit: 'عدد',
      active: true,
    });
    expect(res.status).toBe(400);
  });
});

describe('choices', () => {
  const name = `Mystery part ${tag}`;
  const choice = (main: string) => ({ kind: 'other', specs: {}, main });
  const put = (body: object) => as(tokens.admin)(http().put('/admin/materials/choice')).send(body);

  it('sets a choice for a name in no list, with version conflicts, and clears it', async () => {
    const first = await put({ name, choice: choice('ODF'), expectedVersion: 0 });
    expect(first.status, JSON.stringify(first.body)).toBe(200);

    const stale = await put({ name, choice: choice('RACK'), expectedVersion: 0 });
    expect(stale.status).toBe(409);
    expect(stale.body.details).toMatchObject({ currentVersion: 1 });

    const second = await put({ name, choice: choice('RACK'), expectedVersion: 1 });
    expect(second.status).toBe(200);
    const cleared = await put({ name, choice: null, expectedVersion: 2 });
    expect(cleared.status).toBe(200);

    const rows = await ctx.pool.query<{ version: number; kind: string | null }>(
      'SELECT version, kind FROM material_choices WHERE name_key = $1 ORDER BY version',
      [name.toLowerCase()],
    );
    expect(rows.rows).toEqual([
      { version: 1, kind: 'other' },
      { version: 2, kind: 'other' },
      { version: 3, kind: null },
    ]);
    const events = await eventsOf(name.toLowerCase(), 'material.choice_set');
    expect(events.map((event) => event.payload)).toEqual([
      expect.objectContaining({ before: null, after: { kind: 'other', specs: {}, main: 'ODF' } }),
      expect.objectContaining({
        before: { kind: 'other', specs: {}, main: 'ODF' },
        after: { kind: 'other', specs: {}, main: 'RACK' },
      }),
      expect.objectContaining({ before: { kind: 'other', specs: {}, main: 'RACK' }, after: null }),
    ]);
  });

  it('refuses a choice whose specs do not fit its kind or without a main for `other`', async () => {
    expect(
      (await put({ name, choice: { kind: 'odf', specs: {}, main: null }, expectedVersion: 3 }))
        .status,
    ).toBe(400);
    expect(
      (await put({ name, choice: { kind: 'other', specs: {}, main: null }, expectedVersion: 3 }))
        .status,
    ).toBe(400);
  });

  it('takes effect in the base list and in every contract list, by key', async () => {
    const odd = `Odd part ${tag}`;
    const added = await as(tokens.admin)(http().put('/admin/materials/base')).send({
      name: odd,
      unit: 'عدد',
      active: true,
    });
    expect(added.status).toBe(200);
    const before = (await admin()).base.find((row) => row.name === odd);
    expect(before).toMatchObject({ warning: 'unread', choiceVersion: 0 });

    const other = await createApprovedContract(ctx.pool, [
      { code: 'X-01', unit: 'عدد', quantity: '1', unitPrice: '1' },
    ]);
    await upload(other.contractId, await workbook([[`  ${odd.toUpperCase()}`, 'قطعة']]));
    expect((await contractList(other.contractId)).rows[0]).toMatchObject({ warning: 'unread' });

    const set = await put({ name: odd, choice: choice('ODF'), expectedVersion: 0 });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    const after = MaterialsAdminResponseSchema.parse(set.body);
    expect(after.base.find((row) => row.name === odd)).toMatchObject({
      warning: null,
      choiceVersion: 1,
      state: { kind: 'other', main: 'ODF', source: 'manual' },
    });
    expect(after.unread.some((row) => row.name === odd)).toBe(false);
    // The other contract's BOQ has no ODF line; the choice reached its list too.
    expect((await contractList(other.contractId)).rows[0]).toMatchObject({
      warning: 'no_works_group',
      choiceVersion: 1,
    });
    await put({ name: odd, choice: null, expectedVersion: 1 });
    await as(tokens.admin)(http().put('/admin/materials/base')).send({
      name: odd,
      unit: 'عدد',
      active: false,
    });
  });

  it('answers one 409 for two concurrent choices of one name', async () => {
    const racing = `Racing part ${tag}`;
    const results = await Promise.all(
      [choice('ODF'), choice('RACK')].map((body) =>
        put({ name: racing, choice: body, expectedVersion: 0 }),
      ),
    );
    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    const { rows } = await ctx.pool.query('SELECT 1 FROM material_choices WHERE name_key = $1', [
      racing.toLowerCase(),
    ]);
    expect(rows).toHaveLength(1);
  });

  it('answers one 409 for two concurrent adds of one key', async () => {
    const racing = `Racing add ${tag}`;
    const results = await Promise.all(
      [racing, racing.toUpperCase()].map((n) =>
        as(tokens.admin)(http().put('/admin/materials/base')).send({
          name: n,
          unit: 'عدد',
          active: true,
        }),
      ),
    );
    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
  });
});

describe('contract sheet', () => {
  it('uses the base list until a sheet is uploaded (404 for an unknown contract)', async () => {
    const list = await contractList();
    expect(list.sheet).toBeNull();
    expect(list.rows).toHaveLength((await admin()).base.length);
    const unknown = randomUUID();
    expect((await as(tokens.admin)(http().get(materialsPath(unknown)))).status).toBe(404);
    expect((await upload(unknown, await workbook([['A', 'B']]))).status).toBe(404);
    expect((await as(tokens.admin)(http().delete(sheetPath(unknown)))).status).toBe(404);
    expect((await as(tokens.admin)(http().get(materialsPath('not-a-uuid')))).status).toBe(400);
    expect((await as(tokens.admin)(http().delete(sheetPath(contractId)))).status).toBe(404);
  });

  it('uploads, stores the file, replaces the base list, warns by BOQ, and records an event', async () => {
    const file = await workbook(
      [
        ['ODF   144', 'عدد'],
        [null, null],
        ['RACK 42U', 'عدد'],
        ['Unlisted thing', 'عدد'],
      ],
      3,
    );
    const res = await upload(contractId, file);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const list = ContractMaterialsResponseSchema.parse(res.body);
    expect(list.sheet).toMatchObject({ fileName: 'قائمة المهمات.xlsx' });
    expect(list.sheet?.uploadedByName).toBeTruthy();
    expect(list.rows.map((row) => [row.name, row.unit, row.warning])).toEqual([
      ['ODF 144', 'عدد', null],
      ['RACK 42U', 'عدد', 'no_works_group'],
      ['Unlisted thing', 'عدد', 'unread'],
    ]);
    expect(await contractList()).toEqual(list);

    const { rows } = await ctx.pool.query<{
      storage_key: string;
      sha256: string;
      row_count: number;
    }>(
      'SELECT storage_key, sha256, row_count FROM contract_material_sheets WHERE contract_id = $1',
      [contractId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.storage_key).toMatch(
      new RegExp(`^contracts/${contractId}/materials/.+\\.xlsx$`),
    );
    expect(rows[0]?.row_count).toBe(3);
    await expectStored(rows[0]?.storage_key ?? '');

    const events = await eventsOf(contractId, 'contract.materials_uploaded');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toEqual({
      fileName: 'قائمة المهمات.xlsx',
      sha256: rows[0]?.sha256,
      rowCount: 3,
    });

    const unread = (await admin()).unread.find((row) => row.name === 'Unlisted thing');
    expect(unread).toMatchObject({ contractCount: 1 });
  });

  it('approval of the contract does not depend on its materials (approved contract uploads)', async () => {
    const { rows } = await ctx.pool.query<{ status: string }>(
      'SELECT status FROM contracts WHERE id = $1',
      [contractId],
    );
    expect(rows[0]?.status).toBe('approved');
  });

  it('a second upload replaces the first; the first stays on record', async () => {
    const res = await upload(contractId, await workbook([['Joint 36', 'عدد']]), 'second.xlsx');
    expect(res.status).toBe(200);
    const list = ContractMaterialsResponseSchema.parse(res.body);
    expect(list.sheet?.fileName).toBe('second.xlsx');
    expect(list.rows.map((row) => row.name)).toEqual(['Joint 36']);
    const { rows } = await ctx.pool.query(
      'SELECT 1 FROM contract_material_sheets WHERE contract_id = $1',
      [contractId],
    );
    expect(rows).toHaveLength(2);
  });

  it('refuses a sheet with problems (422 IMPORT_INVALID, nothing stored)', async () => {
    const countSheets = async () =>
      (
        await ctx.pool.query('SELECT 1 FROM contract_material_sheets WHERE contract_id = $1', [
          contractId,
        ])
      ).rowCount;
    const before = await countSheets();
    const res = await upload(
      contractId,
      await workbook([
        ['Joint 36', 'عدد'],
        ['joint  36', 'متر'],
        [null, 'عدد'],
        ['No unit', null],
      ]),
    );
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('IMPORT_INVALID');
    expect(MaterialsSheetInvalidDetailsSchema.parse(res.body.details)).toEqual({
      reason: 'MATERIALS_SHEET',
      problems: [
        { problem: 'duplicate', row: 3, name: 'joint 36' },
        { problem: 'name_missing', row: 4, name: null },
        { problem: 'unit_missing', row: 5, name: 'No unit' },
      ],
    });
    expect(await countSheets()).toBe(before);

    const noHeader = new ExcelJS.Workbook();
    noHeader.addWorksheet('S').addRow(['a', 'b']);
    const missing = await upload(contractId, Buffer.from(await noHeader.xlsx.writeBuffer()));
    expect(missing.status).toBe(422);
    expect(missing.body.details.problems).toEqual([
      { problem: 'header_missing', row: 0, name: null },
    ]);
    const empty = await upload(contractId, await workbook([]));
    expect(empty.body.details.problems).toEqual([{ problem: 'empty', row: 0, name: null }]);
  });

  it('refuses files that are not a readable .xlsx or are too large', async () => {
    expect((await upload(contractId, Buffer.from('not a workbook'))).status).toBe(415);
    expect((await upload(contractId, await workbook([['A', 'B']]), 'list.csv')).status).toBe(415);
    const zipHeaderOnly = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(40)]);
    expect((await upload(contractId, zipHeaderOnly)).status).toBe(415);
    const big = Buffer.alloc(MATERIALS_SHEET_MAX_BYTES + 10);
    expect((await upload(contractId, big)).status).toBe(413);
  });

  it('serialises two uploads of one contract; the later row is in force', async () => {
    const racing = (
      await createApprovedContract(ctx.pool, [
        { code: 'R-01', unit: 'عدد', quantity: '1', unitPrice: '1' },
      ])
    ).contractId;
    const results = await Promise.all([
      upload(racing, await workbook([['Item one', 'عدد']]), 'one.xlsx'),
      upload(racing, await workbook([['Item two', 'عدد']]), 'two.xlsx'),
    ]);
    expect(results.map((res) => res.status)).toEqual([200, 200]);
    const { rows } = await ctx.pool.query<{ file_name: string }>(
      'SELECT file_name FROM contract_material_sheets WHERE contract_id = $1 ORDER BY seq DESC',
      [racing],
    );
    expect(rows).toHaveLength(2);
    expect((await contractList(racing)).sheet?.fileName).toBe(rows[0]?.file_name);
  });

  it('removing the sheet goes back to the base list; the rows stay, an event is written', async () => {
    const res = await as(tokens.admin)(http().delete(sheetPath(contractId)));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const list = ContractMaterialsResponseSchema.parse(res.body);
    expect(list.sheet).toBeNull();
    expect(list.rows).toHaveLength((await admin()).base.length);

    const { rows } = await ctx.pool.query<{ removed: boolean }>(
      'SELECT removed FROM contract_material_sheets WHERE contract_id = $1 ORDER BY seq',
      [contractId],
    );
    expect(rows.map((row) => row.removed)).toEqual([false, false, true]);
    const events = await eventsOf(contractId, 'contract.materials_removed');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toMatchObject({ fileName: 'second.xlsx' });
    expect((await as(tokens.admin)(http().delete(sheetPath(contractId)))).status).toBe(404);

    const again = await upload(contractId, await workbook([['Joint 144', 'عدد']]), 'third.xlsx');
    expect(again.status).toBe(200);
    expect(ContractMaterialsResponseSchema.parse(again.body).rows).toHaveLength(1);
  });
});

describe('append-only tables', () => {
  const tables = [
    'material_choices',
    'material_base_changes',
    'contract_material_sheets',
    'contract_material_rows',
  ];

  it.each(tables)('%s rejects UPDATE, DELETE and TRUNCATE', async (table) => {
    for (const statement of [
      `UPDATE ${table} SET name_key = name_key WHERE ctid IN (SELECT ctid FROM ${table} LIMIT 1)`,
      `DELETE FROM ${table}`,
      `TRUNCATE ${table}`,
    ]) {
      if (table === 'contract_material_sheets' && statement.startsWith('UPDATE')) {
        await expect(ctx.pool.query(`UPDATE ${table} SET removed = removed`)).rejects.toThrow(
          /append-only/,
        );
        continue;
      }
      // TRUNCATE of a referenced table is refused by Postgres itself before the trigger runs.
      await expect(ctx.pool.query(statement)).rejects.toThrow(/append-only|foreign key/);
    }
  });

  it('rows of a contract in use cannot go with the contract', async () => {
    await expect(
      ctx.pool.query('DELETE FROM contracts WHERE id = $1', [contractId]),
    ).rejects.toThrow();
  });

  it('refuses inconsistent rows', async () => {
    await expect(
      ctx.pool.query(
        `INSERT INTO contract_material_sheets (id, contract_id, removed) VALUES ($1, $2, false)`,
        [randomUUID(), contractId],
      ),
    ).rejects.toThrow();
    await expect(
      ctx.pool.query(
        `INSERT INTO material_choices (name_key, name, version, kind) VALUES ('k', 'k', 1, 'odf')`,
      ),
    ).rejects.toThrow();
  });
});
