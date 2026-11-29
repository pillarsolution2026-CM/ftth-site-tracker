import {
  CertificateListResponseSchema,
  CertificateOptionsResponseSchema,
  CertificateSchema,
  type Certificate,
  type CertificateListResponse,
  type CertificateOptionsResponse,
  type CreateCertificateRequest,
  type IssueCertificateRequest,
  type RecordClientApprovalRequest,
  type TakeoffSheetKind,
  type ReviseCertificateRequest,
  type UpdateCertificateDraftRequest,
} from '@ftth/shared';
import { bffBlob, bffJson, bffVoid, projectApiPath, saveBlob } from '@/shared/api/bff-client';

/** Path of the Excel invoice of one version (BFF; the browser never sees a token). */
export function invoiceFilePath(projectId: string, id: string, version: number): string {
  return `${projectApiPath(projectId, `/certificates/${encodeURIComponent(id)}/invoice.xlsx`)}?version=${String(version)}`;
}

/** Fetches the invoice (a 409 comes back as ApiClientError with `details.reason`) and saves it. */
export async function downloadInvoice(
  projectId: string,
  id: string,
  version: number,
  fileName: string,
): Promise<void> {
  saveBlob(await bffBlob(invoiceFilePath(projectId, id, version)), fileName);
}

/** Path of one takeoff sheet (حصر) of an issued version. */
export function sheetFilePath(
  projectId: string,
  id: string,
  kind: TakeoffSheetKind,
  version: number,
): string {
  return `${projectApiPath(projectId, `/certificates/${encodeURIComponent(id)}/sheets/${kind}.xlsx`)}?version=${String(version)}`;
}

/** Fetches a takeoff sheet (a 409 comes back as ApiClientError with `details.reason`) and saves it. */
export async function downloadSheet(
  projectId: string,
  id: string,
  kind: TakeoffSheetKind,
  version: number,
  fileName: string,
): Promise<void> {
  saveBlob(await bffBlob(sheetFilePath(projectId, id, kind, version)), fileName);
}

const root = (projectId: string) => projectApiPath(projectId, '/certificates');
const one = (projectId: string, id: string) => `${root(projectId)}/${encodeURIComponent(id)}`;

export function getCertificateOptions(projectId: string): Promise<CertificateOptionsResponse> {
  return bffJson(`${root(projectId)}/options`, CertificateOptionsResponseSchema);
}

export function listCertificates(projectId: string): Promise<CertificateListResponse> {
  return bffJson(root(projectId), CertificateListResponseSchema);
}

export function getCertificate(projectId: string, id: string): Promise<Certificate> {
  return bffJson(one(projectId, id), CertificateSchema);
}

export function createCertificate(
  projectId: string,
  body: CreateCertificateRequest,
): Promise<Certificate> {
  return bffJson(root(projectId), CertificateSchema, { method: 'POST', body });
}

export function updateCertificateScope(
  projectId: string,
  id: string,
  body: UpdateCertificateDraftRequest,
): Promise<Certificate> {
  return bffJson(`${one(projectId, id)}/scope`, CertificateSchema, { method: 'PUT', body });
}

/** Drafts only; the API takes the draft's version as `?expectedVersion=` (no request body). */
export function deleteCertificate(
  projectId: string,
  id: string,
  expectedVersion: number,
): Promise<void> {
  return bffVoid(`${one(projectId, id)}?expectedVersion=${String(expectedVersion)}`, {
    method: 'DELETE',
  });
}

export function issueCertificate(
  projectId: string,
  id: string,
  body: IssueCertificateRequest,
): Promise<Certificate> {
  return bffJson(`${one(projectId, id)}/issue`, CertificateSchema, { method: 'POST', body });
}

export function reviseCertificate(
  projectId: string,
  id: string,
  body: ReviseCertificateRequest,
): Promise<Certificate> {
  return bffJson(`${one(projectId, id)}/revisions`, CertificateSchema, { method: 'POST', body });
}

export function recordClientApproval(
  projectId: string,
  id: string,
  body: RecordClientApprovalRequest,
): Promise<Certificate> {
  return bffJson(`${one(projectId, id)}/client-approval`, CertificateSchema, {
    method: 'POST',
    body,
  });
}
