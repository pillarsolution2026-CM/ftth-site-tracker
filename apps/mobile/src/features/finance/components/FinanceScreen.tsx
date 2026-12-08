import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import type { CertificateSummary } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, Pill } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import type { FinanceApi } from '../api/finance-api';
import {
  financeListProblemOf,
  statusTone,
  totalMoneyText,
  type FinanceProblem,
} from '../model/finance';
import { ProblemCard } from './ProblemCard';
import { ContractorCertificateList } from './ContractorCertificateList';
import { TakeoffView } from './TakeoffView';
import { ltrText } from '../../../shared/ui/ltr-text';

/**
 * «المستخلصات والحصر» on the phone (ADR-074 part 2): the client and contractor certificates of one
 * project and the takeoff of its work orders, with the web's rules (ADR-063). Online only.
 */
export function FinanceScreen({
  projectId,
  api,
  onBack,
  onOpenCertificate,
  onNewCertificate,
  onOpenContractorCertificate,
  onNewContractorCertificate,
  refreshKey = 0,
}: {
  projectId: string;
  api: FinanceApi;
  onBack: () => void;
  onOpenCertificate: (certificateId: string) => void;
  onNewCertificate: () => void;
  onOpenContractorCertificate: (certificateId: string) => void;
  onNewContractorCertificate: () => void;
  /** Changes when the screen comes back into view (useReturnCount): the lists load again. */
  refreshKey?: number;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [tab, setTab] = useState<'certificates' | 'contractors' | 'takeoff'>('certificates');
  const [items, setItems] = useState<CertificateSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<FinanceProblem | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems((await api.listCertificates(projectId)).items);
      setProblem(null);
    } catch (error) {
      setProblem(financeListProblemOf(error));
    } finally {
      setLoading(false);
    }
  }, [api, projectId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  return (
    <ScrollView style={{ backgroundColor: theme.canvas }} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Button
          variant="ghost"
          icon="chevronBack"
          label={t('mobileFinance.back')}
          onPress={onBack}
        />
        <Text style={[styles.title, { color: theme.text }]}>{t('mobileFinance.title')}</Text>
        <Text style={{ color: theme.muted }}>{t('mobileFinance.hint')}</Text>
      </View>

      <View style={styles.row}>
        <Button
          grow
          variant={tab === 'certificates' ? 'primary' : 'outline'}
          label={t('mobileFinance.tabCertificates')}
          onPress={() => setTab('certificates')}
          testID="finance-tab-certificates"
        />
        <Button
          grow
          variant={tab === 'contractors' ? 'primary' : 'outline'}
          label={t('mobileFinance.tabContractors')}
          onPress={() => setTab('contractors')}
          testID="finance-tab-contractors"
        />
        <Button
          grow
          variant={tab === 'takeoff' ? 'primary' : 'outline'}
          label={t('mobileFinance.tabTakeoff')}
          onPress={() => setTab('takeoff')}
          testID="finance-tab-takeoff"
        />
      </View>

      {tab === 'takeoff' ? (
        <TakeoffView projectId={projectId} api={api} />
      ) : tab === 'contractors' ? (
        <ContractorCertificateList
          projectId={projectId}
          api={api}
          onOpen={onOpenContractorCertificate}
          onNew={onNewContractorCertificate}
          refreshKey={refreshKey}
        />
      ) : (
        <>
          {problem?.kind === 'noContract' ? (
            <Card testID="finance-no-contract">
              <Text style={{ color: theme.muted }}>{t('mobileFinance.noContract')}</Text>
            </Card>
          ) : (
            <Button
              icon="plus"
              label={t('certificates.new')}
              onPress={onNewCertificate}
              testID="finance-new"
            />
          )}
          {problem && problem.kind !== 'noContract' ? (
            <ProblemCard problem={problem} onRetry={() => void load()} />
          ) : null}
          {!loading && items.length === 0 && problem === null ? (
            <Card testID="finance-empty">
              <Text style={{ color: theme.muted }}>{t('certificates.empty')}</Text>
            </Card>
          ) : null}
          {items.map((item) => (
            <Card
              key={item.id}
              onPress={() => onOpenCertificate(item.id)}
              testID={`certificate-${item.id}`}
              accessibilityLabel={
                item.number === null ? t('certificates.draftNumber') : `#${String(item.number)}`
              }
            >
              <View style={styles.cardHead}>
                <Text style={[styles.number, { color: theme.text }]}>
                  {item.number === null ? t('certificates.draftNumber') : `#${String(item.number)}`}
                </Text>
                <Pill
                  label={t(`certificates.status.${item.status}`)}
                  tone={statusTone(item.status)}
                />
              </View>
              <Text style={{ color: theme.text }}>
                {t('certificates.totals.grandTotal')}:{' '}
                <Text style={styles.ltr}>{totalMoneyText(item.grandTotal)}</Text> {item.currency}
              </Text>
              <Text style={{ color: theme.muted }}>
                {[
                  `${t('certificates.lineCount')}: ${String(item.lineCount)}`,
                  `${t('certificates.version')}: ${String(item.version)}`,
                  item.issueDate,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </Card>
          ))}
          {loading && items.length === 0 ? (
            <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  header: { gap: spacing.xs },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  number: { fontSize: typography.size.lg, fontWeight: '800' },
  ltr: ltrText,
});
