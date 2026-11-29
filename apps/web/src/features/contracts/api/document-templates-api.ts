import {
  CertificateDocumentTemplateSchema,
  CertificateDocumentTemplatesResponseSchema,
  type CertificateDocumentTemplate,
  type CertificateDocumentTemplatesResponse,
  type CertificateDocumentType,
} from '@ftth/shared';
import { bffJson, bffUpload, type UploadOptions } from '@/shared/api/bff-client';

/** Platform-admin endpoints through the BFF (`/api/admin/contracts/:id/document-templates`). */
const path = (contractId: string) =>
  `/api/admin/contracts/${encodeURIComponent(contractId)}/document-templates`;

export function getDocumentTemplates(
  contractId: string,
): Promise<CertificateDocumentTemplatesResponse> {
  return bffJson(path(contractId), CertificateDocumentTemplatesResponseSchema);
}

export function uploadDocumentTemplate(
  contractId: string,
  type: CertificateDocumentType,
  file: File,
  upload: UploadOptions = {},
): Promise<CertificateDocumentTemplate> {
  const form = new FormData();
  form.append('file', file);
  return bffUpload(`${path(contractId)}/${type}`, form, CertificateDocumentTemplateSchema, {
    ...upload,
    method: 'PUT',
  });
}
