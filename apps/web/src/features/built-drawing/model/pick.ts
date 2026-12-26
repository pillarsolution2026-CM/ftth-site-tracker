import type { DrawingState } from '@ftth/shared';
import type { MapFeature } from '@/features/recording/model/map-model';

/** The elements as the map model picks and fits them (project-CRS metres). */
export function pickableElements(state: DrawingState): MapFeature[] {
  const out: MapFeature[] = [];
  for (const element of state.elements.values()) {
    out.push({
      id: element.id,
      type: element.type,
      code: element.code,
      hasCabinet: element.cabinetKey !== null,
      lengthM: element.planM,
      geometry: element.geometry,
      design: element.planGeometry,
    });
  }
  return out;
}
