'use client';

import { useMemo, useState } from 'react';
import { errorCodeOf } from '@/shared/api/bff-client';
import { useProject } from '@/features/projects/hooks/project-access-context';
import { useWorkOrderSites } from '@/features/work-orders/api/queries';
import { useProjectContractors } from '@/features/contractors/api/queries';
import { useTakeoffQuery } from '../api/queries';
import { NO_FILTERS, takeoffQuery, type TakeoffFilters } from '../model/takeoff-model';

/** Takeoff screen state: the three filters (they go into the query string) and the rows. */
export function useTakeoff(projectId: string, workOrderId: string) {
  const { can } = useProject();
  const canRead = can('certificates:read');
  const [filters, setFilters] = useState<TakeoffFilters>(NO_FILTERS);
  const query = useTakeoffQuery(projectId, workOrderId, takeoffQuery(filters), canRead);
  const sites = useWorkOrderSites(projectId, workOrderId);
  const contractorsQuery = useProjectContractors(projectId, canRead && can('contractors:read'));
  const contractors = useMemo(() => {
    const byId = new Map<string, string>();
    for (const registration of contractorsQuery.data?.registrations ?? []) {
      if (registration.workOrderId === workOrderId) {
        byId.set(registration.contractor.id, registration.contractor.name);
      }
    }
    return [...byId].map(([id, name]) => ({ id, name }));
  }, [contractorsQuery.data, workOrderId]);
  return {
    canRead,
    filters,
    setFilter: (key: keyof TakeoffFilters, value: string) =>
      setFilters((current) => ({ ...current, [key]: value })),
    workOrder: query.data?.workOrder ?? null,
    rows: query.data?.rows ?? null,
    sites: (sites.data?.items ?? []).map((site) => ({ id: site.id, name: site.name })),
    contractors,
    errorCode: query.error ? errorCodeOf(query.error) : null,
  };
}
