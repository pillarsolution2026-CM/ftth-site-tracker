import { StyleSheet, Text, View } from 'react-native';
import { ltr } from '@ftth/i18n';
import type { ShownStage } from '@ftth/shared';
import { radius, spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { useTheme } from '../../../shared/ui/theme';
import { STEP_MARK, leftOf } from '../model/element-state';

interface StageChecklistProps {
  civil: ShownStage | null;
  installation: ShownStage | null;
  /** The name of the element a step is on («Box 1 (1-4/1)»), shown beside the step. */
  nameOf(elementId: string): string;
}

/**
 * «المتبقي» (ADR-097): the steps of the civil and installation stages with ✓ done, ⏳ done and
 * waiting for review, ○ still open, and what is left in metres or pieces. A mark and a word go
 * together, never colour alone.
 */
export function StageChecklist({ civil, installation, nameOf }: StageChecklistProps) {
  const { t } = useI18n();
  const theme = useTheme();
  if (civil === null && installation === null) return null;
  // Installations are never finished before civil (ADR-097): said once, under the open civil.
  const afterCivil = civil !== null && !civil.finished && installation !== null;
  return (
    <View style={styles.root} testID="stage-checklist">
      <Text style={[styles.title, { color: theme.text }]}>{t('builtDrawing.check.title')}</Text>
      {(['civil', 'installation'] as const).map((stage) => {
        const shown = stage === 'civil' ? civil : installation;
        if (shown === null) return null;
        const waiting = shown.steps.some((step) => step.look === 'waiting');
        return (
          <View
            key={stage}
            style={[styles.stage, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
            testID={`stage-${stage}`}
          >
            <Text style={[styles.stageTitle, { color: theme.text }]}>
              {t(`builtDrawing.check.${stage}`)}
              {' · '}
              {shown.finished
                ? waiting
                  ? `${STEP_MARK.waiting} ${t('builtDrawing.check.doneWaiting')}`
                  : `${STEP_MARK.done} ${t('builtDrawing.check.done')}`
                : `${STEP_MARK.open} ${t('builtDrawing.check.open')}`}
            </Text>
            {shown.steps.map((step, index) => {
              const left = leftOf(step);
              return (
                <View
                  key={`${step.step}-${step.elementId}-${index}`}
                  style={styles.step}
                  testID={`step-${stage}-${step.step}`}
                >
                  <Text style={[styles.mark, { color: theme.text }]}>{STEP_MARK[step.look]}</Text>
                  <View style={styles.stepText}>
                    <Text style={{ color: theme.text, fontWeight: '600' }}>
                      {t(`builtDrawing.check.step.${step.step}`)}
                    </Text>
                    <Text style={{ color: theme.muted, fontSize: typography.size.sm }}>
                      {nameOf(step.elementId)}
                      {left ? ` · ${t(left.key, { value: ltr(left.value) })}` : ''}
                    </Text>
                  </View>
                </View>
              );
            })}
            {stage === 'installation' && afterCivil ? (
              <Text style={{ color: theme.muted }} testID="after-civil">
                {t('builtDrawing.check.afterCivil')}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.sm },
  title: { fontSize: typography.size.lg, fontWeight: '800' },
  stage: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  stageTitle: { fontWeight: '800' },
  step: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  mark: { width: 24, fontSize: typography.size.lg, textAlign: 'center' },
  stepText: { flex: 1, minWidth: 0 },
});
