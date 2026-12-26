import type {
  CertificateNumberEdit,
  CertificateNumberRow,
  CertificateScope,
  CertificateVersionEntry,
  DrawingStateSource,
  MappingRule,
} from '@ftth/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import type { NewExport } from '../../asbuilt/application/ports.js';
import type { Allocation, CandidateLine, ItemFacts } from '../domain/certificate.js';
import { boxId, cabinetSource, installBox } from '../domain/certificate-drawing.fixture.js';
import type { TakenMaterial } from '../domain/certificate-materials.js';
import type {
  CertificateRecord,
  CertificateTx,
  FrozenVersion,
  OptionsFacts,
  ScopeFacts,
  WorkOrderContext,
} from './certificate.ports.js';
import { ClientCertificateUseCases } from './certificate.use-cases.js';

const P = 'project';
const SITE = '00000000-0000-4000-8000-0000000000a1';
const ITEM = '00000000-0000-4000-8000-0000000000b1';

/** In-memory transaction: facts are set by each test; writes are kept in arrays. */
class FakeTx implements CertificateTx {
  context: WorkOrderContext | null = {
    workOrderId: 'wo',
    contractId: 'contract',
    currency: 'EGP',
    vatPercent: '14',
    allowancePercent: null,
  };
  records = new Map<string, CertificateRecord>();
  versions = new Map<string, FrozenVersion>();
  sources: Allocation[] = [];
  events: DomainEventInput[] = [];
  counter = 0;
  locks = 0;
  lines: CandidateLine[] = [];
  materials: (TakenMaterial & { updateId: string })[] = [];
  materialReads: unknown[][] = [];
  frozen = new Map<string, readonly TakenMaterial[]>();
  drawings: DrawingStateSource[] = [];
  frozenRows = new Map<string, readonly CertificateNumberRow[]>();
  items: ItemFacts[] = [
    {
      workOrderItemId: ITEM,
      lineNo: 1,
      code: 'C-01',
      description: 'Trench',
      unit: 'm',
      workType: 'civil',
      unitPrice: '10',
      workOrderQuantity: '100',
      invoiced: '0',
      clientCutOpen: '0',
    },
  ];

