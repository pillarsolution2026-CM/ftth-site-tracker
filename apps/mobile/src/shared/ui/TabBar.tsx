import { Pressable, StyleSheet, Text, View } from 'react-native';
import { minTouchTarget, spacing, typography } from '@ftth/ui-tokens';
import { useTheme } from './theme';

export interface TabItem<K extends string> {
  key: K;
  label: string;
  testID?: string;
}

/** How many tabs share a line on a phone: up to three, and four as two lines of two. */
export function tabsPerLine(count: number): number {
  return count === 4 ? 2 : Math.max(1, Math.min(count, 3));
}

/**
 * Inner pages of one screen as tabs side by side (owner trial 2026-12-08): every tab is shown at
 * once, in an even grid (tabsPerLine). A long name wraps inside its tab; a name is never cut.
 */
export function TabBar<K extends string>({
  tabs,
  value,
  onChange,
  testID,
}: {
  tabs: readonly TabItem<K>[];
  value: K;
  onChange: (key: K) => void;
  testID?: string;
}) {
  const theme = useTheme();
  // Each tab takes its share of the line; the gaps come out of the few per cent left over.
  const share = { flexBasis: `${Math.floor(100 / tabsPerLine(tabs.length)) - 4}%` as const };
  return (
    <View accessibilityRole="tablist" style={styles.bar} testID={testID}>
      {tabs.map((tab) => {
        const selected = tab.key === value;
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected }}
            aria-selected={selected}
            onPress={() => onChange(tab.key)}
            testID={tab.testID}
            style={({ pressed }) => [
              styles.tab,
              share,
              {
                backgroundColor: selected ? theme.brand : theme.surfaceAlt,
                borderColor: selected ? theme.brand : theme.border,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.label,
                {
                  color: selected ? theme.brandContrast : theme.text,
                },
              ]}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tab: {
    flexGrow: 1,
    flexShrink: 1,
    minHeight: minTouchTarget + 4,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderWidth: 1.5,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { maxWidth: '100%', fontSize: typography.size.md, fontWeight: '700', textAlign: 'center' },
});
