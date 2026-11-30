import {
  BLOWING_MAIN_GROUP,
  EVENT_ENTITIES,
  EVENT_TYPES,
  materialNameKey,
  type MaterialDetails,
  type PatchCordTotals,
} from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../../common/app-error.js';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import type { MaterialLine, WorkLine } from '../domain/installed-materials.js';
import { buildRows } from '../domain/materials-lists.js';
import type {
  CabinetTotals,
  InstalledMaterialsTx,
  InstalledMaterialsUnitOfWork,
  MaterialRecord,
  MaterialsCaller,
  UpdateFacts,
} from './installed-materials.ports.js';
import {
  GetUpdateMaterialsUseCase,
  ListCabinetMaterialWarningsUseCase,
  ReviewUpdateMaterialsUseCase,
  SaveUpdateMaterialsUseCase,
} from './installed-materials.use-cases.js';

const SITE = 'site';
const OWNER = 'owner';
const NONE: MaterialDetails = {
  drumStart: null,
  drumEnd: null,
  bundleNo: null,
  tubeColour: null,
  address: null,
};
const ABF = 'ABF 36';
const CORD = 'باتش كورد 2 متر';
const SPLITTER = 'مقسم اشارة 1:4 فرعه';
const clock = { now: () => new Date('2026-11-30T10:00:00Z') };

const record = (id: string, over: Partial<MaterialLine> = {}): MaterialRecord => {
  const line: MaterialLine = {
    id,
    name: ABF,
    nameKey: materialNameKey(ABF),
    unit: 'متر',
    kind: 'abf',
    specs: { cores: '36' },
    main: BLOWING_MAIN_GROUP,
    quantity: '10',
    details: NONE,
    status: 'pending',
    removed: false,
    versionNo: 1,
    decisionCount: 0,
    inCertificate: false,
    ...over,
  };
  const { name, unit, kind, specs, main, quantity, details, status } = line;
  return {
    line,
    view: {
      id,
      name,
      unit,
      kind,
      specs,
      main,
      quantity,
      details,
      status,
      reason: null,
      inCertificate: line.inCertificate,
      versions: [],
      decisions: [],
    },
  };
};

interface World {
  update: UpdateFacts;
  version: number;
  records: MaterialRecord[];
  workLines: WorkLine[];
  others: PatchCordTotals;
  all: CabinetTotals[];
  calls: string[];
  writes: Record<string, unknown>[];
  events: DomainEventInput[];
}

const world = (over: Partial<World> = {}): World => ({
  update: {
    id: 'u',
    recordedBy: OWNER,
    siteId: SITE,
    featureType: 'route',
    cabinetKey: null,
    contractId: 'contract',
  },
  version: 3,
  records: [],
  workLines: [{ main: BLOWING_MAIN_GROUP, quantity: '10', status: 'pending' }],
  others: { splitters: '0', boxes: 0, recorded: '0' },
  all: [],
  calls: [],
  writes: [],
  events: [],
  ...over,
});

function uowOf(w: World): InstalledMaterialsUnitOfWork {
  const write = (kind: string) => async (input: object) => {
    w.writes.push({ kind, ...input });
  };
  const tx: InstalledMaterialsTx = {
    lockProject: async () => {
      w.calls.push('lockProject');
    },
    findUpdate: async (_project, id, scope, lock) => {
      w.calls.push(lock ? 'lockUpdate' : 'findUpdate');
      const reached =
        scope.kind === 'project' ||
        (w.update.siteId !== null && scope.siteIds.includes(w.update.siteId));
      return reached && id === w.update.id ? w.update : null;
    },
    versionOf: async () => {
      w.calls.push('versionOf');
      return w.version;
    },
    materials: async () => w.records,
    workLines: async () => w.workLines,
    listOf: async () =>
      buildRows(
        [ABF, CORD, SPLITTER].map((name) => ({ key: materialNameKey(name), name, unit: 'u' })),
        new Map(),
        null,
      ),
    cabinetTotals: async () => w.others,
    allCabinetTotals: async () => w.all,
    nextSaveNo: async () => 2,
    insertSave: write('save'),
    insertMaterial: write('material'),
    insertVersion: write('version'),
    insertDecision: write('decision'),
    appendEvent: async (event) => {
      w.events.push(event);
    },
  };
  return { run: (work) => work(tx), read: (work) => work(tx) };
}

