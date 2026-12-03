import { Text } from 'react-native';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import type { FinanceProblem } from '../model/finance';

/** The message of a failed certificate or takeoff call, with an optional retry. */
export function ProblemCard({
  problem,
  onRetry,
}: {
  problem: FinanceProblem;
  onRetry?: (() => void) | undefined;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const message =
    problem.kind === 'conflict'
      ? t(`certificates.reasons.${problem.reason}`)
      : t(`mobileFinance.${problem.kind}`);
  return (
    <Card testID="finance-problem">
      <Text style={{ color: theme.danger, fontWeight: '700' }}>{message}</Text>
      {onRetry ? (
        <Button
          variant="outline"
          icon="refresh"
          label={t('mobileFinance.retry')}
          onPress={onRetry}
        />
      ) : null}
    </Card>
  );
}
