import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../shared/ui/theme';
import type { PeopleApi } from '../api/people-api';
import { SupervisorSitesSection } from './SupervisorSitesSection';
import { TeamSection } from './TeamSection';

/**
 * «فريق المشروع» on the phone (ADR-074 part 3-A). A platform admin sees the team (roles) and the
 * supervisors' sites; a project admin / PM sees only the sites, as on the web. Online only.
 */
export function ProjectTeamScreen({
  projectId,
  isAdmin,
  api,
  onBack,
}: {
  projectId: string;
  isAdmin: boolean;
  api: PeopleApi;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [tab, setTab] = useState<'team' | 'sites'>(isAdmin ? 'team' : 'sites');
  const [reloadKey, setReloadKey] = useState(0);
  return (
    <ScrollView
      style={{ backgroundColor: theme.canvas }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <Button
          variant="ghost"
          icon="chevronBack"
          label={t('mobileFinance.back')}
          onPress={onBack}
        />
        <Text style={[styles.title, { color: theme.text }]}>{t('mobilePeople.teamTitle')}</Text>
      </View>
      {isAdmin ? (
        <View style={styles.row}>
          <Button
            grow
            variant={tab === 'team' ? 'primary' : 'outline'}
            label={t('admin.assignments.title')}
            onPress={() => setTab('team')}
            testID="team-tab-team"
          />
          <Button
            grow
            variant={tab === 'sites' ? 'primary' : 'outline'}
            label={t('mobilePeople.tabSites')}
            onPress={() => setTab('sites')}
            testID="team-tab-sites"
          />
        </View>
      ) : null}
      {tab === 'team' && isAdmin ? (
        <TeamSection
          projectId={projectId}
          api={api}
          onChanged={() => setReloadKey((key) => key + 1)}
        />
      ) : (
        <SupervisorSitesSection projectId={projectId} api={api} reloadKey={reloadKey} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  header: { gap: spacing.xs },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
