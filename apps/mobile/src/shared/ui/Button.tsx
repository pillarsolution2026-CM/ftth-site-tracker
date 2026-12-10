import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { minTouchTarget, spacing, typography } from '@ftth/ui-tokens';
import { Icon, type IconName } from './Icon';
import { useTheme, type Theme } from './theme';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';

interface ButtonProps {
  label: string;
  onPress: () => void;
  /**
   * primary: the next step (filled brand, 56 dp); secondary: other actions (tinted); outline:
   * a quiet alternative; danger: removes or rejects; ghost: text only (back, cancel in a bar).
   */
  variant?: ButtonVariant;
  icon?: IconName;
  busy?: boolean;
  disabled?: boolean;
  /**
   * Takes the free width of a row. It starts from its own text width, so a row of buttons wraps
   * to a new line instead of squeezing a label (owner trial 2026-12-08).
   */
  grow?: boolean;
  testID?: string;
}

function colorsOf(theme: Theme, variant: ButtonVariant, disabled: boolean) {
  if (disabled) {
    return { bg: theme.surfaceAlt, fg: theme.muted, border: theme.border };
  }
  switch (variant) {
    case 'primary':
      return { bg: theme.brand, fg: theme.brandContrast, border: theme.brand };
    case 'secondary':
      return {
        bg: theme.brandSoft,
        fg: theme.dark ? theme.text : theme.brand,
        border: theme.brandSoft,
      };
    case 'outline':
      return { bg: 'transparent', fg: theme.text, border: theme.border };
    case 'danger':
      return { bg: theme.dangerSoft, fg: theme.danger, border: theme.dangerSoft };
    case 'ghost':
      return {
        bg: 'transparent',
        fg: theme.dark ? theme.text : theme.brand,
        border: 'transparent',
      };
  }
}

/**
 * Primary buttons are large (56 dp); every variant meets the 44 dp minimum touch target. A label
 * is never cut: a long one wraps inside the button.
 */
export function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  busy = false,
  disabled = false,
  grow = false,
  testID,
}: ButtonProps) {
  const theme = useTheme();
  const primary = variant === 'primary';
  const c = colorsOf(theme, variant, disabled);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy || disabled, busy }}
      disabled={busy || disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        grow && styles.grow,
        {
          minHeight: primary ? 56 : minTouchTarget + 4,
          backgroundColor: c.bg,
          borderColor: c.border,
          opacity: pressed || busy ? 0.85 : 1,
          transform: [{ scale: pressed ? 0.98 : 1 }],
        },
        primary && !disabled ? theme.shadow : null,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={c.fg} />
      ) : (
        <View style={styles.content}>
          {icon ? <Icon name={icon} size={primary ? 22 : 20} color={c.fg} /> : null}
          <Text style={[styles.label, { color: c.fg }, primary && styles.primaryLabel]}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minWidth: minTouchTarget,
    borderRadius: 14,
    borderWidth: 1.5,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Not flex: 1 — a zero start width kept every button on one line, however long its text.
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto' },
  content: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, maxWidth: '100%' },
  label: { flexShrink: 1, fontSize: typography.size.md, fontWeight: '700', textAlign: 'center' },
  primaryLabel: { fontSize: typography.size.lg, fontWeight: '800' },
});
