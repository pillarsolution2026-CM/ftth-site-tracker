import type {
  AsBuiltEdit,
  AsBuiltEditFlag,
  AsBuiltGeometry,
  CatalogItem,
  CoreRange,
  DrawingLayer,
  DrawingStateSource,
  ExecutionUpdate,
  ElementChanges,
  ElementGroups,
  ElementKey,
  GpsProposalFeatureType,
  ItemGroup,
  LineDimensions,
  LinePart,
  LinePerformer,
  OdfPortRange,
  OfferedMaterial,
  OfflineFeature,
  OpResult,
  PhotoRequirement,
  Placement,
  ProjectXY,
  SetElementStatePayload,
  UpdateFlag,
  UpdateLineRole,
  UpdateListItem,
  UpdateListQuery,
  WorkType,
} from '@ftth/shared';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import type { ApprovedVersions } from '../../asbuilt/domain/review.js';
import type { LineMaterialsStore } from '../../materials/application/line-materials.ports.js';
import type { LineReviewTx } from './line-review.ports.js';

/** Where the caller may act: the whole project, or the features of some sites (ADR-054). */
export type ExecutionScope = { kind: 'project' } | { kind: 'sites'; siteIds: readonly string[] };

export interface StoredOperation {
  projectId: string;
  userId: string;
  deviceId: string;
  payloadSha256: string;
  result: OpResult;
}

export interface FeatureInRevision {
  /** What it is now: a box the As-Built made a رينج is a `ring` (ADR-097). */
  featureType: ExecutionUpdate['featureType'];
  revisionPublishedAt: Date;
  /** «ملغي» in the approved As-Built (ADR-097). */
  cancelled?: boolean;
}

/** A published drawing the device may pick (ADR-049 part B), with its latest revision. */
export interface PublishedDrawing {
  drawingId: string;
  siteId: string | null;
  siteName: string | null;
  kind: 'general' | 'secondary';
  ordinal: number;
  revision: LatestRevision;
}

export interface LatestRevision {
  id: string;
  /** The drawing of the revision (ADR-049 part B). */
  drawingId?: string;
  revNo: number;
  publishedAt: Date;
  hasTiles: boolean;
}

/** The drawing under the features on the phone (owner 2026-12-20): a revision's file view. */
export interface DrawingBackgroundSource {
  cadFileId: string;
  crsEpsg: number;
  metresPerUnit: string;
  placement: Placement | null;
  viewStatus: 'none' | 'queued' | 'ready' | 'failed';
  viewStorageKey: string | null;
  viewSizeBytes: number | null;
}

/** A contractor line as locked for a push (ADR-052). */
export interface ContractorLineFacts {
  id: string;
  workOrderItemId: string;
  quantity: string;
  /** Pending + approved work already recorded on it (rejected work does not count). */
  recordedQuantity: string;
  /** ADR-057: the contractor's registration date on the work order (YYYY-MM-DD). */
  registeredOn: string;
  /** ADR-084: its scope of work as written; null = the whole line. */
  scope: string | null;
}

export interface ItemFacts {
  id: string;
  workType: WorkType | null;
  unit: string;
  /** Effective ADR-048 group of the contract line behind it (rule or admin choice); null = none. */
  group: ItemGroup | null;
  /**
   * ADR-083: the scopes its contractor lines split it into (one per scope key, as first written);
   * empty when the line is not split.
   */
  scopes: readonly { scope: string; scopeKey: string }[];
  /** ADR-095: the capacity the line names (`coreRangeOfLine`); absent or null = none. */
  cores?: CoreRange | null;
}

/** A published drawing of the project as a «التخطيط» update sees it (ADR-056). */
export interface PlanningDrawing {
  drawingId: string;
  /** Null for a drawing not linked to a site yet (never in a site scope). */
  siteId: string | null;
}

