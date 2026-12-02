import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LOCALES, type Locale } from '@ftth/i18n';
import { minTouchTarget, spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../i18n/I18nProvider';
import { Icon } from './Icon';
import { useTheme } from './theme';

const LABELS: Record<Locale, string> = { ar: 'العربية', en: 'English', fr: 'Français' };

/** The language as one segmented control. */
export function LanguageSwitcher() {
  const { locale, setLocale, needsRestart, t } = useI18n();
  const theme = useTheme();
  return (
    <View style={styles.wrapper}>
      <View style={styles.titleRow}>
        <Icon name="globe" size={18} color={theme.muted} />
        <Text style={[styles.title, { color: theme.muted }]}>{t('common.language')}</Text>
      </View>
      <View
        style={[styles.track, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
      >
        {LOCALES.map((code) => {
          const selected = code === locale;
          return (
            <Pressable
              key={code}
              testID={`lang-${code}`}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => void setLocale(code)}
              style={[
                styles.segment,
                selected && [{ backgroundColor: theme.surface }, theme.shadow],
              ]}
            >
              <Text
                style={{
                  color: selected ? (theme.dark ? theme.text : theme.brand) : theme.muted,
                  fontWeight: selected ? '800' : '600',
                }}
              >
                {LABELS[code]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {needsRestart ? (
        <Text accessibilityRole="alert" style={[styles.notice, { color: theme.warning }]}>
          {t('common.restartToApplyDirection')}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: spacing.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  title: { fontSize: typography.size.sm, fontWeight: '700' },
  track: { flexDirection: 'row', borderRadius: 14, borderWidth: 1, padding: 4, gap: 4 },
  segment: {
    flex: 1,
    minHeight: minTouchTarget,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notice: { fontSize: typography.size.sm, fontWeight: '600' },
});
