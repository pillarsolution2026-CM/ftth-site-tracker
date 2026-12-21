import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { ltr } from '@ftth/i18n';
import { useAuth } from '../../auth/hooks/AuthProvider';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { BottomBar, type BottomBarItem } from '../../../shared/ui/BottomBar';
import { Button } from '../../../shared/ui/Button';
import { Card, IconBadge, Pill, SectionTitle } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import { TextField } from '../../../shared/ui/TextField';
import { useSafeInsets } from '../../../shared/ui/safe-insets';
import { useTheme } from '../../../shared/ui/theme';
import { membershipHasNoSites } from '../../sync/model/drawing-picker';
import { HOME_SEARCH_FROM, filterHomeProjects, homeProjects } from '../model/home-projects';
import { readLastPlace, type LastPlace } from '../model/last-place';

/** First letters of the name, for the round avatar. */
function initialsOf(name: string): string {
  const parts = name
    .replace(/@.*/, '')
    .split(/[\s._-]+/)
    .filter(Boolean);
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

/**
 * Home (owner's UX round, 2026-12-12): «كمّل من مكان ما وقفت», then one clean card per project
 * that says what waits in it; opening a card goes to the project page. Admin and settings sit in
 * the bar at the bottom, always in the same place.
 */
export function ProjectsScreen({
  onOpen,
  onContinue,
  onAdmin,
  onSettings,
}: {
  onOpen: (projectId: string) => void;
  /** Back to the last section the user opened, if one is remembered. */
  onContinue?: ((place: LastPlace) => void) | undefined;
  /** «الإدارة» (ADR-074 part 3): users and contractors, platform admin only. */
  onAdmin?: (() => void) | undefined;
  onSettings?: (() => void) | undefined;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const insets = useSafeInsets();
  const { me } = useAuth();
  const name = me?.displayName ?? '';
  const forward = locale === 'ar' ? 'chevronBack' : 'chevronForward';
  const cards = me ? homeProjects(me) : [];
  const [last, setLast] = useState<LastPlace | null>(null);
  const [query, setQuery] = useState('');
  const searchable = cards.length > HOME_SEARCH_FROM;
  const shown = searchable ? filterHomeProjects(cards, query) : cards;
  useEffect(() => {
    let live = true;
    void readLastPlace().then((place) => {
      if (live) setLast(place);
    });
    return () => {
      live = false;
    };
  }, []);
  const lastProject = last ? cards.find((card) => card.projectId === last.projectId) : undefined;
  const tabs: BottomBarItem[] = [
    { key: 'projects', label: t('mobileUx.tabs.projects'), icon: 'home' },
    ...(onAdmin && me?.isAdmin
      ? [
          {
            key: 'admin',
            label: t('mobileUx.tabs.admin'),
            icon: 'lock' as const,
            onPress: onAdmin,
            testID: 'open-admin',
          },
        ]
      : []),
    ...(onSettings
      ? [
          {
            key: 'settings',
            label: t('mobileUx.tabs.settings'),
            icon: 'settings' as const,
            onPress: onSettings,
            testID: 'open-settings',
          },
        ]
      : []),
  ];
  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View
          style={[
            styles.header,
            {
              backgroundColor: theme.navy,
              borderBottomColor: theme.accent,
              paddingTop: spacing.xxl + insets.top,
            },
          ]}
        >
          <View style={[styles.avatar, { backgroundColor: theme.accent }]}>
            <Text style={[styles.initials, { color: theme.onAccent }]}>
              {initialsOf(name) || '•'}
            </Text>
          </View>
          <View style={styles.headerText}>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.onNavy }]}>
              {t('mobileUx.home.hello', { name })}
            </Text>
            <View style={styles.chips}>
              {me?.isAdmin ? (
                <Text
                  style={[styles.chip, { backgroundColor: theme.accent, color: theme.onAccent }]}
                >
                  {t('roles.admin')}
                </Text>
              ) : null}
              <Text style={[styles.chip, { color: theme.onNavy }]}>
                {t('mobileUx.home.projectsCount', { count: ltr(cards.length) })}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.body}>
          {last && lastProject && onContinue ? (
            <Card style={{ backgroundColor: theme.brandSoft, borderColor: theme.brand }}>
              <Text style={{ color: theme.muted, fontWeight: '700' }}>
                {t('mobileUx.home.continue')}
              </Text>
              {/* Separate pieces, so a Latin project name never swaps places with the section. */}
              <View style={styles.place} testID="home-continue-place">
                <Text style={[styles.projectName, { color: theme.text }]}>
                  {lastProject.projectName}
                </Text>
                <Text style={{ color: theme.muted }}>‹</Text>
                <Text style={[styles.projectName, { color: theme.text }]}>
                  {t(`mobileUx.project.${last.section}`)}
                </Text>
              </View>
              <Button
                icon={forward}
                label={t('mobileUx.home.continueButton')}
                onPress={() => onContinue(last)}
                testID="home-continue"
              />
            </Card>
          ) : null}
          <SectionTitle>{t('field.chooseProject')}</SectionTitle>
          {searchable ? (
            <TextField
              testID="home-search"
              label={t('mobileUx.home.search')}
              icon="search"
              value={query}
              onChangeText={setQuery}
            />
          ) : null}
          {searchable && shown.length === 0 ? (
            <Card>
              <Text testID="home-no-match" style={{ color: theme.muted }}>
                {t('mobileUx.home.noMatch')}
              </Text>
            </Card>
          ) : null}
          {cards.length > 0 ? (
            shown.map((membership) => (
              <Card
                key={`${membership.projectId}-${membership.role}`}
                onPress={() => onOpen(membership.projectId)}
                testID={`project-${membership.projectId}`}
                accessibilityLabel={membership.projectName}
              >
                <View style={styles.projectRow}>
                  <IconBadge name="map" />
                  <View style={styles.projectText}>
                    <Text style={[styles.projectName, { color: theme.text }]}>
                      {membership.projectName}
                    </Text>
                    <Pill label={t(`roles.${membership.role}`)} tone="brand" icon="user" />
                  </View>
                  <Icon name={forward} size={22} color={theme.muted} />
                </View>
                {membershipHasNoSites(membership) ? (
                  <View style={[styles.warning, { backgroundColor: theme.warningSoft }]}>
                    <Icon name="alert" size={18} color={theme.warning} />
                    <Text
                      style={[styles.warningText, { color: theme.warning }]}
                      testID={`no-sites-${membership.projectId}`}
                    >
                      {t('mobileSites.noSites')}
                    </Text>
                  </View>
                ) : null}
              </Card>
            ))
          ) : (
            <Card>
              <Text style={{ color: theme.muted }}>{t('auth.noMemberships')}</Text>
            </Card>
          )}
        </View>
      </ScrollView>
      {tabs.length > 1 ? <BottomBar items={tabs} current="projects" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingBottom: spacing.xxl },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xxl,
    paddingBottom: spacing.xl,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    borderBottomWidth: 3,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs + 2, marginTop: spacing.xs },
  chip: {
    fontSize: typography.size.sm,
    fontWeight: '700',
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: { fontSize: typography.size.lg, fontWeight: '800', writingDirection: 'ltr' },
  headerText: { flex: 1 },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  body: { padding: spacing.lg, gap: spacing.md },
  place: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  projectRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  projectText: { flex: 1, gap: spacing.xs + 2 },
  projectName: { fontSize: typography.size.lg, fontWeight: '800' },
  warning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: 12,
    padding: spacing.sm + 2,
  },
  warningText: { flex: 1, fontWeight: '600' },
});
