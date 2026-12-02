import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { ltr } from '@ftth/i18n';
import { FEATURE_TYPES, type FeatureType } from '@ftth/shared';
import {
  cadPalette,
  minTouchTarget,
  radius,
  spacing,
  typography,
  type CadMode,
} from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../shared/ui/theme';
import { SyncStatusBar } from '../../sync/components/SyncStatusBar';
import { useField } from '../../sync/hooks/FieldProvider';
import { canProposePoint } from '../../placement/model/gps-proposal';
import { AsBuiltMode } from '../../asbuilt/components/AsBuiltMode';
import type { AsBuiltDeps } from '../../asbuilt/hooks/useAsBuiltEditor';
import { useViewportGestures } from '../hooks/useViewportGestures';
import {
  boundsOf,
  fitBounds,
  formatEastingNorthing,
  pickAtCrosshair,
  type Viewport,
} from '../model/viewport';
import { CadCanvas } from './CadCanvas';
import { DrawingPicker } from '../../sync/components/DrawingPicker';
import { bundleHasNoSites } from '../../sync/model/drawing-picker';

interface CadScreenProps {
  onUpdate: (featureId: string) => void;
  onOpenPending: () => void;
  /** «ابعت نقطتي» (ADR-037); offered for cabinets, handholes, manholes, joints and boxes. */
  onProposePoint?: (featureId: string) => void;
  /** «التخطيط» (ADR-056): an update on the open drawing itself, with no element. */
  onPlanning?: (drawingId: string) => void;
  /** Device services of the As-Built tools; without them the mode is not offered. */
  asBuilt?: AsBuiltDeps;
}

