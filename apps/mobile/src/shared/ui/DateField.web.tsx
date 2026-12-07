import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../i18n/I18nProvider';
import { Button } from './Button';
import { Icon } from './Icon';
import { useTheme } from './theme';
import type { DateFieldProps } from './date-field-types';

/**
 * The iPhone / browser version: the browser's own date input. On an iPhone Safari opens its
 * day / month / year wheel, so the day is picked, never typed, and always arrives as
 * `YYYY-MM-DD`.
 */
export function DateField({
  label,
  value,
  onChange,
  error,
  min,
  max,
  clearable = false,
  testID,
}: DateFieldProps) {
  const { t } = useI18n();
  const theme = useTheme();
  return (
    <View style={styles.wrapper}>
      <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
      <input
        type="date"
        value={value}
        min={min}
        max={max}
        aria-label={label}
        data-testid={testID}
        onChange={(event: { target: { value: string } }) => onChange(event.target.value)}
        style={{
          boxSizing: 'border-box',
          width: '100%',
          minHeight: 52,
          padding: '0 14px',
          // 16px or more: Safari does not zoom the page when the field is tapped.
          fontSize: 18,
          fontWeight: 600,
          fontFamily: 'inherit',
          direction: 'ltr',
          textAlign: 'left',
          color: theme.text,
          backgroundColor: theme.surfaceAlt,
          border: `1.5px solid ${error ? theme.danger : theme.border}`,
          borderRadius: 14,
          WebkitAppearance: 'none',
          appearance: 'none',
        }}
      />
      {clearable && value !== '' ? (
        <Button
          variant="ghost"
          label={t('datePicker.clear')}
          onPress={() => onChange('')}
          testID={testID ? `${testID}-clear` : undefined}
        />
      ) : null}
      {error ? (
        <View style={styles.errorRow}>
          <Icon name="alert" size={16} color={theme.danger} />
          <Text accessibilityRole="alert" style={[styles.error, { color: theme.danger }]}>
            {error}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: spacing.xs + 2 },
  label: { fontSize: typography.size.sm + 1, fontWeight: '700' },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  error: { fontSize: typography.size.sm + 1, fontWeight: '600', flex: 1 },
});
