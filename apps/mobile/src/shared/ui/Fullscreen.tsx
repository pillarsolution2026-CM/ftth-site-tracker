import { useEffect, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeInsets } from './safe-insets';
import { minTouchTarget, spacing } from '@ftth/ui-tokens';
import { useI18n } from '../i18n/I18nProvider';
import { Icon, type IconName } from './Icon';
import { useTheme } from './theme';

/**
 * «ملء الشاشة» for a drawing (owner 2026-12-21): the screen hides its title, toolbars and cards
 * while `on`, so only the drawing shows. The phone's back button leaves full screen first.
 */
export function useFullscreen() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!on) return undefined;
    // Registered last, so it runs before the screen's own «رجوع».
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setOn(false);
      return true;
    });
    return () => sub.remove();
  }, [on]);
  return { on, enter: () => setOn(true), exit: () => setOn(false) };
}

export interface FullscreenTool {
  icon: IconName;
  label: string;
  onPress: () => void;
  testID: string;
}

/**
 * What stays over a drawing in full screen: the system status bar hidden, and a small column of
 * round buttons at the top corner, the first one leaving full screen.
 */
export function FullscreenControls({
  onExit,
  tools = [],
  testID,
}: {
  onExit: () => void;
  /** More buttons under «الخروج من ملء الشاشة», such as zoom. */
  tools?: FullscreenTool[];
  testID: string;
}) {
  const { t } = useI18n();
  const insets = useSafeInsets();
  const all: FullscreenTool[] = [
    { icon: 'collapse', label: t('mobileUx.fullscreen.exit'), onPress: onExit, testID },
    ...tools,
  ];
  return (
    <>
      <StatusBar hidden />
      <View
        pointerEvents="box-none"
        style={[styles.column, { top: insets.top + spacing.sm, end: spacing.sm }]}
      >
        {all.map((tool) => (
          <RoundTool key={tool.testID} {...tool} />
        ))}
      </View>
    </>
  );
}

function RoundTool({ icon, label, onPress, testID }: FullscreenTool) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.tool,
        theme.shadow as ViewStyle,
        {
          backgroundColor: theme.navy,
          borderColor: theme.accent,
          opacity: pressed ? 0.85 : 0.92,
        },
      ]}
    >
      <Icon name={icon} size={22} color={theme.onNavy} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  column: { position: 'absolute', gap: spacing.sm, zIndex: 10 },
  tool: {
    alignItems: 'center',
    justifyContent: 'center',
    width: minTouchTarget + 4,
    height: minTouchTarget + 4,
    borderRadius: 999,
    borderWidth: 1.5,
  },
});
