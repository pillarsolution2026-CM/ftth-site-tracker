import { useQuery } from '@tanstack/react-query';
import { getCabinetWarnings } from './installed-materials-api';
import { cabinetWarningsKey } from './keys';

export function useCabinetWarnings(projectId: string, enabled: boolean) {
  return useQuery({
    retry: false,
    enabled,
    queryKey: cabinetWarningsKey(projectId),
    queryFn: () => getCabinetWarnings(projectId),
  });
}
