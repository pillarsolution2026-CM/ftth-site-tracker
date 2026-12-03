import {
  ContractDetailSchema,
  ContractListResponseSchema,
  type ContractDetail,
  type ContractItemInput,
  type ContractListResponse,
  type CreateContractRequest,
  type UpdateContractRequest,
} from '@ftth/shared';
import type { AuthApi } from '../../auth/api/api-client';

/**
 * Contracts and their BOQ on the phone (ADR-027, ADR-048, ADR-074 part 4), with the web's routes.
 * Platform admin only. Every write sends the version read and answers the whole contract.
 */
export function createContractsApi(auth: Pick<AuthApi, 'call'>) {
  const one = (contractId: string) => `/admin/contracts/${contractId}`;
  return {
    listContracts: (): Promise<ContractListResponse> =>
      auth.call('/admin/contracts', ContractListResponseSchema),
    getContract: (contractId: string): Promise<ContractDetail> =>
      auth.call(one(contractId), ContractDetailSchema),
    createContract: (body: CreateContractRequest): Promise<ContractDetail> =>
      auth.call('/admin/contracts', ContractDetailSchema, { method: 'POST', body }),
    updateContract: (
      contractId: string,
      body: Omit<UpdateContractRequest, 'expectedVersion'>,
      expectedVersion: number,
    ): Promise<ContractDetail> =>
      auth.call(one(contractId), ContractDetailSchema, {
        method: 'PATCH',
        body: { ...body, expectedVersion },
      }),
    addItem: (
      contractId: string,
      item: ContractItemInput,
      acceptDuplicateCode: boolean,
      expectedVersion: number,
    ): Promise<ContractDetail> =>
      auth.call(`${one(contractId)}/items`, ContractDetailSchema, {
        method: 'POST',
        body: { item, acceptDuplicateCode, expectedVersion },
      }),
    updateItem: (
      contractId: string,
      itemId: string,
      item: ContractItemInput,
      acceptDuplicateCode: boolean,
      expectedVersion: number,
    ): Promise<ContractDetail> =>
      auth.call(`${one(contractId)}/items/${itemId}`, ContractDetailSchema, {
        method: 'PATCH',
        body: { item, acceptDuplicateCode, expectedVersion },
      }),
    removeItem: (
      contractId: string,
      itemId: string,
      expectedVersion: number,
    ): Promise<ContractDetail> =>
      auth.call(
        `${one(contractId)}/items/${itemId}?expectedVersion=${String(expectedVersion)}`,
        ContractDetailSchema,
        { method: 'DELETE' },
      ),
    /** `main: null` puts the line back on the rule. Allowed on a draft or an approved contract. */
    setItemGroup: (
      contractId: string,
      itemId: string,
      group: { main: string | null; sub: string | null },
      expectedVersion: number,
    ): Promise<ContractDetail> =>
      auth.call(`${one(contractId)}/items/${itemId}/group`, ContractDetailSchema, {
        method: 'PUT',
        body:
          group.main === null
            ? { main: null, expectedVersion }
            : { main: group.main, sub: group.sub, expectedVersion },
      }),
    approve: (contractId: string, expectedVersion: number): Promise<ContractDetail> =>
      auth.call(`${one(contractId)}/approve`, ContractDetailSchema, {
        method: 'POST',
        body: { expectedVersion },
      }),
  };
}

export type ContractsApi = ReturnType<typeof createContractsApi>;
