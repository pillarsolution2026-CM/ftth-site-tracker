import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing } from '@ftth/ui-tokens';
import { LocaleSchema, type ContractorAccount, type Locale } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import {
  DiscardConfirm,
  useDiscardGuard,
  useEditedSince,
  useLeaveGuard,
} from '../../../shared/ui/DiscardConfirm';
import { Pill } from '../../../shared/ui/Card';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import type { ContractorsApi } from '../api/contractors-api';
import { contractorErrorMsg, translateMsg, type Msg } from '../model/contractors';
import { validateUserForm, type UserField, type UserFormValues } from '../model/people';
import { ltrText } from '../../../shared/ui/ltr-text';

const EMPTY: UserFormValues = { email: '', displayName: '', password: '', locale: 'ar' };

/**
 * «حسابات دخول المقاول» (ADR-053, ADR-074 part 3-B), platform admin only: the contractor's
 * read-only logins (they belong to the contractor, so every project shows the same list), a new
 * one with the initial password the admin hands over, stop / restart.
 */
export function ContractorAccountsPanel({
  projectId,
  registrationId,
  contractorName,
  api,
}: {
  projectId: string;
  registrationId: string;
  contractorName: string;
  api: ContractorsApi;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [items, setItems] = useState<ContractorAccount[] | null>(null);
  const [problem, setProblem] = useState<Msg | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState<UserFormValues>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<UserField, MessageKey>>>({});
  const [busy, setBusy] = useState<string | null>(null);
  // Something typed is asked about before it is dropped (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const entered = useEditedSince(form, adding);
  useLeaveGuard(entered);

  const load = useCallback(async () => {
    try {
      setItems((await api.listAccounts(projectId, registrationId)).items);
      setProblem(null);
    } catch (error) {
      setProblem(contractorErrorMsg(error));
    }
  }, [api, projectId, registrationId]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    const result = validateUserForm(form);
    setErrors(result.ok ? {} : result.errors);
    if (!result.ok) return;
    setBusy('new');
    try {
      const created = await api.createAccount(projectId, registrationId, result.payload);
      setItems((current) => [...(current ?? []), created]);
      setForm(EMPTY);
      setAdding(false);
      setProblem(null);
    } catch (error) {
      setProblem(contractorErrorMsg(error));
    } finally {
      setBusy(null);
    }
  };

  const toggle = async (account: ContractorAccount) => {
    setBusy(account.userId);
    try {
      const updated = await api.setAccountActive(
        projectId,
        registrationId,
        account.userId,
        !account.isActive,
      );
      setItems((current) =>
        (current ?? []).map((item) => (item.userId === updated.userId ? updated : item)),
      );
      setProblem(null);
    } catch (error) {
      setProblem(contractorErrorMsg(error));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View
      style={[styles.panel, { borderColor: theme.border }]}
      testID={`accounts-${registrationId}`}
    >
      <Text style={{ color: theme.muted }}>
        {t('contractorAccounts.intro', { name: contractorName })}
      </Text>
      {problem ? (
        <Text style={{ color: theme.danger, fontWeight: '700' }}>{translateMsg(t, problem)}</Text>
      ) : null}
      {items === null && problem === null ? (
        <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
      ) : null}
      {items?.length === 0 ? (
        <Text style={{ color: theme.muted }}>{t('contractorAccounts.none')}</Text>
      ) : null}
      {items?.map((account) => (
        <View key={account.userId} style={styles.account} testID={`account-${account.userId}`}>
          <View style={styles.head}>
            <Text style={{ color: theme.text, fontWeight: '700', flexShrink: 1 }}>
              {account.displayName}
            </Text>
            <Pill
              label={
                account.isActive ? t('contractorAccounts.active') : t('contractorAccounts.stopped')
              }
              tone={account.isActive ? 'success' : 'neutral'}
            />
          </View>
          <Text style={[styles.ltr, { color: theme.muted }]}>{account.email}</Text>
          <Button
            variant="outline"
            label={account.isActive ? t('admin.users.deactivate') : t('admin.users.reactivate')}
            busy={busy === account.userId}
            onPress={() => void toggle(account)}
            testID={`account-toggle-${account.userId}`}
          />
        </View>
      ))}
      {adding ? (
        <View style={styles.form}>
          <TextField
            label={t('contractorAccounts.email')}
            value={form.email}
            onChangeText={(email) => setForm({ ...form, email })}
            error={errors.email ? t(errors.email) : undefined}
            keyboardType="email-address"
            ltr
            testID="account-email"
          />
          <TextField
            label={t('contractorAccounts.displayName')}
            value={form.displayName}
            onChangeText={(displayName) => setForm({ ...form, displayName })}
            error={errors.displayName ? t(errors.displayName) : undefined}
            testID="account-name"
          />
          <TextField
            label={t('contractorAccounts.password')}
            value={form.password}
            onChangeText={(password) => setForm({ ...form, password })}
            error={errors.password ? t(errors.password) : undefined}
            secureTextEntry
            ltr
            testID="account-password"
          />
          <Text style={{ color: theme.muted }}>{t('contractorAccounts.passwordRule')}</Text>
          <View style={styles.row}>
            {LocaleSchema.options.map((locale: Locale) => (
              <Button
                key={locale}
                grow
                variant={form.locale === locale ? 'primary' : 'outline'}
                label={t(`admin.locales.${locale}`)}
                onPress={() => setForm({ ...form, locale })}
              />
            ))}
          </View>
          <View style={styles.row}>
            <Button
              grow
              icon="check"
              label={t('contractorAccounts.submit')}
              busy={busy === 'new'}
              onPress={() => void create()}
              testID="account-create"
            />
            <Button
              grow
              variant="outline"
              label={t('mobileFinance.cancel')}
              onPress={() => discard.guard(entered, () => setAdding(false))}
              testID="account-cancel"
            />
          </View>
          <DiscardConfirm guard={discard} />
        </View>
      ) : (
        <Button
          variant="secondary"
          icon="plus"
          label={t('contractorAccounts.new')}
          onPress={() => setAdding(true)}
          testID="account-new"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.sm },
  account: { gap: spacing.xs },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  form: { gap: spacing.sm },
  ltr: ltrText,
});
