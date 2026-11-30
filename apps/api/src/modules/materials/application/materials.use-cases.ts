import { Readable } from 'node:stream';
import {
  EVENT_ENTITIES,
  EVENT_TYPES,
  MATERIALS_SHEET_MAX_BYTES,
  XLSX_CONTENT_TYPE,
  materialNameKey,
  type ContractMaterialsResponse,
  type MaterialChoice,
  type MaterialsAdminResponse,
  type MaterialsSheetInvalidDetails,
  type SetBaseMaterialRequest,
  type SetMaterialChoiceRequest,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { Clock, IdGenerator } from '../../../common/clock.js';
import { storageKeys, type ObjectStorage } from '../../../common/object-storage.port.js';
import { discardObject } from '../../../common/storage/discard-object.js';
import { readXlsx } from '../../work-orders/application/import.use-cases.js';
import type { WorkbookReader } from '../../work-orders/application/ports.js';
import {
  buildBaseList,
  buildRows,
  isInBaseList,
  knownMains,
  type ChoiceMap,
  type ListedMaterial,
} from '../domain/materials-lists.js';
import { parseMaterialsSheet } from '../domain/materials-sheet.js';
import type { MaterialsQueries, MaterialsUnitOfWork } from './ports.js';

/** Entity of the `events` rows of choices and base-list changes (entity id = the name's key). */
export const MATERIAL_ENTITY = 'material';

const notFoundContract = () => new AppError('NOT_FOUND', 'Contract not found');

/** The stable parts of a choice, as the events carry them. */
const choiceFacts = (choice: MaterialChoice | null) =>
  choice === null ? null : { kind: choice.kind, specs: choice.specs, main: choice.main };

/**
 * Names not read yet in the base list in force and in the sheet in force of every contract: one
 * row per key (first seen: the base list, then contract sheets oldest first).
 */
function unreadOf(
  base: readonly ListedMaterial[],
  contractSheets: ReadonlyArray<{ entries: readonly ListedMaterial[] }>,
  choices: ChoiceMap,
): MaterialsAdminResponse['unread'] {
  const unread = new Map<string, MaterialsAdminResponse['unread'][number]>();
  const unreadRows = (entries: readonly ListedMaterial[]) =>
    buildRows(entries, choices, null).filter((row) => row.warning === 'unread');
  for (const row of unreadRows(base)) {
    unread.set(row.key, {
      key: row.key,
      name: row.name,
      unit: row.unit,
      contractCount: 0,
      choiceVersion: row.choiceVersion,
    });
  }
  for (const sheet of contractSheets) {
    for (const row of unreadRows(sheet.entries)) {
      const seen = unread.get(row.key);
      if (seen) seen.contractCount += 1;
      else {
        unread.set(row.key, {
          key: row.key,
          name: row.name,
          unit: row.unit,
          contractCount: 1,
          choiceVersion: row.choiceVersion,
        });
      }
    }
  }
  return [...unread.values()];
}

export class GetMaterialsAdminUseCase {
  constructor(private readonly queries: MaterialsQueries) {}

  async execute(): Promise<MaterialsAdminResponse> {
    const [choices, changes, sheets, mains] = await Promise.all([
      this.queries.choices(),
      this.queries.baseChanges(),
      this.queries.contractSheets(),
      this.queries.allBoqMains(),
    ]);
    const base = buildBaseList(changes);
    return {
      base: buildRows(base, choices, null),
      unread: unreadOf(base, sheets, choices),
      knownMains: knownMains(mains),
    };
  }
}

/** The admin sets (or clears) the kind, specs and works main group of a name, for every list. */
export class SetMaterialChoiceUseCase {
  constructor(
    private readonly uow: MaterialsUnitOfWork,
    private readonly clock: Clock,
    private readonly get: GetMaterialsAdminUseCase,
  ) {}

  async execute(input: {
    actorId: string;
    request: SetMaterialChoiceRequest;
  }): Promise<MaterialsAdminResponse> {
    const { actorId, request } = input;
    const key = materialNameKey(request.name);
    if (key === '') throw new AppError('VALIDATION_FAILED', 'The name has no readable text');
    await this.uow.run(async (tx) => {
      await tx.lock('choice', key);
      const current = await tx.choiceOf(key);
      if (current.version !== request.expectedVersion) {
        throw new AppError('CONFLICT', 'The material was changed by someone else', {
          reason: 'STALE_VERSION',
          currentVersion: current.version,
        });
      }
      const version = current.version + 1;
      await tx.appendChoice({
        key,
        name: request.name,
        version,
        choice: request.choice,
        actorId,
        at: this.clock.now(),
      });
      await tx.appendEvent({
        projectId: null,
        entity: MATERIAL_ENTITY,
        entityId: key,
        type: EVENT_TYPES.materialChoiceSet,
        actorId,
        payload: {
          key,
          name: request.name,
          before: choiceFacts(current.choice),
          after: choiceFacts(request.choice),
        },
      });
    });
    return this.get.execute();
  }
}

/** The admin adds a material to the base list or takes one out (append-only). */
export class SetBaseMaterialUseCase {
  constructor(
    private readonly uow: MaterialsUnitOfWork,
    private readonly clock: Clock,
    private readonly get: GetMaterialsAdminUseCase,
  ) {}

  async execute(input: {
    actorId: string;
    request: SetBaseMaterialRequest;
  }): Promise<MaterialsAdminResponse> {
    const { actorId, request } = input;
    const key = materialNameKey(request.name);
    if (key === '') throw new AppError('VALIDATION_FAILED', 'The name has no readable text');
    await this.uow.run(async (tx) => {
      await tx.lock('base', key);
      const inList = isInBaseList(key, await tx.baseChangesOf(key));
      if (request.active && inList) {
        throw new AppError('CONFLICT', 'The material is already in the base list', {
          reason: 'ALREADY_IN_LIST',
        });
      }
      if (!request.active && !inList) {
        throw new AppError('NOT_FOUND', 'The material is not in the base list');
      }
      await tx.appendBaseChange({
        key,
        name: request.name,
        unit: request.unit,
        active: request.active,
        actorId,
        at: this.clock.now(),
      });
      await tx.appendEvent({
        projectId: null,
        entity: MATERIAL_ENTITY,
        entityId: key,
        type: EVENT_TYPES.materialBaseChanged,
        actorId,
        payload: { key, name: request.name, unit: request.unit, active: request.active },
      });
    });
    return this.get.execute();
  }
}

export class GetContractMaterialsUseCase {
  constructor(private readonly queries: MaterialsQueries) {}

  async execute(contractId: string): Promise<ContractMaterialsResponse> {
    if (!(await this.queries.contractExists(contractId))) throw notFoundContract();
    const [choices, changes, sheet, contractMains, allMains] = await Promise.all([
      this.queries.choices(),
      this.queries.baseChanges(),
      this.queries.contractSheet(contractId),
      this.queries.contractBoqMains(contractId),
      this.queries.allBoqMains(),
    ]);
    const entries = sheet ? sheet.entries : buildBaseList(changes);
    return {
      contractId,
      sheet: sheet
        ? {
            fileName: sheet.fileName,
            uploadedAt: sheet.uploadedAt.toISOString(),
            uploadedByName: sheet.uploadedByName,
          }
        : null,
      rows: buildRows(entries, choices, contractMains),
      knownMains: knownMains(allMains),
    };
  }
}

/** The admin uploads the contract's materials sheet; it replaces the base list for the contract. */
export class UploadContractMaterialsUseCase {
  constructor(
    private readonly queries: MaterialsQueries,
    private readonly uow: MaterialsUnitOfWork,
    private readonly reader: WorkbookReader,
    private readonly storage: ObjectStorage,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly get: GetContractMaterialsUseCase,
  ) {}

  async execute(input: {
    contractId: string;
    actorId: string;
    file: { fileName: string; buffer: Buffer };
  }): Promise<ContractMaterialsResponse> {
    const { contractId, actorId, file } = input;
    if (!(await this.queries.contractExists(contractId))) throw notFoundContract();
    if (file.buffer.length > MATERIALS_SHEET_MAX_BYTES) {
      throw new AppError('FILE_TOO_LARGE', `Upload exceeds ${MATERIALS_SHEET_MAX_BYTES} bytes`);
    }
    const { workbook } = await readXlsx(file, this.reader);
    const parsed = parseMaterialsSheet(workbook);
    if (!parsed.ok) {
      const details: MaterialsSheetInvalidDetails = {
        reason: 'MATERIALS_SHEET',
        problems: parsed.problems,
      };
      throw new AppError('IMPORT_INVALID', 'Import refused: MATERIALS_SHEET', details);
    }
    const id = this.ids.next();
    const storageKey = storageKeys.contractMaterialsSheet(contractId, id);
    const stored = await this.storage.put(storageKey, Readable.from([file.buffer]), {
      contentType: XLSX_CONTENT_TYPE,
      maxBytes: MATERIALS_SHEET_MAX_BYTES,
    });
    try {
      await this.uow.run(async (tx) => {
        // Two uploads of one contract are serialised; the later one is the sheet in force.
        await tx.lock('contract', contractId);
        if (!(await tx.contractExists(contractId))) throw notFoundContract();
        await tx.insertSheet({
          id,
          contractId,
          storageKey,
          fileName: file.fileName,
          sizeBytes: stored.sizeBytes,
          sha256: stored.sha256,
          rows: parsed.rows,
          actorId,
          at: this.clock.now(),
        });
        await tx.appendEvent({
          projectId: null,
          entity: EVENT_ENTITIES.contract,
          entityId: contractId,
          type: EVENT_TYPES.contractMaterialsUploaded,
          actorId,
          payload: { fileName: file.fileName, sha256: stored.sha256, rowCount: parsed.rows.length },
        });
      });
    } catch (error) {
      await discardObject(this.storage, storageKey);
      throw error;
    }
    return this.get.execute(contractId);
  }
}

/** The contract goes back to the base list (an append-only row; the old sheet stays on record). */
export class RemoveContractMaterialsUseCase {
  constructor(
    private readonly uow: MaterialsUnitOfWork,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly get: GetContractMaterialsUseCase,
  ) {}

  async execute(input: {
    contractId: string;
    actorId: string;
  }): Promise<ContractMaterialsResponse> {
    const { contractId, actorId } = input;
    await this.uow.run(async (tx) => {
      await tx.lock('contract', contractId);
      if (!(await tx.contractExists(contractId))) throw notFoundContract();
      const current = await tx.currentSheet(contractId);
      if (current === null) throw new AppError('NOT_FOUND', 'The contract has no materials sheet');
      await tx.insertRemoval({ id: this.ids.next(), contractId, actorId, at: this.clock.now() });
      await tx.appendEvent({
        projectId: null,
        entity: EVENT_ENTITIES.contract,
        entityId: contractId,
        type: EVENT_TYPES.contractMaterialsRemoved,
        actorId,
        payload: { fileName: current.fileName, sha256: current.sha256 },
      });
    });
    return this.get.execute(contractId);
  }
}
