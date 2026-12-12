'use client';

import { useMemo, useState } from 'react';
import { ltr } from '@ftth/i18n';
import type { ControlPoint } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { filterBlocks, type NamedBlock } from '../model/drawing-geometry';
import { readKmlBytes, type KmlError, type Placemark } from '../model/kml';

/** Options shown in each list; the search finds the rest. */
export const KMZ_LIST_LIMIT = 500;

const LIST_CLASS =
  'min-h-48 w-full rounded-md border border-(--color-border) bg-transparent p-1 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)';

/**
 * «ربط من ملف KMZ»: a point of the KML / KMZ file on one side, a cabinet / box of the drawing by
 * name on the other; each pair becomes a control point (X / Y from the drawing, Lat / Lon from the
 * file). No saved rules are needed: the blocks come from the drawing itself.
 */
export function KmzPairs({
  blocks,
  onAdd,
}: {
  blocks: readonly NamedBlock[];
  onAdd: (points: Omit<ControlPoint, 'id'>[]) => void;
}) {
  const { t } = useI18n();
  const [placemarks, setPlacemarks] = useState<Placemark[]>([]);
  const [error, setError] = useState<KmlError | null>(null);
  const [used, setUsed] = useState<ReadonlySet<string>>(new Set());
  const [placemarkId, setPlacemarkId] = useState('');
  const [blockHandle, setBlockHandle] = useState('');
  const [placemarkSearch, setPlacemarkSearch] = useState('');
  const [blockSearch, setBlockSearch] = useState('');

  const freePlacemarks = useMemo(() => {
    const needle = placemarkSearch.trim().toLowerCase();
    return placemarks.filter(
      (placemark) =>
        !used.has(placemark.id) && (needle === '' || placemark.name.toLowerCase().includes(needle)),
    );
  }, [placemarks, used, placemarkSearch]);
  const shownBlocks = useMemo(() => filterBlocks(blocks, blockSearch), [blocks, blockSearch]);
  const placemark = placemarks.find((candidate) => candidate.id === placemarkId) ?? null;
  const block = blocks.find((candidate) => candidate.handle === blockHandle) ?? null;

  const read = async (file: File | undefined) => {
    if (!file) return;
    const result = readKmlBytes(new Uint8Array(await file.arrayBuffer()));
    setUsed(new Set());
    setPlacemarkId('');
    if (!result.ok) {
      setError(result.error);
      setPlacemarks([]);
      return;
    }
    setError(null);
    setPlacemarks(result.placemarks);
  };

  const pair = () => {
    if (!placemark || !block) return;
    onAdd([
      {
        drawing: { x: block.x, y: block.y },
        handle: block.handle,
        label: placemark.name ? `${block.name} ↔ ${placemark.name}` : block.name,
        lat: placemark.lat,
        lon: placemark.lon,
        source: 'kml',
        excluded: false,
      },
    ]);
    setUsed((current) => new Set(current).add(placemark.id));
    setPlacemarkId('');
    setBlockHandle('');
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">{t('mapping.placement.kmz.hint')}</p>
      <div className="flex flex-col gap-1">
        <label htmlFor="placement-kmz-file" className="text-sm font-medium">
          {t('mapping.placement.kml.file')}
        </label>
        <input
          id="placement-kmz-file"
          type="file"
          accept=".kml,.kmz,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz"
          className="min-h-11"
          onChange={(event) => void read(event.target.files?.[0])}
        />
      </div>
      {error ? <Notice kind="error">{t(`mapping.placement.kml.${error}`)}</Notice> : null}
      {blocks.length === 0 ? (
        <Notice kind="info">{t('mapping.placement.kmz.noBlocks')}</Notice>
      ) : null}
      {placemarks.length > 0 ? (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Input
                id="placement-kmz-placemark-search"
                label={`${t('mapping.placement.kmz.search')}: ${t('mapping.placement.kmz.placemarks')}`}
                value={placemarkSearch}
                onChange={(event) => setPlacemarkSearch(event.target.value)}
              />
              <select
                size={8}
                aria-label={t('mapping.placement.kmz.placemarks')}
                className={LIST_CLASS}
                value={placemarkId}
                onChange={(event) => setPlacemarkId(event.target.value)}
              >
                {freePlacemarks.slice(0, KMZ_LIST_LIMIT).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name || item.id}
                  </option>
                ))}
              </select>
              {freePlacemarks.length > KMZ_LIST_LIMIT ? (
                <p className="text-sm">
                  {t('mapping.placement.kmz.more', { count: ltr(KMZ_LIST_LIMIT) })}
                </p>
              ) : null}
              {placemark ? (
                <Ltr className="text-sm">
                  {placemark.lat.toFixed(7)}, {placemark.lon.toFixed(7)}
                </Ltr>
              ) : null}
            </div>
            <div className="flex flex-col gap-2">
              <Input
                id="placement-kmz-block-search"
                label={`${t('mapping.placement.kmz.search')}: ${t('mapping.placement.kmz.blocks')}`}
                value={blockSearch}
                onChange={(event) => setBlockSearch(event.target.value)}
              />
              <select
                size={8}
                aria-label={t('mapping.placement.kmz.blocks')}
                className={LIST_CLASS}
                value={blockHandle}
                onChange={(event) => setBlockHandle(event.target.value)}
              >
                {shownBlocks.slice(0, KMZ_LIST_LIMIT).map((item) => (
                  <option key={item.handle} value={item.handle}>
                    {item.name === item.block ? item.name : `${item.name} — ${item.block}`}
                  </option>
                ))}
              </select>
              {shownBlocks.length > KMZ_LIST_LIMIT ? (
                <p className="text-sm">
                  {t('mapping.placement.kmz.more', { count: ltr(KMZ_LIST_LIMIT) })}
                </p>
              ) : null}
              {block ? (
                <Ltr className="text-sm">
                  X {block.x.toFixed(3)}, Y {block.y.toFixed(3)}
                </Ltr>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" disabled={!placemark || !block} onClick={pair}>
              {t('mapping.placement.kmz.pair')}
            </Button>
            {used.size > 0 ? (
              <p className="text-sm" role="status">
                {t('mapping.placement.kmz.added', { count: ltr(used.size) })}
              </p>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