export interface NewUpdate {
  id: string;
  projectId: string;
  clientOpId: string;
  /** Null for a «التخطيط» update (ADR-056): then `drawingId` is set. */
  featureId: string | null;
  featureType: ExecutionUpdate['featureType'];
  drawingId: string | null;
  designRevisionId: string;
  workType: WorkType;
  userId: string;
  deviceId: string;
  capturedAt: Date;
  /** ADR-057: the day the work was done (YYYY-MM-DD, Africa/Cairo). */
  workDate: string;
  receivedAt: Date;
  label: string | null;
  note: string | null;
  gps: { lon: number; lat: number; accuracyM: number | null; at: Date } | null;
  flags: readonly UpdateFlag[];
  acknowledgedWarnings: readonly string[];
  lines: readonly {
    workOrderItemId: string;
    quantity: string;
    role: UpdateLineRole;
    performer: LinePerformer | null;
    dimensions: LineDimensions | null;
    /** ADR-085: the box's ODF ports; absent or empty = none. */
    odfPorts?: readonly OdfPortRange[];
    /** ADR-097: where on the route; absent or null = none marked. */
    part?: LinePart | null;
  }[];
  photos: readonly {
    photoId: string;
    requirementKey: string;
    sha256: string;
    sizeBytes: number;
    takenAt: Date;
    gps: { lon: number; lat: number; accuracyM: number | null } | null;
  }[];
}

/** Repositories inside one transaction (ADR-024: one push operation = one transaction). */
export interface ExecutionTx {
  /** ADR-066: the materials of the works lines, in this transaction. */
  readonly materials: LineMaterialsStore;
  /** ADR-071: the line review writes, in this transaction (a correction pushed by the phone). */
  readonly lineReview: LineReviewTx;
  /** Serialises writes per project so `sync_seq` order equals commit order (pull cursor safety). */
  lockProject(projectId: string): Promise<void>;
  findOperation(clientOpId: string): Promise<StoredOperation | null>;
  insertOperation(input: {
    clientOpId: string;
    projectId: string;
    userId: string;
    deviceId: string;
    kind: string;
    payloadSha256: string;
    result: OpResult;
    receivedAt: Date;
  }): Promise<void>;
  featureExists(projectId: string, featureId: string): Promise<boolean>;
  /**
   * The feature as drawn in `revisionId`, only if that revision is published. Either drawing
   * kind: the General or a Secondary of the site (ADR-058).
   */
  featureInPublishedRevision(
    projectId: string,
    revisionId: string,
    featureId: string,
  ): Promise<FeatureInRevision | null>;
  featureInScope(
    projectId: string,
    revisionId: string,
    featureId: string,
    scope: ExecutionScope,
  ): Promise<boolean>;
  /**
   * The latest published revision of the SAME DRAWING as `ofRevisionId` (ADR-049 part B: feature
   * identity and `REVISION_OUTDATED` stay within one drawing).
   */
  latestPublishedRevision(projectId: string, ofRevisionId?: string): Promise<LatestRevision | null>;
  featureInRevision(projectId: string, revisionId: string, featureId: string): Promise<boolean>;
  findItems(
    projectId: string,
    itemIds: readonly string[],
    scope: ExecutionScope,
  ): Promise<ItemFacts[]>;
  /**
   * The contractor lines of the project among `ids`, row-locked (`FOR UPDATE`) until the end of
   * the transaction so the cap check and the insert cannot race an admin quantity edit.
   * Unknown ids and ids of another project are simply absent.
   */
  lockContractorLines(projectId: string, ids: readonly string[]): Promise<ContractorLineFacts[]>;
  /**
   * True when, adding `lines`, some item's non-rejected recorded quantity exceeds its quantity.
   * ADR-083: on a line split by scope each part is compared on its own (contractor lines of that
   * scope and the own crew on that part), as one part never holds more than the work order.
   */
  wouldOverrun(
    projectId: string,
    lines: readonly {
      workOrderItemId: string;
      quantity: string;
      performer?: LinePerformer | null;
    }[],
  ): Promise<boolean>;
  /** Metres from the WGS 84 fix (converted to the revision CRS) to the feature geometry. */
  gpsDistanceM(
    projectId: string,
    revisionId: string,
    featureId: string,
    gps: { lon: number; lat: number },
  ): Promise<number>;
  anyPhotoExists(photoIds: readonly string[]): Promise<boolean>;
  /** ADR-056: the drawing when it is a drawing of the project with a published revision. */
  planningDrawing(projectId: string, drawingId: string): Promise<PlanningDrawing | null>;
  /** ADR-056: the revision only if it is a published revision of `drawingId` (either kind). */
  publishedRevisionOfDrawing(
    projectId: string,
    drawingId: string,
    revisionId: string,
  ): Promise<{ publishedAt: Date; crsEpsg: number } | null>;
  /**
   * ADR-058 (ADR-040 shared cabinets): true when the cabinet `featureId` of `revisionId` has a
   * namesake (same `cabinetNameKey`) in ANOTHER drawing of the same site that already holds work
   * not rejected. The first drawing with work on the cabinet owns it. Called under the project
   * lock, so two pushes cannot both be first.
   */
  cabinetTakenByOtherDrawing(
    projectId: string,
    revisionId: string,
    featureId: string,
  ): Promise<boolean>;
  insertUpdate(update: NewUpdate): Promise<void>;
  appendEvent(event: DomainEventInput): Promise<void>;