const SITES = { kind: 'sites' as const, siteIds: [SITE] };
const supervisor: MaterialsCaller = { userId: OWNER, reach: SITES, write: SITES, review: null };
const qc: MaterialsCaller = {
  userId: 'qc',
  reach: { kind: 'project' },
  write: null,
  review: { kind: 'project' },
};
const base = { projectId: 'p', updateId: 'u' };

const save = (
  w: World,
  lines: Parameters<SaveUpdateMaterialsUseCase['execute']>[0]['request']['lines'],
  over: { caller?: MaterialsCaller; expectedVersion?: number } = {},
) => {
  let n = 0;
  const ids = { next: () => `new-${++n}` };
  return new SaveUpdateMaterialsUseCase(uowOf(w), clock, ids).execute({
    ...base,
    caller: over.caller ?? supervisor,
    request: { expectedVersion: over.expectedVersion ?? 3, lines },
  });
};
const review = (
  w: World,
  decisions: Parameters<ReviewUpdateMaterialsUseCase['execute']>[0]['request']['decisions'],
  expectedVersion = 3,
) =>
  new ReviewUpdateMaterialsUseCase(uowOf(w), clock).execute({
    ...base,
    caller: qc,
    request: { expectedVersion, decisions },
  });

const failure = async (run: Promise<unknown>): Promise<AppError> => {
  const error: unknown = await run.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof AppError)) throw new Error('expected an AppError');
  return error;
};
const add = (name: string, quantity: string) => ({ id: null, name, quantity, details: NONE });

describe('GetUpdateMaterialsUseCase', () => {
  const get = (w: World, caller: MaterialsCaller) =>
    new GetUpdateMaterialsUseCase(uowOf(w)).execute({ ...base, caller });

  it('shows the owner what he may add', async () => {
    const w = world({ records: [record('a'), record('gone', { removed: true })] });
    const result = await get(w, supervisor);
    expect(result).toMatchObject({
      updateId: 'u',
      version: 3,
      canEdit: true,
      canReview: false,
      hasCabinet: false,
      blowingQuantity: '10',
      cableMismatch: null,
      patchCords: null,
    });
    expect(result.offered.map((o) => o.name)).toEqual([ABF]);
    expect(result.lines.map((l) => l.id)).toEqual(['a']);
    expect(w.calls).toEqual(['findUpdate', 'versionOf']);
  });

  it('offers nothing to anyone who cannot edit and tells who reviews', async () => {
    const w = world();
    expect(await get(w, qc)).toMatchObject({ canEdit: false, canReview: true, offered: [] });
    const colleague = { ...supervisor, userId: 'other' };
    expect(await get(w, colleague)).toMatchObject({ canEdit: false, offered: [] });
    // The recorder whose write reach no longer holds the site.
    const moved: MaterialsCaller = { ...supervisor, write: { kind: 'sites', siteIds: [] } };
    expect(await get(w, moved)).toMatchObject({ canEdit: false, offered: [] });
  });

  it('shows the mismatch and the patch cords of the cabinet', async () => {
    const w = world({
      update: { ...world().update, featureType: 'cabinet', cabinetKey: 'K1' },
      records: [record('a', { quantity: '12.5' })],
      others: { splitters: '1', boxes: 2, recorded: '1' },
    });
    expect(await get(w, supervisor)).toMatchObject({
      hasCabinet: true,
      cableMismatch: { materials: '12.5', works: '10' },
      patchCords: { minimum: '3', recorded: '1', missing: '2' },
    });
  });

  it('has no cabinet totals for a drawing without a site, and no list without a contract', async () => {
    const w = world({
      update: { ...world().update, siteId: null, cabinetKey: 'K1', contractId: null },
    });
    const pm: MaterialsCaller = {
      userId: OWNER,
      reach: { kind: 'project' },
      write: { kind: 'project' },
      review: { kind: 'project' },
    };
    expect(await get(w, pm)).toMatchObject({ canEdit: true, offered: [], patchCords: null });
  });

  it('answers 404 outside the reach', async () => {
    const error = await failure(
      get(world(), { ...supervisor, reach: { kind: 'sites', siteIds: ['elsewhere'] } }),
    );
    expect(error.code).toBe('NOT_FOUND');
  });
});

