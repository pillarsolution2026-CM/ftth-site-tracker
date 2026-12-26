import { StyleSheet, Text, View } from 'react-native';
import { ltr } from '@ftth/i18n';
import type { DrawingState } from '@ftth/shared';
import { radius, spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Pill } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import { factsOf } from '../model/element-panel';

/**
 * What the drawing says about the picked element (ADR-097, part 4): its state badges (each a word
 * with a mark), the texts above and below its line, the design's, and the work recorded on it with
 * the ⏳ of what waits for review.
 */
export function ElementFacts({ state, elementId }: { state: DrawingState; elementId: string }) {
  const { t } = useI18n();
  const theme = useTheme();
  const facts = factsOf(state, elementId);
  if (facts === null) return null;
  const lines = [
    ...facts.above.map((text) => ({ text, muted: false })),
    ...facts.below.map((text) => ({ text, muted: false })),
    ...facts.plan.map((text) => ({ text, muted: true })),
  ];
  if (facts.badges.length === 0 && lines.length === 0 && facts.items.length === 0) return null;
  return (
    <View style={styles.root} testID="element-facts">
      {facts.badges.length > 0 ? (
        <View style={styles.badges}>
          {facts.badges.map((badge) => (
            <Pill
              key={badge.key}
              tone={
                badge.key.endsWith('waiting') || badge.key.endsWith('unsent')
                  ? 'warning'
                  : 'neutral'
              }
              label={`${badge.icon} ${t(badge.key)}`}
              testID={`fact-badge-${badge.key.split('.').pop()}`}
            />
          ))}
        </View>
      ) : null}
      {lines.length > 0 ? (
        <View
          style={[styles.texts, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
          testID="element-texts"
        >
          {lines.map((line, index) => (
            <Text
              key={`${index}-${line.text}`}
              style={{ color: line.muted ? theme.muted : theme.text, writingDirection: 'ltr' }}
            >
              {line.text}
            </Text>
          ))}
        </View>
      ) : null}
      {facts.items.length > 0 ? (
        <View style={styles.items} testID="element-items">
          <Text style={[styles.title, { color: theme.text }]}>{t('builtDrawing.panel.items')}</Text>
          {facts.items.map((item) => (
            <Text key={item.key} style={{ color: theme.text }} testID={`fact-item-${item.key}`}>
              {item.waiting ? '⏳ ' : '✓ '}
              {ltr(item.text)}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.sm },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  texts: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: 2 },
  items: { gap: 2 },
  title: { fontSize: typography.size.md, fontWeight: '800' },
});
