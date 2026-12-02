import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { Icon, type IconName } from './Icon';
import { useTheme } from './theme';

/** A white (night: raised) surface with a soft shadow; pressable when `onPress` is given. */
export function Card({
  children,
  onPress,
  style,
  testID,
  accessibilityLabel,
  selected = false,
}: {
  children: ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
  selected?: boolean;
}) {
  const theme = useTheme();
  const base = [
    styles.card,
    {
      backgroundColor: selected ? theme.brandSoft : theme.surface,
      borderColor: selected ? theme.brand : theme.border,
    },
    theme.shadow,
    style,
  ];
  if (!onPress) {
    return (
      <View style={base} testID={testID}>
        {children}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [...base, pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] }]}
    >
      {children}
    </Pressable>
  );
}

export type PillTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

/** A small status label: always an icon or a word with the colour, never colour alone. */
export function Pill({
  label,
  tone = 'neutral',
  icon,
  testID,
}: {
  label: string;
  tone?: PillTone;
  icon?: IconName;
  testID?: string;
}) {
  const theme = useTheme();
  const colors = {
    neutral: { bg: theme.surfaceAlt, fg: theme.muted },
    brand: { bg: theme.brandSoft, fg: theme.dark ? theme.text : theme.brand },
    success: { bg: theme.successSoft, fg: theme.success },
    warning: { bg: theme.warningSoft, fg: theme.warning },
    danger: { bg: theme.dangerSoft, fg: theme.danger },
  }[tone];
  return (
    <View style={[styles.pill, { backgroundColor: colors.bg }]} testID={testID}>
      {icon ? <Icon name={icon} size={14} color={colors.fg} strokeWidth={2.5} /> : null}
      <Text style={[styles.pillText, { color: colors.fg }]}>{label}</Text>
    </View>
  );
}

/** A tinted round icon, used at the start of a card or header. */
export function IconBadge({
  name,
  tone = 'brand',
  size = 44,
}: {
  name: IconName;
  tone?: 'brand' | 'success' | 'warning' | 'danger';
  size?: number;
}) {
  const theme = useTheme();
  const c = {
    brand: [theme.brandSoft, theme.dark ? theme.text : theme.brand],
    success: [theme.successSoft, theme.success],
    warning: [theme.warningSoft, theme.warning],
    danger: [theme.dangerSoft, theme.danger],
  }[tone] as [string, string];
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: c[0],
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name={name} size={Math.round(size * 0.5)} color={c[1]} />
    </View>
  );
}

/** Title of a group of cards on a screen. */
export function SectionTitle({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return <Text style={[styles.section, { color: theme.muted }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: spacing.lg, gap: spacing.sm },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 4,
  },
  pillText: { fontSize: typography.size.sm, fontWeight: '700' },
  section: {
    fontSize: typography.size.sm,
    fontWeight: '800',
    letterSpacing: 0.3,
    marginTop: spacing.sm,
  },
});
