import {
  CadMappingSchema,
  CadOutlierListSchema,
  DrawingCorrectionsSavedSchema,
  MAX_CORRECTIONS_PER_SAVE,
  CadMappingViewSchema,
  PlacementDrawingSchema,
  SecondaryPlacementSuggestionSchema,
  type CadMapping,
  type CadMappingInput,
  type CadMappingView,
  type CadOutlierList,
  type PlacementDrawing,
  type SecondaryPlacementSuggestion,
} from '@ftth/shared';
import { bffJson, projectApiPath } from '@/shared/api/bff-client';

const mappingPath = (projectId: string, cadFileId: string) =>
  projectApiPath(projectId, `/cad-files/${encodeURIComponent(cadFileId)}/mapping`);

export function getMapping(projectId: string, cadFileId: string): Promise<CadMappingView> {
  return bffJson(mappingPath(projectId, cadFileId), CadMappingViewSchema);
}

export function saveMapping(
  projectId: string,
  cadFileId: string,
  input: CadMappingInput,
): Promise<CadMapping> {
  return bffJson(mappingPath(projectId, cadFileId), CadMappingSchema, {
    method: 'PUT',
    body: input,
  });
}

/** Items and route lines in drawing units for the placement screen (ADR-035). */
export function getPlacementDrawing(
  projectId: string,
  cadFileId: string,
): Promise<PlacementDrawing> {
  return bffJson(`${mappingPath(projectId, cadFileId)}/placement-drawing`, PlacementDrawingSchema);
}

/** ADR-042 part G: control points from the cabinets shared with the placed General. */
export function getGeneralCabinets(
  projectId: string,
  cadFileId: string,
): Promise<SecondaryPlacementSuggestion> {
  return bffJson(
    projectApiPath(
      projectId,
      `/cad-files/${encodeURIComponent(cadFileId)}/placement/general-cabinets`,
    ),
    SecondaryPlacementSuggestionSchema,
  );
}

/** Read problems that break a build, checked before «حفظ الربط». */
export function getOutliers(projectId: string, cadFileId: string): Promise<CadOutlierList> {
  return bffJson(
    projectApiPath(projectId, `/cad-files/${encodeURIComponent(cadFileId)}/outliers`),
    CadOutlierListSchema,
  );
}

/** «تجاهل وكمّل»: strays far outside the drawing are erased (`erase_item`), so builds leave them out. */
export async function eraseItems(
  projectId: string,
  cadFileId: string,
  handles: readonly string[],
): Promise<void> {
  const path = projectApiPath(
    projectId,
    `/cad-files/${encodeURIComponent(cadFileId)}/corrections/batch`,
  );
  for (let start = 0; start < handles.length; start += MAX_CORRECTIONS_PER_SAVE) {
    const items = handles
      .slice(start, start + MAX_CORRECTIONS_PER_SAVE)
      .map((handle) => ({ correction: { kind: 'erase_item' as const, handle } }));
    await bffJson(path, DrawingCorrectionsSavedSchema, { method: 'POST', body: { items } });
  }
}