/** Main screen of the supervisor app (plan): the drawing, crosshair, E/N, layers, day/night. */
export function CadScreen({
  onUpdate,
  onOpenPending,
  onProposePoint,
  onPlanning,
  asBuilt,
}: CadScreenProps) {
  const { t } = useI18n();
  const theme = useTheme();
  const {
    bundle,
    bundleStatus,
    download,
    entries,
    drawings,
    downloadedDrawings,
    selectDrawing,
    autoProgress,
    drawingUnavailable,
  } = useField();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [mode, setMode] = useState<CadMode>(theme.dark ? 'night' : 'day');
  const [visible, setVisible] = useState<ReadonlySet<FeatureType>>(new Set(FEATURE_TYPES));
  const [layersOpen, setLayersOpen] = useState(false);
  const [asBuiltOn, setAsBuiltOn] = useState(false);
  const features = useMemo(() => bundle?.features ?? [], [bundle]);

  const fit = () => {
    const bounds = boundsOf(features);
    if (bounds && size) setViewport(fitBounds(bounds, size.width, size.height));
  };
  // Fit once per drawing. Later size changes (the element card showing under the drawing, the
  // web's address bar) keep the point under the crosshair and the scale: re-fitting there threw
  // the supervisor's pan away and the element slipped from under the crosshair (ADR-072).
  const fittedFor = useRef<readonly unknown[] | null>(null);
  useEffect(() => {
    if (!size) return;
    if (fittedFor.current !== features) {
      fittedFor.current = features;
      fit();
      return;
    }
    setViewport((vp) =>
      vp && (vp.widthPx !== size.width || vp.heightPx !== size.height)
        ? { ...vp, widthPx: size.width, heightPx: size.height }
        : vp,
    );
    // `fit` reads the same features and size.
  }, [features, size]);

  const gestures = useViewportGestures(viewport, setViewport, origin);
  const picked = viewport ? pickAtCrosshair(features, viewport, visible) : null;
  const updatedIds = useMemo(
    () =>
      new Set(
        entries.flatMap((e) =>
          e.state !== 'rejected' &&
          e.op.kind === 'execution_update.record' &&
          e.op.payload.featureId !== null
            ? [e.op.payload.featureId]
            : [],
        ),
      ),
    [entries],
  );
  const updatesOnPicked = picked
    ? entries.filter(
        (e) => e.op.kind === 'execution_update.record' && e.op.payload.featureId === picked.id,
      ).length
    : 0;

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height, x, y } = event.nativeEvent.layout;
    // The web reports a layout after every render (ADR-072): keep the same objects when nothing
    // moved, or the re-fit below would throw away the supervisor's pan and zoom.
    setSize((prev) =>
      prev && prev.width === width && prev.height === height ? prev : { width, height },
    );
    setOrigin((prev) => (prev.x === x && prev.y === y ? prev : { x, y }));
  };

  if (!bundle) {
    return (
      <View style={[styles.empty, { backgroundColor: theme.background }]}>
        <SyncStatusBar onOpenPending={onOpenPending} />
        <View style={styles.emptyBody}>
          <Text style={{ color: theme.text, fontSize: typography.size.lg }}>
            {bundleStatus === 'error' ? t('field.downloadFailed') : t('field.title')}
          </Text>
          <Button
            label={bundleStatus === 'downloading' ? t('field.downloading') : t('field.download')}
            busy={bundleStatus === 'downloading' || bundleStatus === 'loading'}
            onPress={() => void download()}
            testID="download-bundle"
          />
        </View>
      </View>
    );
  }

  if (bundleHasNoSites(bundle)) {
    return (
      <View style={[styles.empty, { backgroundColor: theme.background }]}>
        <SyncStatusBar onOpenPending={onOpenPending} />
        <View style={styles.emptyBody}>
          <Text
            style={{ color: theme.text, fontSize: typography.size.lg }}
            testID="no-sites-message"
          >
            {t('mobileSites.noSites')}
          </Text>
        </View>
      </View>
    );
  }

  const coords = viewport ? formatEastingNorthing(viewport) : null;
  const palette = cadPalette[mode];
  return (
    <View style={[styles.root, { backgroundColor: palette.background }]}>
      <SyncStatusBar onOpenPending={onOpenPending} />
      <View style={[styles.toolbar, { backgroundColor: theme.background }]}>
        <Text style={[styles.revision, { color: theme.text }]}>
          {bundle.revision
            ? t('field.revision', { revNo: ltr(bundle.revision.revNo) })
            : t('field.noRevision')}
        </Text>
        {drawings.length > 0 ? (
          <ToolButton
            label={t('mobileSites.pick')}
            onPress={() => setPickerOpen((open) => !open)}
            testID="drawing-picker-toggle"
          />
        ) : null}
        <ToolButton
          label={t('field.cad.layers')}
          onPress={() => setLayersOpen((open) => !open)}
          testID="layers-toggle"
        />
        <ToolButton
          label={mode === 'night' ? t('field.cad.day') : t('field.cad.night')}
          onPress={() => setMode((m) => (m === 'night' ? 'day' : 'night'))}
          testID="mode-toggle"
        />
        <ToolButton label={t('field.cad.fit')} onPress={fit} testID="fit" />
        {asBuilt && bundle.revision ? (
          <ToolButton
            label={asBuiltOn ? t('asbuilt.exit') : t('asbuilt.enter')}
            onPress={() => setAsBuiltOn((on) => !on)}
            testID="asbuilt-toggle"
          />
        ) : null}
      </View>
      {pickerOpen && drawings.length > 0 ? (
        <DrawingPicker
          drawings={drawings}
          downloaded={downloadedDrawings}
          currentDrawingId={bundle.revision?.drawingId ?? null}
          busy={bundleStatus === 'downloading'}
          progress={autoProgress}
          unavailable={drawingUnavailable}
          onSelect={(drawing) => {
            void selectDrawing(drawing).then((opened) => {
              if (opened) setPickerOpen(false);
            });
          }}
        />
      ) : null}
      {layersOpen ? (
        <View style={[styles.layers, { backgroundColor: theme.background }]} testID="layers-panel">
          {FEATURE_TYPES.map((type) => {
            const on = visible.has(type);
            return (
              <Pressable
                key={type}
                accessibilityRole="switch"
                accessibilityState={{ checked: on }}
                onPress={() =>
                  setVisible((current) => {
                    const next = new Set(current);
                    if (on) next.delete(type);
                    else next.add(type);
                    return next;
                  })
                }
                style={styles.layerRow}
                testID={`layer-${type}`}
              >
                <Text style={{ color: palette[type], fontSize: typography.size.lg }}>
                  {on ? '■' : '□'}
                </Text>
                <Text style={{ color: theme.text }}>{t(`featureType.${type}`)}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {features.length === 0 ? (
        <Text style={[styles.hint, { color: palette.text }]}>
          {bundle.revision ? t('field.noFeatures') : t('field.noRevision')}
        </Text>
      ) : null}
      {asBuilt && asBuiltOn ? (
        <AsBuiltMode
          deps={asBuilt}
          viewport={viewport}
          setViewport={setViewport}
          origin={origin}
          onLayout={onLayout}
          mode={mode}
          visible={visible}
          onExit={() => setAsBuiltOn(false)}
        />
      ) : (
        <>
          <View
            style={styles.canvas}
            onLayout={onLayout}
            testID="cad-area"
            {...gestures.panHandlers}
          >
            {viewport ? (
              <CadCanvas
                features={features}
                viewport={viewport}
                visible={visible}
                mode={mode}
                selectedId={picked?.id ?? null}
                updatedIds={updatedIds}
              />
            ) : null}
          </View>
          <View style={[styles.bottom, { backgroundColor: theme.background }]}>
            {coords ? (
              <Text style={[styles.coords, { color: theme.text }]} testID="coordinates">
                {ltr(t('field.cad.coordinates', { e: coords.e, n: coords.n }))}
              </Text>
            ) : null}
            {picked ? (
              <View style={styles.card} testID="feature-card">
                <Text style={[styles.cardTitle, { color: theme.text }]}>
                  {t(`featureType.${picked.type}`)} {picked.code ? ltr(picked.code) : ''}
                </Text>
                {picked.lengthM ? (
                  <Text style={{ color: theme.text }}>
                    {t('field.cad.designLength', { length: ltr(picked.lengthM) })}
                  </Text>
                ) : null}
                {updatesOnPicked > 0 ? (
                  <Text style={{ color: theme.text }}>
                    {t('field.cad.updatesOnFeature', { count: ltr(updatesOnPicked) })}
                  </Text>
                ) : null}
              </View>
            ) : (
              <Text style={{ color: theme.text }}>{t('field.cad.nothingUnderCrosshair')}</Text>
            )}
            <Button
              label={t('field.cad.update')}
              onPress={() => picked && onUpdate(picked.id)}
              disabled={!picked}
              testID="update-button"
            />
            {onPlanning && bundle.revision?.drawingId ? (
              <Button
                variant="secondary"
                label={t('field.update.groups.planning')}
                onPress={() => bundle.revision?.drawingId && onPlanning(bundle.revision.drawingId)}
                testID="planning-button"
              />
            ) : null}
            {picked && onProposePoint && canProposePoint(picked.type) ? (
              <Button
                variant="secondary"
                label={t('field.cad.sendPoint')}
                onPress={() => onProposePoint(picked.id)}
                testID="propose-point-button"
              />
            ) : null}
          </View>
        </>
      )}
    </View>
  );
}

function ToolButton({
  label,
  onPress,
  testID,
}: {
  label: string;
  onPress: () => void;
  testID: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      testID={testID}
      style={[styles.tool, { borderColor: theme.text }]}
    >
      <Text style={{ color: theme.text, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  empty: { flex: 1 },
  emptyBody: { flex: 1, justifyContent: 'center', padding: spacing.xl, gap: spacing.lg },
  // Wraps: on a phone-width screen the buttons did not fit one row and «As-Built» fell off it.
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
  },
  revision: { flexBasis: '100%', fontSize: typography.size.sm },
  tool: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing.md,
    borderWidth: 2,
    borderRadius: radius.md,
    justifyContent: 'center',
  },
  layers: { padding: spacing.md, gap: spacing.xs },
  layerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: minTouchTarget,
  },
  hint: { padding: spacing.lg, textAlign: 'center' },
  canvas: { flex: 1, overflow: 'hidden' },
  bottom: { padding: spacing.md, gap: spacing.sm },
  coords: { fontFamily: 'monospace', fontSize: typography.size.sm, writingDirection: 'ltr' },
  card: { gap: spacing.xs },
  cardTitle: { fontSize: typography.size.lg, fontWeight: '700' },
});
