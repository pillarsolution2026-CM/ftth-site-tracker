import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { ltr, type MessageKey } from '@ftth/i18n';
import type { ContractorCertificateSummary } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, Pill } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import type { FinanceApi } from '../api/finance-api';
import { contractorErrorKey } from '../model/files';
import { financeListProblemOf, totalMoneyText } from '../model/finance';
import { MessageCard } from './ProblemCard';
import { ltrText } from '../../../shared/ui/ltr-text';

/** The contractor certificates of the project (ADR-074 part 2-B). */
export function ContractorCertificateList({
  projectId,
  api,
  onOpen,
  onNew,
  refreshKey = 0,
}: {
  projectId: string;
  api: FinanceApi;
  onOpen: (certificateId: string) => void;
  onNew: () => void;
  /** Changes when the screen comes back into view (useReturnCount): the list loads again. */
  refreshKey?: number;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [items, setItems] = useState<ContractorCertificateSummary[] | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [noContract, setNoContract] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems((await api.listContractorCertificates(projectId)).items);
      setError(null);
      setNoContract(false);
    } catch (failure) {
      // A 404 on the project's list: no work order under a contract yet, not a failure.
      const none = financeListProblemOf(failure).kind === 'noContract';
      setNoContract(none);
      setError(none ? null : contractorErrorKey(failure));
    }
  }, [api, projectId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  if (noContract) {
    return (
      <View style={styles.wrap}>
        <Card testID="contractor-no-contract">
          <Text style={{ color: theme.muted }}>{t('mobileFinance.noContract')}</Text>
        </Card>
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <Button
        icon="plus"
        label={t('contractorCertificates.new')}
        onPress={onNew}
        testID="contractor-new"
      />
      {error ? <MessageCard messageKey={error} onRetry={() => void load()} /> : null}
      {items && items.length === 0 ? (
        <Card testID="contractor-empty">
          <Text style={{ color: theme.muted }}>{t('contractorCertificates.empty')}</Text>
        </Card>
      ) : null}
      {items?.map((item) => {
        // The number kept left to right, no «#» (item 17); a draft says «مسودة» once, in its pill.
        const label =
          item.number === null ? null : `${t('contractorCertificates.number')} ${ltr(item.number)}`;
        return (
          <Card
            key={item.id}
            onPress={() => onOpen(item.id)}
            testID={`contractor-certificate-${item.id}`}
            accessibilityLabel={[
              item.contractorName,
              label ?? t('contractorCertificates.status.draft'),
            ].join(' ')}
          >
            <View style={styles.head}>
              <Text style={[styles.name, { color: theme.text }]}>{item.contractorName}</Text>
              <Pill
                label={t(`contractorCertificates.status.${item.status}`)}
                tone={item.status === 'issued' ? 'brand' : 'neutral'}
              />
            </View>
            <Text style={{ color: theme.text }}>
              {label ? `${label} · ` : ''}
              <Text style={styles.ltr}>{totalMoneyText(item.total)}</Text> {item.currency}
            </Text>
            <Text style={{ color: theme.muted }}>
              {[
                `${t('contractorCertificates.lineCount')}: ${String(item.lineCount)}`,
                `${t('contractorCertificates.version')}: ${String(item.version)}`,
                item.issueDate,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </Card>
        );
      })}
      {items === null && error === null ? (
        <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  name: { flex: 1, fontSize: typography.size.lg, fontWeight: '800' },
  ltr: ltrText,
});
