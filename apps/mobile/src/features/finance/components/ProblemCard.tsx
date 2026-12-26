import type { ReactNode } from 'react';
import { Text } from 'react-native';
import { CertificateNumberProblemSchema, CertificateUnfinishedPickSchema } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import type { FinanceProblem } from '../model/finance';
import { UnfinishedList } from './UnfinishedList';

/** The message key of a failed client-certificate or takeoff call. */
export const problemKey = (problem: FinanceProblem): MessageKey =>
  problem.kind === 'conflict'
    ? `certificates.reasons.${problem.reason}`
    : problem.kind === 'rateLimited'
      ? 'errors.RATE_LIMITED'
      : `mobileFinance.${problem.kind}`;

/** A failure message, with an optional retry. */
export function MessageCard({
  messageKey,
  onRetry,
  children,
}: {
  messageKey: MessageKey;
  onRetry?: (() => void) | undefined;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  return (
    <Card testID="finance-problem">
      <Text style={{ color: theme.danger, fontWeight: '700' }}>{t(messageKey)}</Text>
      {children}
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

/**
 * The details of the ADR-097 refusals: the picks that are not finished with what is left, or the
 * numbers to put right. Anything the app cannot read adds nothing (the message still says why).
 */
function RefusalDetails({ problem }: { problem: FinanceProblem }) {
  const { t } = useI18n();
  const theme = useTheme();
  if (problem.kind !== 'conflict') return null;
  if (problem.reason === 'CABINET_NOT_FINISHED' || problem.reason === 'ELEMENT_NOT_FINISHED') {
    const picks = CertificateUnfinishedPickSchema.array().safeParse(problem.details);
    return picks.success && picks.data.length > 0 ? (
      <UnfinishedList picks={picks.data} testID="refusal-unfinished" />
    ) : null;
  }
  if (problem.reason === 'NUMBERS_INVALID') {
    const problems = CertificateNumberProblemSchema.array().safeParse(problem.details);
    if (!problems.success) return null;
    const kinds = [...new Set(problems.data.map((entry) => entry.problem))];
    return (
      <>
        {kinds.map((kind) => (
          <Text key={kind} style={{ color: theme.text }} testID={`refusal-number-${kind}`}>
            • {t(`certificates.checks.numberProblem.${kind}`)}
          </Text>
        ))}
      </>
    );
  }
  return null;
}

/** The message of a failed certificate or takeoff call, with an optional retry. */
export function ProblemCard({
  problem,
  onRetry,
}: {
  problem: FinanceProblem;
  onRetry?: (() => void) | undefined;
}) {
  return (
    <MessageCard messageKey={problemKey(problem)} onRetry={onRetry}>
      <RefusalDetails problem={problem} />
    </MessageCard>
  );
}
