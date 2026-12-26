import { memo } from 'react';
import Svg, { Circle, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import type { FeatureType, OfflineFeature } from '@ftth/shared';
import { cadPalette, type CadMode } from '@ftth/ui-tokens';
import { labelCandidates, LABEL_OFFSET_X, LABEL_OFFSET_Y, placeLabels } from '../model/site-map';
import { toScreen, visibleFeatures, type Viewport } from '../model/viewport';

interface CadCanvasProps {
  features: readonly OfflineFeature[];
  viewport: Viewport;
  visible: ReadonlySet<FeatureType>;
  mode: CadMode;
  selectedId: string | null;
  /** Features with at least one update; drawn with a marker (never colour alone). */
  updatedIds: ReadonlySet<string>;
  /**
   * The drawing itself is drawn underneath (owner 2026-12-20): no background of its own, thinner
   * marks and no code labels (the drawing has its own texts).
   */
  overDrawing?: boolean;
  /**
   * The As-Built scene draws the elements itself (ADR-097): only the picked one is outlined here,
   * so a tap still shows what was picked and nothing is drawn twice.
   */
  onlySelected?: boolean;
}

const POINT_RADIUS = 7;

/** Network features in project-CRS metres drawn as vectors; selection is by tapping. */
export const CadCanvas = memo(function CadCanvas({
  features,
  viewport,
  visible,
  mode,
  selectedId,
  updatedIds,
  overDrawing = false,
  onlySelected = false,
}: CadCanvasProps) {
  const palette = cadPalette[mode];
  const inView = visibleFeatures(features, viewport, visible);
  const shown = onlySelected ? inView.filter((feature) => feature.id === selectedId) : inView;
  // Codes that would pile on each other (a whole drawing at once) are left out; the selected one
  // always shows.
  const labelled = overDrawing
    ? null
    : placeLabels(
        labelCandidates(shown, viewport),
        viewport.widthPx,
        viewport.heightPx,
        selectedId,
      );
  return (
    <Svg width={viewport.widthPx} height={viewport.heightPx} testID="cad-canvas">
      {overDrawing ? null : (
        <Rect width={viewport.widthPx} height={viewport.heightPx} fill={palette.background} />
      )}
      {shown.map((feature) => {
        const color = palette[feature.type];
        const selected = feature.id === selectedId;
        if (feature.geometry.type === 'LineString') {
          const points = feature.geometry.coordinates
            .map(([x, y]) => {
              const { sx, sy } = toScreen(viewport, x, y);
              return `${sx.toFixed(1)},${sy.toFixed(1)}`;
            })
            .join(' ');
          return (
            <Polyline
              key={feature.id}
              testID={`feature-${feature.id}`}
              points={points}
              stroke={color}
              strokeWidth={selected ? 5 : overDrawing ? 1.5 : 2.5}
              strokeDasharray={updatedIds.has(feature.id) ? undefined : '8 4'}
              fill="none"
            />
          );
        }
        const [x, y] = feature.geometry.coordinates;
        const { sx, sy } = toScreen(viewport, x, y);
        return [
          <Circle
            key={feature.id}
            testID={`feature-${feature.id}`}
            cx={sx}
            cy={sy}
            r={selected ? POINT_RADIUS + 3 : overDrawing ? POINT_RADIUS - 2 : POINT_RADIUS}
            stroke={color}
            strokeWidth={overDrawing && !selected ? 1.5 : 2.5}
            fill={updatedIds.has(feature.id) ? color : 'none'}
          />,
          feature.code && labelled?.has(feature.id) ? (
            <SvgText
              key={`${feature.id}-code`}
              x={sx + LABEL_OFFSET_X}
              y={sy + LABEL_OFFSET_Y}
              fill={palette.text}
              fontSize={13}
            >
              {feature.code}
            </SvgText>
          ) : null,
        ];
      })}
    </Svg>
  );
});
