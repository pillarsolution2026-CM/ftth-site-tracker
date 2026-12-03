import {
  CertificateListResponseSchema,
  CertificateOptionsResponseSchema,
  CertificateSchema,
  TakeoffResponseSchema,
  WorkOrderListResponseSchema,
  type Certificate,
  type CertificateListResponse,
  type CertificateOptionsResponse,
  type CertificateScope,
  type RecordClientApprovalRequest,
  type TakeoffResponse,
  type WorkOrderListResponse,
} from '@ftth/shared';
import type { AuthApi } from '../../auth/api/api-client';

/** A 204 No Content answer: nothing to read. */
const NO_CONTENT = { parse: (): null => null };

export interface IssueInput {
  issueDate: string;
  confirmNoPlanning: boolean;
  expectedVersion: number;
}

export interface FinanceApi {
  listCertificates(projectId: string): Promise<CertificateListResponse>;
  getCertificate(projectId: string, id: string): Promise<Certificate>;
  options(projectId: string): Promise<CertificateOptionsResponse>;
  create(projectId: string, scope: CertificateScope): Promise<Certificate>;
  deleteDraft(projectId: string, id: string, expectedVersion: number): Promise<void>;
  issue(projectId: string, id: string, input: IssueInput): Promise<Certificate>;
  recordClientApproval(
    projectId: string,
    id: string,
    request: RecordClientApprovalRequest,
  ): Promise<Certificate>;
  listWorkOrders(projectId: string): Promise<WorkOrderListResponse>;
  takeoff(projectId: string, workOrderId: string): Promise<TakeoffResponse>;
}

/** ADR-074 part 2: the web's certificate and takeoff routes, called from the phone (online only). */
export function createFinanceApi(auth: Pick<AuthApi, 'call'>): FinanceApi {
  const project = (projectId: string) => `/projects/${encodeURIComponent(projectId)}`;
  const certificates = (projectId: string) => `${project(projectId)}/certificates`;
  const one = (projectId: string, id: string) =>
    `${certificates(projectId)}/${encodeURIComponent(id)}`;
  return {
    listCertificates: (projectId) =>
      auth.call(certificates(projectId), CertificateListResponseSchema),
    getCertificate: (projectId, id) => auth.call(one(projectId, id), CertificateSchema),
    options: (projectId) =>
      auth.call(`${certificates(projectId)}/options`, CertificateOptionsResponseSchema),
    create: (projectId, scope) =>
      auth.call(certificates(projectId), CertificateSchema, { method: 'POST', body: { scope } }),
    deleteDraft: async (projectId, id, expectedVersion) => {
      await auth.call(
        `${one(projectId, id)}?expectedVersion=${String(expectedVersion)}`,
        NO_CONTENT,
        {
          method: 'DELETE',
        },
      );
    },
    issue: (projectId, id, input) =>
      auth.call(`${one(projectId, id)}/issue`, CertificateSchema, { method: 'POST', body: input }),
    recordClientApproval: (projectId, id, request) =>
      auth.call(`${one(projectId, id)}/client-approval`, CertificateSchema, {
        method: 'POST',
        body: request,
      }),
    listWorkOrders: (projectId) =>
      auth.call(`${project(projectId)}/work-orders`, WorkOrderListResponseSchema),
    takeoff: (projectId, workOrderId) =>
      auth.call(
        `${project(projectId)}/work-orders/${encodeURIComponent(workOrderId)}/takeoff`,
        TakeoffResponseSchema,
      ),
  };
}
