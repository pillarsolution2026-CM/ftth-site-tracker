import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import { LanguageSwitcher } from '../../../shared/ui/LanguageSwitcher';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import { useLoginForm } from '../hooks/useLoginForm';

/** Product name, not translated: the name under the app icon on the phone. */
export const APP_NAME = 'مستخلصي';

export function LoginScreen() {
  const { t } = useI18n();
  const theme = useTheme();
  const form = useLoginForm();

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: theme.canvas }}
      contentContainerStyle={styles.content}
    >
      <View style={[styles.hero, { backgroundColor: theme.navy }, theme.shadow]}>
        <View style={[styles.logo, { backgroundColor: theme.accent }]}>
          <Icon name="brand" size={34} color={theme.onAccent} />
        </View>
        <Text accessibilityRole="header" style={[styles.appName, { color: theme.onNavy }]}>
          {APP_NAME}
        </Text>
        <Text style={[styles.tagline, { color: theme.onNavy }]}>{t('auth.mobileApp.title')}</Text>
        <View style={[styles.accentLine, { backgroundColor: theme.accent }]} />
      </View>

      <Card style={styles.card}>
        <Text style={[styles.title, { color: theme.text }]}>{t('auth.title')}</Text>
        <TextField
          testID="login-email"
          label={t('auth.email')}
          icon="mail"
          value={form.email}
          onChangeText={form.setEmail}
          keyboardType="email-address"
          autoComplete="email"
          ltr
          error={form.fieldErrors.email ? t(form.fieldErrors.email) : undefined}
        />
        <TextField
          testID="login-password"
          label={t('auth.password')}
          icon="lock"
          value={form.password}
          onChangeText={form.setPassword}
          secureTextEntry
          autoComplete="current-password"
          ltr
          error={form.fieldErrors.password ? t(form.fieldErrors.password) : undefined}
        />

        {form.submitError ? (
          <View style={[styles.errorBox, { backgroundColor: theme.dangerSoft }]}>
            <Icon name="alert" size={20} color={theme.danger} />
            <Text
              testID="login-error"
              accessibilityRole="alert"
              style={[styles.error, { color: theme.danger }]}
            >
              {t(form.submitError)}
            </Text>
          </View>
        ) : null}

        <Button
          testID="login-submit"
          label={t('auth.submit')}
          onPress={() => void form.submit()}
          busy={form.submitting}
        />
      </Card>

      <View style={styles.footer}>
        <LanguageSwitcher />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.xl,
    gap: spacing.xl,
    flexGrow: 1,
    justifyContent: 'center',
    maxWidth: 520,
    width: '100%',
    alignSelf: 'center',
  },
  hero: {
    alignItems: 'center',
    gap: spacing.xs,
    borderRadius: 24,
    paddingVertical: spacing.xl + spacing.sm,
    paddingHorizontal: spacing.xl,
    overflow: 'hidden',
  },
  logo: {
    width: 72,
    height: 72,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
    boxShadow: '0 0 0 4px rgba(255, 255, 255, 0.08)',
  },
  appName: { fontSize: typography.size.xl + 6, fontWeight: '800' },
  tagline: { fontSize: typography.size.md, fontWeight: '600', opacity: 0.85, textAlign: 'center' },
  accentLine: { width: 44, height: 4, borderRadius: 2, marginTop: spacing.sm },
  card: { gap: spacing.lg, padding: spacing.xl },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: 12,
    padding: spacing.md,
  },
  error: { fontSize: typography.size.md, fontWeight: '600', flex: 1 },
  footer: { paddingHorizontal: spacing.xs },
});
