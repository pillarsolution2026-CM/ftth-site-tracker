import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { TabBar } from '../../../shared/ui/TabBar';
import { useTheme } from '../../../shared/ui/theme';
import type { ContractorsApi } from '../api/contractors-api';
import type { PeopleApi } from '../api/people-api';
import type { pickFile } from '../../../shared/device/pick-file';
import type { ImportApi } from '../../excel-import/api/import-api';
import { ProjectContractorsSection } from './ProjectContractorsSection';
import { SupervisorSitesSection } from './SupervisorSitesSection';
import { TeamSection } from './TeamSection';
import { useGuardedLeave } from '../../../shared/ui/DiscardConfirm';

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
  initialTab,
  onAddContractor,
  refreshKey,
}: {
  projectId: string;
  isAdmin: boolean;
  api: PeopleApi;
  contractorsApi: ContractorsApi;
  importApi: ImportApi;
  /** The file picker (tests give a fake). */
  pick?: typeof pickFile | undefined;
  onBack: () => void;
  /** Opens on this tab (a link from another screen). */
  initialTab?: 'team' | 'sites' | 'contractors' | undefined;
  /** The «إضافة مقاول جديد» link of the contractor import. */
  onAddContractor?: (() => void) | undefined;
  refreshKey?: number | undefined;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  // Leaving with a form half typed asks first (owner trial 2026-12-21).
  const leave = useGuardedLeave();
  const [tab, setTab] = useState<'team' | 'sites' | 'contractors'>(
    initialTab ?? (isAdmin ? 'team' : 'sites'),
  );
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
          onPress={() => leave(onBack)}
        />
        <Text style={[styles.title, { color: theme.text }]}>{t('mobilePeople.teamTitle')}</Text>
      </View>
      <TabBar
        value={tab}
        onChange={setTab}
        tabs={[
          ...(isAdmin
            ? [
                {
                  key: 'team' as const,
                  label: t('admin.assignments.title'),
                  testID: 'team-tab-team',
                },
              ]
            : []),
          { key: 'sites', label: t('mobilePeople.tabSites'), testID: 'team-tab-sites' },
          { key: 'contractors', label: t('contractors.title'), testID: 'team-tab-contractors' },
        ]}
      />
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
          onAddContractor={onAddContractor}
          refreshKey={refreshKey ?? 0}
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