  // ---- The As-Built drawing from recorded work (ADR-097) ----------------------------------
  /** The drawing of `revisionId` with everything recorded on it, as written so far here. */
  drawingSource(
    projectId: string,
    revisionId: string,
    at: Date,
  ): Promise<DrawingStateSource | null>;
  /**
   * True when one of `points` is farther than `toleranceM` from every shape the route has: the
   * drawn one, the approved As-Built one and those waiting for review.
   */
  pointsOffRoute(
    projectId: string,
    revisionId: string,
    featureId: string,
    points: readonly ProjectXY[],
    toleranceM: number,
  ): Promise<boolean>;
  /** Where a new element would be: its drawing's kind and layers, and the nearest cabinet. */
  newElementPlace(
    projectId: string,
    revisionId: string,
    srid: number,
    geometry: AsBuiltGeometry,
  ): Promise<{
    drawing: 'general' | 'secondary';
    layers: readonly DrawingLayer[];
    cabinet: string | null;
  }>;
  insertElementState(state: NewElementState): Promise<void>;

  // ---- As-Built edits (Phase 4, ADR-030) -------------------------------------------------
  /** The revision only if it is a published revision of the project. */
  publishedRevision(
    projectId: string,
    revisionId: string,
  ): Promise<{ publishedAt: Date; crsEpsg: number } | null>;
  /** True when the id is a design feature (any project) or was used by an earlier add. */
  featureIdTaken(featureId: string): Promise<boolean>;
  /** A design feature of the project, or an approved added feature; null when neither. */
  asBuiltTarget(
    projectId: string,
    featureId: string,
  ): Promise<{
    /** What it was drawn as (the edit keeps it, whatever it became since). */
    featureType: AsBuiltEdit['featureType'];
    origin: 'design' | 'added';
    /** «ملغي» in the approved state (ADR-097). */
    cancelled?: boolean;
  } | null>;
  /** PostGIS verdict on a proposed geometry in `srid`: `ST_IsValid` and `ST_Length` in metres. */
  geometryFacts(
    srid: number,
    geometry: AsBuiltGeometry,
  ): Promise<{ valid: boolean; lengthM: number }>;
  /** True when the drawing of the revision belongs to one of the scope's sites (ADR-054). */
  revisionInScope(projectId: string, revisionId: string, scope: ExecutionScope): Promise<boolean>;
  /**
   * True when an approved added feature was added on a drawing of one of the scope's sites
   * (through the revision its add edit was recorded on); false when nothing links it (fail closed).
   */
  addedFeatureInScope(
    projectId: string,
    featureId: string,
    scope: ExecutionScope,
  ): Promise<boolean>;
  /**
   * True when the geometry is not covered by the extent of the design features of the revision,
   * expanded by `toleranceM` (also true when the revision has no features).
   */
  geometryOutsideDrawing(
    projectId: string,
    revisionId: string,
    srid: number,
    geometry: AsBuiltGeometry,
    toleranceM: number,
  ): Promise<boolean>;
  approvedVersions(projectId: string, featureId: string): Promise<ApprovedVersions>;
  /** Writes the edit; a new element gets its identity with it, so work can be recorded on it. */
  insertAsBuiltEdit(edit: NewAsBuiltEdit): Promise<{ lengthM: string | null }>;

  // ---- GPS point proposals (ADR-037) -----------------------------------------------------
  /** The feature as drawn in `revisionId` (published only) with where it came from in the file. */
  proposalTarget(
    projectId: string,
    revisionId: string,
    featureId: string,
  ): Promise<ProposalTarget | null>;
  insertGpsProposal(proposal: NewGpsProposal): Promise<void>;
}

