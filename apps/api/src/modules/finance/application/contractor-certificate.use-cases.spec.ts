import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import {
  ContractorCertificateSchema,
  ContractorOwnCertificateSchema,
  type CertificateVersionEntry,
  type ContractorCertificateScope,
} from '@ftth/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import type { ObjectStorage } from '../../../common/object-storage.port.js';
import type {
  ContractorCandidateLine,
  ContractorSource,
} from '../domain/contractor-certificate.js';
import { ContractorCertificateFileUseCase } from './contractor-certificate-file.use-case.js';
import type {
  ContractorCertificateRecord,
  ContractorCertificateTx,
  ContractorOptionsFacts,
  ContractorOrderContext,
  ContractorPdfRecord,
  ContractorScopeFacts,
  FrozenContractorVersion,
} from './contractor-certificate.ports.js';
import {
  ContractorCertificateUseCases,
  ContractorOwnCertificateUseCases,
} from './contractor-certificate.use-cases.js';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P = uuid(1);
const SITE = uuid(2);
const ITEM = uuid(3);
const ALPHA = uuid(4);
const BETA = uuid(5);
const USER = uuid(6);
const ROUTE = uuid(7);

const work = (over: Partial<ContractorCandidateLine> = {}): ContractorCandidateLine => ({
  updateId: uuid(20),
  lineNo: 1,
  workOrderItemId: ITEM,
  workType: 'civil',
  siteId: SITE,
  drawingId: uuid(21),
  drawingKind: 'secondary',
  planningDrawingId: null,
  featureId: uuid(22),
  featureType: 'box',
  featureCode: null,
  cabinetKey: '1-4',
  open: '2',
  unitPrice: '10.5',
  scope: null,
  supervisorId: uuid(23),
  supervisorName: 'Ahmed',
  ...over,
});

/** In-memory transaction: facts are set by each test; writes are kept in memory. */
class FakeTx implements ContractorCertificateTx {
  order: ContractorOrderContext | null = {
    workOrderId: uuid(30),
    contractId: uuid(31),
    currency: 'EGP',
    contractNumber: 'C-1',
    contractName: 'Contract',
    workOrderNumber: 'WO-1',
    central: 'Central',
    governorate: null,
    contractors: [
      { id: ALPHA, name: 'Alpha' },
      { id: BETA, name: 'Beta' },
    ],
  };
  records = new Map<string, ContractorCertificateRecord>();
  versions = new Map<string, FrozenContractorVersion>();
  sources: ContractorSource[] = [];
  events: DomainEventInput[] = [];
  counters = new Map<string, number>();
  locks = 0;
  excluded: (string | null)[] = [];
  lines: ContractorCandidateLine[] = [work()];