describe('SaveUpdateMaterialsUseCase', () => {
  it('locks the project first, then the update, then compares the version', async () => {
    const w = world();
    await save(w, [add(ABF, '10')]);
    expect(w.calls.slice(0, 3)).toEqual(['lockProject', 'lockUpdate', 'versionOf']);
  });

  it('writes one save with a version per touched line and one event', async () => {
    const w = world({
      records: [
        record('keep', { quantity: '4', status: 'returned', decisionCount: 1, versionNo: 2 }),
        record('drop', { quantity: '3' }),
      ],
    });
    await save(w, [{ ...add(ABF, '6'), id: 'keep' }, add(ABF, '4')]);
    const at = clock.now();
    expect(w.writes).toEqual([
      { kind: 'save', projectId: 'p', updateId: 'u', saveNo: 2, userId: OWNER, at },
      expect.objectContaining({
        kind: 'material',
        id: 'new-1',
        material: expect.objectContaining({ name: ABF, unit: 'u', main: BLOWING_MAIN_GROUP }),
      }),
      expect.objectContaining({ materialId: 'new-1', versionNo: 1, decisionCount: 0, saveNo: 2 }),
      expect.objectContaining({
        materialId: 'keep',
        versionNo: 3,
        decisionCount: 1,
        removed: false,
        quantity: '6',
      }),
      expect.objectContaining({ materialId: 'drop', versionNo: 2, removed: true, quantity: '3' }),
    ]);
    expect(w.events).toHaveLength(1);
    expect(w.events[0]).toMatchObject({
      entity: EVENT_ENTITIES.executionUpdate,
      entityId: 'u',
      type: EVENT_TYPES.updateMaterialsSaved,
      actorId: OWNER,
      payload: {
        saveNo: 2,
        added: [{ id: 'new-1', name: ABF, quantity: '4' }],
        changed: [{ id: 'keep', quantity: '6' }],
        removed: [{ id: 'drop', quantity: '3' }],
      },
    });
  });

  it('writes nothing when nothing changes', async () => {
    const w = world({ records: [record('a')] });
    await save(w, [{ ...add(ABF, '10.0'), id: 'a' }]);
    expect(w.writes).toEqual([]);
    expect(w.events).toEqual([]);
  });

  it.each([
    ['MATERIALS_CHANGED', {}, [], { expectedVersion: 2 }],
    ['NOT_OWN_UPDATE', {}, [], { caller: { ...supervisor, userId: 'other' }, expectedVersion: 3 }],
    ['MATERIAL_NOT_OFFERED', {}, [add('ODF 36', '1')], {}],
    ['CABLE_MISMATCH', {}, [add(ABF, '9.9999')], {}],
    ['LINE_LOCKED', {}, [{ ...add(ABF, '10'), id: 'unknown' }], {}],
  ] as const)('refuses with %s and writes nothing', async (reason, over, lines, options) => {
    const w = world(over);
    const error = await failure(save(w, [...lines], options));
    expect(error.code).toBe('CONFLICT');
    expect(error.details).toMatchObject({ reason });
    expect(w.writes).toEqual([]);
  });

  it('answers 404 outside the reach before anything else', async () => {
    const w = world();
    const error = await failure(
      save(w, [], {
        caller: { ...supervisor, userId: 'x', reach: { kind: 'sites', siteIds: [] } },
      }),
    );
    expect(error.code).toBe('NOT_FOUND');
  });

  it('lets a pm save the update he recorded himself', async () => {
    const pm: MaterialsCaller = {
      userId: OWNER,
      reach: { kind: 'project' },
      write: { kind: 'project' },
      review: { kind: 'project' },
    };
    const w = world();
    await save(w, [add(ABF, '10')], { caller: pm });
    expect(w.events).toHaveLength(1);
  });

  describe('patch cords', () => {
    const cabinet = (others: PatchCordTotals, key: string | null = 'K1') =>
      world({
        update: { ...world().update, featureType: 'cabinet', cabinetKey: key },
        workLines: [{ main: 'مقسم اشارة', quantity: '1', status: 'pending' }],
        others,
      });

    it('holds the cumulative minimum over the cabinet', async () => {
      const others = { splitters: '1', boxes: 2, recorded: '1' };
      // Minimum 1 + 1 + 2 = 4; 1 recorded elsewhere.
      const short = await failure(save(cabinet(others), [add(SPLITTER, '1'), add(CORD, '2')]));
      expect(short.details).toMatchObject({
        reason: 'PATCH_CORDS_BELOW_MIN',
        minimum: '4',
        recorded: '3',
      });
      const w = cabinet(others);
      await save(w, [add(SPLITTER, '1'), add(CORD, '3')]);
      expect(w.events).toHaveLength(1);
    });

    it('skips a save without patch cords and an element without a cabinet', async () => {
      const others = { splitters: '1', boxes: 2, recorded: '1' };
      const w = cabinet(others);
      await save(w, [add(SPLITTER, '5')]);
      expect(w.events).toHaveLength(1);
      const none = cabinet(others, null);
      await save(none, [add(CORD, '1')]);
      expect(none.events).toHaveLength(1);
    });
  });
});