export interface ProposalTarget {
  featureType: string;
  code: string | null;
  /** Drawing handle of the item in the file (`design_features.source_handle`). */
  handle: string;
  cadFileId: string;
}

export interface NewGpsProposal {
  id: string;
  projectId: string;
  clientOpId: string;
  designRevisionId: string;
  featureId: string;
  cadFileId: string;
  handle: string;
  featureType: GpsProposalFeatureType;
  code: string | null;
  fix: { lat: number; lon: number; accuracyM: number; at: Date };
  receivedAt: Date;
  proposedBy: string;
  deviceId: string;
  note: string | null;
  photo: {
    photoId: string;
    requirementKey: string;
    sha256: string;
    sizeBytes: number;
    takenAt: Date;
    gps: { lon: number; lat: number; accuracyM: number | null } | null;
  } | null;
}

export interface NewAsBuiltEdit {
  id: string;
  projectId: string;
  clientOpId: string;
  featureId: string;
  kind: AsBuiltEdit['kind'];
  featureType: AsBuiltEdit['featureType'];
  designRevisionId: string;
  baseVersion: number | null;
  /** Project-CRS metres in `srid`. */
  geometry: AsBuiltGeometry | null;
  srid: number;
  label: string | null;
  note: string | null;
  userId: string;
  deviceId: string;
  capturedAt: Date;
  receivedAt: Date;
  gps: { lon: number; lat: number; accuracyM: number | null; at: Date } | null;
  flags: readonly AsBuiltEditFlag[];
  /** ADR-097: a new element: its layer, code and what the drawing would have read on it. */
  added: { layer: string | null; code: string | null; attrs: Record<string, unknown> } | null;
  /** `convert`: what it becomes. */
  convertTo: AsBuiltEdit['convertTo'];
  /** `change`: the values it was really built with. */
  changes: ElementChanges | null;
}

/** «خلص» on an element (ADR-097); the last one received counts. */
export interface NewElementState extends SetElementStatePayload {
  id: string;
  projectId: string;
  clientOpId: string;
  userId: string;
  deviceId: string;
  capturedAt: Date;
  receivedAt: Date;
}

export interface ExecutionUnitOfWork {
  run<T>(work: (tx: ExecutionTx) => Promise<T>): Promise<T>;
}

export interface ExecutionReadQueries {
  projectInfo(projectId: string): Promise<{ id: string; name: string; crsEpsg: number } | null>;
  /** The latest published revision of `drawingId`, else of the General published last. */
  latestPublishedRevision(projectId: string, drawingId?: string): Promise<LatestRevision | null>;
  /**
   * Every published drawing (General and Secondary, linked or not) with its latest revision; for a
   * site scope only the drawings of those sites (ADR-054).
   */
  publishedDrawings(projectId: string, scope: ExecutionScope): Promise<PublishedDrawing[]>;
  featuresInScope(
    projectId: string,
    revisionId: string,
    scope: ExecutionScope,
    /** ADR-097: as designed (an older phone), or as they stand with the added ones. */
    as: 'design' | 'standing',
  ): Promise<OfflineFeature[]>;
  /** The ready drawing view (ADR-039) of a published revision's CAD file, else null. */
  revisionView(
    projectId: string,
    revisionId: string,
  ): Promise<{ storageKey: string; sizeBytes: number } | null>;
  /** The revision's file, unit factor, placement and file view; null when unknown. */
  drawingBackground(projectId: string, revisionId: string): Promise<DrawingBackgroundSource | null>;
  /** Work-order lines; for a site scope only the lines of work orders that have one of his sites. */
  catalog(projectId: string, scope: ExecutionScope): Promise<CatalogItem[]>;
  /** ADR-056: the system map element → main groups (every element, map order). */
  elementGroups(): Promise<ElementGroups[]>;
  /** ADR-066: the contract's materials list, read names only. */
  materials(projectId: string): Promise<OfferedMaterial[]>;
  changes(
    projectId: string,
    scope: ExecutionScope,
    cursor: string,
    limit: number,
  ): Promise<{ updates: ExecutionUpdate[]; seqs: string[] }>;
}

