import type { InstalledMaterial, MaterialRow, PatchCordTotals } from '@ftth/shared';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import type { ExecutionScope } from '../../execution/application/ports.js';
import type {
  FrozenMaterial,
  MaterialDecision,
  MaterialLine,
  WorkLine,
} from '../domain/installed-materials.js';

/** The caller: his reach for the request's own permission, and what else he holds. */
export interface MaterialsCaller {
  userId: string;
  reach: ExecutionScope;
  /** Reach of `execution:write` / `execution:review`; null = not granted. */
  write: ExecutionScope | null;
  review: ExecutionScope | null;
}

/** A cabinet of a site (`cabinetNameKey`). */
export interface CabinetRef {
  siteId: string;
  key: string;
}

export interface UpdateFacts {
  id: string;
  recordedBy: string;
  /** Null = a drawing not given to a site yet. */
  siteId: string | null;
  featureType: string | null;
  /** The cabinet the update's element belongs to. */
  cabinetKey: string | null;
  contractId: string | null;
}

/** A line as the pages show it (versions, decisions) and as the rules read it. */
export interface MaterialRecord {
  line: MaterialLine;
  view: InstalledMaterial;
}

export interface CabinetTotals extends PatchCordTotals {
  siteId: string;
  siteName: string;
  cabinetName: string;
}

/** One transaction (a read-only snapshot for `read`). */
export interface InstalledMaterialsTx {
  /** Serialises with phone pushes, line reviews and other saves of the project. */
  lockProject(projectId: string): Promise<void>;
  /** The update when it lies in the scope; `lock` = `FOR UPDATE`. */
  findUpdate(
    projectId: string,
    updateId: string,
    scope: ExecutionScope,
    lock: boolean,
  ): Promise<UpdateFacts | null>;
  /** Saves + decisions so far. */
  versionOf(updateId: string): Promise<number>;
  /** Every line of the update (removed ones too), in recording order. */
  materials(updateId: string): Promise<MaterialRecord[]>;
  /** The update's lines of role `work`. */
  workLines(update: UpdateFacts): Promise<WorkLine[]>;
  /** The contract's list in force (its own sheet, else the base list). */
  listOf(contractId: string): Promise<MaterialRow[]>;
  /** Totals of one cabinet, without the materials of `exceptUpdateId`. */
  cabinetTotals(
    projectId: string,
    contractId: string | null,
    cabinet: CabinetRef,
    exceptUpdateId: string | null,
  ): Promise<PatchCordTotals>;
  /** Every cabinet of the scope's sites with recorded work or materials, by site then cabinet. */
  allCabinetTotals(projectId: string, scope: ExecutionScope): Promise<CabinetTotals[]>;

  insertSave(input: {
    projectId: string;
    updateId: string;
    saveNo: number;
    userId: string;
    at: Date;
  }): Promise<void>;
  /** The number of the update's next save. */
  nextSaveNo(updateId: string): Promise<number>;
  insertMaterial(input: {
    id: string;
    projectId: string;
    updateId: string;
    material: FrozenMaterial;
  }): Promise<void>;
  insertVersion(input: {
    materialId: string;
    updateId: string;
    saveNo: number;
    versionNo: number;
    decisionCount: number;
    removed: boolean;
    quantity: string;
    details: MaterialLine['details'];
  }): Promise<void>;
  insertDecision(input: MaterialDecision & { userId: string; at: Date }): Promise<void>;
  appendEvent(event: DomainEventInput): Promise<void>;
}

export interface InstalledMaterialsUnitOfWork {
  run<T>(work: (tx: InstalledMaterialsTx) => Promise<T>): Promise<T>;
  /** Read-only, one snapshot for every read (a page never mixes two versions). */
  read<T>(work: (tx: InstalledMaterialsTx) => Promise<T>): Promise<T>;
}