  async lockProject(): Promise<void> {
    this.locks += 1;
  }
  async context() {
    return this.order;
  }
  async find(projectId: string, id: string) {
    const record = this.records.get(id);
    return record && record.projectId === projectId ? { ...record } : null;
  }
  async list(projectId: string) {
    return [...this.records.values()].filter((r) => r.projectId === projectId);
  }
  async listIssuedOf(contractorId: string) {
    return [...this.records.values()].filter(
      (r) => r.contractorId === contractorId && r.status === 'issued',
    );
  }
  async findIssuedOf(contractorId: string, id: string) {
    return (await this.listIssuedOf(contractorId)).find((r) => r.id === id) ?? null;
  }
  async scopeFacts(
    input: Parameters<ContractorCertificateTx['scopeFacts']>[0],
  ): Promise<ContractorScopeFacts> {
    this.excluded.push(input.excludeCertificateId);
    return {
      targets: {
        siteIds: new Set([SITE]),
        cabinetKeysBySite: new Map([[SITE, new Set(['1-4', '1-5'])]]),
        generalSitesByFeature: new Map([[ROUTE, [SITE]]]),
      },
      sites: [{ id: SITE, name: 'Site' }],
      drawn: { cabinets: [], elements: [] },
      lines: this.lines,
      items: [
        {
          workOrderItemId: ITEM,
          lineNo: 1,
          code: 'C-01',
          description: 'Trench',
          unit: 'm',
          workType: 'civil',
        },
      ],
    };
  }
  async optionsFacts(
    _p: string,
    _w: string,
    contractorId: string | null,
  ): Promise<ContractorOptionsFacts> {
    return {
      sites: [{ id: SITE, name: 'Site' }],
      cabinets: [{ siteId: SITE, cabinetName: '1-4', key: '1-4' }],
      elements: [{ siteId: SITE, featureId: ROUTE, featureType: 'route', featureCode: null }],
      drawn: { cabinets: [], elements: [] },
      lines: contractorId === null ? [] : this.lines,
    };
  }
  async frozenVersion(id: string, version: number) {
    const frozen = this.versions.get(`${id}:${version}`);
    if (!frozen) throw new Error('no version');
    return frozen;
  }
  async draftHistory(): Promise<CertificateVersionEntry[]> {
    return [];
  }
  async versionHistory(id: string): Promise<CertificateVersionEntry[]> {
    return [...this.versions.entries()]
      .filter(([key]) => key.startsWith(`${id}:`))
      .map(([, v]) => ({
        version: v.version,
        reason: v.reason,
        byName: 'pm',
        at: '2026-11-30T00:00:00.000Z',
      }));
  }
  async insertDraft(record: ContractorCertificateRecord) {
    this.records.set(record.id, record);
  }
  private patch(id: string, over: Partial<ContractorCertificateRecord>) {
    const record = this.records.get(id);
    if (record) this.records.set(id, { ...record, ...over });
  }
  async updateDraftScope(id: string, scope: ContractorCertificateScope, version: number) {
    this.patch(id, { scope, version });
  }
  async deleteDraft(id: string) {
    this.records.delete(id);
  }
  async takeNextNumber(contractId: string, contractorId: string) {
    const key = `${contractId}:${contractorId}`;
    const next = (this.counters.get(key) ?? 0) + 1;
    this.counters.set(key, next);
    return next;
  }
  async insertVersion(input: Parameters<ContractorCertificateTx['insertVersion']>[0]) {
    this.versions.set(`${input.certificate.id}:${input.version.version}`, input.version);
    this.sources = [...input.sources];
  }
  async markVersion(input: Parameters<ContractorCertificateTx['markVersion']>[0]) {
    this.patch(input.certificateId, {
      status: 'issued',
      number: input.number,
      version: input.version,
      scope: input.scope,
      issuedAt: input.issuedAt,
    });
  }
  async appendEvent(event: DomainEventInput) {
    this.events.push(event);
  }
}

let tx: FakeTx;
let useCases: ContractorCertificateUseCases;
let own: ContractorOwnCertificateUseCases;
let nextId = 100;
const ids = { next: () => uuid((nextId += 1)) };
const clock = { now: () => new Date('2026-11-30T10:00:00Z') };
const uow = { run: <T>(work: (t: ContractorCertificateTx) => Promise<T>) => work(tx) };

const scope = (over: Partial<ContractorCertificateScope> = {}): ContractorCertificateScope => ({
  siteIds: [SITE],
  cabinets: [{ siteId: SITE, cabinetName: '1-4' }],
  mainElementFeatureIds: [],
  ...over,
});
const create = (contractorId = ALPHA, s = scope()) =>
  useCases.create({ projectId: P, userId: USER, request: { contractorId, scope: s } });
const issue = (id: string, expectedVersion = 1) =>
  useCases.issue({
    projectId: P,
    certificateId: id,
    userId: USER,
    request: { issueDate: '2026-11-30', expectedVersion },
  });
const refused = (reason: string) => ({ code: 'CONFLICT', details: { reason } });

beforeEach(() => {
  tx = new FakeTx();
  useCases = new ContractorCertificateUseCases(uow, clock, ids);
  own = new ContractorOwnCertificateUseCases(uow);
});

