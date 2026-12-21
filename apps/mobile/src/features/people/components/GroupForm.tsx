import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import type { ContractItem } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import {
  DiscardConfirm,
  useChanged,
  useDiscardGuard,
  useLeaveGuard,
} from '../../../shared/ui/DiscardConfirm';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import type { GroupFormErrors, GroupFormValues } from '../model/contracts';

/** The main and sub group of one priced line (ADR-048), with the names already used as quick picks. */
export function GroupForm({
  item,
  values,
  errors,
  suggestions,
  saving,
  onChange,
  onSubmit,
  onReset,
  onCancel,
}: {
  item: ContractItem;
  values: GroupFormValues;
  errors: GroupFormErrors;
  suggestions: { mains: string[]; subs: string[] };
  saving: boolean;
  onChange: (values: GroupFormValues) => void;
  onSubmit: () => void;
  onReset: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  // Anything typed is asked about before «إلغاء» or Android's back drops it (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const entered = useChanged(values);
  useLeaveGuard(entered);
  const cancel = () => discard.guard(entered, onCancel);
  const rule = item.group?.ruleGroup;
  const picks = (names: string[], field: keyof GroupFormValues) =>
    names.length > 0 ? (
      <View style={styles.row}>
        {names.slice(0, 12).map((name) => (
          <Button
            key={name}
            variant={values[field] === name ? 'primary' : 'outline'}
            label={name}
            onPress={() => onChange({ ...values, [field]: name })}
          />
        ))}
      </View>
    ) : null;
  return (
    <View style={[styles.form, { borderColor: theme.brand }]} testID="group-form">
      <Text style={[styles.title, { color: theme.text }]}>
        {t('admin.contracts.groups.editTitle', { code: item.code })}
      </Text>
      {rule ? (
        <Text style={{ color: theme.muted }}>
          {t('admin.contracts.groups.ruleHint', {
            group: rule.sub ? `${rule.main} / ${rule.sub}` : rule.main,
          })}
        </Text>
      ) : null}
      <TextField
        label={t('admin.contracts.groups.main')}
        value={values.main}
        onChangeText={(main) => onChange({ ...values, main })}
        error={errors.main ? t(errors.main) : undefined}
        testID="group-main"
      />
      {picks(suggestions.mains, 'main')}
      <TextField
        label={`${t('admin.contracts.groups.sub')} (${t('admin.contracts.groups.subHint')})`}
        value={values.sub}
        onChangeText={(sub) => onChange({ ...values, sub })}
        error={errors.sub ? t(errors.sub) : undefined}
        testID="group-sub"
      />
      {picks(suggestions.subs, 'sub')}
      <DiscardConfirm guard={discard} />
      <View style={styles.row}>
        <Button
          grow
          icon="check"
          label={t('admin.contracts.groups.save')}
          busy={saving}
          onPress={onSubmit}
          testID="group-save"
        />
        {item.group?.source === 'manual' ? (
          <Button
            grow
            variant="secondary"
            label={t('admin.contracts.groups.reset')}
            busy={saving}
            onPress={onReset}
            testID="group-reset"
          />
        ) : null}
        <Button
          grow
          variant="outline"
          label={t('admin.contracts.groups.cancel')}
          onPress={cancel}
          testID="group-cancel"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.sm, borderTopWidth: 1, paddingTop: spacing.sm },
  title: { fontSize: typography.size.md, fontWeight: '800' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
