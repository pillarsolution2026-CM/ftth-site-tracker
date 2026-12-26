import type {
  CoreRange,
  MaterialRow,
  OdfPortRange,
  PatchCordTotals,
  UpdateLineRef,
} from '@ftth/shared';
import type {
  ChangedMaterial,
  LineMaterial,
  SavedMaterial,
} from '../domain/installed-materials.js';

/** A cabinet of a site (`cabinetNameKey`). */
export interface CabinetRef {
  siteId: string;
  key: string;
}

/** Where an element lies: the site of its drawing and the cabinet it belongs to. */
export interface ElementPlace {
  /** Null = a drawing not given to a site yet. */
  siteId: string | null;
  cabinetKey: string | null;
}

/** A recorded line as its materials are checked. */
export interface LineContext extends ElementPlace {
  /** The element of the update; null on a «التخطيط» update. */
  featureId: string | null;
  /** Works main group (ADR-048) of a work line; null when ungrouped and on a `material` line. */
  main: string | null;
  featureType: string | null;
  /** A «التخطيط» update: nothing is offered. */
  planning: boolean;
  /**
   * ADR-084: the part of the line its performer did — the contractor line's scope or the own
   * crew's part (ADR-083); null = the line given whole.
   */
  scope: string | null;
  /** ADR-095: the capacity the works line names (`coreRangeOfLine`); absent or null = none. */
  cores?: CoreRange | null;
}

/**
 * The materials of the works lines inside the caller's transaction (ADR-066). Used by the
 * recording, the line review and the correction (execution module).
 */
export interface LineMaterialsStore {
  /** The list in force of the project's contract (its own sheet, else the base list). */
  listOf(projectId: string): Promise<MaterialRow[]>;
  placeOf(projectId: string, revisionId: string, featureId: string): Promise<ElementPlace>;
  lineContext(projectId: string, ref: UpdateLineRef): Promise<LineContext>;
  /** Works main groups of work-order lines (ungrouped ones absent). */
  mainsOf(projectId: string, workOrderItemIds: readonly string[]): Promise<Map<string, string>>;
  /** Materials in force (removed ones out) of the lines, by line then in recording order. */
  inForce(projectId: string, refs: readonly UpdateLineRef[]): Promise<LineMaterial[]>;
  /**
   * ADR-085: the ODF ports in force on the other boxes of a cabinet — work lines not rejected
   * that hold ports — with each box as drawn («Box 2»).
   */
  portsInCabinet(
    projectId: string,
    cabinet: CabinetRef,
    exceptFeatureId: string,
  ): Promise<{ boxName: string; ranges: OdfPortRange[] }[]>;
  /** Patch-cord totals of one cabinet, as the rows are now. */
  cabinetTotals(projectId: string, cabinet: CabinetRef): Promise<PatchCordTotals>;
  nextSaveNo(updateId: string): Promise<number>;
  /** One save of an update: new materials of its lines and new versions of recorded ones. */
  save(input: {
    projectId: string;
    updateId: string;
    saveNo: number;
    userId: string;
    at: Date;
    added: readonly SavedMaterial[];
    versions: readonly (ChangedMaterial & { removed: boolean })[];
  }): Promise<void>;
}
