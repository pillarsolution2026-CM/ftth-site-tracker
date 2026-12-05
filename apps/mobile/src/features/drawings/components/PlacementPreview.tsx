import { View } from 'react-native';
import Svg, { Circle, G, Line, Polyline, Rect } from 'react-native-svg';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { useTheme } from '../../../shared/ui/theme';
import type { PreviewShape } from '../model/placement';

const SIZE = 320;
const PAD = 12;

/**
 * The drawing as it will sit after the placement (ADR-035 preview), in the project's metres with
 * north up: route lines, items, and for each control point where the drawing puts it (circle),
 * where it should be (square) and the error between them. No base map on the phone.
 */
export function PlacementPreview({ shape }: { shape: PreviewShape }) {
  const theme = useTheme();
  const { t } = useI18n();
  const bounds = shape.bounds;
  if (!bounds) return null;
  const spanX = Math.max(bounds.maxX - bounds.minX, 1);
  const spanY = Math.max(bounds.maxY - bounds.minY, 1);
  const k = (SIZE - 2 * PAD) / Math.max(spanX, spanY);
  const sx = (x: number) => PAD + (x - bounds.minX) * k;
  const sy = (y: number) => SIZE - PAD - (y - bounds.minY) * k;
  return (
    <View accessibilityLabel={t('mobileDrawings.preview')} testID="placement-preview">
      <Svg width={SIZE} height={SIZE}>
        <Rect x={0} y={0} width={SIZE} height={SIZE} fill={theme.surfaceAlt} />
        {shape.routes.map((line, index) => (
          <Polyline
            key={`r${String(index)}`}
            points={line.map((p) => `${String(sx(p.x))},${String(sy(p.y))}`).join(' ')}
            fill="none"
            stroke={theme.brand}
            strokeWidth={1}
          />
        ))}
        {shape.items.map((item, index) => (
          <Circle
            key={`i${String(index)}`}
            cx={sx(item.point.x)}
            cy={sy(item.point.y)}
            r={2}
            fill={theme.muted}
          />
        ))}
        {shape.controls.map((c) => {
          const color = c.excluded ? theme.muted : c.outlier ? theme.danger : theme.success;
          return (
            <G key={c.id}>
              <Line
                x1={sx(c.placed.x)}
                y1={sy(c.placed.y)}
                x2={sx(c.target.x)}
                y2={sy(c.target.y)}
                stroke={color}
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
              <Circle
                cx={sx(c.placed.x)}
                cy={sy(c.placed.y)}
                r={5}
                fill="none"
                stroke={color}
                strokeWidth={2}
              />
              <Rect
                x={sx(c.target.x) - 4}
                y={sy(c.target.y) - 4}
                width={8}
                height={8}
                fill={color}
              />
            </G>
          );
        })}
      </Svg>
    </View>
  );
}
