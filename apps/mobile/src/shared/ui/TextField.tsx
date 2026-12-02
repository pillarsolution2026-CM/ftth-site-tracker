import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import type { TextInputProps } from 'react-native';
import { minTouchTarget, spacing, typography } from '@ftth/ui-tokens';
import { Icon, type IconName } from './Icon';
import { useTheme } from './theme';

interface TextFieldProps extends Pick<
  TextInputProps,
  'value' | 'onChangeText' | 'secureTextEntry' | 'keyboardType' | 'autoComplete' | 'testID'
> {
  label: string;
  error?: string | undefined;
  /** Emails, passwords, codes and coordinates are always left-to-right. */
  ltr?: boolean;
  icon?: IconName;
}

export function TextField({ label, error, ltr = false, icon, testID, ...input }: TextFieldProps) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const borderColor = error ? theme.danger : focused ? theme.brand : theme.border;
  return (
    <View style={styles.wrapper}>
      <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
      <View
        style={[
          styles.box,
          { borderColor, backgroundColor: focused ? theme.surface : theme.surfaceAlt },
        ]}
      >
        {icon ? <Icon name={icon} size={20} color={focused ? theme.brand : theme.muted} /> : null}
        <TextInput
          {...input}
          testID={testID}
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={theme.muted}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, { color: theme.text }, ltr && styles.ltr]}
        />
      </View>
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
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget + 8,
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: spacing.md,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: minTouchTarget,
    fontSize: typography.size.lg,
    outlineWidth: 0,
  },
  ltr: { textAlign: 'left', writingDirection: 'ltr' },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  error: { fontSize: typography.size.sm + 1, fontWeight: '600', flex: 1 },
});
