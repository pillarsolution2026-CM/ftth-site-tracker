import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Polyline as SvgPolyline, Text as SvgText } from 'react-native-svg';
import { ltr } from '@ftth/i18n';
import type { LinePart, ProjectXY } from '@ftth/shared';
import { cadPalette, minTouchTarget, radius, spacing, typography } from '@ftth/ui-tokens';
import type { Polyline } from '@ftth/geo';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { useTheme } from '../../../shared/ui/theme';
import { CadBackground } from '../../cad/components/CadBackground';
import { useViewportGestures } from '../../cad/hooks/useViewportGestures';
import { fitBounds, toScreen, toWorld, type Viewport } from '../../cad/model/viewport';
import type { DrawingScene } from '../../drawings/model/drawing-viewer';
import {
  NO_PROGRESS,
  tapPart,
  type PartKind,
  type PickerProgress,
  type ShownPart,
  type TapProblem,
} from '../model/part-picker';

export interface ExecutedPartPickerProps {
  /** The route as the picture draws it (`routeLineOf`, else the route's own line of the bundle). */
  line: Polyline | null;
  /** Stretches already executed for the line(s) this part covers: shown with the word. */
  executed: readonly (readonly ProjectXY[])[];
  /** The choices offered, the first one is the most likely. */
  kinds: readonly PartKind[];
  part: LinePart | null;
  /** The part on the drawing (ends, stretch, length); null while nothing is marked. */
  shown: ShownPart | null;
  onChange(part: LinePart | null): void;
  /** The drawing under the route (the background the site map uses); null without it. */
  scene: DrawingScene | null;
  testIdPrefix?: string;
}

const MAP_HEIGHT = 280;

const KIND_KEY = {
  whole: 'executedPart.whole',
  between: 'executedPart.between',
  point: 'executedPart.point',
} as const;

/**
 * Marking «الجزء المنفّذ» of a route (ADR-097): «المسار كله» is one tap; «جزء منه» and «مكان واحد»
 * open the route over the drawing, where two taps (or one) mark the part. The picture takes the
 * site map's pinch and pan; a tap snaps to the route within a fingertip at the present zoom. The
 * length shown for the part is information only: it never fills or changes a quantity.
 */
