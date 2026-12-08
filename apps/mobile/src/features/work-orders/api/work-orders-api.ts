import {
  AddWorkOrderItemRequestSchema,
  ContractItemAvailabilityResponseSchema,
  ContractListResponseSchema,
  CreateProjectRequestSchema,
  CreateWorkOrderRequestSchema,
  ProjectListResponseSchema,
  ProjectSchema,
  ReplaceWorkOrderSitesRequestSchema,
  UpdateWorkOrderItemRequestSchema,
  UpdateWorkOrderRequestSchema,
  WorkOrderAttachmentSchema,
  WorkOrderDetailSchema,
  WorkOrderImportCommitPayloadSchema,
  WorkOrderImportPreviewOptionsSchema,
  WorkOrderImportPreviewResponseSchema,
  WorkOrderItemSchema,
  WorkOrderListResponseSchema,
  WorkOrderSiteListResponseSchema,
  WorkOrderSitesPreviewResponseSchema,
  type ContractItemAvailabilityResponse,
  type ContractListResponse,
  type CreateProjectRequest,
  type CreateWorkOrderRequest,
  type ReplaceWorkOrderSitesRequest,
  type UpdateWorkOrderRequest,
  type WorkOrderImportCommitPayload,
  type Project,
  type ProjectListResponse,
  type WorkOrderAttachment,
  type WorkOrderDetail,
  type WorkOrderImportPreviewOptions,
  type WorkOrderImportPreviewResponse,
  type WorkOrderItem,
  type WorkOrderListResponse,
  type WorkOrderSiteListResponse,
  type WorkOrderSitesPreviewResponse,
} from '@ftth/shared';
import type { AuthApi, DownloadedFile } from '../../auth/api/api-client';
import { appendPickedFile, type PickedFile } from '../../../shared/device/pick-file';

export type CreateWorkOrderInput = CreateWorkOrderRequest;
export type UpdateWorkOrderInput = UpdateWorkOrderRequest;
export type ReplaceSitesInput = ReplaceWorkOrderSitesRequest;
export type WorkOrderImportCommitInput = WorkOrderImportCommitPayload;

const NO_CONTENT = { parse: (): null => null };

const fileForm = (file: PickedFile) => () => {
  const form = new FormData();
  appendPickedFile(form, 'file', file);
  return form;
};

/** `payload` first so the server can check it before it reads the file stream (as on the web). */
const importForm = (file: PickedFile, payload: unknown) => () => {
  const form = new FormData();
  form.append('payload', JSON.stringify(payload));
  appendPickedFile(form, 'file', file);
  return form;
};

/**
 * Projects, the project's work order, its lines, sites and PDF attachments on the phone (ADR-075),
 * with the web's routes and permissions: projects are platform admin (`/admin/projects`), the
 * work order is `work_orders:write` (platform admin, project admin, PM). Online only.
 */
