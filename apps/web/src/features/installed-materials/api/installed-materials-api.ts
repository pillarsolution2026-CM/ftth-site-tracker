import {
  CabinetMaterialWarningsResponseSchema,
  UpdateMaterialsResponseSchema,
  type CabinetMaterialWarningsResponse,
  type ReviewUpdateMaterialsRequest,
  type SaveUpdateMaterialsRequest,
  type UpdateMaterialsResponse,
} from '@ftth/shared';
import { bffJson, projectApiPath } from '@/shared/api/bff-client';

const updatePath = (projectId: string, updateId: string) =>
  projectApiPath(projectId, `/execution-updates/${encodeURIComponent(updateId)}/materials`);

export function getUpdateMaterials(
  projectId: string,
  updateId: string,
): Promise<UpdateMaterialsResponse> {
  return bffJson(updatePath(projectId, updateId), UpdateMaterialsResponseSchema);
}

/** The supervisor sends every editable line as it should be (all or nothing). */
export function saveUpdateMaterials(
  projectId: string,
  updateId: string,
  body: SaveUpdateMaterialsRequest,
): Promise<UpdateMaterialsResponse> {
  return bffJson(updatePath(projectId, updateId), UpdateMaterialsResponseSchema, {
    method: 'PUT',
    body,
  });
}

/** QC / PM / admin decide one or many lines of one update (all or nothing). */
export function reviewUpdateMaterials(
  projectId: string,
  updateId: string,
  body: ReviewUpdateMaterialsRequest,
): Promise<UpdateMaterialsResponse> {
  return bffJson(
    projectApiPath(
      projectId,
      `/execution-review/updates/${encodeURIComponent(updateId)}/materials`,
    ),
    UpdateMaterialsResponseSchema,
    { method: 'POST', body },
  );
}

export function getCabinetWarnings(projectId: string): Promise<CabinetMaterialWarningsResponse> {
  return bffJson(
    projectApiPath(projectId, '/cabinet-materials'),
    CabinetMaterialWarningsResponseSchema,
  );
}
