import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { useTheme } from './theme';
import type { SelectFieldProps } from './select-field-types';

/**
 * The iPhone / browser version: the browser's own `<select>`. On an iPhone Safari opens its native
 * picker at the bottom of the screen, so a column is picked with one tap, never typed.
 */
export function SelectField({ label, value, options, onChange, error, testID }: SelectFieldProps) {
  const theme = useTheme();
  return (
    <View style={styles.wrapper}>
      <View style={styles.line}>
        <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
        <View style={styles.boxWrap}>
          <select
            value={value}
            aria-label={label}
            aria-invalid={error ? true : undefined}
            data-testid={testID}
            onChange={(event: { target: { value: string } }) => onChange(event.target.value)}
            style={{
              boxSizing: 'border-box',
              width: '100%',
              minHeight: 46,
              padding: '0 12px 0 36px',
              // 16px or more: Safari does not zoom the page when the field is tapped.
              fontSize: 16,
              fontFamily: 'inherit',
              direction: 'rtl',
              textOverflow: 'ellipsis',
              color: theme.text,
              backgroundColor: theme.surfaceAlt,
              border: `1.5px solid ${error ? theme.danger : theme.border}`,
              borderRadius: 12,
              WebkitAppearance: 'none',
              appearance: 'none',
            }}
          >
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <Text pointerEvents="none" style={[styles.chevron, { color: theme.muted }]}>
            ▾
          </Text>
        </View>
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={[styles.error, { color: theme.danger }]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 4, paddingVertical: spacing.xs },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: { width: 116, fontSize: typography.size.sm + 1, fontWeight: '700' },
  boxWrap: { flex: 1, position: 'relative', justifyContent: 'center' },
  chevron: { position: 'absolute', left: 12, fontSize: 16 },
  error: { fontSize: typography.size.sm, fontWeight: '600', marginStart: 116 + spacing.sm },
});
