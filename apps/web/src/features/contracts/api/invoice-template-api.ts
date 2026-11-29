import {
  InvoiceTemplateResponseSchema,
  InvoiceTemplateSchema,
  type InvoiceTemplate,
  type InvoiceTemplateResponse,
} from '@ftth/shared';
import { bffJson, bffUpload, type UploadOptions } from '@/shared/api/bff-client';

/** Platform-admin endpoints through the BFF (`/api/admin/contracts/:id/invoice-template`). */
const path = (contractId: string) =>
  `/api/admin/contracts/${encodeURIComponent(contractId)}/invoice-template`;

export function getInvoiceTemplate(contractId: string): Promise<InvoiceTemplateResponse> {
  return bffJson(path(contractId), InvoiceTemplateResponseSchema);
}

export function uploadInvoiceTemplate(
  contractId: string,
  file: File,
  upload: UploadOptions = {},
): Promise<InvoiceTemplate> {
  const form = new FormData();
  form.append('file', file);
  return bffUpload(path(contractId), form, InvoiceTemplateSchema, { ...upload, method: 'PUT' });
}
