import {
  AsBuiltExportSchema,
  CertificateDocumentStatusSchema,
  CertificateDrawingListResponseSchema,
  CertificateNumbersResponseSchema,
  CertificateDocumentsResponseSchema,
  CertificateListResponseSchema,
  CertificateOptionsResponseSchema,
  CertificateSchema,
  ContractorCertificateListResponseSchema,
  ContractorCertificateOptionsResponseSchema,
  ContractorCertificateSchema,
  TakeoffResponseSchema,
  WorkOrderListResponseSchema,
  type AsBuiltExport,
  type Certificate,
  type CertificateDrawingListResponse,
  type CertificateNumberEdit,
  type CertificateNumbersResponse,
  type CertificateDocumentStatus,
  type CertificateDocumentType,
  type CertificateDocumentsResponse,
  type CertificateListResponse,
  type CertificateOptionsResponse,
  type CertificateScope,
  type ContractorCertificate,
  type ContractorCertificateFileFormat,
  type ContractorCertificateListResponse,
  type ContractorCertificateOptionsResponse,
  type ContractorCertificateScope,
  type RecordClientApprovalRequest,
  type TakeoffResponse,
  type TakeoffSheetKind,
  type WorkOrderListResponse,
} from '@ftth/shared';
import type { AuthApi, DownloadedFile } from '../../auth/api/api-client';
import { appendPickedFile, type PickedFile } from '../../../shared/device/pick-file';

/** A 204 No Content answer: nothing to read. */
const NO_CONTENT = { parse: (): null => null };

export interface IssueInput {
  issueDate: string;
  confirmNoPlanning: boolean;
  expectedVersion: number;
}

export interface ReviseInput {
  scope: CertificateScope;
  issueDate?: string | undefined;
  confirmNoPlanning: boolean;
  /** ADR-097: the numbers changed by hand; the others keep what the last version gave. */
  numbers: CertificateNumberEdit[];
  reason: string;
  expectedVersion: number;
}

export interface ContractorReviseInput {
  scope: ContractorCertificateScope;
  issueDate?: string | undefined;
  reason: string;
  expectedVersion: number;
}

/** The files of an issued certificate the phone downloads and shares (ADR-074 part 2-B). */
export type CertificateFile =
  | { kind: 'invoice' }
  | { kind: 'sheet'; sheet: TakeoffSheetKind }
  | { kind: 'materials' }
  | { kind: 'word'; type: CertificateDocumentType }
  | { kind: 'pdf'; type: CertificateDocumentType };

export interface FinanceApi {
  listCertificates(projectId: string): Promise<CertificateListResponse>;
  getCertificate(projectId: string, id: string): Promise<Certificate>;
  options(projectId: string): Promise<CertificateOptionsResponse>;
  create(projectId: string, scope: CertificateScope): Promise<Certificate>;
  updateScope(
    projectId: string,
    id: string,
    scope: CertificateScope,
    expectedVersion: number,
  ): Promise<Certificate>;
  revise(projectId: string, id: string, input: ReviseInput): Promise<Certificate>;
  deleteDraft(projectId: string, id: string, expectedVersion: number): Promise<void>;
  issue(projectId: string, id: string, input: IssueInput): Promise<Certificate>;
  recordClientApproval(
    projectId: string,
    id: string,
    request: RecordClientApprovalRequest,
  ): Promise<Certificate>;
  documents(projectId: string, id: string, version: number): Promise<CertificateDocumentsResponse>;
  makePdf(
    projectId: string,
    id: string,
    type: CertificateDocumentType,
    version: number,
  ): Promise<CertificateDocumentStatus>;
  certificateFile(
    projectId: string,
    id: string,
    version: number,
    file: CertificateFile,
  ): Promise<DownloadedFile>;
  /** The edited Word of a document (ADR-074 part 5-D1): PUT …/documents/:type.docx. */
  uploadEdited(
    projectId: string,
    id: string,
    type: CertificateDocumentType,
    version: number,
    file: PickedFile,
  ): Promise<CertificateDocumentStatus>;

