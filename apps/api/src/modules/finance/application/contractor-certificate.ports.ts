import type {
  CertificateVersionEntry,
  ContractorCertificateHeader,
  ContractorCertificateLine,
  ContractorCertificateScope,
  ContractorCertificateStatus,
} from '@ftth/shared';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import type { ScopeTargets } from '../domain/certificate.js';
import type {
  ContractorCandidateLine,
  ContractorDetailRow,
  ContractorItemFacts,
  ContractorSource,
  DrawnIn,
} from '../domain/contractor-certificate.js';

/** The project's work order, its contract and what the printed header takes from them. */
export interface ContractorOrderContext {
  workOrderId: string;
  contractId: string;
  currency: string;
  contractNumber: string;
  contractName: string | null;
  workOrderNumber: string;
  central: string | null;
  governorate: string | null;
  /** Contractors registered on the work order, by name. */
  contractors: { id: string; name: string }[];
}

export interface ContractorCertificateRecord {
  id: string;
  projectId: string;
  workOrderId: string;
  contractId: string;
  contractorId: string;
  status: ContractorCertificateStatus;
  number: number | null;
  /** Draft: edit count. Issued: latest frozen version. */
  version: number;
  scope: ContractorCertificateScope;
  currency: string;
  createdAt: Date;
  issuedAt: Date | null;
}

/** One frozen version (issue or revision) with its lines and detail. */
export interface FrozenContractorVersion {
  version: number;
  number: number;
  scope: ContractorCertificateScope;
  issueDate: string;
  reason: string | null;
  currency: string;
  header: ContractorCertificateHeader;
  lines: ContractorCertificateLine[];
  detail: ContractorDetailRow[];
  total: string;
}

export interface ContractorScopeFacts {
  targets: ScopeTargets;
  sites: { id: string; name: string }[];
  drawn: DrawnIn;
  lines: ContractorCandidateLine[];
  items: ContractorItemFacts[];
}

export interface ContractorOptionsFacts {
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
  drawn: DrawnIn;
  /** Empty when no contractor was asked for. */
  lines: ContractorCandidateLine[];
}

/** One transaction of the contractor certificates. */
export interface ContractorCertificateTx {
  /** Serialises with the line review and the client certificates (same per-project lock). */
  lockProject(projectId: string): Promise<void>;
  context(projectId: string): Promise<ContractorOrderContext | null>;
  find(
    projectId: string,
    certificateId: string,
    lock: boolean,
  ): Promise<ContractorCertificateRecord | null>;
  list(projectId: string): Promise<ContractorCertificateRecord[]>;
  /** Issued certificates of one contractor, newest first (his own pages). */
  listIssuedOf(contractorId: string): Promise<ContractorCertificateRecord[]>;
  findIssuedOf(
    contractorId: string,
    certificateId: string,
  ): Promise<ContractorCertificateRecord | null>;
  /**
   * His accepted lines, the items and the scope targets for the scope's sites.
   * `excludeCertificateId`: a certificate being revised, whose sources are not counted as taken.
   */
  scopeFacts(input: {
    projectId: string;
    workOrderId: string;
    contractorId: string;
    scope: ContractorCertificateScope;
    excludeCertificateId: string | null;
  }): Promise<ContractorScopeFacts>;
  optionsFacts(
    projectId: string,
    workOrderId: string,
    contractorId: string | null,
  ): Promise<ContractorOptionsFacts>;
  frozenVersion(certificateId: string, version: number): Promise<FrozenContractorVersion>;
  /** Draft entries (create and scope edits) from the events, oldest first. */
  draftHistory(certificateId: string): Promise<CertificateVersionEntry[]>;
  versionHistory(certificateId: string): Promise<CertificateVersionEntry[]>;
  insertDraft(record: ContractorCertificateRecord, userId: string): Promise<void>;
  updateDraftScope(
    certificateId: string,
    scope: ContractorCertificateScope,
    version: number,
  ): Promise<void>;
  deleteDraft(certificateId: string): Promise<void>;
  /** Next number of the contractor on the contract, gap-free (counter row locked until commit). */
  takeNextNumber(contractId: string, contractorId: string): Promise<number>;
  insertVersion(input: {
    certificate: ContractorCertificateRecord;
    version: FrozenContractorVersion;
    sources: readonly ContractorSource[];
    userId: string;
    at: Date;
  }): Promise<void>;
  /** Puts a version in force on the header: status issued, number, version, scope. */
  markVersion(input: {
    certificateId: string;
    number: number;
    version: number;
    scope: ContractorCertificateScope;
    issuedAt: Date | null;
  }): Promise<void>;
  appendEvent(event: DomainEventInput): Promise<void>;
}

export interface ContractorCertificateUnitOfWork {
  run<T>(work: (tx: ContractorCertificateTx) => Promise<T>): Promise<T>;
}

// ---------- files ----------

export interface ContractorPdfRecord {
  certificateId: string;
  version: number;
  storageKey: string;
  sizeBytes: number;
  sha256: string;
  /** Who asked for it first; null for a PDF made before ADR-069. */
  createdById: string | null;
  createdAt: Date;
}

/** The stored PDF of each version, at most one. */
export interface ContractorPdfRepository {
  find(certificateId: string, version: number): Promise<ContractorPdfRecord | null>;
  /**
   * The row and its event in one transaction. False when the version already has its PDF (made
   * meanwhile by another request): nothing is written.
   */
  insert(
    record: ContractorPdfRecord,
    context: { projectId: string; number: number },
  ): Promise<boolean>;
}

/** The Excel workbook of a frozen version. Throws when its figures do not add up. */
export interface ContractorCertificateWorkbook {
  write(version: FrozenContractorVersion): Promise<Buffer>;
}