describe('drafts', () => {
  it('computes live, holds the project lock, records the event and hides the supervisor id', async () => {
    const draft = await create(ALPHA.toUpperCase());
    expect(ContractorCertificateSchema.parse(draft)).toEqual(draft);
    expect(draft).toMatchObject({
      number: null,
      status: 'draft',
      version: 1,
      issueDate: null,
      contractorId: ALPHA,
      total: '21',
      header: { contractorName: 'Alpha', cabinetNames: ['1-4'], supervisorNames: ['Ahmed'] },
      sections: [{ workType: 'civil', total: '21' }],
    });
    expect(draft.detail[0]).not.toHaveProperty('supervisorId');
    expect(tx.locks).toBe(1);
    expect(tx.events.map((e) => e.type)).toEqual(['contractor_certificate.created']);
    tx.lines = [work({ open: '3' })];
    expect((await useCases.get(P, draft.id)).total).toBe('31.5');
  });

  it('refuses a contractor not registered, a bad scope and an empty one', async () => {
    await expect(create(uuid(99))).rejects.toMatchObject(refused('CONTRACTOR_NOT_REGISTERED'));
    await expect(create(ALPHA, scope({ siteIds: [uuid(98)] }))).rejects.toMatchObject(
      refused('SITE_NOT_IN_WORK_ORDER'),
    );
    tx.lines = [];
    await expect(create()).rejects.toMatchObject(refused('NOTHING_TO_INVOICE'));
    expect(tx.records.size).toBe(0);
  });

  it('refuses a pick held by another draft of the same contractor only', async () => {
    const first = await create();
    await expect(create()).rejects.toMatchObject({
      details: { reason: 'OVERLAPS_DRAFT', certificateId: first.id },
    });
    await expect(create(BETA)).resolves.toBeDefined();
    await issue(first.id);
    await expect(create()).resolves.toBeDefined();
  });

  it('edits and deletes with the optimistic version', async () => {
    const draft = await create();
    const edit = (expectedVersion: number) =>
      useCases.updateScope({
        projectId: P,
        certificateId: draft.id,
        userId: USER,
        request: { scope: scope({ mainElementFeatureIds: [ROUTE] }), expectedVersion },
      });
    await expect(edit(2)).rejects.toMatchObject({
      details: { reason: 'VERSION_CHANGED', currentVersion: 1 },
    });
    expect((await edit(1)).version).toBe(2);
    const remove = (expectedVersion: number) =>
      useCases.deleteDraft({
        projectId: P,
        certificateId: draft.id,
        userId: USER,
        expectedVersion,
      });
    await expect(remove(1)).rejects.toMatchObject(refused('VERSION_CHANGED'));
    await remove(2);
    expect(tx.records.size).toBe(0);
    expect(tx.events.map((e) => e.type)).toEqual([
      'contractor_certificate.created',
      'contractor_certificate.draft_changed',
      'contractor_certificate.draft_deleted',
    ]);
  });

  it('is 404 in another project or without a work order', async () => {
    const draft = await create();
    await expect(useCases.get(uuid(97), draft.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    tx.order = null;
    await expect(useCases.list(P)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('issue and revisions', () => {
  it('freezes version 1 with the next number of the contractor', async () => {
    const draft = await create();
    const beta = await create(BETA);
    const issued = await issue(draft.id);
    expect(issued).toMatchObject({ number: 1, status: 'issued', version: 1, total: '21' });
    expect((await issue(beta.id)).number).toBe(1);
    // Live data no longer changes it.
    tx.lines = [work({ unitPrice: '99' })];
    const order = tx.order as ContractorOrderContext;
    tx.order = { ...order, contractors: [{ id: ALPHA, name: 'Renamed' }] };
    const read = await useCases.get(P, draft.id);
    expect(read).toMatchObject({ total: '21', header: { contractorName: 'Alpha' } });
    expect(tx.excluded.at(-1)).toBe(draft.id);
    await expect(issue(draft.id)).rejects.toMatchObject(refused('NOT_DRAFT'));
  });

  it('gives no number when the issue is refused', async () => {
    const draft = await create();
    tx.lines = [
      work(),
      work({ updateId: uuid(50), cabinetKey: null, featureType: 'route', open: '3' }),
    ];
    await expect(issue(draft.id)).rejects.toMatchObject({
      details: { reason: 'OUTSIDE_ZONE_WORK', elements: [{ accepted: '3' }] },
    });
    tx.lines = [];
    await expect(issue(draft.id)).rejects.toMatchObject(refused('NOTHING_TO_INVOICE'));
    expect(tx.counters.size).toBe(0);
    tx.lines = [work()];
    expect((await issue(draft.id)).number).toBe(1);
  });

  it('a revision keeps the number and the date, takes its own sources again, needs a version', async () => {
    const draft = await create();
    const revise = (expectedVersion: number, issueDate?: string) =>
      useCases.revise({
        projectId: P,
        certificateId: draft.id,
        userId: USER,
        request: {
          scope: scope(),
          reason: 'fix',
          expectedVersion,
          ...(issueDate && { issueDate }),
        },
      });
    await expect(revise(1)).rejects.toMatchObject(refused('NOT_ISSUED'));
    await issue(draft.id);
    tx.lines = [work({ open: '5' })];
    await expect(revise(9)).rejects.toMatchObject(refused('VERSION_CHANGED'));
    const second = await revise(1);
    expect(second).toMatchObject({ number: 1, version: 2, issueDate: '2026-11-30', total: '52.5' });
    expect(tx.excluded).toContain(draft.id);
    expect((await revise(2, '2026-12-01')).issueDate).toBe('2026-12-01');
    expect(second.history.map((h) => h.reason)).toEqual([null, 'fix']);
    expect((await tx.frozenVersion(draft.id, 1)).total).toBe('21');
    expect(tx.events.at(-1)?.type).toBe('contractor_certificate.revised');
  });

  it('lists drafts live and issued ones frozen; options describe the asked contractor', async () => {
    const first = await create();
    await issue(first.id);
    await create(BETA);
    tx.lines = [work({ open: '3' })];
    const { items } = await useCases.list(P);
    expect(items.map((i) => [i.contractorName, i.number, i.total, i.lineCount])).toEqual([
      ['Alpha', 1, '21', 1],
      ['Beta', null, '31.5', 1],
    ]);
    const all = await useCases.options(P, undefined);
    expect(all.contractors).toHaveLength(2);
    expect(all.cabinets[0]).toMatchObject({ civilOpen: false });
    const asked = await useCases.options(P, BETA.toUpperCase());
    expect(asked.cabinets[0]).toEqual({
      siteId: SITE,
      cabinetName: '1-4',
      civilOpen: true,
      installationOpen: false,
      planningOpen: false,
    });
    await expect(useCases.options(P, uuid(99))).rejects.toMatchObject(
      refused('CONTRACTOR_NOT_REGISTERED'),
    );
  });
});

describe('the contractor’s own certificates', () => {
  it('shows his issued ones only, without scope, checks, history or ids', async () => {
    const draft = await create();
    await expect(own.get(ALPHA, draft.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await own.list(ALPHA)).items).toEqual([]);
    await issue(draft.id);
    const mine = await own.get(ALPHA, draft.id);
    expect(ContractorOwnCertificateSchema.parse(mine)).toEqual(mine);
    expect(JSON.stringify(mine)).not.toContain('supervisorId');
    expect((await own.list(ALPHA)).items).toEqual([
      {
        id: draft.id,
        number: 1,
        version: 1,
        issueDate: '2026-11-30',
        contractNumber: 'C-1',
        workOrderNumber: 'WO-1',
        currency: 'EGP',
        total: '21',
      },
    ]);
    await expect(own.get(BETA, draft.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('files', () => {
  class FakeStorage {
    objects = new Map<string, Buffer>();
    async put(key: string, stream: Readable) {
      const chunks: Buffer[] = [];
      for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
      this.objects.set(key, Buffer.concat(chunks));
      const bytes = Buffer.concat(chunks);
      return { sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
    }
    async get(key: string) {
      const object = this.objects.get(key);
      if (!object) throw new Error(`no object ${key}`);
      return Readable.from([object]);
    }
    async delete(key: string) {
      this.objects.delete(key);
    }
  }
  let storage: FakeStorage;
  let rows: Map<string, ContractorPdfRecord>;
  let conversions: string[];
  let beforeInsert: () => void;
  let inserts: unknown[][];
  let files: ContractorCertificateFileUseCase;

  beforeEach(() => {
    storage = new FakeStorage();
    rows = new Map();
    conversions = [];
    inserts = [];
    beforeInsert = () => undefined;
    files = new ContractorCertificateFileUseCase(
      uow,
      { write: async (v) => Buffer.from(`xlsx v${v.version}`) },
      {
        toPdf: async (file, ext) => {
          conversions.push(ext ?? 'docx');
          return Buffer.from(`%PDF ${file.toString()}`);
        },
      },
      {
        find: async (id, version) => rows.get(`${id}:${version}`) ?? null,
        insert: async (record, context) => {
          inserts.push([context.projectId, context.number, record.createdById]);
          beforeInsert();
          const key = `${record.certificateId}:${record.version}`;
          if (rows.has(key)) return false;
          rows.set(key, record);
          return true;
        },
      },
      storage as unknown as ObjectStorage,
      clock,
      ids,
    );
  });
  const ask = (certificateId: string, format: 'xlsx' | 'pdf', version?: number) =>
    files.forProject({ projectId: P, certificateId, version, format, actorId: 'reader' });
  const text = async (file: { stream: Readable }) => {
    let all = '';
    for await (const chunk of file.stream) all += String(chunk);
    return all;
  };

  it('refuses a draft and a version that does not exist', async () => {
    const draft = await create();
    await expect(ask(draft.id, 'xlsx')).rejects.toMatchObject(refused('NOT_ISSUED'));
    await expect(ask(uuid(96), 'pdf')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await issue(draft.id);
    await expect(ask(draft.id, 'pdf', 2)).rejects.toMatchObject(refused('VERSION_NOT_FOUND'));
    const file = await ask(draft.id, 'xlsx');
    expect(file.fileName).toBe('contractor-certificate-1-v1.xlsx');
    expect(await text(file)).toBe('xlsx v1');
  });

  it('makes the PDF once, also under concurrent requests, then serves the stored one', async () => {
    const draft = await create();
    await issue(draft.id);
    const both = await Promise.all([ask(draft.id, 'pdf'), ask(draft.id, 'pdf')]);
    expect(await Promise.all(both.map(text))).toEqual(['%PDF xlsx v1', '%PDF xlsx v1']);
    await ask(draft.id, 'pdf');
    expect(conversions).toEqual(['xlsx']);
    expect(inserts).toEqual([[P, 1, 'reader']]);
    expect(storage.objects.size).toBe(1);
  });

  it('serves the stored PDF when another process stored it first', async () => {
    const draft = await create();
    await issue(draft.id);
    storage.objects.set('winner', Buffer.from('winner'));
    beforeInsert = () =>
      rows.set(`${draft.id}:1`, {
        certificateId: draft.id,
        version: 1,
        storageKey: 'winner',
        sizeBytes: 6,
        sha256: createHash('sha256').update('winner').digest('hex'),
        createdById: null,
        createdAt: clock.now(),
      });
    expect(await text(await ask(draft.id, 'pdf'))).toBe('winner');
    expect([...storage.objects.keys()]).toEqual(['winner']);
  });

  it('leaves no object behind when the row cannot be saved, and can try again', async () => {
    const draft = await create();
    await issue(draft.id);
    beforeInsert = () => {
      throw new Error('database down');
    };
    await expect(ask(draft.id, 'pdf')).rejects.toThrow('database down');
    expect(storage.objects.size).toBe(0);
    beforeInsert = () => undefined;
    expect(await text(await ask(draft.id, 'pdf'))).toContain('%PDF');
  });

  it('gives the contractor his issued latest version only', async () => {
    const draft = await create();
    const mine = (contractorId: string) =>
      files.forContractor({ contractorId, certificateId: draft.id, format: 'xlsx', actorId: 'me' });
    await expect(mine(ALPHA)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await issue(draft.id);
    expect(await text(await mine(ALPHA))).toBe('xlsx v1');
    await expect(mine(BETA)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
