import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
} from 'react';
import { Animated, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { elementName, ltr } from '@ftth/i18n';
import { FEATURE_TYPES, type FeatureType, type OfflineFeature } from '@ftth/shared';
import { cadPalette, minTouchTarget, spacing, typography, type CadMode } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, IconBadge, Pill } from '../../../shared/ui/Card';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { useSafeInsets } from '../../../shared/ui/safe-insets';
import { useTheme } from '../../../shared/ui/theme';
import { SyncStatusBar, useSyncStatus } from '../../sync/components/SyncStatusBar';
import { useField } from '../../sync/hooks/FieldProvider';
import { useBuiltState } from '../../sync/hooks/useBuiltState';
import { withAddedFeatures } from '../../sync/model/built-state';
import { ElementSheet } from '../../asbuilt/components/ElementSheet';
import { canProposePoint } from '../../placement/model/gps-proposal';
import { AsBuiltMode } from '../../asbuilt/components/AsBuiltMode';
import type { AsBuiltDeps } from '../../asbuilt/hooks/useAsBuiltEditor';
import { useViewportGestures } from '../hooks/useViewportGestures';
import {
  boundsOf,
  coordinatesOf,
  formatEastingNorthing,
  liveTransform,
  pickAt,
  selectionPoint,
  toWorld,
  type Viewport,
} from '../model/viewport';
import {
  NO_INSETS,
  centerOn,
  fitBoundsInside,
  searchFeatures,
  type ScreenInsets,
} from '../model/site-map';
import { buildScene } from '../../drawings/model/drawing-viewer';
import { useBuiltScene } from '../hooks/useBuiltScene';
import { BuiltOverlay } from './BuiltOverlay';
import { CadBackground } from './CadBackground';
import { CadCanvas } from './CadCanvas';
import { FeatureSearchPanel, LayersGrid, SiteMapSheet, ToolTile, reportBox } from './SiteMapChrome';
import { DrawingPicker } from '../../sync/components/DrawingPicker';
import { FullscreenControls, useFullscreen } from '../../../shared/ui/Fullscreen';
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
  /** The top bar's back button: the screen has no other header (the drawing fills it). */
  onBack?: () => void;
  /** The project's name, shown under the title. */
  projectName?: string;
}

type Sheet = 'none' | 'picker' | 'layers' | 'sync' | 'search' | 'element';
type Box = { x: number; y: number; width: number; height: number };

/**
 * «خريطة الموقع», the supervisor's main screen (owner 2026-12-21, mockup «تصور صفحة خريطة
 * الموقع»): the drawing fills the screen; over it float one top bar (back, site and drawing — a
 * tap changes them —, sync state), a side rail (layers, day/night, show all, search, As-Built)
 * and the element card with «سجّل شغل». Panels open as sheets over the drawing, never a native
 * Modal, so a page opened from the screen always shows on top. Tap to select, E/N.
 */