  /** ADR-097: the As-Built numbers of the boxes and رينج: live on a draft, frozen once issued. */
  numbers(projectId: string, id: string): Promise<CertificateNumbersResponse>;
  /** A draft only. Replaces the numbers written by hand; the certificate's version goes up. */
  saveNumbers(
    projectId: string,
    id: string,
    numbers: CertificateNumberEdit[],
    expectedVersion: number,
  ): Promise<CertificateNumbersResponse>;
  /** ADR-097: the DXF of each drawing the version froze. */
  drawings(projectId: string, id: string, version: number): Promise<CertificateDrawingListResponse>;
  retryDrawing(projectId: string, id: string, exportId: string): Promise<AsBuiltExport>;
  drawingFile(projectId: string, id: string, exportId: string): Promise<DownloadedFile>;

  listContractorCertificates(projectId: string): Promise<ContractorCertificateListResponse>;
  getContractorCertificate(projectId: string, id: string): Promise<ContractorCertificate>;
  contractorOptions(
    projectId: string,
    contractorId: string | null,
  ): Promise<ContractorCertificateOptionsResponse>;
  createContractorCertificate(
    projectId: string,
    contractorId: string,
    scope: ContractorCertificateScope,
  ): Promise<ContractorCertificate>;
  updateContractorScope(
    projectId: string,
    id: string,
    scope: ContractorCertificateScope,
    expectedVersion: number,
  ): Promise<ContractorCertificate>;
  reviseContractorCertificate(
    projectId: string,
    id: string,
    input: ContractorReviseInput,
  ): Promise<ContractorCertificate>;
  deleteContractorDraft(projectId: string, id: string, expectedVersion: number): Promise<void>;
  issueContractorCertificate(
    projectId: string,
    id: string,
    input: { issueDate: string; expectedVersion: number },
  ): Promise<ContractorCertificate>;
  contractorFile(
    projectId: string,
    id: string,
    version: number,
    format: ContractorCertificateFileFormat,
  ): Promise<DownloadedFile>;

  listWorkOrders(projectId: string): Promise<WorkOrderListResponse>;
  takeoff(projectId: string, workOrderId: string): Promise<TakeoffResponse>;
}

/** The path of one file of an issued client certificate, by version. */
export function certificateFilePath(base: string, version: number, file: CertificateFile): string {
  const v = `?version=${String(version)}`;
  switch (file.kind) {
    case 'invoice':
      return `${base}/invoice.xlsx${v}`;
    case 'sheet':
      return `${base}/sheets/${file.sheet}.xlsx${v}`;
    case 'materials':
      return `${base}/materials.xlsx${v}`;
    case 'word':
      return `${base}/documents/${file.type}.docx${v}`;
    case 'pdf':
      return `${base}/documents/${file.type}.pdf${v}`;
  }
}

