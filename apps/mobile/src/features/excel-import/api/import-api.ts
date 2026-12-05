import {
  ContractDetailSchema,
  ContractImportCommitPayloadSchema,
  ContractImportPreviewOptionsSchema,
  ContractImportPreviewResponseSchema,
  ContractorImportCommitPayloadSchema,
  ContractorImportPreviewOptionsSchema,
  ContractorImportPreviewResponseSchema,
  ProjectContractorsResponseSchema,
  type ContractDetail,
  type ContractImportCommitPayload,
  type ContractorImportCommitPayload,
  type ContractorImportPreviewOptions,
  type ProjectContractorsResponse,
  type WorkOrderImportPreviewOptions,
  type WorkOrderImportPreviewResponse,
} from '@ftth/shared';
import type { AuthApi } from '../../auth/api/api-client';
import { appendPickedFile, type PickedFile } from '../../../shared/device/pick-file';

/** `payload` first so the server can check it before it reads the file stream (as on the web). */
const multipart = (file: PickedFile, payload: unknown) => () => {
  const form = new FormData();
  form.append('payload', JSON.stringify(payload));
  appendPickedFile(form, 'file', file);
  return form;
};

/**
 * Excel imports from the phone (ADR-074 part 5-D2), with the web's routes (platform admin):
 * a draft contract's BOQ (ADR-027, every line replaced) and a subcontractor's sheet on the
 * project's work order (ADR-036, a new registration or lines appended). Preview writes nothing;
 * the commit sends the same file again with the decisions, and the server re-reads it.
 */
export function createImportApi(auth: Pick<AuthApi, 'upload'>) {
  const contract = (contractId: string) =>
    `/admin/contracts/${encodeURIComponent(contractId)}/import`;
  const contractor = (projectId: string) =>
    `/admin/projects/${encodeURIComponent(projectId)}/contractors/import`;
  return {
    previewContract: (
      contractId: string,
      file: PickedFile,
      options: WorkOrderImportPreviewOptions,
    ): Promise<WorkOrderImportPreviewResponse> =>
      auth.upload(
        `${contract(contractId)}/preview`,
        ContractImportPreviewResponseSchema,
        multipart(file, ContractImportPreviewOptionsSchema.parse(options)),
      ),
    commitContract: (
      contractId: string,
      file: PickedFile,
      payload: ContractImportCommitPayload,
    ): Promise<ContractDetail> =>
      auth.upload(
        contract(contractId),
        ContractDetailSchema,
        multipart(file, ContractImportCommitPayloadSchema.parse(payload)),
      ),
    previewContractor: (
      projectId: string,
      file: PickedFile,
      options: ContractorImportPreviewOptions,
    ): Promise<WorkOrderImportPreviewResponse> =>
      auth.upload(
        `${contractor(projectId)}/preview`,
        ContractorImportPreviewResponseSchema,
        multipart(file, ContractorImportPreviewOptionsSchema.parse(options)),
      ),
    commitContractor: (
      projectId: string,
      file: PickedFile,
      payload: ContractorImportCommitPayload,
    ): Promise<ProjectContractorsResponse> =>
      auth.upload(
        contractor(projectId),
        ProjectContractorsResponseSchema,
        multipart(file, ContractorImportCommitPayloadSchema.parse(payload)),
      ),
  };
}

export type ImportApi = ReturnType<typeof createImportApi>;