  async lockProject(): Promise<void> {
    this.locks += 1;
  }
  async workOrderContext() {
    return this.context;
  }
  async find(_p: string, id: string) {
    const record = this.records.get(id);
    return record ? { ...record } : null;
  }
  async list() {
    return [...this.records.values()];
  }
  async scopeFacts(): Promise<ScopeFacts> {
    return {
      targets: {
        siteIds: new Set([SITE]),
        cabinetKeysBySite: new Map([[SITE, new Set(['1-4'])]]),
        generalSitesByFeature: new Map(),
      },
      lines: this.lines,
      items: this.items,
    };
  }
  async materialsOfLines(...args: Parameters<CertificateTx['materialsOfLines']>) {
    const [certificateId, lines] = args;
    this.materialReads.push([
      certificateId,
      lines.map((line) => `${line.updateId}:${line.lineNo}`),
    ]);
    return this.materials.filter((m) => lines.some((line) => line.updateId === m.updateId));
  }
  async frozenMaterials(id: string, version: number) {
    return [...(this.frozen.get(`${id}:${version}`) ?? [])];
  }
  async drawingSources() {
    return this.drawings;
  }
  mapping: MappingRule[] = [];
  async drawingMapping() {
    return this.mapping;
  }
  exports: NewExport[] = [];
  async insertDrawings(rows: readonly NewExport[]) {
    this.exports.push(...rows);
  }
  async frozenNumbers(id: string, version: number) {
    return [...(this.frozenRows.get(`${id}:${version}`) ?? [])];
  }
  async optionsFacts(): Promise<OptionsFacts> {
    return {
      sites: [{ id: SITE, name: 'A' }],
      cabinets: [{ siteId: SITE, cabinetName: '1-4', key: '1-4' }],
      elements: [{ siteId: SITE, featureId: 'g', featureType: 'route', featureCode: null }],
      lines: this.lines,
      items: this.items,
    };
  }
  header: FrozenVersion['header'] = {
    contractNumber: 'C-1',
    contractName: 'Contract',
    workOrderNumber: 'WO-1',
    central: 'central',
    governorate: null,
    sites: [],
  };
  async versionHeader(_p: string, siteIds: readonly string[]) {
    return { ...this.header, sites: siteIds.map((id) => ({ id, name: 'A' })) };
  }
  async latestVersion(id: string, version: number) {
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
      .map(([, v]) => ({ version: v.version, reason: v.reason, byName: 'pm', at: 'x' }));
  }
  async insertDraft(record: CertificateRecord) {
    this.records.set(record.id, record);
  }
  async updateDraftScope(id: string, scope: CertificateScope, version: number) {
    const record = this.records.get(id);
    if (record) this.records.set(id, { ...record, scope, version });
  }
  async updateDraftNumbers(id: string, numbers: readonly CertificateNumberEdit[], version: number) {
    const record = this.records.get(id);
    if (record) this.records.set(id, { ...record, numbers: [...numbers], version });
  }
  async deleteDraft(id: string) {
    this.records.delete(id);
  }
  async takeNextNumber() {
    this.counter += 1;
    return this.counter;
  }
  async insertVersion(input: Parameters<CertificateTx['insertVersion']>[0]) {
    this.versions.set(`${input.certificate.id}:${input.version.version}`, input.version);
    this.sources.push(...input.sources);
    this.frozen.set(`${input.certificate.id}:${input.version.version}`, input.materials);
    this.frozenRows.set(`${input.certificate.id}:${input.version.version}`, input.numbers);
  }
  async markVersion(input: Parameters<CertificateTx['markVersion']>[0]) {
    const record = this.records.get(input.certificateId);
    if (record) {
      this.records.set(input.certificateId, {
        ...record,
        status: 'issued',
        number: input.number,
        version: input.version,
        scope: input.scope,
        issuedAt: input.issuedAt,
      });
    }
  }
  async recordClientApproval(input: Parameters<CertificateTx['recordClientApproval']>[0]) {
    const key = `${input.certificateId}:${input.version}`;
    const frozen = this.versions.get(key);
    if (frozen) this.versions.set(key, { ...frozen, lines: [...input.lines] });
    const record = this.records.get(input.certificateId);
    if (record) {
      this.records.set(input.certificateId, {
        ...record,
        status: 'client_approved',
        clientApprovedOn: input.approvedOn,
      });
    }
  }
  async appendEvent(event: DomainEventInput) {
    this.events.push(event);
  }
}

