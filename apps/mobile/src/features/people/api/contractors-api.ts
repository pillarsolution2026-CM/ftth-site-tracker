import {
  ContractorAccountListResponseSchema,
  ContractorAccountSchema,
  ContractorListResponseSchema,
  ContractorSchema,
  ProjectContractorsResponseSchema,
  type Contractor,
  type ContractorAccount,
  type ContractorAccountListResponse,
  type ContractorInput,
  type ContractorListResponse,
  type CreateUserRequest,
  type ProjectContractorsResponse,
} from '@ftth/shared';
import type { AuthApi } from '../../auth/api/api-client';

/**
 * Contractors on the phone (ADR-074 part 3-B), with the web's routes. `/admin/*` is platform-admin
 * only; a PM reads a project's contractors through `GET /projects/:id/contractors`
 * (`contractors:read`). Every write on a project answers the project's whole contractor list.
 */
export function createContractorsApi(auth: Pick<AuthApi, 'call'>) {
  const registrations = (projectId: string) => `/admin/projects/${projectId}/contractors`;
  const line = (projectId: string, registrationId: string, lineId: string) =>
    `${registrations(projectId)}/${registrationId}/lines/${lineId}`;
  const accounts = (projectId: string, registrationId: string) =>
    `${registrations(projectId)}/${registrationId}/accounts`;
  return {
    listContractors: (): Promise<ContractorListResponse> =>
      auth.call('/admin/contractors', ContractorListResponseSchema),
    createContractor: (body: ContractorInput): Promise<Contractor> =>
      auth.call('/admin/contractors', ContractorSchema, { method: 'POST', body }),
    updateContractor: (
      contractorId: string,
      body: ContractorInput,
      expectedVersion: number,
    ): Promise<Contractor> =>
      auth.call(`/admin/contractors/${contractorId}`, ContractorSchema, {
        method: 'PATCH',
        body: { ...body, expectedVersion },
      }),

    /** Admin view (with what is left of each work-order line), or the PM's read-only view. */
    projectContractors: (projectId: string, admin: boolean): Promise<ProjectContractorsResponse> =>
      auth.call(
        admin ? registrations(projectId) : `/projects/${projectId}/contractors`,
        ProjectContractorsResponseSchema,
      ),
    removeRegistration: (
      projectId: string,
      registrationId: string,
    ): Promise<ProjectContractorsResponse> =>
      auth.call(`${registrations(projectId)}/${registrationId}`, ProjectContractorsResponseSchema, {
        method: 'DELETE',
      }),
    updateLineQuantity: (
      projectId: string,
      registrationId: string,
      lineId: string,
      quantity: string,
    ): Promise<ProjectContractorsResponse> =>
      auth.call(line(projectId, registrationId, lineId), ProjectContractorsResponseSchema, {
        method: 'PATCH',
        body: { quantity },
      }),
    removeLine: (
      projectId: string,
      registrationId: string,
      lineId: string,
    ): Promise<ProjectContractorsResponse> =>
      auth.call(line(projectId, registrationId, lineId), ProjectContractorsResponseSchema, {
        method: 'DELETE',
      }),
    addPrice: (
      projectId: string,
      registrationId: string,
      lineId: string,
      body: { effectiveFrom: string; unitPrice: string },
    ): Promise<ProjectContractorsResponse> =>
      auth.call(
        `${line(projectId, registrationId, lineId)}/prices`,
        ProjectContractorsResponseSchema,
        { method: 'POST', body },
      ),

    listAccounts: (
      projectId: string,
      registrationId: string,
    ): Promise<ContractorAccountListResponse> =>
      auth.call(accounts(projectId, registrationId), ContractorAccountListResponseSchema),
    createAccount: (
      projectId: string,
      registrationId: string,
      body: CreateUserRequest,
    ): Promise<ContractorAccount> =>
      auth.call(accounts(projectId, registrationId), ContractorAccountSchema, {
        method: 'POST',
        body,
      }),
    setAccountActive: (
      projectId: string,
      registrationId: string,
      userId: string,
      isActive: boolean,
    ): Promise<ContractorAccount> =>
      auth.call(`${accounts(projectId, registrationId)}/${userId}`, ContractorAccountSchema, {
        method: 'PATCH',
        body: { isActive },
      }),
  };
}

export type ContractorsApi = ReturnType<typeof createContractorsApi>;