/**
 * Phase 2 data the update tool would use (ADR-023). Until `type_rules` and BOQ matching exist the
 * only implementation answers "unavailable"; nothing is guessed.
 */
export interface ExecutionCapabilities {
  suggestedQuantity(): 'available' | 'unavailable';
  photoRequirements(): {
    status: 'available' | 'unavailable';
    byWorkType: Record<string, PhotoRequirement[]>;
    fallback: PhotoRequirement[];
  };
  gpsWarningDistanceM(): number;
}

// ---- photo upload -------------------------------------------------------------------------

export interface PhotoUploadRow {
  photoId: string;
  projectId: string;
  uploaderId: string;
  sha256: string;
  sizeBytes: number;
  receivedBytes: number;
  storedAt: Date | null;
  /** A photo belongs to an update or to a GPS point proposal (exactly one is set). */
  updateId: string | null;
  proposalId: string | null;
}

export interface PhotoUploadTx {
  /** Locks the row; null when absent or in another project. */
  findForUpdate(projectId: string, photoId: string): Promise<PhotoUploadRow | null>;
  appendChunk(
    photoId: string,
    offset: number,
    data: Buffer,
    receivedAfter: number,
    at: Date,
  ): Promise<void>;
  /** Bytes the user holds in unfinished uploads, in every project. */
  unfinishedBytesOf(userId: string): Promise<number>;
  readChunks(photoId: string): Promise<Buffer>;
  resetUpload(photoId: string): Promise<void>;
  markStored(photoId: string, storageKey: string, at: Date): Promise<void>;
  appendEvent(event: DomainEventInput): Promise<void>;
}

export interface PhotoUploadUnitOfWork {
  run<T>(work: (tx: PhotoUploadTx) => Promise<T>): Promise<T>;
  find(projectId: string, photoId: string): Promise<PhotoUploadRow | null>;
  /** Drops the chunks of unfinished uploads idle since `before`; returns how many photos. */
  discardIdleUploads(before: Date): Promise<number>;
}

// ---- element -> main groups map (ADR-056) ------------------------------------------------------

export interface ElementGroupRow {
  element: ElementKey;
  mains: string[];
  version: number;
}

/** A main group used by contract lines, with how many lines carry it (all contracts). */
export interface UsedMainGroup {
  main: string;
  lineCount: number;
}

export interface ElementGroupAdminTx {
  /** The element's row, locked until the end of the transaction; null when absent. */
  lockElement(element: ElementKey): Promise<ElementGroupRow | null>;
  /** Replaces the list and takes the version to `version`. */
  replace(input: {
    element: ElementKey;
    mains: readonly string[];
    version: number;
    actorId: string;
    at: Date;
  }): Promise<void>;
  appendEvent(event: DomainEventInput): Promise<void>;
}

export interface ElementGroupAdmin {
  /** Every element row, in ELEMENT_KEYS order. */
  list(): Promise<ElementGroupRow[]>;
  /**
   * Main groups of the effective ADR-048 group (rule or admin choice) of every priced line of every
   * contract, draft or approved.
   */
  usedMainGroups(): Promise<UsedMainGroup[]>;
  run<T>(work: (tx: ElementGroupAdminTx) => Promise<T>): Promise<T>;
}

/** ADR-063: what the caller may do on the lines of the list (`canReview`, `canCorrect`). */
export interface UpdateListCaller {
  userId: string;
  /** Holds `execution:review` in the project. */
  canReview: boolean;
  /** Sites where his `execution:write` reaches ('all' = whole project; [] = none). */
  correctSiteIds: 'all' | readonly string[];
}

/** ADR-059: the read-only web list of recorded updates. Bound to `project_id` and the scope. */
export interface UpdateListQueries {
  list(
    projectId: string,
    scope: ExecutionScope,
    query: UpdateListQuery,
    caller: UpdateListCaller,
  ): Promise<{ items: UpdateListItem[]; total: number }>;
  /** Sites with at least one update in the scope, by name. */
  sites(projectId: string, scope: ExecutionScope): Promise<{ id: string; name: string }[]>;
  /**
   * The storage key of a photo of an update in the scope; null when the photo is unknown, belongs
   * to no update (a GPS proposal), is outside the scope or is not fully stored.
   */
  photoKey(projectId: string, scope: ExecutionScope, photoId: string): Promise<string | null>;
}
