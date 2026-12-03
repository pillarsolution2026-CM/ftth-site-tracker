import { useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Polygon, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { spacing, typography } from '@ftth/ui-tokens';
import type { AsBuiltEditDetail, AsBuiltGeometry } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { useTheme } from '../../../shared/ui/theme';
import {
  bboxOf,
  fitTransform,
  lengthDifferenceText,
  polylinePoints,
  scaleBar,
  type ViewTransform,
} from '../model/comparison-drawing';

const HEIGHT = 260;
const PADDING = 28;

type Layer = 'design' | 'current' | 'proposed';

function Shape({
  layer,
  geometry,
  transform,
  stroke,
  surface,
}: {
  layer: Layer;
  geometry: AsBuiltGeometry;
  transform: ViewTransform;
  stroke: string;
  surface: string;
}) {
  if (geometry.type === 'Point') {
    const [x, y] = transform.project(geometry.coordinates);
    const common = { fill: surface, stroke, strokeWidth: 3 };
    if (layer === 'design') return <Rect x={x - 7} y={y - 7} width={14} height={14} {...common} />;
    if (layer === 'current') return <Circle cx={x} cy={y} r={7} {...common} />;
    return (
      <Polygon points={`${x},${y - 9} ${x + 9},${y} ${x},${y + 9} ${x - 9},${y}`} {...common} />
    );
  }
  return (
    <Polyline
      points={polylinePoints(geometry.coordinates, transform)}
      fill="none"
      stroke={stroke}
      strokeWidth={layer === 'proposed' ? 4 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(layer === 'design' ? { strokeDasharray: '8 6' } : {})}
    />
  );
}

/**
 * The As-Built comparison on the phone (ADR-074 part 1): the design (dashed, squares), the state
 * approved now (thin, circles) and the supervisor's proposal (thick, diamonds), in project-CRS
 * metres with north up, as on the web. A map is never mirrored in RTL. Lengths are the server's.
 */
export function ComparisonDrawing({ detail }: { detail: AsBuiltEditDetail }) {
  const { t } = useI18n();
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const stroke: Record<Layer, string> = {
    design: theme.text,
    current: theme.success,
    proposed: theme.brand,
  };
  const layers: [Layer, AsBuiltGeometry | null][] = [
    ['design', detail.design?.geometry ?? null],
    ['current', detail.current?.geometry ?? null],
    ['proposed', detail.edit.geometry],
  ];
  const box = bboxOf(layers.map(([, geometry]) => geometry));
  const difference = lengthDifferenceText(detail.design?.lengthM ?? null, detail.edit.lengthM);
  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);

  if (!box) {
    return <Text style={{ color: theme.muted }}>{t('asbuiltReview.detail.noGeometry')}</Text>;
  }
  const transform = width > 0 ? fitTransform(box, width, HEIGHT, PADDING) : null;
  const bar = transform ? scaleBar(transform.scale, Math.min(160, width / 2)) : null;
  return (
    <View style={styles.root} testID="comparison-drawing">
      <View
        onLayout={onLayout}
        style={[styles.frame, { borderColor: theme.border, backgroundColor: theme.surface }]}
        accessibilityLabel={t('asbuiltReview.drawing.label')}
      >
        {transform ? (
          <Svg width={width} height={HEIGHT}>
            {layers.map(([layer, geometry]) =>
              geometry ? (
                <Shape
                  key={layer}
                  layer={layer}
                  geometry={geometry}
                  transform={transform}
                  stroke={stroke[layer]}
                  surface={theme.surface}
                />
              ) : null,
            )}
            {bar && bar.metres > 0 ? (
              <>
                <Line
                  x1={PADDING}
                  x2={PADDING + bar.px}
                  y1={HEIGHT - 12}
                  y2={HEIGHT - 12}
                  stroke={theme.text}
                  strokeWidth={3}
                />
                <SvgText x={PADDING} y={HEIGHT - 18} fontSize={12} fill={theme.text}>
                  {`${bar.metres} m`}
                </SvgText>
              </>
            ) : null}
          </Svg>
        ) : (
          <View style={{ height: HEIGHT }} />
        )}
      </View>
      <Text style={[styles.small, { color: theme.muted }]}>
        {t('asbuiltReview.legend.design')} · {t('asbuiltReview.legend.current')} ·{' '}
        {t('asbuiltReview.legend.proposed')}
      </Text>
      <Text style={[styles.small, { color: theme.muted }]}>{t('asbuiltReview.legend.point')}</Text>
      {detail.design === null ? (
        <Text style={{ color: theme.muted }}>{t('asbuiltReview.detail.noDesign')}</Text>
      ) : detail.design.code ? (
        <Text style={{ color: theme.text }}>
          {t('asbuiltReview.detail.code')}: {detail.design.code}
        </Text>
      ) : null}
      {detail.design?.lengthM ? (
        <Text style={{ color: theme.text }} testID="comparison-design-length">
          {t('asbuiltReview.detail.designLength')}: {detail.design.lengthM} m
        </Text>
      ) : null}
      {difference !== null ? (
        <Text style={{ color: theme.text, fontWeight: '700' }} testID="comparison-difference">
          {t('asbuiltReview.detail.difference')}: {difference} m
        </Text>
      ) : null}
      <Text style={[styles.small, { color: theme.muted }]}>
        {t('asbuiltReview.detail.crs', { epsg: detail.crsEpsg })}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.xs },
  frame: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  small: { fontSize: typography.size.sm },
});