export function CadScreen({
  onUpdate,
  onOpenPending,
  onProposePoint,
  onPlanning,
  asBuilt,
  onBack,
  projectName,
}: CadScreenProps) {
  const { t, locale } = useI18n();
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
  const [sheet, setSheet] = useState<Sheet>('none');
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const [viewport, setViewport] = useState<Viewport | null>(null);
  // Dark as the web CAD screen and AutoCAD (owner 2026-12-20); day stays one tap away.
  const [mode, setMode] = useState<CadMode>('night');
  /** The drawing itself under the features (a switch in the layers). */
  const [drawingOn, setDrawingOn] = useState(true);
  // Built once per downloaded drawing: boxes and colours for culling every frame.
  const scene = useMemo(() => (background ? buildScene(background.view) : null), [background]);
  const shownScene = drawingOn ? scene : null;
  const [visible, setVisible] = useState<ReadonlySet<FeatureType>>(new Set(FEATURE_TYPES));
  const [asBuiltOn, setAsBuiltOn] = useState(false);
  // «ملء الشاشة»: only the drawing, without the top bar, the rail and the card.
  const full = useFullscreen();
  const isFull = full.on && !asBuiltOn;
  /** The element card made small to one row (more drawing). */
  const [collapsed, setCollapsed] = useState(false);
  const [query, setQuery] = useState('');
  /** The element the supervisor tapped (or found), and where (project CRS). */
  const [selection, setSelection] = useState<{
    id: string;
    at: { x: number; y: number };
  } | null>(null);
  // ADR-097: the drawing as the phone knows it, with its own unsent work. The elements the
  // supervisor added are picked for recording at once, before the next refresh brings them in.
  const built = useBuiltState(bundle?.revision?.drawingId ?? null);
  const builtScene = useBuiltScene(built, shownScene !== null);
  const designFeatures = bundle?.features;
  const features = useMemo(
    () => withAddedFeatures(designFeatures ?? [], built?.own ?? null),
    [designFeatures, built?.own],
  );
  const area = useRef<ComponentRef<typeof View>>(null);

  // Where the floating parts sit, so fitting and centring aim at the drawing left free.
  const [topBar, setTopBar] = useState<Box | null>(null);
  const [rail, setRail] = useState<Box | null>(null);
  const [cardBox, setCardBox] = useState<Box | null>(null);
  const chrome = useMemo<ScreenInsets>(() => {
    if (!size) return NO_INSETS;
    const top = topBar ? topBar.y + topBar.height : 0;
    const bottom = cardBox && !asBuiltOn ? Math.max(0, size.height - cardBox.y) : 0;
    let left = 0;
    let right = 0;
    if (rail && !asBuiltOn) {
      // The rail is on the reading side (right in Arabic); measured, not assumed.
      if (rail.x + rail.width / 2 > size.width / 2) right = size.width - rail.x;
      else left = rail.x + rail.width;
    }
    return { top, bottom, left, right };
  }, [asBuiltOn, cardBox, rail, size, topBar]);
  const chromeRef = useRef(chrome);
  chromeRef.current = chrome;

  const fit = () => {
    const bounds = boundsOf(features) ?? (scene ? scene.view.extents : null);
    if (bounds && size) {
      setViewport(fitBoundsInside(bounds, size.width, size.height, chromeRef.current));
    }
  };
  // Fit once per drawing. Later size changes (the web's address bar, As-Built's panels) keep the
  // drawing's centre and the scale: re-fitting there threw the supervisor's pan away (ADR-072).
  const fittedFor = useRef<readonly unknown[] | null>(null);
  useEffect(() => {
    if (!size) return;
    // Keyed by the bundle's own features: an element added in the As-Built never re-fits the view.
    const fitKey = designFeatures ?? null;
    if (fittedFor.current !== fitKey) {
      fittedFor.current = fitKey;
      fit();
      return;
    }
    setViewport((vp) =>
      vp && (vp.widthPx !== size.width || vp.heightPx !== size.height)
        ? { ...vp, widthPx: size.width, heightPx: size.height }
        : vp,
    );
    // `fit` reads the same features and size.
  }, [designFeatures, features, size]);

  // A drawing with no features in reach (a «التخطيط» drawing, say) is framed by the drawing itself.
  useEffect(() => {
    if (!viewport && size && scene && features.length === 0) {
      setViewport(fitBoundsInside(scene.view.extents, size.width, size.height, chromeRef.current));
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
  // ADR-097: a cancelled element offers no recording, only its restore (in the element's sheet).
  const pickedCancelled = picked
    ? built?.state.elements.get(picked.id)?.cancelled === 'yes'
    : false;
  const updatesOnPicked = picked
    ? entries.filter(
        (e) => e.op.kind === 'execution_update.record' && e.op.payload.featureId === picked.id,
      ).length
    : 0;
  const typeLabel = useCallback((type: FeatureType) => t(`featureType.${type}`), [t]);
  const found = useMemo(
    () => searchFeatures(features, query, visible, typeLabel),
    [features, query, visible, typeLabel],
  );

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height, x, y } = event.nativeEvent.layout;
    // The web reports a layout after every render (ADR-072): keep the same objects when nothing
    // moved, or the re-fit below would throw away the supervisor's pan and zoom.
    setSize((prev) =>
      prev && prev.width === width && prev.height === height ? prev : { width, height },
    );
    setOrigin((prev) => (prev.x === x && prev.y === y ? prev : { x, y }));
    // Touches arrive in window coordinates: where the drawing sits in the window, not in its
    // parent (a header above it once shifted every pinch and As-Built tap by its height).
    area.current?.measureInWindow?.((pageX: number, pageY: number) => {
      if (Number.isFinite(pageX) && Number.isFinite(pageY)) {
        setOrigin((prev) => (prev.x === pageX && prev.y === pageY ? prev : { x: pageX, y: pageY }));
      }
    });
  };

  const current = drawings.find((d) => d.drawingId === bundle?.revision?.drawingId) ?? null;
  const title = current
    ? `${current.siteId === null ? t('mobileSites.noSite') : (current.siteName ?? '')} · ${
        current.kind === 'general'
          ? t('mobileSites.general')
          : t('mobileSites.secondary', { n: ltr(current.ordinal) })
      }`
    : bundle?.revision
      ? t('field.revision', { revNo: ltr(bundle.revision.revNo) })
      : t('mobileUx.project.map');
  const subtitle = projectName
    ? `${t('mobileUx.project.map')} · ${projectName}`
    : t('mobileUx.project.map');

  const topBarView = (
    <TopBar
      top={insets.top + spacing.sm}
      title={bundle ? title : t('mobileUx.project.map')}
      subtitle={bundle ? subtitle : (projectName ?? '')}
      onBack={onBack}
      onTitle={bundle && drawings.length > 0 && !asBuiltOn ? () => setSheet('picker') : undefined}
      onSync={() => setSheet('sync')}
      onExitAsBuilt={asBuiltOn ? () => setAsBuiltOn(false) : undefined}
      onBox={setTopBar}
    />
  );

  const syncSheet =
    sheet === 'sync' ? (
      <SiteMapSheet
        title={t('field.cad.syncPanel')}
        onClose={() => setSheet('none')}
        bottomInset={insets.bottom}
        testID="sync-sheet"
      >
        <SyncStatusBar
          onOpenPending={() => {
            setSheet('none');
            onOpenPending();
          }}
        />
        {bundle ? (
          <Button
            variant="secondary"
            icon="download"
            label={
              bundleStatus === 'downloading' ? t('field.downloading') : t('field.cad.refreshData')
            }
            busy={bundleStatus === 'downloading'}
            onPress={() => void download()}
            testID="refresh-data"
          />
        ) : null}
      </SiteMapSheet>
    ) : null;

  if (!bundle || bundleHasNoSites(bundle)) {
    const noSites = !!bundle;
    return (
      <View style={[styles.empty, { backgroundColor: theme.canvas }]}>
        <View style={[styles.emptyBody, { paddingTop: insets.top + 96 }]}>
          <Card style={styles.emptyCard}>
            {noSites ? (
              <>
                <IconBadge name="alert" tone="warning" size={64} />
                <Text style={[styles.emptyTitle, { color: theme.text }]} testID="no-sites-message">
                  {t('mobileSites.noSites')}
                </Text>
              </>
            ) : (
              <>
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
                  label={
                    bundleStatus === 'downloading' ? t('field.downloading') : t('field.download')
                  }
                  busy={bundleStatus === 'downloading' || bundleStatus === 'loading'}
                  onPress={() => void download()}
                  testID="download-bundle"
                />
              </>
            )}
          </Card>
        </View>
        {topBarView}
        {syncSheet}
      </View>
    );
  }

  const coords =
    picked && selection ? formatEastingNorthing(selectionPoint(picked, selection.at)) : null;
  const palette = cadPalette[mode];
  const railTop = topBar ? topBar.y + topBar.height + spacing.sm : insets.top + 84;
  const planning = onPlanning && bundle.revision?.drawingId ? bundle.revision.drawingId : null;
  const canPropose = !!(picked && onProposePoint && canProposePoint(picked.type));
  const pickedTitle = picked ? elementName(locale, picked) : '';
  const statusTexts = [
    features.length === 0
      ? bundle.revision
        ? t('field.noFeatures')
        : t('field.noRevision')
      : null,
    bundle.revision && backgroundState !== 'ready' && !asBuiltOn
      ? t(`field.cadView.${backgroundState}`)
      : null,
  ].filter((text): text is string => text !== null);

  const showFound = (feature: OfflineFeature) => {
    const points = coordinatesOf(feature);
    const [x, y] = points[Math.floor(points.length / 2)] ?? points[0] ?? [0, 0];
    setSelection({ id: feature.id, at: { x, y } });
    setViewport((vp) => (vp ? centerOn(vp, feature, chromeRef.current) : vp));
    setCollapsed(false);
    setSheet('none');
  };

  return (
    <View style={[styles.root, { backgroundColor: palette.background }]}>
      {asBuilt && asBuiltOn ? (
        <View style={[styles.asBuilt, { paddingTop: chrome.top || insets.top + 72 }]}>
          <AsBuiltMode
            deps={asBuilt}
            viewport={viewport}
            setViewport={setViewport}
            origin={origin}
            onLayout={onLayout}
            canvasRef={area}
            mode={mode}
            visible={visible}
            onExit={() => setAsBuiltOn(false)}
            underlay={
              shownScene
                ? (vp) => <CadBackground scene={shownScene} viewport={vp} mode={mode} />
                : undefined
            }
          />
        </View>
      ) : (
        <View
          ref={area}
          style={[StyleSheet.absoluteFill, styles.drawingArea]}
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
                <CadBackground
                  scene={shownScene}
                  viewport={viewport}
                  mode={mode}
                  looks={builtScene?.handles}
                />
              ) : null}
              {built && builtScene ? (
                <View style={[StyleSheet.absoluteFill, styles.overlay]} pointerEvents="none">
                  <BuiltOverlay
                    scene={builtScene}
                    state={built.state}
                    viewer={shownScene}
                    viewport={viewport}
                    mode={mode}
                    selectedId={picked?.id ?? null}
                  />
                </View>
              ) : null}
              <CadCanvas
                onlySelected={builtScene !== null}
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
        </View>
      )}

      {statusTexts.length > 0 && !isFull ? (
        <View
          pointerEvents="none"
          style={[styles.status, { top: railTop, backgroundColor: theme.surface }]}
        >
          {statusTexts.map((text) => (
            <Text
              key={text}
              style={[styles.statusText, { color: theme.text }]}
              testID={
                text === t('field.noFeatures') || text === t('field.noRevision')
                  ? 'map-hint'
                  : 'drawing-state'
              }
            >
              {text}
            </Text>
          ))}
        </View>
      ) : null}

      {asBuiltOn || isFull ? null : (
        <View
          style={[
            styles.rail,
            { top: railTop, backgroundColor: theme.surface, borderColor: theme.border },
            theme.shadow,
          ]}
          onLayout={reportBox(setRail)}
          testID="site-map-rail"
        >
          <ToolTile
            icon="layers"
            label={t('field.cad.layers')}
            active={sheet === 'layers'}
            onPress={() => setSheet('layers')}
            testID="layers-toggle"
          />
          <ToolTile
            icon={mode === 'night' ? 'sun' : 'moon'}
            label={mode === 'night' ? t('field.cad.day') : t('field.cad.night')}
            onPress={() => setMode((m) => (m === 'night' ? 'day' : 'night'))}
            testID="mode-toggle"
          />
          <ToolTile icon="fit" label={t('field.cad.fit')} onPress={fit} testID="fit" />
          <ToolTile
            icon="expand"
            label={t('mobileUx.fullscreen.enter')}
            onPress={() => {
              setSheet('none');
              full.enter();
            }}
            testID="map-fullscreen"
          />
          {features.length > 0 ? (
            <ToolTile
              icon="search"
              label={t('field.cad.search')}
              active={sheet === 'search'}
              onPress={() => {
                // A new search, not the last code with what is typed after it (item 24).
                setQuery('');
                setSheet('search');
              }}
              testID="search-toggle"
            />
          ) : null}
          {asBuilt && bundle.revision ? (
            <ToolTile
              icon="pencil"
              label={t('asbuilt.enter')}
              onPress={() => {
                setSheet('none');
                setAsBuiltOn(true);
              }}
              testID="asbuilt-toggle"
            />
          ) : null}
        </View>
      )}

      {asBuiltOn || isFull ? null : (
        <View
          style={[
            styles.card,
            {
              bottom: insets.bottom + spacing.md,
              backgroundColor: theme.surface,
              borderColor: theme.border,
            },
            theme.shadow,
          ]}
          onLayout={reportBox(setCardBox)}
          testID="element-card"
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={collapsed ? t('field.cad.expandCard') : t('field.cad.collapseCard')}
            onPress={() => setCollapsed((c) => !c)}
            style={styles.handleHit}
            testID="card-handle"
          >
            <View style={[styles.handle, { backgroundColor: theme.border }]} />
          </Pressable>
          {collapsed ? (
            <View style={styles.cardRow} testID={picked ? 'feature-card' : undefined}>
              {picked ? <IconBadge name={FEATURE_ICON[picked.type]} size={40} /> : null}
              <Text
                style={[
                  picked ? styles.collapsedTitle : styles.cardHint,
                  { color: picked ? theme.text : theme.muted },
                ]}
              >
                {picked ? pickedTitle : t('field.cad.tapToSelect')}
              </Text>
              <Button
                icon="pencil"
                label={t('field.cad.update')}
                onPress={() => picked && onUpdate(picked.id)}
                disabled={!picked || pickedCancelled}
                testID="update-button"
              />
            </View>
          ) : (
            <>
              <View style={styles.cardRow} testID={picked ? 'feature-card' : undefined}>
                <IconBadge
                  name={picked ? FEATURE_ICON[picked.type] : 'pin'}
                  tone={picked ? 'brand' : 'warning'}
                />
                <View style={styles.cardText}>
                  {picked ? (
                    <Text style={[styles.cardTitle, { color: theme.text }]}>{pickedTitle}</Text>
                  ) : (
                    <Text style={[styles.cardHint, { color: theme.muted }]}>
                      {t('field.cad.tapToSelect')}
                    </Text>
                  )}
                  {coords ? (
                    <Text style={[styles.coords, { color: theme.muted }]} testID="coordinates">
                      {ltr(t('field.cad.coordinates', { e: coords.e, n: coords.n }))}
                    </Text>
                  ) : null}
                  {pickedCancelled ? (
                    <Text
                      style={[styles.cardHint, { color: theme.danger }]}
                      testID="picked-cancelled"
                    >
                      ✕ {t('builtDrawing.badge.cancelled')} · {t('elementChange.restore')}
                    </Text>
                  ) : null}
                  {picked && (picked.lengthM || updatesOnPicked > 0) ? (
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
                          label={t('field.cad.updatesOnFeature', {
                            count: ltr(updatesOnPicked),
                          })}
                        />
                      ) : null}
                    </View>
                  ) : null}
                </View>
              </View>
              <View style={styles.actions}>
                <View style={styles.mainAction}>
                  <Button
                    icon="pencil"
                    label={t('field.cad.update')}
                    onPress={() => picked && onUpdate(picked.id)}
                    disabled={!picked || pickedCancelled}
                    testID="update-button"
                  />
                </View>
                {picked && built ? (
                  <ToolTile
                    icon="checkCircle"
                    label={t('builtDrawing.check.title')}
                    onPress={() => setSheet('element')}
                    testID="element-sheet-button"
                    width={78}
                  />
                ) : null}
                {planning ? (
                  <ToolTile
                    icon="list"
                    label={t('field.update.groups.planning')}
                    onPress={() => onPlanning?.(planning)}
                    testID="planning-button"
                    width={78}
                  />
                ) : null}
                {canPropose && picked ? (
                  <ToolTile
                    icon="pin"
                    label={t('field.cad.sendPoint')}
                    onPress={() => onProposePoint?.(picked.id)}
                    testID="propose-point-button"
                    width={78}
                  />
                ) : null}
              </View>
            </>
          )}
        </View>
      )}

      {isFull ? (
        <FullscreenControls
          onExit={full.exit}
          testID="map-fullscreen-exit"
          tools={[{ icon: 'fit', label: t('field.cad.fit'), onPress: fit, testID: 'map-full-fit' }]}
        />
      ) : (
        topBarView
      )}

      {sheet === 'picker' && drawings.length > 0 ? (
        <SiteMapSheet
          title={t('mobileSites.pick')}
          onClose={() => setSheet('none')}
          bottomInset={insets.bottom}
          testID="picker-sheet"
        >
          <DrawingPicker
            drawings={drawings}
            downloaded={downloadedDrawings}
            currentDrawingId={bundle.revision?.drawingId ?? null}
            busy={bundleStatus === 'downloading'}
            progress={autoProgress}
            unavailable={drawingUnavailable}
            onSelect={(drawing) => {
              void selectDrawing(drawing).then((opened) => {
                if (opened) setSheet('none');
              });
            }}
          />
        </SiteMapSheet>
      ) : null}
      {sheet === 'layers' ? (
        <SiteMapSheet
          title={t('field.cad.layers')}
          onClose={() => setSheet('none')}
          bottomInset={insets.bottom}
          testID="layers-sheet"
        >
          <LayersGrid
            hasDrawing={!!scene}
            drawingOn={drawingOn}
            onToggleDrawing={() => setDrawingOn((on) => !on)}
            visible={visible}
            onToggle={(type) =>
              setVisible((now) => {
                const next = new Set(now);
                if (next.has(type)) next.delete(type);
                else next.add(type);
                return next;
              })
            }
            colours={palette}
            tick={palette.background}
            textColour={palette.text}
          />
        </SiteMapSheet>
      ) : null}
      {sheet === 'element' && picked && built ? (
        <SiteMapSheet
          title={pickedTitle}
          onClose={() => setSheet('none')}
          bottomInset={insets.bottom}
          testID="element-sheet-panel"
        >
          <ElementSheet
            elementId={picked.id}
            deps={asBuilt}
            onShow={(id) => {
              const target = features.find((f) => f.id === id);
              if (target) showFound(target);
            }}
          />
        </SiteMapSheet>
      ) : null}
      {sheet === 'search' ? (
        <SiteMapSheet
          title={t('field.cad.search')}
          onClose={() => setSheet('none')}
          placement="top"
          topOffset={chrome.top + spacing.xs || insets.top + 72}
          testID="search-sheet"
        >
          <FeatureSearchPanel query={query} onQuery={setQuery} result={found} onPick={showFound} />
        </SiteMapSheet>
      ) : null}
      {syncSheet}
    </View>
  );
}

