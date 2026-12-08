import { StyleSheet, View } from 'react-native';
import { spacing } from '@ftth/ui-tokens';
import type { MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { DateField } from '../../../shared/ui/DateField';
import { TextField } from '../../../shared/ui/TextField';
import type { HeaderField, HeaderFormErrors, HeaderFormValues } from '../model/work-orders';

const FIELDS: { field: HeaderField; label: MessageKey; ltr?: boolean; numeric?: boolean }[] = [
  { field: 'number', label: 'workOrders.number', ltr: true },
  { field: 'title', label: 'workOrders.title' },
  { field: 'issuedOn', label: 'workOrders.issuedOn' },
  { field: 'central', label: 'workOrders.central' },
  { field: 'governorate', label: 'workOrders.governorate' },
  { field: 'allowancePercent', label: 'workOrders.allowancePercent', ltr: true, numeric: true },
  { field: 'notes', label: 'workOrders.notes' },
];

/** The work-order header, the web's fields (ADR-028, ADR-049, ADR-063); the date is picked. */
export function WorkOrderHeaderFields({
  values,
  errors,
  onChange,
}: {
  values: HeaderFormValues;
  errors: HeaderFormErrors;
  onChange: (values: HeaderFormValues) => void;
}) {
  const { t } = useI18n();
  const err = (field: HeaderField) => (errors[field] ? t(errors[field]) : undefined);
  return (
    <View style={styles.fields} testID="wo-header-fields">
      {FIELDS.map(({ field, label, ltr, numeric }) =>
        field === 'issuedOn' ? (
          <DateField
            key={field}
            label={t(label)}
            value={values.issuedOn}
            onChange={(value) => onChange({ ...values, issuedOn: value })}
            error={err('issuedOn')}
            clearable
            testID="wo-issuedOn"
          />
        ) : (
          <TextField
            key={field}
            label={t(label)}
            value={values[field]}
            onChangeText={(value) => onChange({ ...values, [field]: value })}
            error={err(field)}
            keyboardType={numeric ? 'decimal-pad' : 'default'}
            ltr={ltr ?? false}
            testID={`wo-${field}`}
          />
        ),
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.sm },
});
