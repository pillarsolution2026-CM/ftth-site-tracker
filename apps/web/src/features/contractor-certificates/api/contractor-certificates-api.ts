import {
  ContractorCertificateListResponseSchema,
  ContractorCertificateOptionsResponseSchema,
  ContractorCertificateSchema,
  type ContractorCertificate,
  type ContractorCertificateFileFormat,
  type ContractorCertificateListResponse,
  type ContractorCertificateOptionsResponse,
  type CreateContractorCertificateRequest,
  type IssueContractorCertificateRequest,
  type ReviseContractorCertificateRequest,
  type UpdateContractorCertificateDraftRequest,
} from '@ftth/shared';
import { bffBlob, bffJson, bffVoid, projectApiPath, saveBlob } from '@/shared/api/bff-client';

const root = (projectId: string) => projectApiPath(projectId, '/contractor-certificates');
const one = (projectId: string, id: string) => `${root(projectId)}/${encodeURIComponent(id)}`;

/** Options for the picker: the registered contractors, and his open work once he is asked. */
export function getContractorCertificateOptions(
  projectId: string,
  contractorId: string | null,
): Promise<ContractorCertificateOptionsResponse> {
  const query = contractorId ? `?contractorId=${encodeURIComponent(contractorId)}` : '';
  return bffJson(`${root(projectId)}/options${query}`, ContractorCertificateOptionsResponseSchema);
}

export function listContractorCertificates(
  projectId: string,
): Promise<ContractorCertificateListResponse> {
  return bffJson(root(projectId), ContractorCertificateListResponseSchema);
}

export function getContractorCertificate(
  projectId: string,
  id: string,
): Promise<ContractorCertificate> {
  return bffJson(one(projectId, id), ContractorCertificateSchema);
}

export function createContractorCertificate(
  projectId: string,
  body: CreateContractorCertificateRequest,
): Promise<ContractorCertificate> {
  return bffJson(root(projectId), ContractorCertificateSchema, { method: 'POST', body });
}

export function updateContractorCertificateScope(
  projectId: string,
  id: string,
  body: UpdateContractorCertificateDraftRequest,
): Promise<ContractorCertificate> {
  return bffJson(`${one(projectId, id)}/scope`, ContractorCertificateSchema, {
    method: 'PUT',
    body,
  });
}

/** Drafts only; the API takes the draft's version as `?expectedVersion=` (no request body). */
export function deleteContractorCertificate(
  projectId: string,
  id: string,
  expectedVersion: number,
): Promise<void> {
  return bffVoid(`${one(projectId, id)}?expectedVersion=${String(expectedVersion)}`, {
    method: 'DELETE',
  });
}

export function issueContractorCertificate(
  projectId: string,
  id: string,
  body: IssueContractorCertificateRequest,
): Promise<ContractorCertificate> {
  return bffJson(`${one(projectId, id)}/issue`, ContractorCertificateSchema, {
    method: 'POST',
    body,
  });
}

export function reviseContractorCertificate(
  projectId: string,
  id: string,
  body: ReviseContractorCertificateRequest,
): Promise<ContractorCertificate> {
  return bffJson(`${one(projectId, id)}/revisions`, ContractorCertificateSchema, {
    method: 'POST',
    body,
  });
}

/** Path of the Excel / PDF of one issued version (BFF; the browser never sees a token). */
export function contractorCertificateFilePath(
  projectId: string,
  id: string,
  format: ContractorCertificateFileFormat,
  version: number,
): string {
  return `${one(projectId, id)}/certificate.${format}?version=${String(version)}`;
}

/** Fetches the file (a 409 / 503 comes back as ApiClientError) and saves it. */
export async function downloadContractorCertificate(
  projectId: string,
  id: string,
  format: ContractorCertificateFileFormat,
  version: number,
  fileName: string,
): Promise<void> {
  saveBlob(await bffBlob(contractorCertificateFilePath(projectId, id, format, version)), fileName);
}