/** One bar for back, where you are (site · drawing; a tap changes it) and the sync state. */
function TopBar({
  top,
  title,
  subtitle,
  onBack,
  onTitle,
  onSync,
  onExitAsBuilt,
  onBox,
}: {
  top: number;
  title: string;
  subtitle: string;
  onBack: (() => void) | undefined;
  onTitle: (() => void) | undefined;
  onSync: () => void;
  onExitAsBuilt: (() => void) | undefined;
  onBox: (box: Box) => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const sync = useSyncStatus();
  return (
    <View
      style={[
        styles.topBar,
        { top, backgroundColor: theme.surface, borderColor: theme.border },
        theme.shadow,
      ]}
      onLayout={reportBox(onBox)}
      testID="site-map-top-bar"
    >
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('mobileUx.back')}
          onPress={onBack}
          style={[styles.square, { backgroundColor: theme.brandSoft }]}
          testID="screen-back"
        >
          <Icon name="chevronBack" size={22} color={theme.dark ? theme.text : theme.brand} />
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={onTitle ? t('mobileSites.pick') : title}
        disabled={!onTitle}
        onPress={onTitle}
        style={styles.title}
        testID={onTitle ? 'drawing-picker-toggle' : 'site-map-title'}
      >
        <View style={styles.titleRow}>
          <Text style={[styles.titleText, { color: theme.text }]}>{title}</Text>
          {onTitle ? <Icon name="chevronDown" size={16} color={theme.muted} /> : null}
        </View>
        {subtitle ? (
          <Text style={[styles.subtitle, { color: theme.muted }]}>{subtitle}</Text>
        ) : null}
      </Pressable>
      {onExitAsBuilt ? (
        <Pressable
          accessibilityRole="button"
          onPress={onExitAsBuilt}
          style={[styles.exit, { backgroundColor: theme.brand }]}
          testID="asbuilt-toggle"
        >
          <Icon name="close" size={16} color={theme.brandContrast} />
          <Text style={{ color: theme.brandContrast, fontWeight: '800' }}>{t('asbuilt.exit')}</Text>
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${sync.lines.join(' · ')} · ${sync.stateText}`}
        onPress={onSync}
        style={[styles.square, { backgroundColor: sync.toneSoft }]}
        testID="sync-sheet-toggle"
      >
        <Icon name={sync.icon} size={22} color={sync.toneColor} />
      </Pressable>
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

const styles = StyleSheet.create({
  // Each text starts at its place whatever the page's direction (the iPhone web app is rtl).
  overlay: { direction: 'ltr' },
  root: { flex: 1, overflow: 'hidden' },
  // The drawing is drawn wider than the screen (a margin to pan into). Clipped here, inside its
  // own area: clipped only by the root, the root could scroll sideways and the whole screen
  // moved right when the search box took the focus (user test 2026-12-23, item 23).
  drawingArea: { overflow: 'hidden' },
  empty: { flex: 1 },
  emptyBody: { flex: 1, justifyContent: 'center', padding: spacing.xl, gap: spacing.lg },
  emptyCard: { alignItems: 'center', gap: spacing.lg, padding: spacing.xl },
  emptyTitle: { fontSize: typography.size.lg, fontWeight: '700', textAlign: 'center' },
  asBuilt: { flex: 1 },
  topBar: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderWidth: 1,
    borderRadius: 18,
  },
  square: {
    width: minTouchTarget,
    height: minTouchTarget,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { flex: 1, minHeight: minTouchTarget, justifyContent: 'center', gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  titleText: { flexShrink: 1, fontSize: typography.size.lg, fontWeight: '800' },
  subtitle: { fontSize: typography.size.sm },
  exit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.sm,
    borderRadius: 12,
  },
  // `start`: the reading side (right in Arabic), as in the mockup.
  rail: {
    position: 'absolute',
    start: spacing.md,
    gap: 6,
    padding: 6,
    borderWidth: 1,
    borderRadius: 18,
  },
  status: {
    position: 'absolute',
    left: 88,
    right: 88,
    borderRadius: 12,
    padding: spacing.sm,
    opacity: 0.92,
    gap: spacing.xs,
  },
  statusText: { fontSize: typography.size.sm, textAlign: 'center' },
  card: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: 22,
  },
  handleHit: {
    alignSelf: 'center',
    width: 88,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handle: { width: 40, height: 5, borderRadius: 3 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  cardText: { flex: 1, gap: spacing.xs },
  cardMeta: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  cardTitle: { fontSize: typography.size.lg + 1, fontWeight: '800' },
  collapsedTitle: { flex: 1, fontSize: typography.size.md + 1, fontWeight: '800' },
  cardHint: { flex: 1, fontSize: typography.size.md, fontWeight: '600' },
  coords: {
    fontFamily: 'monospace',
    fontSize: typography.size.sm,
    writingDirection: 'ltr',
  },
  actions: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm },
  mainAction: { flex: 1, justifyContent: 'center' },
});
