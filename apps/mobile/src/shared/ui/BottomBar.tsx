import { Pressable, StyleSheet, Text, View } from 'react-native';
import { minTouchTarget } from '@ftth/ui-tokens';
import { Icon, type IconName } from './Icon';
import { useSafeInsets } from './safe-insets';
import { useTheme } from './theme';

export interface BottomBarItem {
  key: string;
  label: string;
  icon: IconName;
  onPress?: () => void;
  testID?: string;
}

/** The main sections of the app, always in the same place at the bottom of the home screen. */
export function BottomBar({
  items,
  current,
}: {
  items: readonly BottomBarItem[];
  current: string;
}) {
  const theme = useTheme();
  const insets = useSafeInsets();
  return (
    <View
      accessibilityRole="tablist"
      testID="bottom-bar"
      style={[
        styles.bar,
        { backgroundColor: theme.surface, borderColor: theme.border },
        { paddingBottom: 6 + insets.bottom },
      ]}
    >
      {items.map((item) => {
        const selected = item.key === current;
        const color = selected ? (theme.dark ? theme.text : theme.brand) : theme.muted;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={item.label}
            onPress={selected ? undefined : item.onPress}
            style={styles.item}
            testID={item.testID}
          >
            <View
              style={[styles.mark, { backgroundColor: selected ? theme.brand : 'transparent' }]}
            />
            <Icon name={item.icon} size={22} color={color} />
            <Text style={{ color, fontSize: 12, fontWeight: selected ? '800' : '600' }}>
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: 1, paddingBottom: 6 },
  item: { flex: 1, minHeight: minTouchTarget + 12, alignItems: 'center', gap: 2 },
  mark: { width: 28, height: 3, borderRadius: 2, marginBottom: 4 },
});