let tx: FakeTx;
let ids = 0;
/** The files handed to the worker, after the commit. */
let handedOver: NewExport[] = [];
const notUsed = () => Promise.reject(new Error('not used here'));
const useCases = () =>
  new ClientCertificateUseCases(
    { run: (work) => work(tx) },
    { now: () => new Date('2026-11-29T10:00:00Z') },
    { next: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}` },
    {
      dispatch: async (jobs) => {
        handedOver.push(...jobs);
      },
      list: notUsed,
      retry: notUsed,
      file: notUsed,
    },
  );

const workLine = (over: Partial<CandidateLine> = {}): CandidateLine => ({
  updateId: 'u1',
  lineNo: 1,
  workOrderItemId: ITEM,
  workType: 'civil',
  siteId: SITE,
  drawingId: 'd1',
  drawingKind: 'secondary',
  planningDrawingId: null,
  featureId: 'box',
  featureType: 'box',
  featureCode: null,
  cabinetKey: '1-4',
  open: '3',
  ...over,
});

const scope = (part: 'civil' | 'installation' | 'both' = 'both'): CertificateScope => ({
  siteIds: [SITE.toUpperCase()],
  cabinets: [{ siteId: SITE.toUpperCase(), cabinetName: '1-4', part }],
  mainElements: [],
  addClientCuts: [],
});
const revision = (reason: string) => ({
  scope: scope(),
  numbers: [],
  reason,
  confirmNoPlanning: true as const,
  expectedVersion: 1,
});

const reason = (promise: Promise<unknown>) =>
  promise.then(
    () => 'resolved',
    (error: { details?: { reason?: string } }) => error.details?.reason,
  );

beforeEach(() => {
  tx = new FakeTx();
  tx.lines = [workLine()];
  // Its cabinet is drawn and nothing of it is left (ADR-097; the last group is about that).
  tx.drawings = [cabinetSource(SITE, 0)];
  handedOver = [];
});

const certificateEvents = () => tx.events.filter((e) => e.entity === 'certificate');

describe('ClientCertificateUseCases', () => {
  it('creates a live draft with canonical ids, then issues number 1 with frozen totals', async () => {
    const draft = await useCases().create({
      projectId: P,
      userId: 'pm',
      request: { scope: scope() },
    });
    expect(draft).toMatchObject({ status: 'draft', version: 1, number: null });
    expect(draft.scope.siteIds).toEqual([SITE]);
    expect(draft.lines[0]).toMatchObject({ quantity: '3', lineTotal: '30' });
    expect(draft.totals.grandTotal).toBe('34.2');
    const issued = await useCases().issue({
      projectId: P,
      certificateId: draft.id,
      userId: 'pm',
      request: { issueDate: '2026-11-29', confirmNoPlanning: true, expectedVersion: 1 },
    });
    expect(issued).toMatchObject({
      status: 'issued',
      number: 1,
      version: 1,
      issueDate: '2026-11-29',
    });
    expect(tx.sources).toHaveLength(1);
    expect(tx.versions.get(`${draft.id}:1`)?.header).toEqual({
      ...tx.header,
      sites: [{ id: SITE, name: 'A' }],
    });
    expect(tx.events[1]?.payload).toMatchObject({ header: { workOrderNumber: 'WO-1' } });
    expect(certificateEvents().map((e) => e.type)).toEqual([
      'certificate.created',
      'certificate.issued',
    ]);
    expect(tx.locks).toBe(2);
    const list = await useCases().list(P);
    expect(list.items).toEqual([
      expect.objectContaining({ number: 1, grandTotal: '34.2', lineCount: 1 }),
    ]);
  });

  it('refuses empty scopes, unknown cabinets, open cuts it does not have and overlaps', async () => {
    tx.lines = [];
    expect(
      await reason(useCases().create({ projectId: P, userId: 'pm', request: { scope: scope() } })),
    ).toBe('NOTHING_TO_INVOICE');
    tx.lines = [workLine()];
    const unknown = {
      ...scope(),
      cabinets: [{ siteId: SITE, cabinetName: '7-7', part: 'both' as const }],
    };
    expect(
      await reason(useCases().create({ projectId: P, userId: 'pm', request: { scope: unknown } })),
    ).toBe('CABINET_NOT_FOUND');
    const cut = { ...scope(), addClientCuts: [{ workOrderItemId: ITEM, quantity: '1' }] };
    expect(
      await reason(useCases().create({ projectId: P, userId: 'pm', request: { scope: cut } })),
    ).toBe('CUT_NOT_AVAILABLE');
    await useCases().create({ projectId: P, userId: 'pm', request: { scope: scope('civil') } });
    expect(
      await reason(useCases().create({ projectId: P, userId: 'pm', request: { scope: scope() } })),
    ).toBe('OVERLAPS_DRAFT');
  });

  it('answers NOT_FOUND without a work order or certificate', async () => {
    tx.context = null;
    await expect(useCases().options(P)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    tx.context = new FakeTx().context;
    await expect(useCases().get(P, 'missing')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('checks status, version, VAT, zones and planning at issue', async () => {
    const draft = await useCases().create({
      projectId: P,
      userId: 'pm',
      request: { scope: scope() },
    });
    const issue = (over: Partial<{ confirmNoPlanning: boolean; expectedVersion: number }> = {}) =>
      useCases().issue({
        projectId: P,
        certificateId: draft.id,
        userId: 'pm',
        request: { issueDate: '2026-11-29', confirmNoPlanning: false, expectedVersion: 1, ...over },
      });
    expect(await reason(issue({ expectedVersion: 3 }))).toBe('VERSION_CHANGED');
    tx.context = { ...(tx.context as WorkOrderContext), vatPercent: null };
    expect(await reason(issue())).toBe('VAT_PERCENT_MISSING');
    tx.context = { ...tx.context, vatPercent: '14' };
    tx.lines = [
      workLine(),
      workLine({ updateId: 'u2', featureId: 'r', featureType: 'route', cabinetKey: null }),
    ];
    expect(await reason(issue())).toBe('OUTSIDE_ZONE_WORK');
    tx.lines = [workLine()];
    expect(await reason(issue())).toBe('PLANNING_MISSING');
    expect(tx.counter).toBe(0);
    await issue({ confirmNoPlanning: true });
    expect(await reason(issue({ confirmNoPlanning: true }))).toBe('NOT_DRAFT');
  });

  it('revises with a reason, records the client approval and is final then', async () => {
    const draft = await useCases().create({
      projectId: P,
      userId: 'pm',
      request: { scope: scope() },
    });
    expect(
      await reason(
        useCases().revise({
          projectId: P,
          certificateId: draft.id,
          userId: 'pm',
          request: revision('r'),
        }),
      ),
    ).toBe('NOT_ISSUED');
    await useCases().issue({
      projectId: P,
      certificateId: draft.id,
      userId: 'pm',
      request: { issueDate: '2026-11-29', confirmNoPlanning: true, expectedVersion: 1 },
    });
    tx.header = { ...tx.header, workOrderNumber: 'WO-2' };
    const revised = await useCases().revise({
      projectId: P,
      certificateId: draft.id,
      userId: 'pm',
      request: revision('fix'),
    });
    expect(revised).toMatchObject({ version: 2, number: 1, issueDate: '2026-11-29' });
    expect([1, 2].map((v) => tx.versions.get(`${draft.id}:${v}`)?.header.workOrderNumber)).toEqual([
      'WO-1',
      'WO-2',
    ]);
    expect(revised.history.map((h) => h.reason)).toEqual([null, 'fix']);

    const approve = (clientQuantity: string, itemId = ITEM) =>
      useCases().recordClientApproval({
        projectId: P,
        certificateId: draft.id,
        userId: 'pm',
        request: {
          approvedOn: '2026-12-01',
          lines: [{ workOrderItemId: itemId, clientQuantity }],
          note: null,
          expectedVersion: 2,
        },
      });
    expect(await reason(approve('4'))).toBe('CLIENT_QUANTITY_ABOVE_CERTIFICATE');
    await expect(approve('1', '00000000-0000-4000-8000-0000000000ff')).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    const approved = await approve('2');
    expect(approved).toMatchObject({ status: 'client_approved', clientApprovedOn: '2026-12-01' });
    expect(approved.lines[0]).toMatchObject({ clientQuantity: '2', clientCut: '1' });
    expect(await reason(approve('2'))).toBe('FINAL');
  });

  it('drafts use the work order allowance % live; issue and revision freeze it', async () => {
    tx.context = { ...(tx.context as WorkOrderContext), allowancePercent: '15' };
    const draft = await useCases().create({
      projectId: P,
      userId: 'pm',
      request: { scope: scope() },
    });
    // 30 works → 4.5 علاوة → 34.5 → VAT 14% 4.83 → 39.33.
    expect(draft.totals).toMatchObject({
      worksTotal: '30',
      allowancePercent: '15',
      allowance: '4.5',
      totalBeforeVat: '34.5',
      vatPercent: '14',
      vat: '4.83',
      grandTotal: '39.33',
    });
    tx.context = { ...tx.context, allowancePercent: '12.5' };
    expect((await useCases().get(P, draft.id)).totals.allowance).toBe('3.75');
    const issued = await useCases().issue({
      projectId: P,
      certificateId: draft.id,
      userId: 'pm',
      request: { issueDate: '2026-11-29', confirmNoPlanning: true, expectedVersion: 1 },
    });
    expect(tx.versions.get(`${draft.id}:1`)?.allowancePercent).toBe('12.5');
    expect(issued.totals).toMatchObject({ allowance: '3.75', grandTotal: '38.475' });
    expect(certificateEvents().at(-1)?.payload).toMatchObject({ allowancePercent: '12.5' });

    // The work order changes: the issued version keeps its frozen %; a revision takes the new one.
    tx.context = { ...tx.context, allowancePercent: null };
    expect((await useCases().get(P, draft.id)).totals.allowancePercent).toBe('12.5');
    const revised = await useCases().revise({
      projectId: P,
      certificateId: draft.id,
      userId: 'pm',
      request: revision('fix'),
    });
    expect(tx.versions.get(`${draft.id}:2`)?.allowancePercent).toBeNull();
    expect(revised.totals).toMatchObject({
      allowancePercent: null,
      allowance: null,
      grandTotal: '34.2',
    });
  });

  it('freezes the materials of the lines it took, and recomputes them at a revision', async () => {
    const material = (materialId: string, updateId: string) => ({
      updateId,
      materialId,
      versionNo: 2,
      nameKey: 'k',
      name: 'n',
      unit: 'u',
      kind: 'box' as const,
      quantity: '1.5',
    });
    const [line] = tx.lines;
    if (!line) throw new Error('no line');
    tx.materials = [material('m1', line.updateId), material('m2', 'later')];
    const draft = await useCases().create({
      projectId: P,
      userId: 'pm',
      request: { scope: scope() },
    });
    await useCases().issue({
      projectId: P,
      certificateId: draft.id,
      userId: 'pm',
      request: { issueDate: '2026-11-29', confirmNoPlanning: true, expectedVersion: 1 },
    });
    const ids = (version: number) =>
      tx.frozen.get(`${draft.id}:${version}`)?.map((m) => m.materialId);
    expect(ids(1)).toEqual(['m1']);
    const fact = { versionNo: 2, name: 'n', unit: 'u', quantity: '1.5' };
    expect(certificateEvents().at(-1)?.payload).toMatchObject({
      materials: [{ materialId: 'm1', ...fact }],
    });
    tx.lines = [line, { ...line, updateId: 'later' }];
    await useCases().revise({
      projectId: P,
      certificateId: draft.id,
      userId: 'pm',
      request: revision('r'),
    });
    expect(ids(1)).toEqual(['m1']);
    expect(ids(2)).toEqual(['m1', 'm2']);
    // Asked for the lines of its own sources, its own rows never counting as taken.
    const keyOf = (updateId: string) => `${updateId}:${line.lineNo}`;
    expect(tx.materialReads).toEqual([
      [draft.id, [keyOf(line.updateId)]],
      [draft.id, [keyOf(line.updateId), keyOf('later')]],
    ]);
  });

  it('issues without any material', async () => {
    const draft = await useCases().create({
      projectId: P,
      userId: 'pm',
      request: { scope: scope() },
    });
    await useCases().issue({
      projectId: P,
      certificateId: draft.id,
      userId: 'pm',
      request: { issueDate: '2026-11-29', confirmNoPlanning: true, expectedVersion: 1 },
    });
    expect(tx.frozen.get(`${draft.id}:1`)).toEqual([]);
    expect(certificateEvents().at(-1)?.payload).toMatchObject({ materials: [] });
  });

  it('edits and deletes drafts only, with the version', async () => {
    const draft = await useCases().create({
      projectId: P,
      userId: 'pm',
      request: { scope: scope() },
    });
    const edited = await useCases().updateScope({
      projectId: P,
      certificateId: draft.id,
      userId: 'pm',
      request: { scope: scope('civil'), expectedVersion: 1 },
    });
    expect(edited.version).toBe(2);
    expect(
      await reason(
        useCases().deleteDraft({
          projectId: P,
          certificateId: draft.id,
          userId: 'pm',
          expectedVersion: 1,
        }),
      ),
    ).toBe('VERSION_CHANGED');
    await useCases().deleteDraft({
      projectId: P,
      certificateId: draft.id,
      userId: 'pm',
      expectedVersion: 2,
    });
    expect(tx.records.size).toBe(0);
    expect(certificateEvents().at(-1)?.type).toBe('certificate.draft_deleted');
  });

  it('lists the options with open flags and open cuts', async () => {
    tx.items = [{ ...(tx.items[0] as ItemFacts), clientCutOpen: '1.5' }];
    const options = await useCases().options(P);
    expect(options.cabinets).toEqual([
      {
        siteId: SITE,
        cabinetName: '1-4',
        civilOpen: true,
        installationOpen: false,
        civil: { ready: true, holding: [], holdingCount: 0 },
      },
    ]);
    expect(options.mainElements[0]).toMatchObject({ civilOpen: false, installationOpen: false });
    expect(options.clientCuts).toEqual([expect.objectContaining({ open: '1.5' })]);
    expect(options.vatPercent).toBe('14');
  });
});

describe('finished cabinets and their numbers (ADR-097)', () => {
  const caught = (work: Promise<unknown>): Promise<unknown> =>
    work.then(
      () => 'resolved',
      (error: { details?: unknown }) => error.details,
    );
  const create = () =>
    useCases().create({ projectId: P, userId: 'pm', request: { scope: scope() } });
  const issue = (id: string, expectedVersion: number) =>
    useCases().issue({
      projectId: P,
      certificateId: id,
      userId: 'pm',
      request: { issueDate: '2026-12-26', confirmNoPlanning: true, expectedVersion },
    });
  let drawing: DrawingStateSource;

  beforeEach(() => {
    tx.lines = [workLine()];
    drawing = cabinetSource(SITE, 3);
    for (const n of [1, 2, 3]) installBox(drawing, n);
    tx.drawings = [drawing];
  });

  it('refuses a cabinet that is not finished, telling what is left', async () => {
    drawing.work = drawing.work.filter((line) => line.featureId !== boxId(2));
    expect(await caught(create())).toMatchObject({
      reason: 'CABINET_NOT_FINISHED',
      picks: [{ stage: 'installation', cabinetName: '1-4', holdingCount: 2 }],
    });
    // Its finished stage alone may enter.
    const draft = await useCases().create({
      projectId: P,
      userId: 'pm',
      request: { scope: scope('civil') },
    });
    expect(draft.checks.unfinished).toEqual([]);
  });

  it('a draft whose cabinet is open again says so and is not issued', async () => {
    const draft = await create();
    drawing.work.pop();
    expect((await useCases().get(P, draft.id)).checks.unfinished).toHaveLength(1);
    expect(await caught(issue(draft.id, 1))).toMatchObject({ reason: 'CABINET_NOT_FINISHED' });
  });

  it('proposes 1, 2, 3…, keeps what was typed, refuses a gap and freezes at issue', async () => {
    const draft = await create();
    const proposed = await useCases().numbers(P, draft.id);
    expect(proposed.rows.map((row) => row.code)).toEqual(['1-4/1', '1-4/2', '1-4/3']);

    const save = (numbers: CertificateNumberEdit[], expectedVersion = 1) =>
      useCases().saveNumbers({
        projectId: P,
        certificateId: draft.id,
        userId: 'pm',
        request: { numbers, expectedVersion },
      });
    expect(await caught(save([{ featureId: boxId(1), number: 9 }]))).toMatchObject({
      reason: 'NUMBERS_INVALID',
    });
    const saved = await save([
      { featureId: boxId(1).toUpperCase(), number: 3 },
      { featureId: boxId(2), number: 2 },
      { featureId: boxId(3), number: 1 },
    ]);
    expect(saved.version).toBe(2);
    // The proposal itself is not kept as typed.
    expect(tx.records.get(draft.id)?.numbers).toEqual([
      { featureId: boxId(1), number: 3 },
      { featureId: boxId(3), number: 1 },
    ]);
    expect(await caught(save([], 1))).toMatchObject({ reason: 'VERSION_CHANGED' });

    await issue(draft.id, 2);
    const frozen = await useCases().numbers(P, draft.id);
    expect(frozen.rows.map((row) => [row.featureId, row.planCode, row.code])).toEqual([
      [boxId(3), '1-4/3', '1-4/1'],
      [boxId(2), '1-4/2', '1-4/2'],
      [boxId(1), '1-4/1', '1-4/3'],
    ]);
    expect(await caught(save([], 1))).toMatchObject({ reason: 'NOT_DRAFT' });

    // A new version starts from the numbers in force.
    drawing.numbers = frozen.rows.map(({ featureId, code }) => ({ featureId, code }));
    await useCases().revise({
      projectId: P,
      certificateId: draft.id,
      userId: 'pm',
      request: revision('again'),
    });
    const again = (await useCases().numbers(P, draft.id)).rows;
    expect(again.map((row) => [row.featureId, row.code])).toEqual(
      frozen.rows.map((row) => [row.featureId, row.code]),
    );
  });

  it('freezes the drawing with each version, with its own numbers, and hands it over', async () => {
    const draft = await create();
    await useCases().saveNumbers({
      projectId: P,
      certificateId: draft.id,
      userId: 'pm',
      request: {
        numbers: [
          { featureId: boxId(1), number: 2 },
          { featureId: boxId(2), number: 1 },
        ],
        expectedVersion: 1,
      },
    });
    expect(tx.exports).toEqual([]);
    await issue(draft.id, 2);
    expect(tx.exports).toHaveLength(1);
    expect(handedOver).toEqual(tx.exports);
    const [file] = tx.exports;
    expect(file).toMatchObject({
      projectId: P,
      revisionId: drawing.revision.id,
      requestedBy: 'pm',
      certificate: { id: draft.id, version: 1 },
      model: { kind: 'certificate' },
    });
    const written = (id: string) =>
      file?.model.texts.filter((text) => text.elementId === id).flatMap((text) => text.lines);
    expect(written(boxId(1))).toContain('1-4/2');
    expect(written(boxId(2))).toContain('1-4/1');
    expect(tx.events.at(-1)).toMatchObject({
      type: 'asbuilt_export.requested',
      entityId: file?.id,
      payload: { certificateId: draft.id, certificateVersion: 1 },
    });

    await useCases().revise({
      projectId: P,
      certificateId: draft.id,
      userId: 'pm',
      request: revision('again'),
    });
    expect(tx.exports.map((row) => row.certificate?.version)).toEqual([1, 2]);
    expect(handedOver).toHaveLength(2);
  });

  it('hands nothing over when the issue is refused', async () => {
    const draft = await create();
    drawing.work.pop();
    await caught(issue(draft.id, 1));
    expect(tx.exports).toEqual([]);
    expect(handedOver).toEqual([]);
  });

  it('tells what holds each cabinet while the scope is picked', async () => {
    drawing.work.pop();
    const options = await useCases().options(P);
    expect(options.cabinets[0]?.civil).toMatchObject({ ready: true });
    expect(options.cabinets[0]?.installation).toBeUndefined();
  });
});
