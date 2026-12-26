import type {
  AsBuiltDrawingListResponse,
  AsBuiltEdit,
  AsBuiltEditDetail,
  AsBuiltEditListQuery,
  AsBuiltEditListResponse,
  AsBuiltExport,
  AsBuiltFeatureState,
  AsBuiltLengthsResponse,
  AsBuiltStateResponse,
  AsBuiltSupport,
  DrawingExportModel,
  DrawingStateSource,
  MappingRule,
} from '@ftth/shared';
import type { Readable } from 'node:stream';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import type { ApprovedVersions } from '../domain/review.js';

/** Where the caller may read or review: the whole project, or what belongs to some sites (ADR-054). */
export type AsBuiltScope = { kind: 'project' } | { kind: 'sites'; siteIds: readonly string[] };

/** Read side (also used by the sync pull / bootstrap and by Phase 5 through `AsBuiltLengthsPort`). */
export interface AsBuiltReadQueries {
  listEdits(
    projectId: string,
    scope: AsBuiltScope,
    query: AsBuiltEditListQuery,
  ): Promise<AsBuiltEditListResponse>;
  /** Null when absent, in another project or outside the scope (IDOR defence). */
  detail(projectId: string, scope: AsBuiltScope, editId: string): Promise<AsBuiltEditDetail | null>;
  state(projectId: string, scope: AsBuiltScope): Promise<AsBuiltStateResponse | null>;
}

/** Edits changed after a pull cursor, for `GET sync/changes`. */
export interface AsBuiltEditFeed {
  editsAfter(
    projectId: string,
    scope: AsBuiltScope,
    cursor: string,
    limit: number,
    /** `1`: a phone that reads the shape tools on General drawings only (ADR-097). */
    support: AsBuiltSupport,
  ): Promise<{ seq: string; edit: AsBuiltEdit }[]>;
}

/** Approved state in scope, for `GET sync/bootstrap`. */
export interface AsBuiltStateReader {
  stateInScope(
    projectId: string,
    scope: AsBuiltScope,
    /** ADR-097: phones built before it know As-Built on General drawings only. */
    reach: 'general' | 'all',
  ): Promise<AsBuiltFeatureState[]>;
}

/**
 * ADR-097: what the As-Built drawing of a published drawing is made of, on its latest published
 * revision. `buildDrawingState` of @ftth/shared turns it into the drawing.
 */
export interface DrawingStateReader {
  drawings(projectId: string, scope: AsBuiltScope): Promise<AsBuiltDrawingListResponse>;
  /** Null when the drawing is unknown, not published or outside the scope (IDOR defence). */
  source(
    projectId: string,
    drawingId: string,
    scope: AsBuiltScope,
    at: Date,
  ): Promise<DrawingStateSource | null>;
  /** The drawing of `revisionId` (its latest published revision, not that one). */
  sourceOfRevision(
    projectId: string,
    revisionId: string,
    at: Date,
  ): Promise<DrawingStateSource | null>;
}

/**
 * Approved route lengths (Phase 5 read model, ADR-030). The only way quantities may read As-Built
 * lengths: approved As-Built `ST_Length` if the route has an approved geometry, otherwise the
 * design length of the latest published revision. Nothing pending counts.
 */
export interface AsBuiltLengthsPort {
  routeLengths(projectId: string, scope?: AsBuiltScope): Promise<AsBuiltLengthsResponse>;
}

// ---- review ---------------------------------------------------------------------------------

export interface EditForReview {
  id: string;
  kind: AsBuiltEdit['kind'];
  featureId: string;
  featureType: AsBuiltEdit['featureType'];
  status: AsBuiltEdit['status'];
  baseVersion: number | null;
  userId: string;
  label: string | null;
  hasGeometry: boolean;
  lengthM: string | null;
  convertTo: AsBuiltEdit['convertTo'];
  designRevisionId: string;
}

