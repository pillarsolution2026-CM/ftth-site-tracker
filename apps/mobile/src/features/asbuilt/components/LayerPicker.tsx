import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { DrawingLayer, FeatureType } from '@ftth/shared';
import { minTouchTarget, spacing } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { useTheme } from '../../../shared/ui/theme';

interface LayerPickerProps {
  /** The new element the layer is for. */
  elementId: string;
  featureType: FeatureType;
  /** The drawing's layers of that type; the screen shows the picker only when there are two or more. */
  layers: readonly DrawingLayer[];
  /** The layer chosen (or the only one); null = not chosen yet. */
  chosen: string | null;
  accent: string;
  onAccent: string;
  onChoose(layer: string): void;
}

/**
 * «الطبقة» of a new element (ADR-097): the drawing's layers that draw this type, one tap each
 * (44 px). A selected layer shows a ✓ and the screen says to choose until one is. A route layer
 * names its number of ways.
 */
export function LayerPicker({
  elementId,
  featureType,
  layers,
  chosen,
  accent,
  onAccent,
  onChoose,
}: LayerPickerProps) {
  const { t } = useI18n();
  const theme = useTheme();
  return (
    <View style={styles.root} testID={`layers-${elementId}`}>
      <Text style={{ color: theme.text, fontWeight: '700' }}>
        {t('elementChange.layer')} · {t(`featureType.${featureType}`)}
      </Text>
      {chosen === null ? (
        <Text style={{ color: theme.danger }} testID={`layers-${elementId}-choose`}>
          {t('elementChange.chooseLayer')}
        </Text>
      ) : null}
      <View style={styles.row}>
        {layers.map((layer) => {
          const selected = chosen === layer.layer;
          return (
            <Pressable
              key={layer.layer}
              testID={`layer-${elementId}-${layer.layer}`}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => onChoose(layer.layer)}
              style={[
                styles.option,
                {
                  borderColor: selected ? accent : theme.border,
                  backgroundColor: selected ? accent : theme.surfaceAlt,
                },
              ]}
            >
              <Text
                style={{
                  color: selected ? onAccent : theme.text,
                  fontWeight: '600',
                  writingDirection: 'ltr',
                }}
              >
                {selected ? '✓ ' : ''}
                {layer.type === 'route' && layer.ways !== null
                  ? t('elementChange.layerRoute', { layer: layer.layer, ways: String(layer.ways) })
                  : layer.layer}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.xs },
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' },
  option: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: 999,
    justifyContent: 'center',
  },
});