describe('ReviewUpdateMaterialsUseCase', () => {
  it('writes a decision row and an event per line', async () => {
    const w = world({ records: [record('a', { versionNo: 2, decisionCount: 1 })] });
    await review(w, [{ id: 'a', decision: 'approve', reason: null }]);
    expect(w.calls.slice(0, 3)).toEqual(['lockProject', 'lockUpdate', 'versionOf']);
    expect(w.writes).toEqual([
      expect.objectContaining({ kind: 'decision', decision: 'approve', userId: 'qc' }),
    ]);
    expect(w.events[0]).toMatchObject({
      entity: EVENT_ENTITIES.updateMaterial,
      entityId: 'a',
      type: EVENT_TYPES.updateMaterialDecided,
      payload: { decisionNo: 2, versionNo: 2, previousStatus: 'pending', quantity: '10' },
    });
  });

  it('refuses a stale version and a cable that no longer matches, writing nothing', async () => {
    const w = world({ records: [record('a')] });
    const stale = await failure(review(w, [{ id: 'a', decision: 'approve', reason: null }], 1));
    expect(stale.details).toMatchObject({ reason: 'MATERIALS_CHANGED', currentVersion: 3 });
    const moved = world({
      records: [record('a')],
      workLines: [{ main: BLOWING_MAIN_GROUP, quantity: '8', status: 'pending' }],
    });
    const error = await failure(review(moved, [{ id: 'a', decision: 'approve', reason: null }]));
    expect(error.details).toEqual({ reason: 'CABLE_MISMATCH', materials: '10', works: '8' });
    expect([...w.writes, ...moved.writes]).toEqual([]);
  });
});

describe('ListCabinetMaterialWarningsUseCase', () => {
  it('lists only the cabinets that are short', async () => {
    const totals = (over: Partial<CabinetTotals>): CabinetTotals => ({
      siteId: SITE,
      siteName: 'S',
      cabinetName: 'K1',
      splitters: '1',
      boxes: 1,
      recorded: '2',
      ...over,
    });
    const w = world({
      all: [
        totals({}),
        totals({ cabinetName: 'K2', recorded: '0', boxes: 4, splitters: '0' }),
        totals({ cabinetName: 'K3', recorded: '9' }),
      ],
    });
    const result = await new ListCabinetMaterialWarningsUseCase(uowOf(w)).execute({
      projectId: 'p',
      scope: SITES,
    });
    expect(result.cabinets).toEqual([
      {
        siteId: SITE,
        siteName: 'S',
        cabinetName: 'K2',
        minimum: '4',
        recorded: '0',
        missing: '4',
      },
    ]);
  });
});