export function ExecutedPartPicker({
  line,
  executed,
  kinds,
  part,
  shown,
  onChange,
  scene,
  testIdPrefix = 'part',
}: ExecutedPartPickerProps) {
  const { t } = useI18n();
  const theme = useTheme();
  const [kind, setKind] = useState<PartKind | null>(part?.kind ?? null);
  const [progress, setProgress] = useState<PickerProgress>(NO_PROGRESS);
  const [problem, setProblem] = useState<TapProblem | null>(null);
  // A part set from outside (another line's picker, «استخدام الجزء المشترك») follows.
  useEffect(() => {
    if (part !== null) setKind(part.kind);
  }, [part]);

  const choose = (next: PartKind) => {
    setKind(next);
    setProgress(NO_PROGRESS);
    setProblem(null);
    if (next === 'whole') onChange({ kind: 'whole' });
    else if (part !== null && part.kind !== next) onChange(null);
    else if (part?.kind === next) onChange(part);
  };
  const again = () => {
    setProgress(NO_PROGRESS);
    setProblem(null);
    onChange(null);
  };

  // ---- the picture ----
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const area = useRef<ComponentRef<typeof View>>(null);
  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height, x, y } = event.nativeEvent.layout;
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
  const bounds = useMemo(() => {
    if (line === null || line.length === 0) return null;
    const xs = line.map((p) => p.x);
    const ys = line.map((p) => p.y);
    return {
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys),
    };
  }, [line]);
  const mapOn = kind === 'between' || kind === 'point';
  // Fitted once per route and size; a pinch or pan after that is the supervisor's.
  const fitted = useRef<{ line: Polyline | null; width: number; height: number } | null>(null);
  useEffect(() => {
    if (!mapOn || !size || !bounds) return;
    const held = fitted.current;
    if (held && held.line === line && held.width === size.width && held.height === size.height) {
      return;
    }
    fitted.current = { line, width: size.width, height: size.height };
    setViewport(fitBounds(bounds, size.width, size.height, 32));
  }, [mapOn, size, bounds, line]);

  const latest = useRef({ line, viewport, kind, progress });
  latest.current = { line, viewport, kind, progress };
  const onTap = useCallback(
    (x: number, y: number) => {
      const { line: route, viewport: vp, kind: chosen, progress: current } = latest.current;
      if (!route || !vp || (chosen !== 'between' && chosen !== 'point')) return;
      const outcome = tapPart(route, chosen, current, toWorld(vp, x, y), vp.metresPerPixel);
      setProgress(outcome.progress);
      setProblem(outcome.problem);
      if (outcome.part !== null) onChange(outcome.part);
    },
    [onChange],
  );
  const gestures = useViewportGestures(viewport, setViewport, origin, { onTap });

  const palette = cadPalette[theme.dark ? 'night' : 'day'];
  const hint =
    kind === 'point'
      ? t('executedPart.pickPlace')
      : progress.first === null
        ? t('executedPart.pickFirst')
        : t('executedPart.pickLast');
  const markedEnds: readonly ProjectXY[] =
    progress.first !== null ? [progress.first] : part !== null && shown !== null ? shown.ends : [];
  const done = part !== null;

  return (
    <View style={styles.root} testID={`${testIdPrefix}-picker`}>
      <View style={styles.kinds} accessibilityRole="radiogroup">
        {kinds.map((option) => {
          const selected = kind === option;
          return (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => choose(option)}
              style={[
                styles.kind,
                {
                  borderColor: selected ? theme.brand : theme.border,
                  backgroundColor: selected ? theme.brandSoft : theme.surface,
                },
              ]}
              testID={`${testIdPrefix}-kind-${option}`}
            >
              <Text
                style={{
                  color: theme.text,
                  fontWeight: selected ? '800' : '600',
                  fontSize: typography.size.md,
                }}
              >
                {selected ? '✓ ' : ''}
                {t(KIND_KEY[option])}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {mapOn ? (
        <>
          <Text style={{ color: theme.text }} testID={`${testIdPrefix}-hint`}>
            {done ? t('executedPart.map') : hint}
          </Text>
          <View
            ref={area}
            onLayout={onLayout}
            accessibilityLabel={t('executedPart.map')}
            style={[styles.map, { backgroundColor: palette.background, borderColor: theme.border }]}
            testID={`${testIdPrefix}-map`}
            {...gestures.panHandlers}
          >
            {viewport && scene ? (
              <CadBackground
                scene={scene}
                viewport={viewport}
                mode={theme.dark ? 'night' : 'day'}
              />
            ) : null}
            {viewport && line ? (
              <PartOverlay
                viewport={viewport}
                line={line}
                executed={executed}
                shown={shown}
                ends={markedEnds}
                doneWord={t('executedPart.done')}
                routeColor={palette.route}
                partColor={palette.asbuilt}
                executedColor={palette.asbuiltPending}
                textColor={palette.text}
                background={palette.background}
                testIdPrefix={testIdPrefix}
              />
            ) : null}
          </View>
        </>
      ) : null}

      {problem !== null ? (
        <Text
          accessibilityRole="alert"
          style={{ color: theme.danger }}
          testID={`${testIdPrefix}-problem`}
        >
          {problem === 'tooFar' ? t('executedPart.tooFar') : t('executedPart.samePoint')}
        </Text>
      ) : null}

      {mapOn && (done || progress.first !== null) ? (
        <View style={styles.summary}>
          <Text style={{ color: theme.text, flexShrink: 1 }} testID={`${testIdPrefix}-summary`}>
            {part?.kind === 'between' && shown
              ? `1 ${t('executedPart.first')} · 2 ${t('executedPart.last')}`
              : part?.kind === 'point'
                ? `1 ${t('executedPart.point')}`
                : `1 ${t('executedPart.first')}`}
            {shown && part?.kind === 'between'
              ? ` · ${t('executedPart.lengthOnDrawing', { length: ltr(shown.lengthM.toFixed(1)) })}`
              : ''}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={again}
            style={[styles.again, { borderColor: theme.border }]}
            testID={`${testIdPrefix}-again`}
          >
            <Text style={{ color: theme.text, fontWeight: '700' }}>{t('executedPart.again')}</Text>
          </Pressable>
        </View>
      ) : null}
      {kind === 'whole' && shown ? (
        <Text style={{ color: theme.muted }} testID={`${testIdPrefix}-summary`}>
          {t('executedPart.lengthOnDrawing', { length: ltr(shown.lengthM.toFixed(1)) })}
        </Text>
      ) : null}
    </View>
  );
}

function PartOverlay({
  viewport,
  line,
  executed,
  shown,
  ends,
  doneWord,
  routeColor,
  partColor,
  executedColor,
  textColor,
  background,
  testIdPrefix,
}: {
  viewport: Viewport;
  line: Polyline;
  executed: readonly (readonly ProjectXY[])[];
  shown: ShownPart | null;
  ends: readonly ProjectXY[];
  doneWord: string;
  routeColor: string;
  partColor: string;
  executedColor: string;
  textColor: string;
  background: string;
  testIdPrefix: string;
}) {
  const pointsOf = (points: readonly ProjectXY[]) =>
    points
      .map(([x, y]) => {
        const { sx, sy } = toScreen(viewport, x, y);
        return `${sx.toFixed(1)},${sy.toFixed(1)}`;
      })
      .join(' ');
  return (
    <Svg
      width={viewport.widthPx}
      height={viewport.heightPx}
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    >
      <SvgPolyline
        points={pointsOf(line.map(({ x, y }): ProjectXY => [x, y]))}
        stroke={routeColor}
        strokeWidth={2}
        strokeDasharray="8 4"
        fill="none"
        testID={`${testIdPrefix}-route`}
      />
      {executed.map((stretch, index) => {
        const middle = stretch[Math.floor(stretch.length / 2)];
        const at = middle ? toScreen(viewport, middle[0], middle[1]) : null;
        return [
          <SvgPolyline
            key={`executed-${index}`}
            points={pointsOf(stretch)}
            stroke={executedColor}
            strokeWidth={5}
            fill="none"
            testID={`${testIdPrefix}-executed-${index}`}
          />,
          at ? (
            <SvgText
              key={`executed-word-${index}`}
              x={at.sx}
              y={at.sy - 8}
              fill={textColor}
              fontSize={13}
              textAnchor="middle"
              testID={`${testIdPrefix}-executed-word-${index}`}
            >
              {doneWord}
            </SvgText>
          ) : null,
        ];
      })}
      {shown?.points ? (
        <SvgPolyline
          points={pointsOf(shown.points)}
          stroke={partColor}
          strokeWidth={7}
          strokeLinecap="round"
          fill="none"
          testID={`${testIdPrefix}-marked`}
        />
      ) : null}
      {ends.map(([x, y], index) => {
        const { sx, sy } = toScreen(viewport, x, y);
        return [
          <Circle
            key={`end-${index}`}
            cx={sx}
            cy={sy}
            r={13}
            fill={partColor}
            stroke={background}
            strokeWidth={2}
          />,
          <SvgText
            key={`end-n-${index}`}
            x={sx}
            y={sy + 5}
            fill={background}
            fontSize={15}
            fontWeight="bold"
            textAnchor="middle"
            testID={`${testIdPrefix}-end-${index + 1}`}
          >
            {String(index + 1)}
          </SvgText>,
        ];
      })}
    </Svg>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.sm },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  kind: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing.lg,
    borderWidth: 2,
    borderRadius: radius.lg,
    justifyContent: 'center',
  },
  map: { height: MAP_HEIGHT, borderWidth: 1, borderRadius: radius.lg, overflow: 'hidden' },
  summary: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  again: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.lg,
    justifyContent: 'center',
  },
});
