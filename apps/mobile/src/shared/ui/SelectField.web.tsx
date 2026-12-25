import { StyleSheet, Text, View } from 'react-native';
import { minTouchTarget, spacing, typography } from '@ftth/ui-tokens';
import { useTheme } from './theme';
import { selectedLabel, type SelectFieldProps } from './select-field-types';

/**
 * The iPhone / browser version: the browser's own `<select>`. On an iPhone Safari opens its native
 * picker at the bottom of the screen, so a column is picked with one tap, never typed.
 *
 * A `<select>` shows its choice on one line and cuts a long one (owner trial 2026-12-08, the
 * contract of a new project). So the choice is written in the box, wrapping when it is long, and
 * the `<select>` lies over the whole box to open the picker. Its own text is transparent, not the
 * whole control: a control at opacity 0 is skipped as hidden by tools that read the screen (user
 * test 2026-12-23, item 22: the contractor picker was out of their reach).
 */
export function SelectField({ label, value, options, onChange, error, testID }: SelectFieldProps) {
  const theme = useTheme();
  return (
    <View style={styles.wrapper}>
      <View style={styles.line}>
        <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
        <View
          style={[
            styles.box,
            {
              borderColor: error ? theme.danger : theme.border,
              backgroundColor: theme.surfaceAlt,
            },
          ]}
        >
          <Text aria-hidden style={[styles.boxText, { color: theme.text }]}>
            {selectedLabel(options, value)}
          </Text>
          <Text aria-hidden style={[styles.chevron, { color: theme.muted }]}>
            ▾
          </Text>
          <select
            value={value}
            aria-label={label}
            aria-invalid={error ? true : undefined}
            data-testid={testID}
            onChange={(event: { target: { value: string } }) => onChange(event.target.value)}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              margin: 0,
              border: 'none',
              borderRadius: 12,
              backgroundColor: 'transparent',
              color: 'transparent',
              WebkitTextFillColor: 'transparent',
              cursor: 'pointer',
              // 16px or more: Safari does not zoom the page when the field is tapped.
              fontSize: 16,
              WebkitAppearance: 'none',
              appearance: 'none',
            }}
          >
            {options.map((option) => (
              <option
                key={option.value}
                value={option.value}
                disabled={option.disabled}
                // A desktop browser draws the list with the select's colours: give them back.
                style={{
                  color: theme.text,
                  backgroundColor: theme.surface,
                  WebkitTextFillColor: theme.text,
                }}
              >
                {option.label}
              </option>
            ))}
          </select>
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
  box: {
    flex: 1,
    position: 'relative',
    minHeight: minTouchTarget + 2,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: spacing.xs + 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  boxText: { flex: 1, fontSize: 16 },
  chevron: { fontSize: 16 },
  error: { fontSize: typography.size.sm, fontWeight: '600', marginStart: 116 + spacing.sm },
});
