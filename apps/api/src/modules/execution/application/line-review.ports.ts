import type {
  LineDecisionInput,
  LineDimensions,
  LinePart,
  OdfPortRange,
  LineReviewState,
  UpdateLineRef,
  UpdateLineRole,
  UpdateStatus,
} from '@ftth/shared';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import type { LineMaterialsStore } from '../../materials/application/line-materials.ports.js';
import type { ItemAcceptance, LineSnapshot } from '../domain/line-review.js';
import type { ExecutionScope } from './ports.js';

/** A line of an update with everything the review and correction rules read. */
export interface LineFacts extends LineSnapshot {
  updateId: string;
  lineNo: number;
  role: UpdateLineRole;
  recordedBy: string;
  /** Dimensions the line was recorded with (null: not a dimensioned line). */
  dimensions: LineDimensions | null;
  contractorLineId: string | null;
  /** The update of the line, as it stands before the request. */
  update: {
    status: UpdateStatus;
    featureType: string | null;
    featureId: string | null;
    designRevisionId: string;
  };
}

/** One write transaction of the line review (ADR-063). */
export interface LineReviewTx {
  /** ADR-066: the materials of the lines, in this transaction. */
  readonly materials: LineMaterialsStore;
  /** Serialises with every writer that takes a `sync_seq` (the update status bumps it). */
  lockProject(projectId: string): Promise<void>;
  /**
   * The lines (with their update rows locked `FOR UPDATE`) among `refs` that lie in the scope;
   * unknown lines, lines of another project and lines outside the scope are simply absent.
   */
  lockLines(
    projectId: string,
    refs: readonly UpdateLineRef[],
    scope: ExecutionScope,
  ): Promise<LineFacts[]>;
  /** Lines among `refs` in the latest version of an issued client certificate (decisions locked). */
  linesInCertificate(projectId: string, refs: readonly UpdateLineRef[]): Promise<Set<string>>;
  /** Work-order quantity and the approved quantity now of each item. */
  acceptanceOf(projectId: string, itemIds: readonly string[]): Promise<ItemAcceptance[]>;
  /** True when `quantity` instead of the line's own would take the contractor line over its cap. */
  contractorWouldExceed(projectId: string, line: LineFacts, newQuantity: string): Promise<boolean>;
  /**
   * ADR-069: locks the contractor lines (id order) and gives those whose non-rejected recorded
   * quantity, with everything written so far in this transaction, is above their quantity.
   */
  contractorLinesExceeded(projectId: string, ids: readonly string[]): Promise<Set<string>>;
  /** ADR-058: the cabinet counts on another drawing (as written so far in this transaction). */
  cabinetTakenByOtherDrawing(
    projectId: string,
    revisionId: string,
    featureId: string,
  ): Promise<boolean>;
  /**
   * ADR-097: those of `featureIds` that work cannot count on yet: a new element whose edit waits
   * for review (`waiting`), or one that was rejected or cancelled (`gone`). The rest are absent.
   */
  elementsNotStanding(
    projectId: string,
    featureIds: readonly string[],
  ): Promise<Map<string, 'waiting' | 'gone'>>;
  insertDecision(input: {
    projectId: string;
    line: LineFacts;
    input: LineDecisionInput;
    deciderId: string;
    at: Date;
  }): Promise<void>;
  insertCorrection(input: {
    projectId: string;
    line: LineFacts;
    quantityAfter: string;
    dimensions: LineDimensions | null;
    note: string | null;
    /** ADR-085: the box's ports as they should be; null keeps the ones in force. */
    odfPorts: readonly OdfPortRange[] | null;
    /** ADR-097: the part as it should be; null keeps the one in force. */
    part: LinePart | null;
    correctorId: string;
    at: Date;
  }): Promise<void>;
  /**
   * Sets `execution_updates.status` (and the review fields) from the states of its lines, and
   * always bumps its `sync_seq` so the phone pulls the new line states (ADR-071).
   */
  refreshUpdateStatus(projectId: string, updateId: string, at: Date): Promise<void>;
  readStates(projectId: string, refs: readonly UpdateLineRef[]): Promise<LineReviewState[]>;
  appendEvent(event: DomainEventInput): Promise<void>;
}

export interface LineReviewUnitOfWork {
  run<T>(work: (tx: LineReviewTx) => Promise<T>): Promise<T>;
}
