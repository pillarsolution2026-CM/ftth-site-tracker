import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { WORK_TYPES } from '@ftth/shared';
import { ltr } from '@ftth/i18n';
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
import type { LineField, LineFormErrors, LineFormValues } from '../model/contracts';
import { rowList } from '../../excel-import/model/issue-messages';

/**
 * One BOQ line: a priced item (code, description, unit, contract quantity, unit price, work type)
 * or a section heading (code, optional title). When the code repeats, the admin keeps it as a
 * separate line or changes it, as on the web.
 */
export function BoqLineForm({
  title,
  values,
  errors,
  duplicateLines,
  saving,
  onChange,
  onSubmit,
  onKeepSeparate,
  onCancel,
}: {
  title: string;
  values: LineFormValues;
  errors: LineFormErrors;
  /** Line numbers already using this code, when the admin must decide; else null. */
  duplicateLines: number[] | null;
  saving: boolean;
  onChange: (values: LineFormValues) => void;
  onSubmit: () => void;
  onKeepSeparate: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  // Anything typed is asked about before «إلغاء» or Android's back drops it (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const entered = useChanged(values);
  useLeaveGuard(entered);
  const field = (
    name: LineField,
    label: string,
    extra: { ltr?: boolean; numeric?: boolean } = {},
  ) => (
    <TextField
      key={name}
      label={label}
      value={values[name]}
      onChangeText={(value) => onChange({ ...values, [name]: value })}
      error={errors[name] ? t(errors[name]) : undefined}
      keyboardType={extra.numeric ? 'decimal-pad' : 'default'}
      ltr={extra.ltr ?? false}
      testID={`boq-${name}`}
    />
  );
  return (
    <View style={[styles.form, { borderColor: theme.brand }]} testID="boq-form">
      <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
      {field('code', t('items.code'), { ltr: true })}
      {values.kind === 'heading' ? (
        field('description', t('admin.contracts.boq.headingTitle'))
      ) : (
        <>
          {field('description', t('items.description'))}
          {field('unit', t('items.unit'))}
          {field('quantity', t('admin.contracts.boq.quantity'), { ltr: true, numeric: true })}
          {field('unitPrice', t('items.unitPrice'), { ltr: true, numeric: true })}
          <Text style={{ color: theme.text, fontWeight: '700' }}>{t('items.workType')}</Text>
          <View style={styles.row}>
            {WORK_TYPES.map((type) => (
              <Button
                key={type}
                grow
                variant={values.workType === type ? 'primary' : 'outline'}
                label={t(`items.workTypes.${type}`)}
                onPress={() => onChange({ ...values, workType: type })}
                testID={`boq-workType-${type}`}
              />
            ))}
          </View>
          {errors.workType ? (
            <Text style={{ color: theme.danger }}>{t(errors.workType)}</Text>
          ) : null}
        </>
      )}
      {duplicateLines ? (
        <View style={styles.form} testID="boq-duplicate">
          <Text style={{ color: theme.warning, fontWeight: '700' }}>
            {t('items.duplicateTitle', {
              code: ltr(values.code.trim()),
              lines: rowList(duplicateLines.join(',')),
            })}
          </Text>
          <Text style={{ color: theme.muted }}>{t('items.duplicateExplain')}</Text>
          <View style={styles.row}>
            <Button
              grow
              variant="secondary"
              label={t('items.keepSeparate')}
              busy={saving}
              onPress={onKeepSeparate}
              testID="boq-keep-separate"
            />
            <Button grow variant="outline" label={t('items.changeCode')} onPress={onCancel} />
          </View>
        </View>
      ) : (
        <View style={styles.row}>
          <DiscardConfirm guard={discard} />
          <Button
            grow
            icon="check"
            label={t('common.save')}
            busy={saving}
            onPress={onSubmit}
            testID="boq-save"
          />
          <Button
            grow
            variant="outline"
            label={t('mobileFinance.cancel')}
            onPress={() => discard.guard(entered, onCancel)}
            testID="boq-cancel"
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.sm, borderTopWidth: 1, paddingTop: spacing.sm },
  title: { fontSize: typography.size.md, fontWeight: '800' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
