import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { ltr } from '@ftth/i18n';
import { FEATURE_TYPES, type FeatureType } from '@ftth/shared';
import { cadPalette, minTouchTarget, spacing, typography, type CadMode } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, IconBadge, Pill } from '../../../shared/ui/Card';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { useSafeInsets } from '../../../shared/ui/safe-insets';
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
  liveTransform,
  pickAt,
  selectionPoint,
  toWorld,
  type Viewport,
} from '../model/viewport';
import { buildScene } from '../../drawings/model/drawing-viewer';
import { CadBackground } from './CadBackground';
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

/** Main screen of the supervisor app (plan): the drawing, tap to select, E/N, layers, day/night. */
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
    background,
    backgroundState,
  } = useField();
  const insets = useSafeInsets();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const [viewport, setViewport] = useState<Viewport | null>(null);
  // Dark as the web CAD screen and AutoCAD (owner 2026-12-20); day stays one tap away.
  const [mode, setMode] = useState<CadMode>('night');
  /** «ملء الشاشة»: the same viewer over everything, with its own close button. */
  const [fullScreen, setFullScreen] = useState(false);
  /** The drawing itself under the features (a switch in the layers panel). */
  const [drawingOn, setDrawingOn] = useState(true);
  // Built once per downloaded drawing: boxes and colours for culling every frame.
  const scene = useMemo(() => (background ? buildScene(background.view) : null), [background]);
  const shownScene = drawingOn ? scene : null;
  const [visible, setVisible] = useState<ReadonlySet<FeatureType>>(new Set(FEATURE_TYPES));
  const [layersOpen, setLayersOpen] = useState(false);
  const [asBuiltOn, setAsBuiltOn] = useState(false);
  /** The element the supervisor tapped, and where (project CRS); no crosshair any more. */
  const [selection, setSelection] = useState<{
    id: string;
    at: { x: number; y: number };
  } | null>(null);
  const features = useMemo(() => bundle?.features ?? [], [bundle]);

  const fit = () => {
    const bounds = boundsOf(features) ?? (scene ? scene.view.extents : null);
    if (bounds && size) setViewport(fitBounds(bounds, size.width, size.height));
  };
  // Fit once per drawing. Later size changes (the element card showing under the drawing, the
  // web's address bar) keep the drawing's centre and the scale: re-fitting there threw the
  // supervisor's pan away (ADR-072).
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

  // A drawing with no features in reach (a «التخطيط» drawing, say) is framed by the drawing itself.
  useEffect(() => {
    if (!viewport && size && scene && features.length === 0) {
      setViewport(fitBounds(scene.view.extents, size.width, size.height));
    }
  }, [features.length, scene, size, viewport]);

  // Hit-testing runs once per tap, never per pan frame (the crosshair picked on every frame and
  // the card's resize under a moving finger froze the drawing on a real secondary).
  const latest = useRef({ features, viewport, visible });
  latest.current = { features, viewport, visible };
  const onTap = useCallback((x: number, y: number) => {
    const { features: all, viewport: vp, visible: shown } = latest.current;
    if (!vp) return;
    const hit = pickAt(all, vp, shown, x, y);
    setSelection(hit ? { id: hit.id, at: toWorld(vp, x, y) } : null);
  }, []);
  // While a finger moves, the drawn picture is only moved (a native transform, no React render
  // of hundreds of SVG elements per frame); the drawing is redrawn once when the finger lifts.
  const shift = useRef({
    x: new Animated.Value(0),
    y: new Animated.Value(0),
    k: new Animated.Value(1),
  }).current;
  const onLive = useCallback(
    (next: Viewport) => {
      const drawn = latest.current.viewport;
      if (!drawn) return;
      const { translateX, translateY, scale } = liveTransform(drawn, next);
      shift.x.setValue(translateX);
      shift.y.setValue(translateY);
      shift.k.setValue(scale);
    },
    [shift],
  );
  // The new drawing and the cleared transform reach the screen in the same frame.
  useLayoutEffect(() => {
    shift.x.setValue(0);
    shift.y.setValue(0);
    shift.k.setValue(1);
  }, [viewport, shift]);
  const gestures = useViewportGestures(viewport, setViewport, origin, { onTap, onLive });
  const picked = useMemo(() => {
    if (!selection) return null;
    const feature = features.find((f) => f.id === selection.id);
    return feature && visible.has(feature.type) ? feature : null;
  }, [features, selection, visible]);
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
      <View style={[styles.empty, { backgroundColor: theme.canvas }]}>
        <SyncStatusBar onOpenPending={onOpenPending} />
        <View style={styles.emptyBody}>
          <Card style={styles.emptyCard}>
            <IconBadge
              name={bundleStatus === 'error' ? 'alert' : 'download'}
              tone={bundleStatus === 'error' ? 'danger' : 'brand'}
              size={64}
            />
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              {bundleStatus === 'error' ? t('field.downloadFailed') : t('field.title')}
            </Text>
            <Button
              icon="download"
              label={bundleStatus === 'downloading' ? t('field.downloading') : t('field.download')}
              busy={bundleStatus === 'downloading' || bundleStatus === 'loading'}
              onPress={() => void download()}
              testID="download-bundle"
            />
          </Card>
        </View>
      </View>
    );
  }

  if (bundleHasNoSites(bundle)) {
    return (
      <View style={[styles.empty, { backgroundColor: theme.canvas }]}>
        <SyncStatusBar onOpenPending={onOpenPending} />
        <View style={styles.emptyBody}>
          <Card style={styles.emptyCard}>
            <IconBadge name="alert" tone="warning" size={64} />
            <Text style={[styles.emptyTitle, { color: theme.text }]} testID="no-sites-message">
              {t('mobileSites.noSites')}
            </Text>
          </Card>
        </View>
      </View>
    );
  }

  const coords =
    picked && selection ? formatEastingNorthing(selectionPoint(picked, selection.at)) : null;
  const palette = cadPalette[mode];
  const viewer = (
    <View
      style={[
        styles.root,
        { backgroundColor: palette.background },
        fullScreen ? { paddingTop: insets.top, paddingBottom: insets.bottom } : null,
      ]}
      testID={fullScreen ? 'cad-full-screen' : undefined}
    >
      {fullScreen ? null : <SyncStatusBar onOpenPending={onOpenPending} />}
      <View style={[styles.toolbar, { backgroundColor: theme.surface }]}>
        <View style={styles.revision}>
          <Pill
            icon="layers"
            tone={bundle.revision ? 'neutral' : 'warning'}
            label={
              bundle.revision
                ? t('field.revision', { revNo: ltr(bundle.revision.revNo) })
                : t('field.noRevision')
            }
          />
        </View>
        {drawings.length > 0 ? (
          <ToolButton
            icon="map"
            active={pickerOpen}
            label={t('mobileSites.pick')}
            onPress={() => setPickerOpen((open) => !open)}
            testID="drawing-picker-toggle"
          />
        ) : null}
        <ToolButton
          icon="layers"
          active={layersOpen}
          label={t('field.cad.layers')}
          onPress={() => setLayersOpen((open) => !open)}
          testID="layers-toggle"
        />
        <ToolButton
          icon={mode === 'night' ? 'sun' : 'moon'}
          label={mode === 'night' ? t('field.cad.day') : t('field.cad.night')}
          onPress={() => setMode((m) => (m === 'night' ? 'day' : 'night'))}
          testID="mode-toggle"
        />
        <ToolButton icon="fit" label={t('field.cad.fit')} onPress={fit} testID="fit" />
        <ToolButton
          icon={fullScreen ? 'close' : 'map'}
          active={fullScreen}
          label={fullScreen ? t('field.cadView.closeFullScreen') : t('field.cadView.fullScreen')}
          onPress={() => setFullScreen((on) => !on)}
          testID={fullScreen ? 'full-screen-close' : 'full-screen-open'}
        />
        {asBuilt && bundle.revision ? (
          <ToolButton
            icon="pencil"
            active={asBuiltOn}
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
        <View style={[styles.layers, { backgroundColor: theme.surface }]} testID="layers-panel">
          {scene ? (
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: drawingOn }}
              onPress={() => setDrawingOn((on) => !on)}
              style={[
                styles.layerRow,
                {
                  backgroundColor: drawingOn ? theme.surfaceAlt : 'transparent',
                  borderColor: theme.border,
                },
              ]}
              testID="layer-drawing"
            >
              <View
                style={[
                  styles.layerSwatch,
                  {
                    borderColor: palette.text,
                    backgroundColor: drawingOn ? palette.text : 'transparent',
                  },
                ]}
              >
                {drawingOn ? (
                  <Icon name="check" size={14} color={palette.background} strokeWidth={3} />
                ) : null}
              </View>
              <Text style={{ color: drawingOn ? theme.text : theme.muted, fontWeight: '600' }}>
                {t('field.cadView.drawing')}
              </Text>
            </Pressable>
          ) : null}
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
                style={[
                  styles.layerRow,
                  {
                    backgroundColor: on ? theme.surfaceAlt : 'transparent',
                    borderColor: theme.border,
                  },
                ]}
                testID={`layer-${type}`}
              >
                <View
                  style={[
                    styles.layerSwatch,
                    {
                      borderColor: palette[type],
                      backgroundColor: on ? palette[type] : 'transparent',
                    },
                  ]}
                >
                  {on ? (
                    <Icon name="check" size={14} color={palette.background} strokeWidth={3} />
                  ) : null}
                </View>
                <Text style={{ color: on ? theme.text : theme.muted, fontWeight: '600' }}>
                  {t(`featureType.${type}`)}
                </Text>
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
          underlay={
            shownScene
              ? (vp) => <CadBackground scene={shownScene} viewport={vp} mode={mode} />
              : undefined
          }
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
              <Animated.View
                style={{
                  transform: [{ translateX: shift.x }, { translateY: shift.y }, { scale: shift.k }],
                }}
              >
                {shownScene ? (
                  <CadBackground scene={shownScene} viewport={viewport} mode={mode} />
                ) : null}
                <CadCanvas
                  features={features}
                  viewport={viewport}
                  visible={visible}
                  mode={mode}
                  selectedId={picked?.id ?? null}
                  updatedIds={updatedIds}
                  overDrawing={!!shownScene}
                />
              </Animated.View>
            ) : null}
            {bundle.revision && backgroundState !== 'ready' ? (
              // Over the drawing, so the canvas keeps its size when the state changes.
              <Text
                pointerEvents="none"
                style={[styles.drawingState, { color: palette.text }]}
                testID="drawing-state"
              >
                {t(`field.cadView.${backgroundState}`)}
              </Text>
            ) : null}
          </View>
          <View style={[styles.bottom, { backgroundColor: theme.surface }, theme.shadow]}>
            <View style={[styles.handle, { backgroundColor: theme.border }]} />
            {picked ? (
              <View style={styles.card} testID="feature-card">
                <IconBadge name={FEATURE_ICON[picked.type]} />
                <View style={styles.cardText}>
                  <Text style={[styles.cardTitle, { color: theme.text }]}>
                    {t(`featureType.${picked.type}`)} {picked.code ? ltr(picked.code) : ''}
                  </Text>
                  <View style={styles.cardMeta}>
                    {picked.lengthM ? (
                      <Pill
                        icon="ruler"
                        label={t('field.cad.designLength', { length: ltr(picked.lengthM) })}
                      />
                    ) : null}
                    {updatesOnPicked > 0 ? (
                      <Pill
                        icon="checkCircle"
                        tone="success"
                        label={t('field.cad.updatesOnFeature', { count: ltr(updatesOnPicked) })}
                      />
                    ) : null}
                  </View>
                </View>
              </View>
            ) : (
              <View style={styles.card}>
                <IconBadge name="pin" tone="warning" />
                <Text style={[styles.cardHint, { color: theme.muted }]}>
                  {t('field.cad.tapToSelect')}
                </Text>
              </View>
            )}
            {coords ? (
              <Text style={[styles.coords, { color: theme.muted }]} testID="coordinates">
                {ltr(t('field.cad.coordinates', { e: coords.e, n: coords.n }))}
              </Text>
            ) : null}
            <Button
              icon="pencil"
              label={t('field.cad.update')}
              onPress={() => picked && onUpdate(picked.id)}
              disabled={!picked}
              testID="update-button"
            />
            <View style={styles.secondaryRow}>
              {onPlanning && bundle.revision?.drawingId ? (
                <Button
                  grow
                  variant="secondary"
                  icon="list"
                  label={t('field.update.groups.planning')}
                  onPress={() =>
                    bundle.revision?.drawingId && onPlanning(bundle.revision.drawingId)
                  }
                  testID="planning-button"
                />
              ) : null}
              {picked && onProposePoint && canProposePoint(picked.type) ? (
                <Button
                  grow
                  variant="secondary"
                  icon="pin"
                  label={t('field.cad.sendPoint')}
                  onPress={() => onProposePoint(picked.id)}
                  testID="propose-point-button"
                />
              ) : null}
            </View>
          </View>
        </>
      )}
    </View>
  );
  if (!fullScreen) return viewer;
  return (
    <View style={[styles.root, { backgroundColor: palette.background }]}>
      <Modal
        visible
        animationType="fade"
        // Edge to edge as the app: the viewer steps clear of the system bars itself (insets).
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setFullScreen(false)}
        supportedOrientations={['portrait', 'landscape']}
      >
        {viewer}
      </Modal>
    </View>
  );
}

