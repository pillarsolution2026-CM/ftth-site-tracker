import { useMemo, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { ltr, type MessageKey } from '@ftth/i18n';
import {
  PLACEMENT_SOURCE_CRS,
  type ControlPoint,
  type PlacementDrawing,
  type PlacementItem,
  type SecondaryPlacementSuggestion,
} from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import {
  PickerUnavailableError,
  type pickFile,
  type readPickedBytes,
} from '../../../shared/device/pick-file';
import { readKmlBytes, type Placemark } from '../model/kml';
import {
  addPoints,
  cabinetsErrorKey,
  itemLabel,
  itemOption,
  matchItems,
  previewShape,
  readNumber,
  suggestMatches,
  validLatLon,
  withCabinets,
  type PlacementForm,
  type PlacementSolved,
} from '../model/placement';
import { PlacementPreview } from './PlacementPreview';
import { ltrText } from '../../../shared/ui/ltr-text';

export interface PlacementDevice {
  pick: typeof pickFile;
  readBytes: typeof readPickedBytes;
  /** One GPS fix of the phone, or null. */
  locate: () => Promise<{ lat: number; lon: number } | null>;
}

const fixed = (value: number, digits: number) => ltr(value.toFixed(digits));

/**
 * «وضع الرسمة على الخريطة» on the phone (ADR-035, ADR-074 part 5-C2): the source CRS, the control
 * points with their errors (use / leave out / remove), the fit summary, a point added from a
 * drawing item and a typed or GPS Lat/Lon, the points of a KML / KMZ matched to items, the
 * General's cabinets for a Secondary, and a preview. Nothing is stored until the mapping is saved.
 */
export function PlacementSection({
  form,
  onChange,
  drawing,
  solved,
  projectEpsg,
  editable,
  isSecondary,
  suggestedRedBelt,
  loadCabinets,
  device,
}: {
  form: PlacementForm;
  onChange: (form: PlacementForm) => void;
  drawing: PlacementDrawing | null;
  solved: PlacementSolved;
  projectEpsg: number;
  editable: boolean;
  isSecondary: boolean;
  suggestedRedBelt: boolean;
  loadCabinets: () => Promise<SecondaryPlacementSuggestion>;
  device: PlacementDevice;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const items = drawing?.items ?? [];
  const residuals = new Map(solved.ok ? solved.solution.residuals.map((r) => [r.id, r]) : []);
  const used = form.points.filter((point) => !point.excluded).length;
  const [notice, setNotice] = useState<{ key: MessageKey; params?: Record<string, string> } | null>(
    null,
  );

  const update = (id: string, patch: Partial<ControlPoint>) =>
    onChange({ ...form, points: form.points.map((p) => (p.id === id ? { ...p, ...patch } : p)) });

  const add = (points: Omit<ControlPoint, 'id'>[]) => {
    const result = addPoints(form, points);
    onChange(result.form);
    setNotice(
      result.dropped > 0
        ? { key: 'mapping.placement.cabinets.dropped', params: { count: ltr(result.dropped) } }
        : null,
    );
  };

  const shape = useMemo(
    () => (solved.ok ? previewShape(drawing, form.points, solved.solution, projectEpsg) : null),
    [solved, drawing, form.points, projectEpsg],
  );

  return (
    <Card testID="placement">
      <Text style={[styles.section, { color: theme.text }]}>{t('mapping.placement.title')}</Text>
      <Text style={{ color: theme.muted }}>{t('mapping.placement.intro')}</Text>

      <Text style={[styles.label, { color: theme.text }]}>{t('mapping.placement.sourceCrs')}</Text>
      {suggestedRedBelt ? (
        <Text style={{ color: theme.muted }}>{t('mapping.placement.suggestedRedBelt')}</Text>
      ) : null}
      <View style={styles.row}>
        {PLACEMENT_SOURCE_CRS.map((value) => (
          <Button
            key={value}
            grow
            variant={form.sourceCrs === value ? 'primary' : 'outline'}
            label={t(`mapping.placement.source.${value}`)}
            disabled={!editable}
            onPress={() => onChange({ ...form, sourceCrs: value })}
            testID={`placement-source-${value}`}
          />
        ))}
      </View>

      <Text style={[styles.label, { color: theme.text }]}>
        {t('mapping.placement.points')} ({ltr(form.points.length)})
      </Text>
      {form.points.length === 0 ? (
        <Text style={{ color: theme.muted }}>{t('mapping.placement.noPoints')}</Text>
      ) : null}
      {form.points.map((point) => {
        const residual = residuals.get(point.id);
        return (
          <View
            key={point.id}
            style={[styles.point, { borderColor: theme.border }]}
            testID={`point-${point.id}`}
          >
            <Text style={{ color: theme.text, fontWeight: '700' }}>
              {ltr(point.id)} {point.label ?? ''}
            </Text>
            <Text style={[styles.ltr, { color: theme.muted }]}>
              {fixed(point.lat, 7)}, {fixed(point.lon, 7)} ·{' '}
              {t(`mapping.placement.from.${point.source}`)}
            </Text>
            <Text style={{ color: residual?.outlier ? theme.danger : theme.text }}>
              {t('mapping.placement.col.error')}: {residual ? fixed(residual.errorM, 2) : '—'}
              {residual?.outlier ? ` ▲ ${t('mapping.placement.outlier')}` : ''}
            </Text>
            {editable ? (
              <View style={styles.row}>
                <Switch
                  value={!point.excluded}
                  onValueChange={(on) => update(point.id, { excluded: !on })}
                  testID={`point-use-${point.id}`}
                />
                <Text style={{ color: theme.text, flexShrink: 1 }}>
                  {t('mapping.placement.use', { id: point.id })}
                </Text>
                <Button
                  variant="ghost"
                  icon="close"
                  label={t('mapping.placement.remove', { id: point.id })}
                  onPress={() =>
                    onChange({ ...form, points: form.points.filter((p) => p.id !== point.id) })
                  }
                  testID={`point-remove-${point.id}`}
                />
              </View>
            ) : null}
          </View>
        );
      })}
      {used === 2 && editable ? (
        <View style={styles.row}>
          <Switch
            value={form.fitScaleWithTwoPoints}
            onValueChange={(value) => onChange({ ...form, fitScaleWithTwoPoints: value })}
          />
          <Text style={{ color: theme.text, flexShrink: 1 }}>
            {t('mapping.placement.fitScale')}
          </Text>
        </View>
      ) : null}
      {solved.ok ? (
        <View testID="placement-summary">
          <Text style={{ color: theme.text }}>
            {t('mapping.placement.summary.used')}: {ltr(solved.solution.pointsUsed)} ·{' '}
            {t('mapping.placement.summary.scale')}: {fixed(solved.solution.scale, 6)} ·{' '}
            {t('mapping.placement.summary.rotation')}: {fixed(solved.solution.rotationDeg, 4)}°
          </Text>
          {solved.solution.scaleWarning ? (
            <Text style={{ color: theme.warning }}>
              {t('mapping.placement.summary.scaleWarning')}
            </Text>
          ) : null}
        </View>
      ) : (
        <Text style={{ color: theme.danger }} testID="placement-error">
          {t(`mapping.placement.error.${solved.error}`)}
        </Text>
      )}
      {form.adjust.dx !== 0 ||
      form.adjust.dy !== 0 ||
      form.adjust.rotationDeg !== 0 ||
      form.adjust.scale !== 1 ? (
        <Text style={{ color: theme.muted }}>{t('mobileDrawings.adjustKept')}</Text>
      ) : null}
      {shape && (shape.routes.length > 0 || shape.controls.length > 0) ? (
        <>
          <Text style={[styles.label, { color: theme.text }]}>{t('mobileDrawings.preview')}</Text>
          <PlacementPreview shape={shape} />
          <Text style={{ color: theme.muted }}>{t('mobileDrawings.previewLegend')}</Text>
          {drawing?.truncated ? (
            <Text style={{ color: theme.muted }}>{t('mobileDrawings.previewTruncated')}</Text>
          ) : null}
        </>
      ) : null}
      {notice ? (
        <Text style={{ color: theme.warning }} testID="placement-notice">
          {t(notice.key, notice.params)}
        </Text>
      ) : null}

      {editable && isSecondary ? (
        <Cabinets form={form} onChange={onChange} load={loadCabinets} />
      ) : null}
      {editable ? (
        <AddPoint
          items={items}
          mappingSaved={drawing?.mappingVersion != null}
          device={device}
          onAdd={add}
        />
      ) : null}
      {editable ? <KmlImport items={items} device={device} onAdd={add} /> : null}
    </Card>
  );
}

function ItemPicker({
  items,
  chosen,
  onChoose,
  testID,
}: {
  items: readonly PlacementItem[];
  chosen: string | null;
  onChoose: (handle: string) => void;
  testID: string;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const found = matchItems(items, search).slice(0, 12);
  return (
    <View style={styles.block}>
      <TextField
        label={t('mobileDrawings.findItem')}
        value={search}
        onChangeText={setSearch}
        ltr
        testID={`${testID}-search`}
      />
      <View style={styles.row}>
        {found.map((item) => (
          <Button
            key={item.handle}
            variant={chosen === item.handle ? 'primary' : 'outline'}
            label={`${t(`mapping.placement.itemType.${item.featureType}`)} ${itemOption(item)}`}
            onPress={() => onChoose(item.handle)}
            testID={`${testID}-${item.handle}`}
          />
        ))}
      </View>
    </View>
  );
}

function AddPoint({
  items,
  mappingSaved,
  device,
  onAdd,
}: {
  items: readonly PlacementItem[];
  mappingSaved: boolean;
  device: PlacementDevice;
  onAdd: (points: Omit<ControlPoint, 'id'>[]) => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [handle, setHandle] = useState<string | null>(null);
  // Until the user chooses, typing X/Y is the way only while the drawing has no items (yet).
  const [manualChoice, setManual] = useState<boolean | null>(null);
  const manual = manualChoice ?? items.length === 0;
  const [x, setX] = useState('');
  const [y, setY] = useState('');
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const [locating, setLocating] = useState(false);

  const locate = async () => {
    setLocating(true);
    setError(null);
    try {
      const fix = await device.locate();
      if (!fix) {
        setError('mobileDrawings.noGps');
        return;
      }
      setLat(fix.lat.toFixed(7));
      setLon(fix.lon.toFixed(7));
    } finally {
      setLocating(false);
    }
  };

  const add = () => {
    const item = manual ? undefined : items.find((candidate) => candidate.handle === handle);
    const drawingPoint = item ? { x: item.x, y: item.y } : { x: readNumber(x), y: readNumber(y) };
    if (!Number.isFinite(drawingPoint.x) || !Number.isFinite(drawingPoint.y)) {
      setError('mapping.placement.xyInvalid');
      return;
    }
    const latValue = readNumber(lat);
    const lonValue = readNumber(lon);
    if (!validLatLon(latValue, lonValue)) {
      setError('mapping.placement.latLonInvalid');
      return;
    }
    setError(null);
    onAdd([
      {
        drawing: drawingPoint,
        handle: item?.handle ?? null,
        label: item ? itemOption(item) : null,
        lat: latValue,
        lon: lonValue,
        source: 'typed',
        excluded: false,
      },
    ]);
    setLat('');
    setLon('');
    setHandle(null);
  };

  return (
    <View style={styles.block} testID="placement-add">
      <Text style={[styles.label, { color: theme.text }]}>{t('mapping.placement.add')}</Text>
      {!mappingSaved ? (
        <Text style={{ color: theme.muted }}>{t('mapping.placement.noMapping')}</Text>
      ) : null}
      {items.length > 0 ? (
        <View style={styles.row}>
          <Button
            grow
            variant={manual ? 'outline' : 'primary'}
            label={t('mapping.placement.item')}
            onPress={() => setManual(false)}
          />
          <Button
            grow
            variant={manual ? 'primary' : 'outline'}
            label={t('mapping.placement.itemManual')}
            onPress={() => setManual(true)}
            testID="placement-manual"
          />
        </View>
      ) : null}
      {manual ? (
        <View style={styles.row}>
          <View style={styles.half}>
            <TextField
              label={t('mapping.placement.drawingX')}
              value={x}
              onChangeText={setX}
              keyboardType="numbers-and-punctuation"
              ltr
              testID="placement-x"
            />
          </View>
          <View style={styles.half}>
            <TextField
              label={t('mapping.placement.drawingY')}
              value={y}
              onChangeText={setY}
              keyboardType="numbers-and-punctuation"
              ltr
              testID="placement-y"
            />
          </View>
        </View>
      ) : (
        <ItemPicker items={items} chosen={handle} onChoose={setHandle} testID="placement-item" />
      )}
      <View style={styles.row}>
        <View style={styles.half}>
          <TextField
            label={t('mapping.placement.lat')}
            value={lat}
            onChangeText={setLat}
            keyboardType="numbers-and-punctuation"
            ltr
            testID="placement-lat"
          />
        </View>
        <View style={styles.half}>
          <TextField
            label={t('mapping.placement.lon')}
            value={lon}
            onChangeText={setLon}
            keyboardType="numbers-and-punctuation"
            ltr
            testID="placement-lon"
          />
        </View>
      </View>
      <Button
        variant="outline"
        icon="pin"
        label={t('mobileDrawings.useMyLocation')}
        busy={locating}
        onPress={() => void locate()}
        testID="placement-locate"
      />
      <Text style={{ color: theme.muted }}>{t('mobileDrawings.useMyLocationHint')}</Text>
      {error ? (
        <Text style={{ color: theme.danger }} testID="placement-add-error">
          ⚠ {t(error)}
        </Text>
      ) : null}
      <Button
        icon="plus"
        label={t('mapping.placement.addPoint')}
        disabled={!manual && handle === null}
        onPress={add}
        testID="placement-add-point"
      />
    </View>
  );
}

function KmlImport({
  items,
  device,
  onAdd,
}: {
  items: readonly PlacementItem[];
  device: PlacementDevice;
  onAdd: (points: Omit<ControlPoint, 'id'>[]) => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [placemarks, setPlacemarks] = useState<Placemark[]>([]);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [suggested, setSuggested] = useState<Record<string, string>>({});
  const [picking, setPicking] = useState<string | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const byHandle = useMemo(() => new Map(items.map((item) => [item.handle, item])), [items]);
  const matched = placemarks.filter((p) => byHandle.has(chosen[p.id] ?? ''));

  const read = async () => {
    setError(null);
    try {
      const answer = await device.pick(['kml', 'kmz']);
      if (answer === null) return;
      if ('wrongType' in answer) {
        setError('mapping.placement.kml.unreadable');
        return;
      }
      const result = readKmlBytes(await device.readBytes(answer.file));
      if (!result.ok) {
        setError(`mapping.placement.kml.${result.error}`);
        setPlacemarks([]);
        return;
      }
      const auto = suggestMatches(result.placemarks, items);
      setPlacemarks(result.placemarks);
      setSuggested(auto);
      setChosen(auto);
    } catch (failure) {
      setError(
        failure instanceof PickerUnavailableError
          ? 'mobileDrawings.updateApp'
          : 'mapping.placement.kml.unreadable',
      );
    }
  };

  const addMatched = () => {
    onAdd(
      matched.flatMap((placemark) => {
        const item = byHandle.get(chosen[placemark.id] ?? '');
        if (!item) return [];
        return [
          {
            drawing: { x: item.x, y: item.y },
            handle: item.handle,
            label: placemark.name ? `${itemLabel(item)} ↔ ${placemark.name}` : itemLabel(item),
            lat: placemark.lat,
            lon: placemark.lon,
            source: 'kml' as const,
            excluded: false,
          },
        ];
      }),
    );
    setPlacemarks([]);
    setChosen({});
  };

  return (
    <View style={styles.block} testID="placement-kml">
      <Text style={[styles.label, { color: theme.text }]}>{t('mapping.placement.kml.title')}</Text>
      <Text style={{ color: theme.muted }}>{t('mapping.placement.kml.hint')}</Text>
      <Button
        variant="secondary"
        icon="folder"
        label={t('mapping.placement.kml.file')}
        onPress={() => void read()}
        testID="placement-kml-pick"
      />
      {error ? (
        <Text style={{ color: theme.danger }} testID="placement-kml-error">
          {t(error)}
        </Text>
      ) : null}
      {placemarks.length > 0 ? (
        <>
          <Text style={{ color: theme.text }}>
            {t('mapping.placement.kml.count', { count: ltr(placemarks.length) })}
          </Text>
          {placemarks.slice(0, 60).map((placemark) => {
            const item = byHandle.get(chosen[placemark.id] ?? '');
            return (
              <View
                key={placemark.id}
                style={[styles.point, { borderColor: theme.border }]}
                testID={`placemark-${placemark.id}`}
              >
                <Text style={{ color: theme.text, fontWeight: '700' }}>
                  {placemark.name || '—'}
                </Text>
                <Text style={[styles.ltr, { color: theme.muted }]}>
                  {fixed(placemark.lat, 7)}, {fixed(placemark.lon, 7)}
                </Text>
                <Text style={{ color: item ? theme.success : theme.muted }}>
                  {item ? `↔ ${itemOption(item)}` : t('mapping.placement.kml.noMatch')}
                  {item && suggested[placemark.id] === item.handle
                    ? ` ✦ ${t('mapping.placement.kml.suggested')}`
                    : ''}
                </Text>
                <View style={styles.row}>
                  <Button
                    variant="ghost"
                    label={
                      picking === placemark.id
                        ? t('mobileDrawings.done')
                        : t('mobileDrawings.change')
                    }
                    onPress={() => setPicking(picking === placemark.id ? null : placemark.id)}
                    testID={`placemark-change-${placemark.id}`}
                  />
                  {item ? (
                    <Button
                      variant="ghost"
                      label={t('mapping.placement.kml.noMatch')}
                      onPress={() => setChosen((current) => ({ ...current, [placemark.id]: '' }))}
                    />
                  ) : null}
                </View>
                {picking === placemark.id ? (
                  <ItemPicker
                    items={items}
                    chosen={chosen[placemark.id] ?? null}
                    onChoose={(handle) => {
                      setChosen((current) => ({ ...current, [placemark.id]: handle }));
                      setPicking(null);
                    }}
                    testID={`placemark-item-${placemark.id}`}
                  />
                ) : null}
              </View>
            );
          })}
          <Button
            variant="outline"
            label={t('mapping.placement.kml.addMatched', { count: ltr(matched.length) })}
            disabled={matched.length === 0}
            onPress={addMatched}
            testID="placement-kml-add"
          />
        </>
      ) : null}
    </View>
  );
}

function Cabinets({
  form,
  onChange,
  load,
}: {
  form: PlacementForm;
  onChange: (form: PlacementForm) => void;
  load: () => Promise<SecondaryPlacementSuggestion>;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    key: MessageKey;
    params?: Record<string, string>;
    bad?: boolean;
  } | null>(null);

  const fetchNow = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const suggestion = await load();
      if (suggestion.points.length === 0) {
        setMessage({ key: 'mapping.placement.cabinets.noMatch' });
        return;
      }
      const result = withCabinets(form, suggestion.points);
      onChange(result.form);
      setMessage(
        result.dropped > 0
          ? {
              key: 'mapping.placement.cabinets.dropped',
              params: { count: ltr(result.dropped) },
              bad: true,
            }
          : {
              key: 'mapping.placement.cabinets.applied',
              params: { count: ltr(suggestion.points.length) },
            },
      );
    } catch (error) {
      setMessage({ key: cabinetsErrorKey(error), bad: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.block} testID="placement-cabinets">
      <Text style={[styles.label, { color: theme.text }]}>
        {t('mapping.placement.cabinets.title')}
      </Text>
      <Text style={{ color: theme.muted }}>{t('mapping.placement.cabinets.hint')}</Text>
      <Button
        variant="secondary"
        icon="download"
        label={
          busy ? t('mapping.placement.cabinets.fetching') : t('mapping.placement.cabinets.button')
        }
        busy={busy}
        onPress={() => void fetchNow()}
        testID="placement-cabinets-fetch"
      />
      {message ? (
        <Text
          style={{ color: message.bad ? theme.danger : theme.success }}
          testID="placement-cabinets-message"
        >
          {t(message.key, message.params)}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { fontSize: typography.size.lg, fontWeight: '800' },
  label: { fontWeight: '700', marginTop: spacing.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  block: { gap: spacing.sm, marginTop: spacing.sm },
  half: { flexGrow: 1, flexBasis: 140 },
  point: { gap: 2, borderTopWidth: 1, paddingTop: spacing.xs },
  ltr: ltrText,
});
