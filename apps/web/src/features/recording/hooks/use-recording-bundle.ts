'use client';

import { useEffect, useMemo, useState } from 'react';
import { errorCodeOf } from '@/shared/api/bff-client';
import { useRecordingBundleQuery, useRefreshBundle } from '../api/queries';
import type { RecordingApi } from '../api/recording-api';
import {
  bundleHasNoSites,
  defaultDrawingOfSite,
  groupBySite,
  currentDrawing,
} from '../model/drawing-picker';
import { mapFeatures } from '../model/map-model';

/** The bundle of the picked drawing, and the site › drawing choice that moves it. */
export function useRecordingBundle(api: RecordingApi, projectId: string) {
  const [picked, setPicked] = useState<string | null>(null);
  const query = useRecordingBundleQuery(api, projectId, picked);
  const refresh = useRefreshBundle(projectId);
  const bundle = query.data ?? null;

  const sites = useMemo(() => (bundle ? groupBySite(bundle.drawings) : []), [bundle]);
  const drawing = bundle ? currentDrawing(bundle) : null;
  const features = useMemo(
    () => (bundle ? mapFeatures(bundle.features, bundle.asBuilt) : []),
    [bundle],
  );

  // The server found no General to open: take the first drawing, as the phone does.
  const fallback = sites[0] ? defaultDrawingOfSite(sites[0]) : null;
  const opening =
    picked === null && bundle?.revision === null ? (fallback?.drawingId ?? null) : null;
  useEffect(() => {
    if (opening !== null) setPicked(opening);
  }, [opening]);

  return {
    bundle,
    loading: query.isPending,
    /** The picked drawing is being read (the previous one still shows). */
    switching: query.isPlaceholderData,
    errorCode: query.error ? errorCodeOf(query.error) : null,
    sites,
    drawing,
    features,
    noSites: bundle ? bundleHasNoSites(bundle) : false,
    nothingPublished: bundle ? bundle.drawings.length === 0 && bundle.revision === null : false,
    selectDrawing: (drawingId: string) => setPicked(drawingId),
    selectSite: (siteId: string | null) => {
      const group = sites.find((candidate) => candidate.siteId === siteId);
      const first = group ? defaultDrawingOfSite(group) : null;
      if (first) setPicked(first.drawingId);
    },
    refresh,
  };
}

export type RecordingBundleState = ReturnType<typeof useRecordingBundle>;
