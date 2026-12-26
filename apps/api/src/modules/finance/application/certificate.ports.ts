import type {
  AsBuiltExport,
  CertificateLine,
  CertificateNumberEdit,
  CertificateNumberRow,
  CertificateScope,
  CertificateStatus,
  CertificateTotals,
  CertificateVersionEntry,
  DrawingStateSource,
  MappingRule,
} from '@ftth/shared';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import type { DownloadedExport, NewExport } from '../../asbuilt/application/ports.js';
import type {
  Allocation,
  CandidateLine,
  DrawingKind,
  ItemFacts,
  ScopeTargets,
} from '../domain/certificate.js';
import type { TakenMaterial } from '../domain/certificate-materials.js';

/** The project's work order and the contract it bills (ADR-063: project = one work order). */
export interface WorkOrderContext {
  workOrderId: string;
  contractId: string;
  currency: string;
  /** The contract's VAT %; null until the admin enters it. */
  vatPercent: string | null;
  /** The work order's علاوة % now (ADR-063 part 5-A); null = no allowance line. */
  allowancePercent: string | null;
}

/** The header row of a certificate. */
export interface CertificateRecord {
  id: string;
  projectId: string;
  workOrderId: string;
  contractId: string;
  status: CertificateStatus;
  number: number | null;
  /** Draft: edit count. Issued: latest frozen version. */
  version: number;
  scope: CertificateScope;
  /** ADR-097: the numbers written by hand on a draft; [] once issued (they are frozen rows). */
  numbers: CertificateNumberEdit[];
  currency: string;
  createdAt: Date;
  issuedAt: Date | null;
  clientApprovedOn: string | null;
}

/** The printed facts of a certificate version, frozen with it (ADR-069). */
export interface CertificateHeader {
  contractNumber: string;
  contractName: string;
  workOrderNumber: string;
  central: string | null;
  governorate: string | null;
  /** The scope's sites, in the work order's order. */
  sites: { id: string; name: string }[];
}

/** One frozen version (issue or revision) with its lines. */
export interface FrozenVersion {
  version: number;
  number: number;
  header: CertificateHeader;
  scope: CertificateScope;
  issueDate: string;
  reason: string | null;
  vatPercent: string;
  /** The work order's علاوة % frozen with the version; null = none (and every version before 0035). */
  allowancePercent: string | null;
  currency: string;
  totals: CertificateTotals;
  lines: CertificateLine[];
}

/** Everything a scope is computed from, for the sites of the scope. */
export interface ScopeFacts {
  targets: ScopeTargets;
  lines: CandidateLine[];
  items: ItemFacts[];
}

export interface OptionsFacts {
  sites: { id: string; name: string }[];
  /** Cabinets of the current published Secondary drawings, one per site and name key. */
  cabinets: { siteId: string; cabinetName: string; key: string }[];
  /** Features of the current published General drawings. */
  elements: {
    siteId: string;
    featureId: string;
    featureType: string;
    featureCode: string | null;
  }[];
  lines: CandidateLine[];
  items: ItemFacts[];
}

