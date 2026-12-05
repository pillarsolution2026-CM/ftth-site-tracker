import {
  CertificateDocumentTemplateSchema,
  CertificateDocumentTemplatesResponseSchema,
  ContractAttachmentSchema,
  InvoiceTemplateResponseSchema,
  InvoiceTemplateSchema,
  type CertificateDocumentTemplate,
  type CertificateDocumentTemplatesResponse,
  type CertificateDocumentType,
  type ContractAttachment,
  type InvoiceTemplate,
  type InvoiceTemplateResponse,
} from '@ftth/shared';
import type { AuthApi, DownloadedFile } from '../../auth/api/api-client';
import { appendPickedFile, type PickedFile } from '../../../shared/device/pick-file';

const NO_CONTENT = { parse: (): null => null };

const formOf = (file: PickedFile) => () => {
  const form = new FormData();
  appendPickedFile(form, 'file', file);
  return form;
};

/**
 * A contract's files on the phone (ADR-074 part 5-D1), with the web's routes (platform admin):
 * the client's invoice template (.xlsx), the three Word templates of the certificate documents,
 * and the contract's PDF attachments.
 */
export function createContractFilesApi(auth: Pick<AuthApi, 'call' | 'upload' | 'download'>) {
  const one = (contractId: string) => `/admin/contracts/${encodeURIComponent(contractId)}`;
  return {
    invoiceTemplate: (contractId: string): Promise<InvoiceTemplateResponse> =>
      auth.call(`${one(contractId)}/invoice-template`, InvoiceTemplateResponseSchema),
    uploadInvoiceTemplate: (contractId: string, file: PickedFile): Promise<InvoiceTemplate> =>
      auth.upload(
        `${one(contractId)}/invoice-template`,
        InvoiceTemplateSchema,
        formOf(file),
        'PUT',
      ),
    documentTemplates: (contractId: string): Promise<CertificateDocumentTemplatesResponse> =>
      auth.call(
        `${one(contractId)}/document-templates`,
        CertificateDocumentTemplatesResponseSchema,
      ),
    uploadDocumentTemplate: (
      contractId: string,
      type: CertificateDocumentType,
      file: PickedFile,
    ): Promise<CertificateDocumentTemplate> =>
      auth.upload(
        `${one(contractId)}/document-templates/${type}`,
        CertificateDocumentTemplateSchema,
        formOf(file),
        'PUT',
      ),
    uploadAttachment: (contractId: string, file: PickedFile): Promise<ContractAttachment> =>
      auth.upload(`${one(contractId)}/attachments`, ContractAttachmentSchema, formOf(file)),
    deleteAttachment: (contractId: string, attachmentId: string): Promise<null> =>
      auth.call(`${one(contractId)}/attachments/${encodeURIComponent(attachmentId)}`, NO_CONTENT, {
        method: 'DELETE',
      }),
    attachmentFile: (contractId: string, attachmentId: string): Promise<DownloadedFile> =>
      auth.download(`${one(contractId)}/attachments/${encodeURIComponent(attachmentId)}`),
  };
}

export type ContractFilesApi = ReturnType<typeof createContractFilesApi>;
