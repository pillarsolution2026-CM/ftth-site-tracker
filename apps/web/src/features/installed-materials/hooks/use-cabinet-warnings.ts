'use client';

import { errorCodeOf } from '@/shared/api/bff-client';
import { useCabinetWarnings } from '../api/queries';

/** Cabinets short of patch cords; nothing to show without access (FORBIDDEN) or when none is short. */
export function useCabinetWarningList(projectId: string, enabled: boolean) {
  const query = useCabinetWarnings(projectId, enabled);
  const code = query.error ? errorCodeOf(query.error) : null;
  return {
    cabinets: query.data?.cabinets ?? [],
    errorCode: code === 'FORBIDDEN' ? null : code,
  };
}
