import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import type { MessageKey } from '@ftth/i18n';
import type { ContractorCertificateSummary } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, Pill } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import type { FinanceApi } from '../api/finance-api';
import { contractorErrorKey } from '../model/files';
import { totalMoneyText } from '../model/finance';
import { MessageCard } from './ProblemCard';

/** The contractor certificates of the project (ADR-074 part 2-B). */
export function ContractorCertificateList({
  projectId,
  api,
  onOpen,
  onNew,
}: {
  projectId: string;
  api: FinanceApi;
  onOpen: (certificateId: string) => void;
  onNew: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [items, setItems] = useState<ContractorCertificateSummary[] | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  const load = useCallback(async () => {
    try {
      setItems((await api.listContractorCertificates(projectId)).items);
      setError(null);
    } catch (failure) {
      setError(contractorErrorKey(failure));
    }
  }, [api, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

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
        const label =
          item.number === null
            ? t('contractorCertificates.draftNumber')
            : `#${String(item.number)}`;
        return (
          <Card
            key={item.id}
            onPress={() => onOpen(item.id)}
            testID={`contractor-certificate-${item.id}`}
            accessibilityLabel={`${item.contractorName} ${label}`}
          >
            <View style={styles.head}>
              <Text style={[styles.name, { color: theme.text }]}>{item.contractorName}</Text>
              <Pill
                label={t(`contractorCertificates.status.${item.status}`)}
                tone={item.status === 'issued' ? 'brand' : 'neutral'}
              />
            </View>
            <Text style={{ color: theme.text }}>
              {label} · <Text style={styles.ltr}>{totalMoneyText(item.total)}</Text> {item.currency}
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
  ltr: { writingDirection: 'ltr' },
});
