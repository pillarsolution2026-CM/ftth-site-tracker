import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { minTouchTarget, spacing, typography } from '@ftth/ui-tokens';
import { useAuth } from '../auth/hooks/AuthProvider';
import { useI18n } from '../../shared/i18n/I18nProvider';
import { Button } from '../../shared/ui/Button';
import { Card, Pill } from '../../shared/ui/Card';
import { Icon } from '../../shared/ui/Icon';
import { LanguageSwitcher } from '../../shared/ui/LanguageSwitcher';
import { ScreenHeader } from '../../shared/ui/ScreenHeader';
import { useTheme } from '../../shared/ui/theme';
import { THEME_CHOICES } from '../../shared/ui/theme-choice';
import { useThemeChoice } from '../../shared/ui/ThemeProvider';

/** «الإعدادات»: how the app looks (light, dark, like the phone), its language, and the account. */
export function SettingsScreen({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  const theme = useTheme();
  const { me, logout } = useAuth();
  const { choice, setChoice } = useThemeChoice();
  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      <ScreenHeader
        title={t('mobileUx.settings.title')}
        onBack={onBack}
        crumbs={[
          { label: t('mobileUx.tabs.projects'), onPress: onBack },
          { label: t('mobileUx.settings.title') },
        ]}
      />
      <ScrollView contentContainerStyle={styles.content}>
        <Card>
          <View style={styles.titleRow}>
            <Icon name={theme.dark ? 'moon' : 'sun'} size={18} color={theme.muted} />
            <Text style={[styles.label, { color: theme.muted }]}>
              {t('mobileUx.settings.appearance')}
            </Text>
          </View>
          <View
            style={[styles.track, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
          >
            {THEME_CHOICES.map((option) => {
              const selected = option === choice;
              return (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setChoice(option)}
                  style={[
                    styles.segment,
                    selected && [{ backgroundColor: theme.surface }, theme.shadow],
                  ]}
                  testID={`theme-${option}`}
                >
                  <Text
                    style={{
                      color: selected ? (theme.dark ? theme.text : theme.brand) : theme.muted,
                      fontWeight: selected ? '800' : '600',
                    }}
                  >
                    {t(`mobileUx.settings.${option}`)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={{ color: theme.muted }}>{t('mobileUx.settings.appearanceHint')}</Text>
        </Card>
        <Card>
          <LanguageSwitcher />
        </Card>
        <Card>
          <Text style={[styles.label, { color: theme.muted }]}>
            {t('mobileUx.settings.account')}
          </Text>
          <Text style={[styles.name, { color: theme.text }]}>{me?.displayName ?? ''}</Text>
          {me?.isAdmin ? <Pill label={t('roles.admin')} tone="brand" icon="user" /> : null}
          <Button
            variant="outline"
            icon="logout"
            label={t('common.logout')}
            onPress={() => void logout()}
            testID="settings-logout"
          />
        </Card>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  label: { fontSize: typography.size.sm, fontWeight: '700' },
  name: { fontSize: typography.size.lg, fontWeight: '800' },
  track: { flexDirection: 'row', borderRadius: 14, borderWidth: 1, padding: 4, gap: 4 },
  segment: {
    flex: 1,
    minHeight: minTouchTarget,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