/** ADR-074 part 2: the web's certificate and takeoff routes, called from the phone (online only). */
export function createFinanceApi(auth: Pick<AuthApi, 'call' | 'download' | 'upload'>): FinanceApi {
  const project = (projectId: string) => `/projects/${encodeURIComponent(projectId)}`;
  const certificates = (projectId: string) => `${project(projectId)}/certificates`;
  const one = (projectId: string, id: string) =>
    `${certificates(projectId)}/${encodeURIComponent(id)}`;
  const contractors = (projectId: string) => `${project(projectId)}/contractor-certificates`;
  const oneContractor = (projectId: string, id: string) =>
    `${contractors(projectId)}/${encodeURIComponent(id)}`;
  return {
    listCertificates: (projectId) =>
      auth.call(certificates(projectId), CertificateListResponseSchema),
    getCertificate: (projectId, id) => auth.call(one(projectId, id), CertificateSchema),
    options: (projectId) =>
      auth.call(`${certificates(projectId)}/options`, CertificateOptionsResponseSchema),
    create: (projectId, scope) =>
      auth.call(certificates(projectId), CertificateSchema, { method: 'POST', body: { scope } }),
    updateScope: (projectId, id, scope, expectedVersion) =>
      auth.call(`${one(projectId, id)}/scope`, CertificateSchema, {
        method: 'PUT',
        body: { scope, expectedVersion },
      }),
    revise: (projectId, id, input) =>
      auth.call(`${one(projectId, id)}/revisions`, CertificateSchema, {
        method: 'POST',
        body: input,
      }),
    deleteDraft: async (projectId, id, expectedVersion) => {
      await auth.call(
        `${one(projectId, id)}?expectedVersion=${String(expectedVersion)}`,
        NO_CONTENT,
        { method: 'DELETE' },
      );
    },
    issue: (projectId, id, input) =>
      auth.call(`${one(projectId, id)}/issue`, CertificateSchema, { method: 'POST', body: input }),
    recordClientApproval: (projectId, id, request) =>
      auth.call(`${one(projectId, id)}/client-approval`, CertificateSchema, {
        method: 'POST',
        body: request,
      }),
    documents: (projectId, id, version) =>
      auth.call(
        `${one(projectId, id)}/documents?version=${String(version)}`,
        CertificateDocumentsResponseSchema,
      ),
    makePdf: (projectId, id, type, version) =>
      auth.call(
        `${one(projectId, id)}/documents/${type}/pdf?version=${String(version)}`,
        CertificateDocumentStatusSchema,
        { method: 'POST' },
      ),
    certificateFile: (projectId, id, version, file) =>
      auth.download(certificateFilePath(one(projectId, id), version, file)),
    uploadEdited: (projectId, id, type, version, file) =>
      auth.upload(
        certificateFilePath(one(projectId, id), version, { kind: 'word', type }),
        CertificateDocumentStatusSchema,
        () => {
          const form = new FormData();
          appendPickedFile(form, 'file', file);
          return form;
        },
        'PUT',
      ),

    numbers: (projectId, id) =>
      auth.call(`${one(projectId, id)}/numbers`, CertificateNumbersResponseSchema),
    saveNumbers: (projectId, id, numbers, expectedVersion) =>
      auth.call(`${one(projectId, id)}/numbers`, CertificateNumbersResponseSchema, {
        method: 'PUT',
        body: { numbers, expectedVersion },
      }),
    drawings: (projectId, id, version) =>
      auth.call(
        `${one(projectId, id)}/drawings?version=${String(version)}`,
        CertificateDrawingListResponseSchema,
      ),
    retryDrawing: (projectId, id, exportId) =>
      auth.call(
        `${one(projectId, id)}/drawings/${encodeURIComponent(exportId)}/retry`,
        AsBuiltExportSchema,
        { method: 'POST' },
      ),
    drawingFile: (projectId, id, exportId) =>
      auth.download(`${one(projectId, id)}/drawings/${encodeURIComponent(exportId)}/file`),

    listContractorCertificates: (projectId) =>
      auth.call(contractors(projectId), ContractorCertificateListResponseSchema),
    getContractorCertificate: (projectId, id) =>
      auth.call(oneContractor(projectId, id), ContractorCertificateSchema),
    contractorOptions: (projectId, contractorId) =>
      auth.call(
        `${contractors(projectId)}/options${
          contractorId ? `?contractorId=${encodeURIComponent(contractorId)}` : ''
        }`,
        ContractorCertificateOptionsResponseSchema,
      ),
    createContractorCertificate: (projectId, contractorId, scope) =>
      auth.call(contractors(projectId), ContractorCertificateSchema, {
        method: 'POST',
        body: { contractorId, scope },
      }),
    updateContractorScope: (projectId, id, scope, expectedVersion) =>
      auth.call(`${oneContractor(projectId, id)}/scope`, ContractorCertificateSchema, {
        method: 'PUT',
        body: { scope, expectedVersion },
      }),
    reviseContractorCertificate: (projectId, id, input) =>
      auth.call(`${oneContractor(projectId, id)}/revisions`, ContractorCertificateSchema, {
        method: 'POST',
        body: input,
      }),
    deleteContractorDraft: async (projectId, id, expectedVersion) => {
      await auth.call(
        `${oneContractor(projectId, id)}?expectedVersion=${String(expectedVersion)}`,
        NO_CONTENT,
        { method: 'DELETE' },
      );
    },
    issueContractorCertificate: (projectId, id, input) =>
      auth.call(`${oneContractor(projectId, id)}/issue`, ContractorCertificateSchema, {
        method: 'POST',
        body: input,
      }),
    contractorFile: (projectId, id, version, format) =>
      auth.download(
        `${oneContractor(projectId, id)}/certificate.${format}?version=${String(version)}`,
      ),

    listWorkOrders: (projectId) =>
      auth.call(`${project(projectId)}/work-orders`, WorkOrderListResponseSchema),
    takeoff: (projectId, workOrderId) =>
      auth.call(
        `${project(projectId)}/work-orders/${encodeURIComponent(workOrderId)}/takeoff`,
        TakeoffResponseSchema,
      ),
  };
}
