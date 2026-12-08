import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { roundForDisplay, type ContractSummary } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, Pill } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import { MessageCard } from '../../finance/components/ProblemCard';
import type { ContractsApi } from '../api/contracts-api';
import {
  EMPTY_CONTRACT_FORM,
  contractErrorKey,
  validateCreateContract,
  type ContractFormErrors,
  type ContractFormValues,
} from '../model/contracts';
import { ContractHeaderForm } from './ContractHeaderForm';
import { ltrText } from '../../../shared/ui/ltr-text';

/**
 * «العقود» (ADR-027, ADR-074 part 4), platform admin only: every contract, and a new empty draft
 * that opens at once. The BOQ is filled line by line on the phone (the Excel import is part 5).
 */
export function ContractsSection({
  api,
  onOpen,
  refreshKey = 0,
}: {
  api: ContractsApi;
  onOpen: (contractId: string) => void;
  /** Changes when the screen comes back into view (useReturnCount): the list loads again. */
  refreshKey?: number;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [items, setItems] = useState<ContractSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<ContractFormValues>(EMPTY_CONTRACT_FORM);
  const [errors, setErrors] = useState<ContractFormErrors>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems((await api.listContracts()).items);
      setProblem(null);
    } catch (error) {
      setProblem(contractErrorKey(error));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const create = async () => {
    const result = validateCreateContract(form);
    setErrors(result.ok ? {} : result.errors);
    if (!result.ok) return;
    setSaving(true);
    try {
      const created = await api.createContract(result.payload);
      setCreating(false);
      setForm(EMPTY_CONTRACT_FORM);
      setProblem(null);
      onOpen(created.id);
    } catch (error) {
      setProblem(contractErrorKey(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.section} testID="contracts-section">
      <Text style={[styles.title, { color: theme.text }]}>{t('admin.contracts.listTitle')}</Text>
      {creating ? (
        <ContractHeaderForm
          title={t('admin.contracts.new')}
          values={form}
          errors={errors}
          withCurrency
          saving={saving}
          submitLabel={t('admin.contracts.create')}
          onChange={setForm}
          onSubmit={() => void create()}
          onCancel={() => setCreating(false)}
        />
      ) : (
        <Button
          icon="plus"
          label={t('admin.contracts.new')}
          onPress={() => setCreating(true)}
          testID="contract-new"
        />
      )}
      {problem ? (
        <MessageCard
          messageKey={problem}
          onRetry={items.length === 0 ? () => void load() : undefined}
        />
      ) : null}
      {loading && items.length === 0 ? (
        <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
      ) : null}
      {!loading && items.length === 0 && problem === null ? (
        <Card>
          <Text style={{ color: theme.muted }}>{t('admin.contracts.none')}</Text>
        </Card>
      ) : null}
      {items.map((item) => (
        <Card
          key={item.id}
          onPress={() => onOpen(item.id)}
          testID={`contract-${item.id}`}
          accessibilityLabel={item.number}
        >
          <View style={styles.cardHead}>
            <Text style={[styles.name, { color: theme.text }]}>
              <Text style={styles.ltr}>{item.number}</Text> · {item.name}
            </Text>
            <Pill
              label={t(`admin.contracts.statuses.${item.status}`)}
              tone={item.status === 'approved' ? 'success' : 'neutral'}
            />
          </View>
          <Text style={{ color: theme.muted }}>{item.client}</Text>
          <Text style={{ color: theme.text }}>
            {t('admin.contracts.total')}:{' '}
            <Text style={styles.ltr}>{roundForDisplay(item.total, 3)}</Text> {item.currency}
          </Text>
          <Text style={{ color: theme.muted }}>
            {t('admin.contracts.itemCount')}: {String(item.itemCount)} ·{' '}
            {t('admin.contracts.projectCount')}: {String(item.projectCount)}
            {item.vatPercent === null
              ? ''
              : ` · ${t('admin.contracts.vatPercent')}: ${item.vatPercent}`}
          </Text>
        </Card>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  title: { fontSize: typography.size.lg, fontWeight: '800' },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  name: { fontSize: typography.size.lg, fontWeight: '800', flexShrink: 1 },
  ltr: ltrText,
});
