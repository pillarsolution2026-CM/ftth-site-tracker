'use client';

import { useMemo, useState } from 'react';
import { useMeQuery } from '@/features/auth/api/queries';
import { useSignOut } from '@/features/auth/hooks/use-sign-out';
import { errorCodeOf } from '@/shared/api/bff-client';
import { useContractorPortal } from '../api/queries';
import {
  NO_FILTERS,
  filterWork,
  indexRegistrations,
  isStatusFilter,
  type PortalFilters,
} from '../model/portal-model';

/** The contractor's read-only data, the work-list filters and logout. */
export function useContractorPortalPage() {
  const me = useMeQuery();
  const portal = useContractorPortal();
  const signOut = useSignOut();
  const [filters, setFilters] = useState<PortalFilters>(NO_FILTERS);
  const data = portal.data;

  const visibleWork = useMemo(() => (data ? filterWork(data.work, filters) : []), [data, filters]);
  const index = useMemo(() => indexRegistrations(data?.registrations ?? []), [data]);

  return {
    displayName: me.data?.displayName ?? '',
    loading: portal.isPending,
    errorCode: portal.error ? errorCodeOf(portal.error) : null,
    data: data ?? null,
    index,
    filters,
    visibleWork,
    onRegistrationFilter: (registrationId: string) =>
      setFilters((current) => ({ ...current, registrationId })),
    onStatusFilter: (status: string) =>
      setFilters((current) => ({ ...current, status: isStatusFilter(status) ? status : 'all' })),
    loggingOut: signOut.loggingOut,
    onLogout: signOut.request,
    signOutConfirm: signOut.confirm,
  };
}

export type ContractorPortalModel = ReturnType<typeof useContractorPortalPage>;
