import { MaterialChoiceSchema, type MaterialsSheetInvalidDetails } from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../../common/app-error.js';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import type { ObjectStorage } from '../../../common/object-storage.port.js';
import type { RawWorkbook } from '../../work-orders/domain/import/raw-workbook.js';
import type { BaseChange, ChoiceState } from '../domain/materials-lists.js';
import {
  GetContractMaterialsUseCase,
  GetMaterialsAdminUseCase,
  RemoveContractMaterialsUseCase,
  SetBaseMaterialUseCase,
  SetMaterialChoiceUseCase,
  UploadContractMaterialsUseCase,
} from './materials.use-cases.js';
import type {
  ContractSheetRecord,
  MaterialsQueries,
  MaterialsTx,
  MaterialsUnitOfWork,
} from './ports.js';

const CONTRACT = '11111111-1111-4111-8111-111111111111';
const ACTOR = '22222222-2222-4222-8222-222222222222';

/** In-memory stand-in of the append-only tables (the SQL itself is covered by the int spec). */
class Fake implements MaterialsQueries, MaterialsUnitOfWork {
  choicesByKey = new Map<string, ChoiceState>();
  changes: BaseChange[] = [];
  sheet: ContractSheetRecord | null = null;
  mains = new Set<string>(['ODF']);
  events: DomainEventInput[] = [];
  removals = 0;
  insertSheetFails = false;
  stored: string[] = [];
  deleted: string[] = [];

  contractExists = (id: string) => Promise.resolve(id === CONTRACT);
  choices = () => Promise.resolve(this.choicesByKey);
  baseChanges = () => Promise.resolve(this.changes);
  contractSheets = () =>
    Promise.resolve(this.sheet ? [{ contractId: CONTRACT, entries: this.sheet.entries }] : []);
  contractSheet = () => Promise.resolve(this.sheet);
  allBoqMains = () => Promise.resolve(this.mains);
  contractBoqMains = () => Promise.resolve(this.mains);

  run<T>(work: (tx: MaterialsTx) => Promise<T>): Promise<T> {
    const tx: MaterialsTx = {
      lock: () => Promise.resolve(),
      contractExists: this.contractExists,
      choiceOf: (key) =>
        Promise.resolve(this.choicesByKey.get(key) ?? { version: 0, choice: null }),
      baseChangesOf: (key) => Promise.resolve(this.changes.filter((change) => change.key === key)),
      appendChoice: (choice) => {
        this.choicesByKey.set(choice.key, { version: choice.version, choice: choice.choice });
        return Promise.resolve();
      },
      appendBaseChange: (change) => {
        this.changes.push({ seq: this.changes.length + 1, ...change });
        return Promise.resolve();
      },
      currentSheet: () => Promise.resolve(this.sheet),
      insertSheet: (sheet) => {
        if (this.insertSheetFails) return Promise.reject(new Error('db down'));
        this.sheet = {
          id: sheet.id,
          fileName: sheet.fileName,
          sha256: sheet.sha256,
          uploadedAt: sheet.at,
          uploadedByName: 'Admin',
          entries: sheet.rows,
        };
        return Promise.resolve();
      },
      insertRemoval: () => {
        this.sheet = null;
        this.removals += 1;
        return Promise.resolve();
      },
      appendEvent: (event) => {
        this.events.push(event);
        return Promise.resolve();
      },
    };
    return work(tx);
  }
}

const clock = { now: () => new Date('2026-11-30T10:00:00Z') };