export function createWorkOrdersApi(auth: Pick<AuthApi, 'call' | 'upload' | 'download'>) {
  const root = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/work-orders`;
  const one = (projectId: string, workOrderId: string) =>
    `${root(projectId)}/${encodeURIComponent(workOrderId)}`;
  const item = (projectId: string, workOrderId: string, itemId: string) =>
    `${one(projectId, workOrderId)}/items/${encodeURIComponent(itemId)}`;
  const attachment = (projectId: string, workOrderId: string, attachmentId: string) =>
    `${one(projectId, workOrderId)}/attachments/${encodeURIComponent(attachmentId)}`;
  return {
    // ---------- projects (platform admin) ----------
    listProjects: (): Promise<ProjectListResponse> =>
      auth.call('/admin/projects', ProjectListResponseSchema),
    /** The contracts a new project may be put under (the client and currency come from it). */
    listContracts: (): Promise<ContractListResponse> =>
      auth.call('/admin/contracts', ContractListResponseSchema),
    createProject: (body: CreateProjectRequest): Promise<Project> =>
      auth.call('/admin/projects', ProjectSchema, {
        method: 'POST',
        body: CreateProjectRequestSchema.parse(body),
      }),

    // ---------- the work order (ADR-028: one per project) ----------
    listWorkOrders: (projectId: string): Promise<WorkOrderListResponse> =>
      auth.call(root(projectId), WorkOrderListResponseSchema),
    /** Priced items of the project's approved contract with what is still available. */
    contractItems: (projectId: string): Promise<ContractItemAvailabilityResponse> =>
      auth.call(`${root(projectId)}/contract-items`, ContractItemAvailabilityResponseSchema),
    getWorkOrder: (projectId: string, workOrderId: string): Promise<WorkOrderDetail> =>
      auth.call(one(projectId, workOrderId), WorkOrderDetailSchema),
    createWorkOrder: (projectId: string, body: CreateWorkOrderInput): Promise<WorkOrderDetail> =>
      auth.call(root(projectId), WorkOrderDetailSchema, {
        method: 'POST',
        body: CreateWorkOrderRequestSchema.parse(body),
      }),
    updateWorkOrder: (
      projectId: string,
      workOrderId: string,
      body: UpdateWorkOrderInput,
    ): Promise<WorkOrderDetail> =>
      auth.call(one(projectId, workOrderId), WorkOrderDetailSchema, {
        method: 'PATCH',
        body: UpdateWorkOrderRequestSchema.parse(body),
      }),

    // ---------- lines ----------
    addItem: (
      projectId: string,
      workOrderId: string,
      line: { contractItemId: string; quantity: string },
    ): Promise<WorkOrderItem> =>
      auth.call(`${one(projectId, workOrderId)}/items`, WorkOrderItemSchema, {
        method: 'POST',
        body: AddWorkOrderItemRequestSchema.parse(line),
      }),
    updateItem: (
      projectId: string,
      workOrderId: string,
      itemId: string,
      quantity: string,
    ): Promise<WorkOrderItem> =>
      auth.call(item(projectId, workOrderId, itemId), WorkOrderItemSchema, {
        method: 'PATCH',
        body: UpdateWorkOrderItemRequestSchema.parse({ quantity }),
      }),
    deleteItem: (projectId: string, workOrderId: string, itemId: string): Promise<null> =>
      auth.call(item(projectId, workOrderId, itemId), NO_CONTENT, { method: 'DELETE' }),

    // ---------- PDF attachments ----------
    uploadAttachment: (
      projectId: string,
      workOrderId: string,
      file: PickedFile,
    ): Promise<WorkOrderAttachment> =>
      auth.upload(
        `${one(projectId, workOrderId)}/attachments`,
        WorkOrderAttachmentSchema,
        fileForm(file),
      ),
    deleteAttachment: (
      projectId: string,
      workOrderId: string,
      attachmentId: string,
    ): Promise<null> =>
      auth.call(attachment(projectId, workOrderId, attachmentId), NO_CONTENT, {
        method: 'DELETE',
      }),
    attachmentFile: (
      projectId: string,
      workOrderId: string,
      attachmentId: string,
    ): Promise<DownloadedFile> =>
      auth.download(`${attachment(projectId, workOrderId, attachmentId)}/content`),

    // ---------- sites (ADR-049) ----------
    getSites: (projectId: string, workOrderId: string): Promise<WorkOrderSiteListResponse> =>
      auth.call(`${one(projectId, workOrderId)}/sites`, WorkOrderSiteListResponseSchema),
    replaceSites: (
      projectId: string,
      workOrderId: string,
      body: ReplaceSitesInput,
    ): Promise<WorkOrderSiteListResponse> =>
      auth.call(`${one(projectId, workOrderId)}/sites`, WorkOrderSiteListResponseSchema, {
        method: 'PUT',
        body: ReplaceWorkOrderSitesRequestSchema.parse(body),
      }),
    /** Reads the names of a sites table (.xlsx, first column); nothing is saved. */
    previewSitesTable: (
      projectId: string,
      workOrderId: string,
      file: PickedFile,
    ): Promise<WorkOrderSitesPreviewResponse> =>
      auth.upload(
        `${one(projectId, workOrderId)}/sites/preview`,
        WorkOrderSitesPreviewResponseSchema,
        fileForm(file),
      ),

    // ---------- Excel import of a new work order (ADR-044: code and quantity only) ----------
    previewImport: (
      projectId: string,
      file: PickedFile,
      options: WorkOrderImportPreviewOptions,
    ): Promise<WorkOrderImportPreviewResponse> =>
      auth.upload(
        `${root(projectId)}/import/preview`,
        WorkOrderImportPreviewResponseSchema,
        importForm(file, WorkOrderImportPreviewOptionsSchema.parse(options)),
      ),
    commitImport: (
      projectId: string,
      file: PickedFile,
      payload: WorkOrderImportCommitInput,
    ): Promise<WorkOrderDetail> =>
      auth.upload(
        `${root(projectId)}/import`,
        WorkOrderDetailSchema,
        importForm(file, WorkOrderImportCommitPayloadSchema.parse(payload)),
      ),
  };
}

export type WorkOrdersApi = ReturnType<typeof createWorkOrdersApi>;
