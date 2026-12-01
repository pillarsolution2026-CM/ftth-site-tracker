import {
  CabinetMaterialWarningsResponseSchema,
  type CabinetMaterialWarningsResponse,
} from '@ftth/shared';
import { bffJson, projectApiPath } from '@/shared/api/bff-client';

export function getCabinetWarnings(projectId: string): Promise<CabinetMaterialWarningsResponse> {
  return bffJson(
    projectApiPath(projectId, '/cabinet-materials'),
    CabinetMaterialWarningsResponseSchema,
  );
}
