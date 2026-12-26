import { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { ltr } from '@ftth/i18n';
import type { DrawingState, DrawingStateSource, ElementStage } from '@ftth/shared';
import { minTouchTarget, spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../shared/ui/theme';
import { tickChoices, tickOf } from '../model/element-state';

export interface ElementFinishProps {
  state: DrawingState;
  source: DrawingStateSource;
  elementId: string;
  /** Queues the choice on the device (`element_state.set`); it is sent when the network is there. */
  onTick(input: { stage: ElementStage; finished: boolean; sharedDig?: boolean }): Promise<void>;
}

/**
 * «هل اكتمل؟» (ADR-097): the supervisor says the civil or installations of an element are finished
 * once everything else is recorded (the button waits for it), and may take it back. A route's civil
 * also asks «الحفر مشترك مع مسار آخر». Saved on the device at once, sent when online.
 */
export function ElementFinish({ state, source, elementId, onTick }: ElementFinishProps) {
  const { t } = useI18n();
  const theme = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const element = state.elements.get(elementId);
  const choices = tickChoices(state, elementId);
  const isRoute = element?.type === 'route';
  // A route is asked about its shared digging even where it takes no tick (a single of a Secondary).
  if (element === undefined || element.cancelled === 'yes' || (choices.length === 0 && !isRoute)) {
    return null;
  }
  const sharedDig = tickOf(source, elementId, 'civil')?.sharedDig ?? false;

  const run = async (key: string, input: Parameters<typeof onTick>[0]) => {
    setBusy(key);
    setSaved(false);
    try {
      await onTick(input);
      setSaved(true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.root} testID="element-finish">
      <Text style={[styles.title, { color: theme.text }]}>{t('elementFinish.title')}</Text>
      {choices.map((choice) => {
        const tick = tickOf(source, elementId, choice.stage);
        return (
          <View key={choice.stage} style={styles.choice} testID={`finish-${choice.stage}`}>
            {choice.finished ? (
              <>
                <Text style={{ color: theme.text, fontWeight: '700' }}>
                  ✓ {t(`elementFinish.${choice.stage}`)}
                  {tick && tick.byName !== ''
                    ? ` · ${t('elementFinish.by', { name: tick.byName, time: ltr(tick.at.slice(0, 10)) })}`
                    : ''}
                </Text>
                <Button
                  variant="outline"
                  label={t('elementFinish.undo')}
                  busy={busy === choice.stage}
                  onPress={() => void run(choice.stage, { stage: choice.stage, finished: false })}
                  testID={`undo-${choice.stage}`}
                />
              </>
            ) : (
              <>
                <Button
                  variant="primary"
                  icon="check"
                  label={t(`elementFinish.${choice.stage}`)}
                  disabled={!choice.ready}
                  busy={busy === choice.stage}
                  onPress={() => void run(choice.stage, { stage: choice.stage, finished: true })}
                  testID={`finish-button-${choice.stage}`}
                />
                {!choice.ready ? (
                  <Text style={{ color: theme.muted }} testID={`not-ready-${choice.stage}`}>
                    {t('elementFinish.notReady')}
                  </Text>
                ) : null}
              </>
            )}
          </View>
        );
      })}
      {isRoute ? (
        <View style={styles.shared} testID="shared-dig">
          <View style={styles.sharedText}>
            <Text style={{ color: theme.text, fontWeight: '700' }}>
              {t('elementFinish.sharedDig')}
            </Text>
            <Text style={{ color: theme.muted, fontSize: typography.size.sm }}>
              {t('elementFinish.sharedDigHint')}
            </Text>
          </View>
          <Switch
            value={sharedDig}
            disabled={busy !== null}
            accessibilityLabel={t('elementFinish.sharedDig')}
            onValueChange={(value) =>
              void run('shared', {
                stage: 'civil',
                finished: tickOf(source, elementId, 'civil')?.finished ?? false,
                sharedDig: value,
              })
            }
            testID="shared-dig-switch"
          />
        </View>
      ) : null}
      {saved ? (
        <Text style={{ color: theme.text }} testID="finish-saved">
          ✓ {t('elementFinish.queued')}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.sm },
  title: { fontSize: typography.size.lg, fontWeight: '800' },
  choice: { gap: spacing.xs },
  shared: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: minTouchTarget,
  },
  sharedText: { flex: 1, minWidth: 0 },
});
