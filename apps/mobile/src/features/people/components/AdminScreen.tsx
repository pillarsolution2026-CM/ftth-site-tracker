import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { TabBar } from '../../../shared/ui/TabBar';
import { useTheme } from '../../../shared/ui/theme';
import type { ContractsApi } from '../api/contracts-api';
import type { ContractorsApi } from '../api/contractors-api';
import type { PeopleApi } from '../api/people-api';
import { ContractorsSection } from './ContractorsSection';
import { ContractsSection } from './ContractsSection';
import { UsersSection } from './UsersSection';
import type { WorkOrdersApi } from '../../work-orders/api/work-orders-api';
import { ProjectsSection } from '../../work-orders/components/ProjectsSection';
import { useGuardedLeave } from '../../../shared/ui/DiscardConfirm';

/**
 * «الإدارة» on the phone (ADR-074 parts 3–4, ADR-075), platform admin only: users, contractors,
 * contracts and projects.
 */
export function AdminScreen({
  api,
  contractorsApi,
  contractsApi,
  workOrdersApi,
  onBack,
  onOpenContract,
  onOpenWorkOrder,
  refreshKey = 0,
  initialTab = 'users',
}: {
  api: PeopleApi;
  contractorsApi: ContractorsApi;
  contractsApi: ContractsApi;
  workOrdersApi: Pick<WorkOrdersApi, 'listProjects' | 'listContracts' | 'createProject'>;
  onBack: () => void;
  onOpenContract: (contractId: string) => void;
  /** A project's work order (ADR-075). */
  onOpenWorkOrder: (projectId: string) => void;
  /** Changes when the screen comes back into view (useReturnCount): the lists load again. */
  refreshKey?: number;
  /** Opens on this tab (the import's «إضافة مقاول جديد» link opens «contractors»). */
  initialTab?: 'users' | 'contractors' | 'contracts' | 'projects';
}) {
  const { t } = useI18n();
  const theme = useTheme();
  // Leaving with a form half typed asks first (owner trial 2026-12-21).
  const leave = useGuardedLeave();
  const [tab, setTab] = useState<'users' | 'contractors' | 'contracts' | 'projects'>(initialTab);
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
        <Text style={[styles.title, { color: theme.text }]}>{t('admin.title')}</Text>
      </View>
      <TabBar
        value={tab}
        onChange={setTab}
        testID="admin-tabs"
        tabs={[
          { key: 'users', label: t('admin.users.title'), testID: 'admin-tab-users' },
          { key: 'contractors', label: t('contractors.title'), testID: 'admin-tab-contractors' },
          { key: 'contracts', label: t('admin.contracts.title'), testID: 'admin-tab-contracts' },
          { key: 'projects', label: t('admin.allProjects'), testID: 'admin-tab-projects' },
        ]}
      />
      {tab === 'users' ? (
        <UsersSection api={api} />
      ) : tab === 'contractors' ? (
        <ContractorsSection api={contractorsApi} />
      ) : tab === 'contracts' ? (
        <ContractsSection api={contractsApi} onOpen={onOpenContract} refreshKey={refreshKey} />
      ) : (
        <ProjectsSection
          api={workOrdersApi}
          onOpenWorkOrder={onOpenWorkOrder}
          refreshKey={refreshKey}
        />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  header: { gap: spacing.xs },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
});
