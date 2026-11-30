import {
  ContractorOwnCertificateListResponseSchema,
  ContractorOwnCertificateSchema,
  type ContractorCertificateFileFormat,
  type ContractorOwnCertificate,
  type ContractorOwnCertificateListResponse,
} from '@ftth/shared';
import { bffBlob, bffJson, saveBlob } from '@/shared/api/bff-client';

const ROOT = '/api/contractor/me/certificates';
const one = (id: string) => `${ROOT}/${encodeURIComponent(id)}`;

/** GET /contractor/me/certificates through the BFF: his issued certificates, newest first. */
export function listOwnCertificates(): Promise<ContractorOwnCertificateListResponse> {
  return bffJson(ROOT, ContractorOwnCertificateListResponseSchema);
}

export function getOwnCertificate(id: string): Promise<ContractorOwnCertificate> {
  return bffJson(one(id), ContractorOwnCertificateSchema);
}

/** The latest version only (the API has no `?version=` here). */
export async function downloadOwnCertificate(
  id: string,
  format: ContractorCertificateFileFormat,
  fileName: string,
): Promise<void> {
  saveBlob(await bffBlob(`${one(id)}/certificate.${format}`), fileName);
}
