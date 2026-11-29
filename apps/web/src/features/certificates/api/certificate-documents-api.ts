import {
  CertificateDocumentStatusSchema,
  CertificateDocumentsResponseSchema,
  type CertificateDocumentStatus,
  type CertificateDocumentType,
  type CertificateDocumentsResponse,
} from '@ftth/shared';
import {
  bffBlob,
  bffJson,
  bffUpload,
  projectApiPath,
  saveBlob,
  type UploadOptions,
} from '@/shared/api/bff-client';

/** ADR-064: Word documents of an issued certificate version, through the BFF. */
const base = (projectId: string, id: string) =>
  projectApiPath(projectId, `/certificates/${encodeURIComponent(id)}/documents`);
const versioned = (path: string, version: number) => `${path}?version=${String(version)}`;

export function getCertificateDocuments(
  projectId: string,
  id: string,
  version: number,
): Promise<CertificateDocumentsResponse> {
  return bffJson(versioned(base(projectId, id), version), CertificateDocumentsResponseSchema);
}

export function documentFilePath(
  projectId: string,
  id: string,
  type: CertificateDocumentType,
  extension: 'docx' | 'pdf',
  version: number,
): string {
  return versioned(`${base(projectId, id)}/${type}.${extension}`, version);
}

/** Fetches the Word / PDF (a 409 comes back as ApiClientError with `details.reason`) and saves it. */
export async function downloadDocument(
  projectId: string,
  id: string,
  type: CertificateDocumentType,
  extension: 'docx' | 'pdf',
  version: number,
  fileName: string,
): Promise<void> {
  saveBlob(await bffBlob(documentFilePath(projectId, id, type, extension, version)), fileName);
}

export function uploadEditedDocument(
  projectId: string,
  id: string,
  type: CertificateDocumentType,
  version: number,
  file: File,
  upload: UploadOptions = {},
): Promise<CertificateDocumentStatus> {
  const form = new FormData();
  form.append('file', file);
  return bffUpload(
    documentFilePath(projectId, id, type, 'docx', version),
    form,
    CertificateDocumentStatusSchema,
    { ...upload, method: 'PUT' },
  );
}

export function freezeDocumentPdf(
  projectId: string,
  id: string,
  type: CertificateDocumentType,
  version: number,
): Promise<CertificateDocumentStatus> {
  return bffJson(
    versioned(`${base(projectId, id)}/${type}/pdf`, version),
    CertificateDocumentStatusSchema,
    { method: 'POST' },
  );
}
