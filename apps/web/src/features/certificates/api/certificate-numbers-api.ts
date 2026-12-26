import {
  CertificateNumbersResponseSchema,
  type CertificateNumbersResponse,
  type SaveCertificateNumbersRequest,
} from '@ftth/shared';
import { bffJson, projectApiPath } from '@/shared/api/bff-client';

/** ADR-097: the As-Built numbers of the boxes and رينج of a certificate. */
const path = (projectId: string, id: string) =>
  projectApiPath(projectId, `/certificates/${encodeURIComponent(id)}/numbers`);

/** Live on a draft, frozen on an issued version. */
export function getCertificateNumbers(
  projectId: string,
  id: string,
): Promise<CertificateNumbersResponse> {
  return bffJson(path(projectId, id), CertificateNumbersResponseSchema);
}

/** Drafts only: replaces the numbers written by hand. */
export function saveCertificateNumbers(
  projectId: string,
  id: string,
  body: SaveCertificateNumbersRequest,
): Promise<CertificateNumbersResponse> {
  return bffJson(path(projectId, id), CertificateNumbersResponseSchema, { method: 'PUT', body });
}
