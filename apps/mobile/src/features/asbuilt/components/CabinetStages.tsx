import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ltr } from '@ftth/i18n';
import type { DrawingState } from '@ftth/shared';
import { minTouchTarget, radius, spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { useTheme } from '../../../shared/ui/theme';
import { cabinetOf, stepKey, type CabinetStageRow } from '../model/element-panel';

interface CabinetStagesProps {
  state: DrawingState;
  elementId: string;
  /** The name of an element for a list; a touch on what holds a stage takes the map to it. */
  nameOf(elementId: string): string;
  onShow(elementId: string): void;
}

/**
 * A cabinet's two stages (ADR-097, part 4): ready, finished and waiting for review, or N left, and
 * what holds each. A touch on a holding element (44 px) takes the map to that element. Shown only
 * for the cabinet's own symbol.
 */
export function CabinetStages({ state, elementId, nameOf, onShow }: CabinetStagesProps) {
  const { t } = useI18n();
  const theme = useTheme();
  const cabinet = cabinetOf(state, elementId);
  if (cabinet === null) return null;
  const stage = (title: string, row: CabinetStageRow, id: string) => (
    <View style={styles.stage} testID={`cabinet-${id}`}>
      <Text style={{ color: theme.text }}>
        <Text style={styles.bold}>{title}: </Text>
        {row.icon} {t(row.key, { count: ltr(row.count) })}
      </Text>
      {row.holding.map((hold) => (
        <Pressable
          key={`${hold.elementId}:${hold.step}`}
          accessibilityRole="button"
          onPress={() => onShow(hold.elementId)}
          style={[styles.hold, { borderColor: theme.border }]}
          testID={`hold-${id}-${hold.elementId}`}
        >
          <Text style={{ color: theme.brand, textDecorationLine: 'underline' }}>
            {nameOf(hold.elementId)}
            {' — '}
            {hold.step === null ? t('builtDrawing.cabinets.reviewLeft') : t(stepKey(hold.step))}
            {hold.left !== null ? ` · ${ltr(hold.left)}` : ''}
          </Text>
        </Pressable>
      ))}
    </View>
  );
  return (
    <View
      style={[styles.root, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
      testID="cabinet-stages"
    >
      <Text style={[styles.title, { color: theme.text }]}>
        {t('builtDrawing.cabinets.title')} · {ltr(cabinet.name)}
      </Text>
      {stage(t('builtDrawing.check.civil'), cabinet.civil, 'civil')}
      {stage(t('builtDrawing.check.installation'), cabinet.installation, 'installation')}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  title: { fontSize: typography.size.md, fontWeight: '800' },
  stage: { gap: spacing.xs },
  bold: { fontWeight: '700' },
  hold: {
    minHeight: minTouchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
});
