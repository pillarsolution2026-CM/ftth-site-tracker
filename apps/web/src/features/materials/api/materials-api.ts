import {
  ContractMaterialsResponseSchema,
  MaterialsAdminResponseSchema,
  SetBaseMaterialRequestSchema,
  SetMaterialChoiceRequestSchema,
  type ContractMaterialsResponse,
  type MaterialsAdminResponse,
  type SetBaseMaterialRequest,
  type SetMaterialChoiceRequest,
} from '@ftth/shared';
import { bffJson, bffUpload, type UploadOptions } from '@/shared/api/bff-client';

/** Platform-admin routes (ADR-065) through the admin BFF. */
const PATH = '/api/admin/materials';
const sheetPath = (contractId: string) =>
  `/api/admin/contracts/${encodeURIComponent(contractId)}/materials`;

export function getMaterialsAdmin(): Promise<MaterialsAdminResponse> {
  return bffJson(PATH, MaterialsAdminResponseSchema);
}

export function setMaterialChoice(body: SetMaterialChoiceRequest): Promise<MaterialsAdminResponse> {
  return bffJson(`${PATH}/choice`, MaterialsAdminResponseSchema, {
    method: 'PUT',
    body: SetMaterialChoiceRequestSchema.parse(body),
  });
}

export function setBaseMaterial(body: SetBaseMaterialRequest): Promise<MaterialsAdminResponse> {
  return bffJson(`${PATH}/base`, MaterialsAdminResponseSchema, {
    method: 'PUT',
    body: SetBaseMaterialRequestSchema.parse(body),
  });
}

export function getContractMaterials(contractId: string): Promise<ContractMaterialsResponse> {
  return bffJson(sheetPath(contractId), ContractMaterialsResponseSchema);
}

export function uploadMaterialsSheet(
  contractId: string,
  file: File,
  upload: UploadOptions = {},
): Promise<ContractMaterialsResponse> {
  const form = new FormData();
  form.append('file', file);
  return bffUpload(`${sheetPath(contractId)}/sheet`, form, ContractMaterialsResponseSchema, {
    ...upload,
    method: 'PUT',
  });
}

export function deleteMaterialsSheet(contractId: string): Promise<ContractMaterialsResponse> {
  return bffJson(`${sheetPath(contractId)}/sheet`, ContractMaterialsResponseSchema, {
    method: 'DELETE',
  });
}
