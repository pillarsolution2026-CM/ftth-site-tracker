import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { minTouchTarget, spacing, typography } from '@ftth/ui-tokens';
import { ltr, type MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import { ltrText } from '../../../shared/ui/ltr-text';
import type { DrawingsApi } from '../api/drawings-api';
import type { PublishApi } from '../api/publish-api';
import { useDrawingGestures } from '../hooks/useDrawingGestures';
import {
  buildScene,
  fitTransform,
  focusTransform,
  frameOf,
  initialHidden,
  matchLayers,
  problemPlaces,
  scaleLimits,
  viewErrorKey,
  zoomAt,
  ZOOM_STEP,
  type DrawingScene,
  type ProblemPlace,
  type Size,
  type ViewTransform,
} from '../model/drawing-viewer';
import { DrawingCanvas } from './DrawingCanvas';
import { useGuardedLeave } from '../../../shared/ui/DiscardConfirm';
import { FullscreenControls, useFullscreen } from '../../../shared/ui/Fullscreen';

type Phase = 'loading' | 'none' | 'queued' | 'failed' | 'loadingView' | 'ready' | 'error';

/**
 * «عارض الرسومات» on the phone (ADR-077): an inner page of «الرسومات» that shows a processed
 * file as drawn, from the server's view of it (ADR-039, the web's routes). Admin and PM ask the
 * server to prepare the view when it is missing. Zoom with two fingers or the buttons, move with
 * one finger, layers on / off, and the draft's drawing errors as rings with «الخطأ التالي».
 * Reading only: fixing stays on the web. Online only.
 */
export function DrawingViewerScreen({
  projectId,
  cadFileId,
  fileName,
  revisionId,
  canWrite,
  api,
  publishApi,
  onBack,
}: {
  projectId: string;
  cadFileId: string;
  fileName: string;
  /** The drawing's open or latest revision: its errors are ringed when it was built from this file. */
  revisionId: string | null;
  canWrite: boolean;
  api: Pick<DrawingsApi, 'viewState' | 'requestView' | 'view'>;
  publishApi: Pick<PublishApi, 'getRevision' | 'problems'>;
  onBack: () => void;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  // Leaving with a form half typed asks first (owner trial 2026-12-21).
  const leave = useGuardedLeave();
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<MessageKey | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [scene, setScene] = useState<DrawingScene | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set());
  const [places, setPlaces] = useState<ProblemPlace[]>([]);
  const [focused, setFocused] = useState<number | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const [custom, setCustom] = useState<ViewTransform | null>(null);
  const [layersOpen, setLayersOpen] = useState(false);
  const [query, setQuery] = useState('');
  const area = useRef<ComponentRef<typeof View>>(null);
  const full = useFullscreen();
  const isFull = full.on && phase === 'ready';

  const open = useCallback(async () => {
    try {
      const state = await api.viewState(projectId, cadFileId);
      if (state.status !== 'ready') {
        setPhase(state.status);
        return;
      }
      setPhase('loadingView');
      const view = await api.view(projectId, cadFileId);
      setScene(buildScene(view));
      setHidden(initialHidden(view));
      setCustom(null);
      setError(null);
      setPhase('ready');
    } catch (failure) {
      setError(viewErrorKey(failure));
      setPhase('error');
    }
  }, [api, projectId, cadFileId]);

  useEffect(() => {
    void open();
  }, [open]);

  // The server prepares the view in the background: ask again until it is ready.
  useEffect(() => {
    if (phase !== 'queued') return undefined;
    const timer = setTimeout(() => void open(), 4000);
    return () => clearTimeout(timer);
  }, [phase, open]);

  // The revision's errors, when the revision was built from this very file.
  useEffect(() => {
    if (!revisionId) return undefined;
    let live = true;
    void (async () => {
      try {
        const detail = await publishApi.getRevision(projectId, revisionId);
        if (detail.cadFileId !== cadFileId || !detail.counts) return;
        const list = await publishApi.problems(projectId, revisionId);
        if (live) setPlaces(problemPlaces(list));
      } catch {
        // The drawing still shows; its errors are listed under «افتح المراجعة».
      }
    })();
    return () => {
      live = false;
    };
  }, [publishApi, projectId, revisionId, cadFileId]);

  const prepare = async () => {
    setRequesting(true);
    setError(null);
    try {
      const state = await api.requestView(projectId, cadFileId);
      if (state.status === 'ready') await open();
      else setPhase(state.status);
    } catch (failure) {
      setError(viewErrorKey(failure));
    } finally {
      setRequesting(false);
    }
  };

  const fit = useMemo(
    () => (scene && size ? fitTransform(scene.view.extents, size) : null),
    [scene, size],
  );
  const limits = useMemo(() => (fit ? scaleLimits(fit) : null), [fit]);
  const tf = custom ?? fit;
  const frame = useMemo(
    () => (scene && size && tf ? frameOf(scene, tf, size, hidden, places) : null),
    [scene, size, tf, hidden, places],
  );
  const gestures = useDrawingGestures({ tf, size, origin, limits, onChange: setCustom });

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height, x, y } = event.nativeEvent.layout;
    // The web reports a layout after every render: keep the same object when nothing moved.
    setSize((prev) =>
      prev && prev.width === width && prev.height === height ? prev : { width, height },
    );
    setOrigin((prev) => (prev.x === x && prev.y === y ? prev : { x, y }));
    area.current?.measureInWindow?.((pageX: number, pageY: number) => {
      if (Number.isFinite(pageX) && Number.isFinite(pageY)) {
        setOrigin((prev) => (prev.x === pageX && prev.y === pageY ? prev : { x: pageX, y: pageY }));
      }
    });
  };

  const zoom = (factor: number) => {
    if (tf && size && limits) {
      setCustom(zoomAt(tf, size, size.width / 2, size.height / 2, factor, limits));
    }
  };

  const goTo = (index: number) => {
    const place = places[index];
    if (!place || !scene || !size) return;
    setFocused(index);
    setCustom(focusTransform(place.x, place.y, scene.view.extents, size));
  };
  const step = (by: number) => {
    if (places.length === 0) return;
    const from = focused ?? (by > 0 ? -1 : 0);
    goTo((from + by + places.length) % places.length);
  };

  const toggleLayer = (index: number, shown: boolean) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (shown) next.delete(index);
      else next.add(index);
      return next;
    });
  const setLayers = (indexes: readonly number[], shown: boolean) =>
    setHidden((prev) => {
      const next = new Set(prev);
      for (const index of indexes) {
        if (shown) next.delete(index);
        else next.add(index);
      }
      return next;
    });

  const forward: IconName = locale === 'ar' ? 'chevronBack' : 'chevronForward';
  const back: IconName = locale === 'ar' ? 'chevronForward' : 'chevronBack';
  const matched = scene ? matchLayers(scene.view, query) : [];
  const focusedPlace = focused === null ? null : places[focused];

  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]} testID="drawing-viewer">
      {isFull ? null : (
        <View style={styles.header}>
          <Button
            variant="ghost"
            icon="chevronBack"
            label={t('mobileFinance.back')}
            onPress={() => leave(onBack)}
            testID="viewer-back"
          />
          <Text style={[styles.title, { color: theme.text }]}>{t('design.viewer.title')}</Text>
          <Text style={[ltrText, { color: theme.muted }]}>{fileName}</Text>
        </View>
      )}

      {phase === 'loading' ? (
        <Text style={[styles.note, { color: theme.muted }]}>{t('common.loading')}</Text>
      ) : null}
      {phase === 'error' && error ? (
        <View style={styles.note}>
          <Text style={{ color: theme.danger, fontWeight: '700' }} testID="viewer-error">
            {t(error)}
          </Text>
          <Button
            variant="outline"
            icon="refresh"
            label={t('mobileFinance.retry')}
            onPress={() => void open()}
          />
        </View>
      ) : null}
      {phase === 'none' || phase === 'failed' ? (
        <Card style={styles.card}>
          {phase === 'failed' ? (
            <Text style={{ color: theme.danger, fontWeight: '700' }}>
              {t('design.viewer.failed')}
            </Text>
          ) : null}
          {canWrite ? (
            <>
              <Text style={{ color: theme.text }}>{t('design.viewer.notPrepared')}</Text>
              <Button
                icon="layers"
                label={requesting ? t('design.viewer.preparing') : t('design.viewer.prepare')}
                busy={requesting}
                onPress={() => void prepare()}
                testID="viewer-prepare"
              />
            </>
          ) : (
            <Text style={{ color: theme.text }} testID="viewer-ask">
              {t('design.viewer.askForView')}
            </Text>
          )}
          {error ? (
            <Text style={{ color: theme.danger, fontWeight: '700' }} testID="viewer-error">
              {t(error)}
            </Text>
          ) : null}
        </Card>
      ) : null}
      {phase === 'queued' ? (
        <Text style={[styles.note, { color: theme.muted }]} testID="viewer-preparing">
          {t('design.viewer.preparing')}
        </Text>
      ) : null}
      {phase === 'loadingView' ? (
        <Text style={[styles.note, { color: theme.muted }]}>{t('design.viewer.loadingView')}</Text>
      ) : null}

      {phase === 'ready' && scene ? (
        <>
          {isFull ? null : (
            <View style={styles.toolbar}>
              <ToolIcon
                icon="plus"
                label={t('design.viewer.zoomIn')}
                onPress={() => zoom(ZOOM_STEP)}
                testID="viewer-zoom-in"
              />
              <ToolIcon
                icon="minus"
                label={t('design.viewer.zoomOut')}
                onPress={() => zoom(1 / ZOOM_STEP)}
                testID="viewer-zoom-out"
              />
              <ToolIcon
                icon="fit"
                label={t('design.viewer.fit')}
                onPress={() => setCustom(null)}
                testID="viewer-fit"
              />
              <ToolIcon
                icon="expand"
                label={t('mobileUx.fullscreen.enter')}
                onPress={() => {
                  setLayersOpen(false);
                  full.enter();
                }}
                testID="viewer-fullscreen"
              />
              <ToolIcon
                icon="layers"
                label={t('design.viewer.layers')}
                active={layersOpen}
                onPress={() => setLayersOpen((was) => !was)}
                testID="viewer-layers"
              />
              {places.length > 0 ? (
                <View style={styles.problemNav}>
                  <ToolIcon
                    icon={back}
                    label={t('mobileDrawings.viewer.previous')}
                    onPress={() => step(-1)}
                    testID="viewer-problem-previous"
                  />
                  <Text
                    style={{ color: theme.text, fontWeight: '700' }}
                    testID="viewer-problem-count"
                  >
                    {t('mobileDrawings.viewer.problemOf', {
                      n: focused === null ? '–' : ltr(focused + 1),
                      total: ltr(places.length),
                    })}
                  </Text>
                  <ToolIcon
                    icon={forward}
                    label={t('mobileDrawings.viewer.next')}
                    onPress={() => step(1)}
                    testID="viewer-problem-next"
                  />
                </View>
              ) : null}
            </View>
          )}
          {focusedPlace && !isFull ? (
            <Text
              style={[styles.note, { color: focusedPlace.blocking ? theme.danger : theme.warning }]}
              testID="viewer-problem-name"
            >
              {t(`design.problems.code.${focusedPlace.code}`)}
            </Text>
          ) : null}
          {scene.view.truncated && !isFull ? (
            <Text style={[styles.note, { color: theme.warning }]}>
              {t('design.viewer.truncated')}
            </Text>
          ) : null}
          <View style={styles.stage}>
            <View
              ref={area}
              style={StyleSheet.absoluteFill}
              onLayout={onLayout}
              testID="viewer-area"
              {...gestures.panHandlers}
            >
              {frame && size ? <DrawingCanvas frame={frame} size={size} focused={focused} /> : null}
            </View>
            {layersOpen ? (
              <View
                style={[
                  styles.layers,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
                testID="viewer-layer-panel"
              >
                <TextField
                  label={t('design.viewer.layerSearch')}
                  value={query}
                  onChangeText={setQuery}
                  testID="viewer-layer-search"
                />
                <View style={styles.row}>
                  <Button
                    variant="outline"
                    label={t('design.viewer.allOn')}
                    onPress={() => setLayers(matched, true)}
                    testID="viewer-layers-on"
                  />
                  <Button
                    variant="outline"
                    label={t('design.viewer.allOff')}
                    onPress={() => setLayers(matched, false)}
                    testID="viewer-layers-off"
                  />
                </View>
                <ScrollView style={styles.layerList} keyboardShouldPersistTaps="handled">
                  {matched.length === 0 ? (
                    <Text style={{ color: theme.muted }}>{t('design.viewer.noLayers')}</Text>
                  ) : null}
                  {matched.map((index) => {
                    const layer = scene.view.layers[index];
                    if (!layer) return null;
                    return (
                      <View key={`${index}-${layer.name}`} style={styles.layerRow}>
                        <Switch
                          value={!hidden.has(index)}
                          onValueChange={(shown) => toggleLayer(index, shown)}
                          testID={`viewer-layer-${index}`}
                        />
                        <View style={[styles.swatch, { backgroundColor: layer.color }]} />
                        <Text style={[ltrText, styles.layerName, { color: theme.text }]}>
                          {layer.name}
                        </Text>
                      </View>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}
            {isFull ? (
              <FullscreenControls
                onExit={full.exit}
                testID="viewer-fullscreen-exit"
                tools={[
                  {
                    icon: 'plus',
                    label: t('design.viewer.zoomIn'),
                    onPress: () => zoom(ZOOM_STEP),
                    testID: 'viewer-full-zoom-in',
                  },
                  {
                    icon: 'minus',
                    label: t('design.viewer.zoomOut'),
                    onPress: () => zoom(1 / ZOOM_STEP),
                    testID: 'viewer-full-zoom-out',
                  },
                  {
                    icon: 'fit',
                    label: t('design.viewer.fit'),
                    onPress: () => setCustom(null),
                    testID: 'viewer-full-fit',
                  },
                  ...(places.length > 0
                    ? [
                        {
                          icon: forward,
                          label: t('mobileDrawings.viewer.next'),
                          onPress: () => step(1),
                          testID: 'viewer-full-next',
                        },
                      ]
                    : []),
                ]}
              />
            ) : null}
          </View>
          {frame?.capped && !isFull ? (
            <Text style={[styles.note, { color: theme.muted }]} testID="viewer-capped">
              {t('mobileDrawings.viewer.capped')}
            </Text>
          ) : null}
          {places.length > 0 && !isFull ? (
            <Text style={[styles.note, { color: theme.muted }]}>
              {t('mobileDrawings.viewer.legend')}
            </Text>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

/** A round button with an icon; its name is read out and shown by the system on long press. */
function ToolIcon({
  icon,
  label,
  onPress,
  active = false,
  testID,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  active?: boolean;
  testID: string;
}) {
  const theme = useTheme();
  const fg = active ? theme.brandContrast : theme.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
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
      <Icon name={icon} size={20} color={fg} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { padding: spacing.md, gap: spacing.xs },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  note: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, gap: spacing.sm },
  card: { margin: spacing.md, gap: spacing.sm },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  problemNav: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  tool: {
    alignItems: 'center',
    justifyContent: 'center',
    width: minTouchTarget,
    height: minTouchTarget,
    borderWidth: 1,
    borderRadius: 999,
  },
  stage: { flex: 1, minHeight: 240, overflow: 'hidden' },
  layers: {
    position: 'absolute',
    top: spacing.sm,
    left: spacing.sm,
    right: spacing.sm,
    maxHeight: '80%',
    borderWidth: 1,
    borderRadius: 16,
    padding: spacing.md,
    gap: spacing.sm,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  layerList: { flexGrow: 0 },
  layerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget,
  },
  swatch: { width: 14, height: 14, borderRadius: 3 },
  layerName: { flexShrink: 1 },
});