function setup(workbook: RawWorkbook = { sheets: [] }) {
  const fake = new Fake();
  const storage = {
    put: (key: string) => {
      fake.stored.push(key);
      return Promise.resolve({ sizeBytes: 10, sha256: 'a'.repeat(64) });
    },
    delete: (key: string) => {
      fake.deleted.push(key);
      return Promise.resolve();
    },
  } as unknown as ObjectStorage;
  let n = 0;
  const ids = { next: () => `00000000-0000-4000-8000-${String((n += 1)).padStart(12, '0')}` };
  const getAdmin = new GetMaterialsAdminUseCase(fake);
  const getContract = new GetContractMaterialsUseCase(fake);
  return {
    fake,
    getAdmin,
    getContract,
    setChoice: new SetMaterialChoiceUseCase(fake, clock, getAdmin),
    setBase: new SetBaseMaterialUseCase(fake, clock, getAdmin),
    upload: new UploadContractMaterialsUseCase(
      fake,
      fake,
      { read: () => Promise.resolve(workbook) },
      storage,
      clock,
      ids,
      getContract,
    ),
    remove: new RemoveContractMaterialsUseCase(fake, clock, ids, getContract),
  };
}

const failure = async (promise: Promise<unknown>): Promise<AppError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('expected a failure');
};

const xlsx = (name = 'materials.xlsx') => ({
  fileName: name,
  buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]),
});