const FEATURE_ICON: Record<FeatureType, IconName> = {
  route: 'route',
  box: 'folder',
  hhi: 'folder',
  joint: 'checkCircle',
  mh: 'folder',
  cabinet: 'layers',
  ring: 'refresh',
};

function ToolButton({
  label,
  icon,
  active = false,
  onPress,
  testID,
}: {
  label: string;
  icon: IconName;
  active?: boolean;
  onPress: () => void;
  testID: string;
}) {
  const theme = useTheme();
  const fg = active ? theme.brandContrast : theme.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.tool,
        {
          backgroundColor: active ? theme.brand : theme.surfaceAlt,
          borderColor: active ? theme.brand : theme.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <Icon name={icon} size={18} color={fg} />
      <Text style={{ color: fg, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  empty: { flex: 1 },
  emptyBody: { flex: 1, justifyContent: 'center', padding: spacing.xl, gap: spacing.lg },
  emptyCard: { alignItems: 'center', gap: spacing.lg, padding: spacing.xl },
  emptyTitle: { fontSize: typography.size.lg, fontWeight: '700', textAlign: 'center' },
  // Wraps: on a phone-width screen the buttons did not fit one row and «As-Built» fell off it.
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
  },
  revision: { flexBasis: '100%' },
  tool: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: 999,
    justifyContent: 'center',
  },
  layers: { padding: spacing.md, gap: spacing.xs, flexDirection: 'row', flexWrap: 'wrap' },
  layerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.md,
    borderRadius: 999,
    borderWidth: 1,
  },
  layerSwatch: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: { padding: spacing.lg, textAlign: 'center' },
  drawingState: {
    position: 'absolute',
    top: spacing.sm,
    left: spacing.lg,
    right: spacing.lg,
    textAlign: 'center',
    fontSize: typography.size.sm,
    opacity: 0.85,
  },
  canvas: { flex: 1, overflow: 'hidden' },
  bottom: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.md,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    marginTop: -16,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3 },
  coords: {
    fontFamily: 'monospace',
    fontSize: typography.size.sm,
    writingDirection: 'ltr',
    textAlign: 'center',
  },
  // A steady height: the canvas above must not resize when an element is selected.
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64 },
  cardText: { flex: 1, gap: spacing.xs + 2 },
  cardMeta: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  cardTitle: { fontSize: typography.size.lg + 1, fontWeight: '800' },
  cardHint: { flex: 1, fontSize: typography.size.md, fontWeight: '600' },
  secondaryRow: { flexDirection: 'row', gap: spacing.sm },
});
