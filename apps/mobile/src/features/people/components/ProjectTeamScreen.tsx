import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../shared/ui/theme';
import type { ContractorsApi } from '../api/contractors-api';
import type { PeopleApi } from '../api/people-api';
import type { pickFile } from '../../../shared/device/pick-file';
import type { ImportApi } from '../../excel-import/api/import-api';
import { ProjectContractorsSection } from './ProjectContractorsSection';
import { SupervisorSitesSection } from './SupervisorSitesSection';
import { TeamSection } from './TeamSection';

/**
 * «فريق المشروع» on the phone (ADR-074 part 3). A platform admin sees the team (roles), the
 * supervisors' sites and the contractors; a project admin / PM sets the sites and reads the
 * contractors, as on the web. Online only.
 */
export function ProjectTeamScreen({
  projectId,
  isAdmin,
  api,
  contractorsApi,
  importApi,
  pick,
  onBack,
}: {
  projectId: string;
  isAdmin: boolean;
  api: PeopleApi;
  contractorsApi: ContractorsApi;
  importApi: ImportApi;
  /** The file picker (tests give a fake). */
  pick?: typeof pickFile | undefined;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [tab, setTab] = useState<'team' | 'sites' | 'contractors'>(isAdmin ? 'team' : 'sites');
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
      <View style={styles.row}>
        {isAdmin ? (
          <Button
            grow
            variant={tab === 'team' ? 'primary' : 'outline'}
            label={t('admin.assignments.title')}
            onPress={() => setTab('team')}
            testID="team-tab-team"
          />
        ) : null}
        <Button
          grow
          variant={tab === 'sites' ? 'primary' : 'outline'}
          label={t('mobilePeople.tabSites')}
          onPress={() => setTab('sites')}
          testID="team-tab-sites"
        />
        <Button
          grow
          variant={tab === 'contractors' ? 'primary' : 'outline'}
          label={t('contractors.title')}
          onPress={() => setTab('contractors')}
          testID="team-tab-contractors"
        />
      </View>
      {tab === 'team' && isAdmin ? (
        <TeamSection
          projectId={projectId}
          api={api}
          onChanged={() => setReloadKey((key) => key + 1)}
        />
      ) : tab === 'contractors' ? (
        <ProjectContractorsSection
          projectId={projectId}
          isAdmin={isAdmin}
          api={contractorsApi}
          importApi={importApi}
          pick={pick}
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