export interface AsBuiltReviewTx {
  /** Serialises with sync pushes (same project lock). */
  lockProject(projectId: string): Promise<void>;
  /** Row-locked; null when absent, in another project or outside the scope. */
  findEditForReview(
    projectId: string,
    editId: string,
    scope: AsBuiltScope,
  ): Promise<EditForReview | null>;
  currentVersions(projectId: string, featureId: string): Promise<ApprovedVersions>;
  /** ADR-097: the drawing of the edit as it stands, in this transaction. */
  drawingSource(
    projectId: string,
    revisionId: string,
    at: Date,
  ): Promise<DrawingStateSource | null>;
  /** ADR-097: works lines that are not rejected are recorded on the element. */
  hasWork(projectId: string, featureId: string): Promise<boolean>;
  markApproved(input: {
    projectId: string;
    editId: string;
    reviewerId: string;
    approvedVersion: number;
    at: Date;
  }): Promise<void>;
  markRejected(input: {
    projectId: string;
    editId: string;
    reviewerId: string;
    reason: string;
    at: Date;
  }): Promise<void>;
  /** Writes the approved state of `edit` into `asbuilt_features` (insert or move forward). */
  applyApproval(input: {
    projectId: string;
    editId: string;
    approvedVersion: number;
  }): Promise<void>;
  findEdit(projectId: string, editId: string): Promise<AsBuiltEdit>;
  appendEvent(event: DomainEventInput): Promise<void>;
}

export interface AsBuiltReviewUnitOfWork {
  run<T>(work: (tx: AsBuiltReviewTx) => Promise<T>): Promise<T>;
}

// ---- export ---------------------------------------------------------------------------------

export interface ExportRecord extends AsBuiltExport {
  storageKey: string | null;
}

/** Which drawing an As-Built file is of; neither = the General published last. */
export interface ExportTarget {
  readonly drawingId?: string | undefined;
  /** The General of this site (ADR-049 part B). */
  readonly siteId?: string | undefined;
}

/** A published drawing as it stands, with the frozen mapping of its revision. */
export interface DrawingToWrite {
  readonly source: DrawingStateSource;
  readonly mapping: readonly MappingRule[];
}

/** A file to write from `model` (ADR-097); one of a certificate names its frozen version. */
export interface NewExport {
  readonly id: string;
  readonly projectId: string;
  readonly revisionId: string;
  readonly jobId: string;
  readonly requestedBy: string;
  readonly at: Date;
  readonly model: DrawingExportModel;
  readonly certificate: { readonly id: string; readonly version: number } | null;
}
/** The same drawing written again: the frozen model is copied as it is kept, never read. */
export type ExportCopy = Omit<NewExport, 'model'> & { readonly copyOf: string };

export interface CertificateExport {
  readonly record: ExportRecord;
  readonly version: number;
  readonly jobId: string;
  readonly latest: boolean;
}

export interface AsBuiltExportTx {
  /** null when nothing is published. */
  drawingToWrite(projectId: string, target: ExportTarget, at: Date): Promise<DrawingToWrite | null>;
  insert(input: NewExport): Promise<void>;
  insertCopy(input: ExportCopy): Promise<void>;
  /** queued → failed(ENQUEUE_FAILED) only if `jobId` is still the current job. */
  markEnqueueFailed(projectId: string, exportId: string, jobId: string, at: Date): Promise<boolean>;
  find(projectId: string, exportId: string): Promise<ExportRecord | null>;
  /** The file of a certificate; `latest`: no later one of the same drawing and version. */
  findOfCertificate(
    projectId: string,
    certificateId: string,
    exportId: string,
  ): Promise<CertificateExport | null>;
  appendEvent(event: DomainEventInput): Promise<void>;
}

export interface AsBuiltExportUnitOfWork {
  run<T>(work: (tx: AsBuiltExportTx) => Promise<T>): Promise<T>;
}

/** The files of the As-Built button; those of certificates are read through the certificate. */
export interface AsBuiltExportQueries {
  list(projectId: string, limit: number): Promise<AsBuiltExport[]>;
  find(projectId: string, exportId: string): Promise<ExportRecord | null>;
  /** The latest file of each drawing of a frozen certificate version, by site, the General first. */
  ofCertificate(projectId: string, certificateId: string, version: number): Promise<ExportRecord[]>;
}

export interface AsBuiltJobQueue {
  enqueueExport(job: {
    id: string;
    exportId: string;
    projectId: string;
    attempt: number;
    enqueuedAt: string;
  }): Promise<void>;
}

export interface DownloadedExport {
  stream: Readable;
  sizeBytes: number;
  fileName: string;
}