describe('materials use cases', () => {
  it('lists the base list with 43 rows and the unread ones', async () => {
    const { getAdmin } = setup();
    const response = await getAdmin.execute();
    expect(response.base).toHaveLength(43);
    expect(response.unread.every((row) => row.contractCount === 0)).toBe(true);
    expect(response.knownMains).toContain('ODF');
  });

  it('sets a choice with the expected version and answers 409 on a stale one', async () => {
    const { setChoice, fake } = setup();
    const choice = MaterialChoiceSchema.parse({ kind: 'other', specs: {}, main: 'مجموعة' });
    const response = await setChoice.execute({
      actorId: ACTOR,
      request: { name: 'Mystery  thing', choice, expectedVersion: 0 },
    });
    expect(fake.events[0]).toMatchObject({
      type: 'material.choice_set',
      entityId: 'mystery thing',
      payload: { before: null, after: { kind: 'other', specs: {}, main: 'مجموعة' } },
    });
    expect(response.base).toHaveLength(43);
    const stale = await failure(
      setChoice.execute({
        actorId: ACTOR,
        request: { name: 'Mystery thing', choice: null, expectedVersion: 0 },
      }),
    );
    expect(stale).toMatchObject({ code: 'CONFLICT', details: { currentVersion: 1 } });
    await setChoice.execute({
      actorId: ACTOR,
      request: { name: 'Mystery thing', choice: null, expectedVersion: 1 },
    });
    expect(fake.events[1]).toMatchObject({ payload: { after: null } });
  });

  it('adds to and takes out of the base list', async () => {
    const { setBase, fake } = setup();
    const add = { name: 'Item A', unit: 'عدد', active: true };
    const added = await setBase.execute({ actorId: ACTOR, request: add });
    expect(added.base).toHaveLength(44);
    expect((await failure(setBase.execute({ actorId: ACTOR, request: add }))).code).toBe(
      'CONFLICT',
    );
    await setBase.execute({ actorId: ACTOR, request: { ...add, active: false } });
    expect(
      (await failure(setBase.execute({ actorId: ACTOR, request: { ...add, active: false } }))).code,
    ).toBe('NOT_FOUND');
    expect(fake.events.map((event) => event.type)).toEqual([
      'material.base_changed',
      'material.base_changed',
    ]);
  });

  it('answers 404 for an unknown contract everywhere', async () => {
    const { getContract, upload, remove } = setup();
    const other = '33333333-3333-4333-8333-333333333333';
    expect((await failure(getContract.execute(other))).code).toBe('NOT_FOUND');
    expect(
      (await failure(upload.execute({ contractId: other, actorId: ACTOR, file: xlsx() }))).code,
    ).toBe('NOT_FOUND');
    expect((await failure(remove.execute({ contractId: other, actorId: ACTOR }))).code).toBe(
      'NOT_FOUND',
    );
  });

  it('refuses a sheet with problems and stores nothing', async () => {
    const { upload, fake } = setup({
      sheets: [
        {
          name: 'S',
          rows: new Map([
            [
              1,
              [
                { kind: 'text', value: 'الصنف' },
                { kind: 'text', value: 'الوحدة' },
              ],
            ],
            [2, [null, { kind: 'text', value: 'عدد' }]],
          ]),
        },
      ],
    });
    const error = await failure(
      upload.execute({ contractId: CONTRACT, actorId: ACTOR, file: xlsx() }),
    );
    expect(error.code).toBe('IMPORT_INVALID');
    expect((error.details as MaterialsSheetInvalidDetails).problems).toEqual([
      { problem: 'name_missing', row: 2, name: null },
    ]);
    expect(fake.stored).toEqual([]);
    expect(fake.events).toEqual([]);
  });

  it('refuses a file that is not an xlsx', async () => {
    const { upload } = setup();
    const error = await failure(
      upload.execute({
        contractId: CONTRACT,
        actorId: ACTOR,
        file: { fileName: 'a.xlsx', buffer: Buffer.from('not a zip') },
      }),
    );
    expect(error.code).toBe('UNSUPPORTED_FILE');
  });

  it('uploads, warns by the contract BOQ, and goes back to the base list on removal', async () => {
    const cells = (name: string, unit: string) => [
      { kind: 'text' as const, value: name },
      { kind: 'text' as const, value: unit },
    ];
    const { upload, remove, getContract, fake } = setup({
      sheets: [
        {
          name: 'S',
          rows: new Map([
            [1, cells('الصنف', 'الوحدة')],
            [2, cells('ODF 144', 'عدد')],
            [3, cells('RACK 42U', 'عدد')],
            [4, cells('Unknown thing', 'عدد')],
          ]),
        },
      ],
    });
    const response = await upload.execute({
      contractId: CONTRACT,
      actorId: ACTOR,
      file: xlsx('list.xlsx'),
    });
    expect(response.sheet).toMatchObject({ fileName: 'list.xlsx', uploadedByName: 'Admin' });
    expect(response.rows.map((row) => row.warning)).toEqual([null, 'no_works_group', 'unread']);
    expect(fake.stored[0]).toMatch(new RegExp(`^contracts/${CONTRACT}/materials/.+\\.xlsx$`));
    expect(fake.events[0]).toMatchObject({
      type: 'contract.materials_uploaded',
      entity: 'contract',
      entityId: CONTRACT,
      payload: { fileName: 'list.xlsx', rowCount: 3 },
    });

    const admin = await new GetMaterialsAdminUseCase(fake).execute();
    expect(admin.unread.find((row) => row.key === 'unknown thing')?.contractCount).toBe(1);

    const back = await remove.execute({ contractId: CONTRACT, actorId: ACTOR });
    expect(back.sheet).toBeNull();
    expect(back.rows).toHaveLength(43);
    expect(fake.events[1]).toMatchObject({
      type: 'contract.materials_removed',
      payload: { fileName: 'list.xlsx' },
    });
    expect((await failure(remove.execute({ contractId: CONTRACT, actorId: ACTOR }))).code).toBe(
      'NOT_FOUND',
    );
    expect((await getContract.execute(CONTRACT)).sheet).toBeNull();
  });

  it('discards the stored file when the write fails', async () => {
    const { upload, fake } = setup({
      sheets: [
        {
          name: 'S',
          rows: new Map([
            [
              1,
              [
                { kind: 'text', value: 'الصنف' },
                { kind: 'text', value: 'الوحدة' },
              ],
            ],
            [
              2,
              [
                { kind: 'text', value: 'A' },
                { kind: 'text', value: 'عدد' },
              ],
            ],
          ]),
        },
      ],
    });
    fake.insertSheetFails = true;
    await expect(
      upload.execute({ contractId: CONTRACT, actorId: ACTOR, file: xlsx() }),
    ).rejects.toThrow('db down');
    expect(fake.deleted).toEqual(fake.stored);
  });
});
