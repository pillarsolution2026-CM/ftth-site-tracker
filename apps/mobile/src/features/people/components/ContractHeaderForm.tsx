import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import type { MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import {
  DiscardConfirm,
  useChanged,
  useDiscardGuard,
  useLeaveGuard,
} from '../../../shared/ui/DiscardConfirm';
import { Card } from '../../../shared/ui/Card';
import { DateField } from '../../../shared/ui/DateField';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import type { ContractField, ContractFormErrors, ContractFormValues } from '../model/contracts';

const FIELDS: {
  field: ContractField;
  label: MessageKey;
  ltr?: boolean;
  numeric?: boolean;
  hint?: MessageKey;
}[] = [
  { field: 'number', label: 'admin.contracts.number', ltr: true },
  { field: 'name', label: 'admin.contracts.name' },
  { field: 'client', label: 'admin.contracts.client' },
  {
    field: 'currency',
    label: 'admin.contracts.currency',
    ltr: true,
    hint: 'admin.contracts.currencyHint',
  },
  // Picked from day / month / year, never typed (owner trial 2026-12-07).
  { field: 'startsOn', label: 'admin.contracts.startsOn' },
  { field: 'durationDays', label: 'admin.contracts.durationDays', ltr: true, numeric: true },
  { field: 'vatPercent', label: 'admin.contracts.vatPercent', ltr: true, numeric: true },
  { field: 'notes', label: 'admin.contracts.notes' },
];

/** The contract header fields (new or edit). The currency is shown only when creating. */
export function ContractHeaderForm({
  title,
  values,
  errors,
  withCurrency,
  saving,
  submitLabel,
  onChange,
  onSubmit,
  onCancel,
}: {
  title: string;
  values: ContractFormValues;
  errors: ContractFormErrors;
  withCurrency: boolean;
  saving: boolean;
  submitLabel: string;
  onChange: (values: ContractFormValues) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  // Anything typed is asked about before «إلغاء» or Android's back drops it (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const entered = useChanged(values);
  useLeaveGuard(entered);
  return (
    <Card testID="contract-form">
      <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
      {FIELDS.filter(({ field }) => withCurrency || field !== 'currency').map(
        ({ field, label, ltr, numeric, hint }) => (
          <View key={field} style={styles.field}>
            {field === 'startsOn' ? (
              <DateField
                label={t(label)}
                value={values.startsOn}
                onChange={(value) => onChange({ ...values, startsOn: value })}
                error={errors.startsOn ? t(errors.startsOn) : undefined}
                clearable
                testID="contract-startsOn"
              />
            ) : (
              <TextField
                label={t(label)}
                value={values[field]}
                onChangeText={(value) => onChange({ ...values, [field]: value })}
                error={errors[field] ? t(errors[field]) : undefined}
                keyboardType={numeric ? 'decimal-pad' : 'default'}
                ltr={ltr ?? false}
                testID={`contract-${field}`}
              />
            )}
            {hint ? <Text style={{ color: theme.muted }}>{t(hint)}</Text> : null}
          </View>
        ),
      )}
      <View style={styles.row}>
        <DiscardConfirm guard={discard} />
        <Button
          grow
          icon="check"
          label={submitLabel}
          busy={saving}
          onPress={onSubmit}
          testID="contract-save"
        />
        <Button
          grow
          variant="outline"
          label={t('mobileFinance.cancel')}
          onPress={() => discard.guard(entered, onCancel)}
          testID="contract-cancel"
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: typography.size.lg, fontWeight: '800' },
  field: { gap: spacing.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