/** One transaction of the client certificates. */
export interface CertificateTx {
  /** Serialises with the line review (same per-project lock): decisions and certificates never race. */
  lockProject(projectId: string): Promise<void>;
  workOrderContext(projectId: string): Promise<WorkOrderContext | null>;
  find(projectId: string, certificateId: string, lock: boolean): Promise<CertificateRecord | null>;
  list(projectId: string): Promise<CertificateRecord[]>;
  /**
   * Accepted lines, items and scope targets for the scope's sites. `excludeCertificateId`: a
   * certificate being revised, whose latest version is not counted as taken / invoiced.
   */
  scopeFacts(
    projectId: string,
    workOrderId: string,
    siteIds: readonly string[],
    mainElementIds: readonly string[],
    excludeCertificateId: string | null,
  ): Promise<ScopeFacts>;
  optionsFacts(projectId: string, workOrderId: string): Promise<OptionsFacts>;
  /**
   * ADR-066: the materials in force of the works lines, whole, unless a certificate in force other
   * than `certificateId` already took them; by work date, received at, update, line, recording.
   */
  materialsOfLines(
    certificateId: string,
    lines: readonly Pick<Allocation, 'updateId' | 'lineNo'>[],
  ): Promise<TakenMaterial[]>;
  /** The material lines a frozen version took, in its order. */
  frozenMaterials(certificateId: string, version: number): Promise<TakenMaterial[]>;
  /**
   * ADR-097: what the published drawings of these sites are made of, each on its latest revision:
   * it says what is finished and names the boxes and رينج.
   */
  drawingSources(
    projectId: string,
    siteIds: readonly string[],
    kinds: readonly DrawingKind[],
    at: Date,
  ): Promise<DrawingStateSource[]>;
  /** The frozen mapping of a published revision: which layers of its file draw the network. */
  drawingMapping(projectId: string, revisionId: string): Promise<MappingRule[]>;
  /** ADR-097: the drawings a version froze, to be written after the commit. */
  insertDrawings(rows: readonly NewExport[]): Promise<void>;
  /** The numbers a version froze, in the certificate's order. */
  frozenNumbers(certificateId: string, version: number): Promise<CertificateNumberRow[]>;
  /** The live facts a version issued / revised now prints. */
  versionHeader(projectId: string, siteIds: readonly string[]): Promise<CertificateHeader>;
  latestVersion(certificateId: string, version: number): Promise<FrozenVersion>;
  /** Draft entries (create and scope edits) from the events, oldest first. */
  draftHistory(certificateId: string): Promise<CertificateVersionEntry[]>;
  /** The frozen versions, oldest first. */
  versionHistory(certificateId: string): Promise<CertificateVersionEntry[]>;
  insertDraft(record: CertificateRecord, userId: string): Promise<void>;
  updateDraftScope(certificateId: string, scope: CertificateScope, version: number): Promise<void>;
  updateDraftNumbers(
    certificateId: string,
    numbers: readonly CertificateNumberEdit[],
    version: number,
  ): Promise<void>;
  deleteDraft(certificateId: string): Promise<void>;
  /** Next number of the contract, gap-free (the counter row stays locked until commit). */
  takeNextNumber(contractId: string): Promise<number>;
  /** Also pins the contract's current usable invoice and Word templates (none: not pinned). */
  insertVersion(input: {
    certificate: CertificateRecord;
    version: FrozenVersion;
    sources: readonly Allocation[];
    materials: readonly TakenMaterial[];
    numbers: readonly CertificateNumberRow[];
    userId: string;
    at: Date;
  }): Promise<void>;
  /** Header after a new frozen version: status issued, number, version, scope. */
  markVersion(input: {
    certificateId: string;
    number: number;
    version: number;
    scope: CertificateScope;
    issuedAt: Date | null;
  }): Promise<void>;
  recordClientApproval(input: {
    certificateId: string;
    version: number;
    lines: readonly CertificateLine[];
    approvedOn: string;
    note: string | null;
    userId: string;
    at: Date;
  }): Promise<void>;
  appendEvent(event: DomainEventInput): Promise<void>;
}

/** The files of a certificate's drawings; the asbuilt module writes and keeps them (ADR-097). */
export interface CertificateDrawings {
  /** Hands committed drawings to the CAD worker; never throws. */
  dispatch(jobs: readonly NewExport[]): Promise<void>;
  list(projectId: string, certificateId: string, version: number): Promise<AsBuiltExport[]>;
  retry(input: {
    projectId: string;
    certificateId: string;
    exportId: string;
    actorId: string;
  }): Promise<AsBuiltExport>;
  file(
    projectId: string,
    certificateId: string,
    exportId: string,
    certificateNumber: number | string,
  ): Promise<DownloadedExport>;
}

export interface CertificateUnitOfWork {
  run<T>(work: (tx: CertificateTx) => Promise<T>): Promise<T>;
}
