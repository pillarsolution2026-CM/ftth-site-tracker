import { Text } from 'react-native';
import type { MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import type { FinanceProblem } from '../model/finance';

/** The message key of a failed client-certificate or takeoff call. */
export const problemKey = (problem: FinanceProblem): MessageKey =>
  problem.kind === 'conflict'
    ? `certificates.reasons.${problem.reason}`
    : `mobileFinance.${problem.kind}`;

/** A failure message, with an optional retry. */
export function MessageCard({
  messageKey,
  onRetry,
}: {
  messageKey: MessageKey;
  onRetry?: (() => void) | undefined;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  return (
    <Card testID="finance-problem">
      <Text style={{ color: theme.danger, fontWeight: '700' }}>{t(messageKey)}</Text>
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

/** The message of a failed certificate or takeoff call, with an optional retry. */
export function ProblemCard({
  problem,
  onRetry,
}: {
  problem: FinanceProblem;
  onRetry?: (() => void) | undefined;
}) {
  return <MessageCard messageKey={problemKey(problem)} onRetry={onRetry} />;
}
