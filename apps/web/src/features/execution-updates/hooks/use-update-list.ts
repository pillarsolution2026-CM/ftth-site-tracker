'use client';

import { useState } from 'react';
import { errorCodeOf } from '@/shared/api/bff-client';
import { useProject } from '@/features/projects/hooks/project-access-context';
import { useUpdates } from '../api/queries';
import {
  listQuery,
  UPDATES_PAGE_SIZE,
  type MaterialFilter,
  type StatusFilter,
} from '../model/update-list-model';

/** List screen state: status and site filters and the limit/offset page. */
export function useUpdateList(projectId: string) {
  const { can } = useProject();
  const canRead = can('execution:read');
  // ADR-063: QC opens on the lines waiting for a decision.
  const [status, setStatus] = useState<StatusFilter>(can('execution:review') ? 'pending' : 'all');
  const [materialStatus, setMaterialStatus] = useState<MaterialFilter>('all');
  const [siteId, setSiteId] = useState('');
  const [page, setPage] = useState(1);
  const query = useUpdates(projectId, listQuery(status, siteId, page, materialStatus), canRead);
  return {
    canRead,
    status,
    materialStatus,
    siteId,
    page,
    pageSize: UPDATES_PAGE_SIZE,
    items: query.data?.items ?? null,
    total: query.data?.total ?? 0,
    sites: query.data?.sites ?? [],
    errorCode: query.error ? errorCodeOf(query.error) : null,
    changeStatus: (next: StatusFilter) => {
      setStatus(next);
      setPage(1);
    },
    changeMaterialStatus: (next: MaterialFilter) => {
      setMaterialStatus(next);
      setPage(1);
    },
    changeSite: (next: string) => {
      setSiteId(next);
      setPage(1);
    },
    changePage: setPage,
  };
}
