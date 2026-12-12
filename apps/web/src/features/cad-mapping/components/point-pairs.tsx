'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ltr } from '@ftth/i18n';
import type { ControlPoint, PlacementItem } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Select } from '@/shared/ui/form-controls';
import { Input } from '@/shared/ui/input';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { DrawingGeometryState, DrawingGeometryStatus } from '../hooks/use-drawing-geometry';
import { readKmlBytes, type KmlError, type Placemark } from '../model/kml';
import { parseCoordinate, parseCoordinatePair, validLatLon } from '../model/lat-lon';
import { nextPointId } from '../model/placement-form';
import { itemOption } from '../model/placement-match';
import { DrawingPicker, type PickedPoint } from './drawing-picker';

export type DraftPoint = Omit<ControlPoint, 'id'>;

/**
 * Step 2's work area: the CAD drawing (click a point) beside the map, then the point's Lat / Lon,
 * typed (decimal or Google Earth DMS) or taken from an uploaded KMZ / KML. Each pair becomes the
 * next numbered control point (P1, P2…); the one being typed already moves the map (`onDraft`).
 */
export function PointPairs({
  items,
  points,
  geometry,
  map,
  disabled,
  onAdd,
  onDraft,
  mappingSaved = true,
}: {
  items: readonly PlacementItem[];
  points: readonly ControlPoint[];
  geometry: DrawingGeometryState | null;
  map: ReactNode;
  disabled: boolean;
  onAdd: (points: DraftPoint[]) => void;
  onDraft: (draft: DraftPoint | null) => void;
  /** False when the file has no saved mapping: its rules classify the items (ADR-037). */
  mappingSaved?: boolean;
}) {
  const { t } = useI18n();
  const [x, setX] = useState('');
  const [y, setY] = useState('');
  const [picked, setPicked] = useState<PickedPoint | null>(null);
  const [itemHandle, setItemHandle] = useState('');
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  const [placemarks, setPlacemarks] = useState<Placemark[]>([]);
  const [placemarkId, setPlacemarkId] = useState('');
  const [usedPlacemarks, setUsedPlacemarks] = useState<ReadonlySet<string>>(new Set());
  const [kmlError, setKmlError] = useState<KmlError | null>(null);
  const [error, setError] = useState<'xy' | 'latlon' | null>(null);
  const [lastAdded, setLastAdded] = useState<string | null>(null);

  const item = items.find((candidate) => candidate.handle === itemHandle) ?? null;
  const placemark = placemarks.find((candidate) => candidate.id === placemarkId) ?? null;
  const drawingX = num(x);
  const drawingY = num(y);
  const latValue = parseCoordinate(lat);
  const lonValue = parseCoordinate(lon);
  const xyOk = Number.isFinite(drawingX) && Number.isFinite(drawingY);
  const latLonOk = validLatLon(latValue, lonValue);
  const nextId = nextPointId(points);
  const marks = useMemo(
    () => points.map((point) => ({ label: point.id, x: point.drawing.x, y: point.drawing.y })),
    [points],
  );

  const draft: DraftPoint | null =
    xyOk && latLonOk
      ? {
          drawing: { x: drawingX, y: drawingY },
          handle: item?.handle ?? null,
          label: label(item, placemark),
          lat: latValue,
          lon: lonValue,
          source: placemark ? 'kml' : 'typed',
          excluded: false,
        }
      : null;
  // The map follows the pair being typed before «أضف»; keyed on the values, not the object.
  const draftKey = draft ? `${drawingX} ${drawingY} ${latValue} ${lonValue}` : '';
  const latest = useRef(draft);
  latest.current = draft;
  useEffect(() => onDraft(latest.current), [draftKey, onDraft]);
  useEffect(() => () => onDraft(null), [onDraft]);

  const pick = (point: PickedPoint) => {
    setPicked(point);
    setItemHandle('');
    setX(point.x.toFixed(3));
    setY(point.y.toFixed(3));
    setLastAdded(null);
  };

  const typeCoordinate = (which: 'lat' | 'lon', text: string) => {
    setPlacemarkId('');
    const pair = parseCoordinatePair(text);
    if (pair) {
      setLat(String(round(pair.lat)));
      setLon(String(round(pair.lon)));
      return;
    }
    (which === 'lat' ? setLat : setLon)(text);
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    const result = readKmlBytes(new Uint8Array(await file.arrayBuffer()));
    setKmlError(result.ok ? null : result.error);
    setPlacemarks(result.ok ? result.placemarks : []);
    setPlacemarkId('');
  };

  const add = () => {
    if (!xyOk) return setError('xy');
    if (!latLonOk || !draft) return setError('latlon');
    setError(null);
    onAdd([draft]);
    if (placemark) setUsedPlacemarks((used) => new Set(used).add(placemark.id));
    setLastAdded(nextId);
    setX('');
    setY('');
    setPicked(null);
    setItemHandle('');
    setLat('');
    setLon('');
    setPlacemarkId('');
  };

  const freePlacemarks = placemarks.filter((candidate) => !usedPlacemarks.has(candidate.id));

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <section aria-labelledby="placement-cad" className="flex min-w-0 flex-col gap-3">
          <h3 id="placement-cad" className="font-semibold">
            {t('mapping.placement.pair.drawingTitle')}
          </h3>
          {geometry?.geometry && geometry.view ? (
            <DrawingPicker
              view={geometry.view}
              snaps={geometry.geometry.snaps}
              picked={picked}
              marks={marks}
              onPick={pick}
            />
          ) : (
            <p className="text-sm" role="status">
              {t(`mapping.placement.drawingStatus.${waitKey(geometry?.status)}`)}
            </p>
          )}
        </section>
        {map}
      </div>

      {disabled ? null : (
        <section
          aria-labelledby="placement-add"
          className="flex flex-col gap-3 rounded-md border border-(--color-border) p-4"
        >
          <h3 id="placement-add" className="font-semibold">
            {t('mapping.placement.pair.title', { id: ltr(nextId) })}
          </h3>
          {!mappingSaved ? <p className="text-sm">{t('mapping.placement.noMapping')}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">
                {t('mapping.placement.pair.cadPoint')}
              </legend>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  id="placement-x"
                  dir="ltr"
                  inputMode="decimal"
                  label={t('mapping.placement.drawingX')}
                  value={x}
                  onChange={(event) => {
                    setX(event.target.value);
                    setPicked(null);
                  }}
                />
                <Input
                  id="placement-y"
                  dir="ltr"
                  inputMode="decimal"
                  label={t('mapping.placement.drawingY')}
                  value={y}
                  onChange={(event) => {
                    setY(event.target.value);
                    setPicked(null);
                  }}
                />
              </div>
              {items.length > 0 ? (
                <Select
                  id="placement-item"
                  label={t('mapping.placement.pair.orItem')}
                  value={itemHandle}
                  onChange={(event) => {
                    const chosen = items.find((i) => i.handle === event.target.value);
                    setItemHandle(event.target.value);
                    if (chosen) {
                      setX(chosen.x.toFixed(3));
                      setY(chosen.y.toFixed(3));
                      setPicked({ x: chosen.x, y: chosen.y, kind: 'insert' });
                    }
                  }}
                >
                  <option value="">{t('mapping.placement.itemPlaceholder')}</option>
                  {items.map((option) => (
                    <option key={option.handle} value={option.handle}>
                      {t(`mapping.placement.itemType.${option.featureType}`)} {itemOption(option)}
                    </option>
                  ))}
                </Select>
              ) : null}
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">
                {t('mapping.placement.pair.realPoint')}
              </legend>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  id="placement-lat"
                  dir="ltr"
                  label={t('mapping.placement.lat')}
                  value={lat}
                  placeholder={`30°59'4.22"N`}
                  onChange={(event) => typeCoordinate('lat', event.target.value)}
                />
                <Input
                  id="placement-lon"
                  dir="ltr"
                  label={t('mapping.placement.lon')}
                  value={lon}
                  placeholder={`32°46'59.70"E`}
                  onChange={(event) => typeCoordinate('lon', event.target.value)}
                />
              </div>
              {placemarks.length > 0 ? (
                <Select
                  id="placement-kmz-point"
                  label={t('mapping.placement.pair.kmzPoint', {
                    count: ltr(freePlacemarks.length),
                  })}
                  value={placemarkId}
                  onChange={(event) => {
                    const chosen = placemarks.find((p) => p.id === event.target.value);
                    setPlacemarkId(event.target.value);
                    if (chosen) {
                      setLat(String(round(chosen.lat)));
                      setLon(String(round(chosen.lon)));
                    }
                  }}
                >
                  <option value="">{t('mapping.placement.pair.kmzNone')}</option>
                  {freePlacemarks.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name || option.id}
                    </option>
                  ))}
                </Select>
              ) : null}
              <div className="flex flex-col gap-1">
                <label htmlFor="placement-kmz-file" className="text-sm font-medium">
                  {t('mapping.placement.pair.kmzFile')}
                </label>
                <input
                  id="placement-kmz-file"
                  type="file"
                  accept=".kml,.kmz,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz"
                  className="min-h-11 text-sm"
                  onChange={(event) => void readFile(event.target.files?.[0])}
                />
              </div>
              {kmlError ? (
                <Notice kind="error">{t(`mapping.placement.kml.${kmlError}`)}</Notice>
              ) : null}
            </fieldset>
          </div>

          {error ? (
            <p className="flex items-center gap-1 text-sm text-(--status-rejected)" role="alert">
              <span aria-hidden="true">⚠</span>
              {t(
                error === 'xy' ? 'mapping.placement.xyInvalid' : 'mapping.placement.latLonInvalid',
              )}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={add} disabled={x.trim() === '' && y.trim() === ''}>
              {t('mapping.placement.pair.add', { id: ltr(nextId) })}
            </Button>
            <span className="text-sm" role="status">
              {draft
                ? t('mapping.placement.pair.draft')
                : lastAdded
                  ? t('mapping.placement.pair.added', { id: ltr(lastAdded) })
                  : xyOk
                    ? t('mapping.placement.pair.needLatLon')
                    : t('mapping.placement.pair.needCad')}
            </span>
          </div>
        </section>
      )}
    </div>
  );
}

const num = (text: string) => (text.trim() === '' ? Number.NaN : Number(text.trim()));
const round = (value: number) => Math.round(value * 1e8) / 1e8;

function label(item: PlacementItem | null, placemark: Placemark | null): string | null {
  const name = placemark?.name || null;
  const code = item ? itemOption(item) : null;
  if (code && name) return `${code} ↔ ${name}`;
  return code ?? name;
}

/** What to say while the drawing is not shown yet. */
const waitKey = (status: DrawingGeometryStatus | undefined) =>
  status === 'loading' || status === 'preparing' ? status : 'unavailable';
