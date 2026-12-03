import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../shared/ui/theme';
import type { ContractorsApi } from '../api/contractors-api';
import type { PeopleApi } from '../api/people-api';
import { ContractorsSection } from './ContractorsSection';
import { UsersSection } from './UsersSection';

/** «الإدارة» on the phone (ADR-074 part 3), platform admin only: users and contractors. */
export function AdminScreen({
  api,
  contractorsApi,
  onBack,
}: {
  api: PeopleApi;
  contractorsApi: ContractorsApi;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [tab, setTab] = useState<'users' | 'contractors'>('users');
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
      </View>
      {tab === 'users' ? <UsersSection api={api} /> : <ContractorsSection api={contractorsApi} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  header: { gap: spacing.xs },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
