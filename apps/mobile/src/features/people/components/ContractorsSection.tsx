import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import type { Contractor } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import {
  DiscardConfirm,
  useDiscardGuard,
  useEditedSince,
  useLeaveGuard,
} from '../../../shared/ui/DiscardConfirm';
import { Card, Pill } from '../../../shared/ui/Card';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import { MessageCard } from '../../finance/components/ProblemCard';
import type { ContractorsApi } from '../api/contractors-api';
import {
  EMPTY_CONTRACTOR_FORM,
  contractorErrorMsg,
  contractorToForm,
  translateMsg,
  validateContractorForm,
  type ContractorField,
  type ContractorFormErrors,
  type ContractorFormValues,
  type Msg,
} from '../model/contractors';
import { ltrText } from '../../../shared/ui/ltr-text';

const FIELDS: { field: ContractorField; label: MessageKey; optional?: boolean; ltr?: boolean }[] = [
  { field: 'name', label: 'contractors.fields.name' },
  { field: 'contactName', label: 'contractors.fields.contactName' },
  { field: 'contactPhone', label: 'contractors.fields.contactPhone', ltr: true },
  { field: 'commercialRegister', label: 'contractors.fields.commercialRegister', optional: true },
  { field: 'taxCard', label: 'contractors.fields.taxCard', optional: true },
];

const byName = (items: readonly Contractor[]) =>
  [...items].sort((a, b) => a.name.localeCompare(b.name));

/**
 * «المقاولين الباطن» (ADR-036, ADR-074 part 3-B), platform admin only: the shared list, a new
 * contractor and an edit (with the version read, so another user's change is not overwritten).
 */
export function ContractorsSection({ api }: { api: ContractorsApi }) {
  const { t } = useI18n();
  const theme = useTheme();
  const [items, setItems] = useState<Contractor[]>([]);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<Msg | null>(null);
  /** `new`, a contractor id being edited, or null. */
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<ContractorFormValues>(EMPTY_CONTRACTOR_FORM);
  const [errors, setErrors] = useState<ContractorFormErrors>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  // Something typed is asked about before it is dropped (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const entered = useEditedSince(form, editing);
  useLeaveGuard(entered);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(byName((await api.listContractors()).items));
      setProblem(null);
    } catch (error) {
      setProblem(contractorErrorMsg(error));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const open = (contractor: Contractor | null) => {
    setEditing(contractor ? contractor.id : 'new');
    setForm(contractor ? contractorToForm(contractor) : EMPTY_CONTRACTOR_FORM);
    setErrors({});
    setNotice(null);
  };

  const save = async () => {
    const result = validateContractorForm(form);
    setErrors(result.ok ? {} : result.errors);
    if (!result.ok || editing === null) return;
    setSaving(true);
    try {
      const current = items.find((item) => item.id === editing);
      const saved = current
        ? await api.updateContractor(current.id, result.payload, current.version)
        : await api.createContractor(result.payload);
      setItems((list) => byName([...list.filter((item) => item.id !== saved.id), saved]));
      setNotice(current ? 'contractors.saved' : 'contractors.created');
      setEditing(null);
      setProblem(null);
    } catch (error) {
      setProblem(contractorErrorMsg(error));
    } finally {
      setSaving(false);
    }
  };

  const formCard = (
    <Card testID="contractor-form">
      <Text style={[styles.name, { color: theme.text }]}>
        {editing === 'new' ? t('contractors.new') : t('contractors.edit')}
      </Text>
      {FIELDS.map(({ field, label, optional, ltr }) => (
        <TextField
          key={field}
          label={optional ? `${t(label)} (${t('contractors.optional')})` : t(label)}
          value={form[field]}
          onChangeText={(value) => setForm({ ...form, [field]: value })}
          error={errors[field] ? t(errors[field]) : undefined}
          keyboardType={field === 'contactPhone' ? 'phone-pad' : undefined}
          ltr={ltr ?? false}
          testID={`contractor-${field}`}
        />
      ))}
      <View style={styles.row}>
        <Button
          grow
          icon="check"
          label={editing === 'new' ? t('contractors.create') : t('supervisorSites.save')}
          busy={saving}
          onPress={() => void save()}
          testID="contractor-save"
        />
        <Button
          grow
          variant="outline"
          label={t('mobileFinance.cancel')}
          onPress={() => discard.guard(entered, () => setEditing(null))}
          testID="contractor-cancel"
        />
      </View>
      <DiscardConfirm guard={discard} />
    </Card>
  );

  return (
    <View style={styles.section} testID="contractors-section">
      <Text style={[styles.title, { color: theme.text }]}>{t('contractors.listTitle')}</Text>
      {editing === 'new' ? (
        formCard
      ) : (
        <Button
          icon="plus"
          label={t('contractors.new')}
          onPress={() => open(null)}
          testID="contractor-new"
        />
      )}
      {notice ? (
        <Card testID="contractors-notice">
          <Text style={{ color: theme.text, fontWeight: '700' }}>{t(notice)}</Text>
        </Card>
      ) : null}
      {problem ? (
        <Card testID="contractors-problem">
          <Text style={{ color: theme.danger, fontWeight: '700' }}>{translateMsg(t, problem)}</Text>
          {problem.key === 'contractors.reasons.STALE_VERSION' || items.length === 0 ? (
            <Button
              variant="outline"
              icon="refresh"
              label={t('mobileFinance.retry')}
              onPress={() => void load()}
            />
          ) : null}
        </Card>
      ) : null}
      {loading && items.length === 0 ? (
        <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
      ) : null}
      {!loading && items.length === 0 && problem === null ? (
        <MessageCard messageKey="contractors.none" />
      ) : null}
      {items.map((item) =>
        editing === item.id ? (
          <View key={item.id}>{formCard}</View>
        ) : (
          <Card key={item.id} testID={`contractor-${item.id}`}>
            <View style={styles.cardHead}>
              <Text style={[styles.name, { color: theme.text }]}>{item.name}</Text>
              <Pill
                label={`${t('contractors.fields.workOrderCount')}: ${String(item.workOrderCount)}`}
                tone="brand"
              />
            </View>
            <Text style={{ color: theme.text }}>{item.contactName}</Text>
            <Text style={[styles.ltr, { color: theme.muted }]}>{item.contactPhone}</Text>
            {item.commercialRegister || item.taxCard ? (
              <Text style={{ color: theme.muted }}>
                {[
                  item.commercialRegister
                    ? `${t('contractors.fields.commercialRegister')}: ${item.commercialRegister}`
                    : null,
                  item.taxCard ? `${t('contractors.fields.taxCard')}: ${item.taxCard}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            ) : null}
            <Button
              variant="secondary"
              icon="pencil"
              label={t('contractors.edit')}
              onPress={() => open(item)}
              testID={`contractor-edit-${item.id}`}
            />
          </Card>
        ),
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  title: { fontSize: typography.size.lg, fontWeight: '800' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  name: { fontSize: typography.size.lg, fontWeight: '800', flexShrink: 1 },
  ltr: ltrText,
});
