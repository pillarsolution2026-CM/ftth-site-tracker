import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../shared/ui/theme';
import type { ContractsApi } from '../api/contracts-api';
import type { ContractorsApi } from '../api/contractors-api';
import type { PeopleApi } from '../api/people-api';
import { ContractorsSection } from './ContractorsSection';
import { ContractsSection } from './ContractsSection';
import { UsersSection } from './UsersSection';

/** «الإدارة» on the phone (ADR-074 parts 3–4), platform admin only: users, contractors, contracts. */
export function AdminScreen({
  api,
  contractorsApi,
  contractsApi,
  onBack,
  onOpenContract,
  refreshKey = 0,
}: {
  api: PeopleApi;
  contractorsApi: ContractorsApi;
  contractsApi: ContractsApi;
  onBack: () => void;
  onOpenContract: (contractId: string) => void;
  /** Changes when the screen comes back into view (useReturnCount): the contracts load again. */
  refreshKey?: number;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [tab, setTab] = useState<'users' | 'contractors' | 'contracts'>('users');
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
        <Text style={[styles.title, { color: theme.text }]}>{t('admin.title')}</Text>
      </View>
      <View style={styles.row}>
        <Button
          grow
          variant={tab === 'users' ? 'primary' : 'outline'}
          label={t('admin.users.title')}
          onPress={() => setTab('users')}
          testID="admin-tab-users"
        />
        <Button
          grow
          variant={tab === 'contractors' ? 'primary' : 'outline'}
          label={t('contractors.title')}
          onPress={() => setTab('contractors')}
          testID="admin-tab-contractors"
        />
        <Button
          grow
          variant={tab === 'contracts' ? 'primary' : 'outline'}
          label={t('admin.contracts.title')}
          onPress={() => setTab('contracts')}
          testID="admin-tab-contracts"
        />
      </View>
      {tab === 'users' ? (
        <UsersSection api={api} />
      ) : tab === 'contractors' ? (
        <ContractorsSection api={contractorsApi} />
      ) : (
        <ContractsSection api={contractsApi} onOpen={onOpenContract} refreshKey={refreshKey} />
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
