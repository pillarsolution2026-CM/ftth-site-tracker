'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { CROSS_CONNECTION_REASONS, type CrossConnectionReason } from '@ftth/shared';
import { errorCodeOf, type ClientErrorCode } from '@/shared/api/bff-client';
import { useProject } from '@/features/projects/hooks/project-access-context';
import { crossConnectionKey, downloadSheet, getCrossConnection } from '../api/cross-connection-api';
import {
  cabinetId,
  groupBySite,
  isFiltering,
  visibleGroups,
  type CabinetRow,
} from '../model/cross-connection-model';

export const isReason = (value: string): value is CrossConnectionReason =>
  (CROSS_CONNECTION_REASONS as readonly string[]).includes(value);

/** Page state: the list, the filter, which cabinets are open and the download of a sheet. */
export function useCrossConnection(projectId: string) {
  const { can } = useProject();
  const canRead = can('execution:read');
  const [query, setQuery] = useState('');
  const [reason, setReason] = useState<CrossConnectionReason | ''>('');
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [downloadError, setDownloadError] = useState<ClientErrorCode | null>(null);
  const list = useQuery({
    retry: false,
    enabled: canRead,
    queryKey: crossConnectionKey(projectId),
    queryFn: () => getCrossConnection(projectId),
  });
  const download = useMutation({
    mutationFn: (cabinet: CabinetRow) =>
      downloadSheet(projectId, cabinet.siteId, cabinet.cabinetKey),
    onMutate: () => setDownloadError(null),
    onError: (error) => setDownloadError(errorCodeOf(error)),
  });
  const cabinets = list.data?.cabinets ?? null;
  const groups = useMemo(() => groupBySite(cabinets ?? []), [cabinets]);
  const filter = useMemo(() => ({ query, reason }), [query, reason]);
  const visible = useMemo(() => visibleGroups(groups, filter), [groups, filter]);
  return {
    canRead,
    loaded: cabinets !== null,
    total: cabinets?.length ?? 0,
    visible,
    /** A filter is on: the matching entries are shown without opening each cabinet. */
    filtering: isFiltering(filter),
    query,
    reason,
    errorCode: list.error ? errorCodeOf(list.error) : null,
    downloadError,
    downloadingId: download.isPending && download.variables ? cabinetId(download.variables) : null,
    isOpen: (cabinet: CabinetRow) => open.has(cabinetId(cabinet)),
    setQuery,
    setReason,
    toggle: (cabinet: CabinetRow) =>
      setOpen((current) => {
        const next = new Set(current);
        const id = cabinetId(cabinet);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    download: (cabinet: CabinetRow) => download.mutate(cabinet),
  };
}
