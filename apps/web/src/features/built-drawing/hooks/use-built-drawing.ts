'use client';

import { useCallback, useMemo, useState } from 'react';
import { buildDrawingScene, buildDrawingState } from '@ftth/shared';
import { errorCodeOf } from '@/shared/api/bff-client';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useProject } from '@/features/projects/hooks/project-access-context';
import { useBuiltDrawingList, useDrawingState, useOriginalView } from '../api/queries';
import { buildBuiltLayers, hasOriginal } from '../model/built-layers';
import { cabinetRows } from '../model/cabinets-model';
import { nameOfElement, namesOf } from '../model/element-names';
import { panelOf, stepElementIds } from '../model/panel-model';
import { drawingsOfSite, sitesOf, siteKeyOf, withQuery } from '../model/url-state';

/** Keeps the chosen drawing in the address (`?drawing=`) without a page load. */
function rememberDrawing(drawingId: string | null): void {
  if (typeof window === 'undefined') return;
  const search = withQuery(window.location.search, { drawing: drawingId });
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${search}`);
}

/**
 * The drawing tab: the pickers (site, then drawing; the choice kept in the URL), the state of the
 * chosen drawing built with the shared rules, the original drawing under it, and the selection.
 */
export function useBuiltDrawing(projectId: string, initialDrawingId: string | null) {
  const { can } = useProject();
  const { t, locale } = useI18n();
  const canRead = can('asbuilt:read');
  const list = useBuiltDrawingList(projectId, canRead);
  const items = useMemo(() => list.data?.items ?? [], [list.data]);

  const [drawingId, setDrawingId] = useState<string | null>(initialDrawingId);
  const [chosenSite, setChosenSite] = useState<string | null>(null);
  const sites = useMemo(() => sitesOf(items), [items]);
  // The drawing the address names; else the first drawing of the chosen (or first) site.
  const named = drawingId === null ? undefined : items.find((item) => item.drawingId === drawingId);
  const siteKey = named ? siteKeyOf(named) : (chosenSite ?? sites[0]?.key ?? null);
  const drawings = useMemo(
    () => (siteKey === null ? [] : drawingsOfSite(items, siteKey)),
    [items, siteKey],
  );
  const drawing = named ?? drawings[0] ?? null;

  const stateQuery = useDrawingState(projectId, drawing?.drawingId ?? null);
  const viewQuery = useOriginalView(projectId, drawing?.cadFileId ?? null);
  const source = stateQuery.data ?? null;

  const metre = t('builtDrawing.metre');
  const state = useMemo(
    () => (source === null ? null : buildDrawingState(source, { metre })),
    [source, metre],
  );
  // Hidden by the user or not available: the scene draws the elements alone.
  const [showOriginal, setShowOriginal] = useState(true);
  const view = viewQuery.data ?? null;
  const viewPending = viewQuery.isPending;
  const scene = useMemo(() => {
    if (source === null || state === null) return null;
    // While the original is on its way nothing stands in for it: the drawing does not flash.
    const original = showOriginal && (viewPending || hasOriginal(source, view));
    return buildDrawingScene(source, state, { original });
  }, [source, state, view, viewPending, showOriginal]);
  const layers = useMemo(
    () => (source === null || scene === null ? null : buildBuiltLayers(source, scene, view)),
    [source, scene, view],
  );

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showTexts, setShowTexts] = useState(true);
  const [focus, setFocus] = useState<{ id: string; seq: number } | null>(null);

  const pickSite = useCallback(
    (key: string) => {
      setChosenSite(key);
      const first = drawingsOfSite(items, key)[0] ?? null;
      setDrawingId(first?.drawingId ?? null);
      setSelectedId(null);
      rememberDrawing(first?.drawingId ?? null);
    },
    [items],
  );
  const pickDrawing = useCallback((id: string) => {
    setDrawingId(id);
    setSelectedId(null);
    rememberDrawing(id);
  }, []);

  const panel = useMemo(
    () => (state === null || selectedId === null ? null : panelOf(state, selectedId)),
    [state, selectedId],
  );
  const names = useMemo(
    () =>
      source === null || state === null || panel === null
        ? {}
        : namesOf(locale, source, state, stepElementIds(panel)),
    [source, state, panel, locale],
  );
  const cabinets = useMemo(() => (state === null ? [] : cabinetRows(state)), [state]);
  const cabinetNames = useMemo(() => {
    if (source === null || state === null) return {};
    const ids = new Set<string>();
    for (const row of cabinets) {
      for (const stage of [row.civil, row.installation]) {
        for (const hold of stage.holding) ids.add(hold.elementId);
      }
    }
    return namesOf(locale, source, state, ids);
  }, [source, state, cabinets, locale]);
  const selectedName = useMemo(
    () =>
      source === null || state === null || selectedId === null
        ? ''
        : nameOfElement(
            locale,
            state,
            source.elements.find((element) => element.id === selectedId),
            selectedId,
          ),
    [source, state, selectedId, locale],
  );

  /** Picks an element from a list: it is selected and the drawing zooms to it. */
  const selectFromList = useCallback((id: string) => {
    setSelectedId(id);
    setFocus((current) => ({ id, seq: (current?.seq ?? 0) + 1 }));
  }, []);

  return {
    canRead,
    items,
    sites,
    siteKey,
    drawings,
    drawing,
    pickSite,
    pickDrawing,
    listLoading: list.isPending && canRead,
    listError: list.error ? errorCodeOf(list.error) : null,
    reloadList: () => void list.refetch(),
    stateLoading: stateQuery.isPending && drawing !== null,
    stateError: stateQuery.error ? errorCodeOf(stateQuery.error) : null,
    reloadState: () => void stateQuery.refetch(),
    source,
    state,
    scene,
    layers,
    /** The original drawing could not be loaded or does not fit: the elements are shown alone. */
    noBackground:
      source !== null &&
      (viewQuery.isError || (layers !== null && !layers.hasBackground)) &&
      !viewQuery.isPending,
    viewLoading: viewQuery.isPending && drawing !== null,
    selectedId,
    select: setSelectedId,
    selectFromList,
    focus,
    panel,
    names,
    selectedName,
    cabinets,
    cabinetNames,
    showTexts,
    setShowTexts,
    showOriginal,
    setShowOriginal,
  };
}
