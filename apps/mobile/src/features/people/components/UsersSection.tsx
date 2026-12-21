import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { LocaleSchema, type AdminUser, type Locale } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import {
  DiscardConfirm,
  useDiscardGuard,
  useEditedSince,
  useLeaveGuard,
} from '../../../shared/ui/DiscardConfirm';
import { Card, Pill } from '../../../shared/ui/Card';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import { MessageCard } from '../../finance/components/ProblemCard';
import type { PeopleApi } from '../api/people-api';
import {
  matchesSearch,
  peopleErrorKey,
  sortUsers,
  validateUserForm,
  type UserField,
  type UserFormValues,
} from '../model/people';
import { ltrText } from '../../../shared/ui/ltr-text';

const EMPTY_FORM: UserFormValues = { email: '', displayName: '', password: '', locale: 'ar' };

/**
 * «المستخدمون» on the phone (ADR-074 part 3-A), platform admin only: every user, a new user with
 * the initial password the admin hands over (no email is sent), and stop / restart. Admins are
 * managed by the server command only, as on the web.
 */
export function UsersSection({ api }: { api: PeopleApi }) {
  const { t } = useI18n();
  const theme = useTheme();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<UserFormValues>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<UserField, MessageKey>>>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busyUser, setBusyUser] = useState<string | null>(null);
  // Something typed is asked about before it is dropped (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const entered = useEditedSince(form, formOpen);
  useLeaveGuard(entered);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setUsers(sortUsers((await api.listUsers()).items));
      setProblem(null);
    } catch (error) {
      setProblem(peopleErrorKey(error));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    const result = validateUserForm(form);
    setFieldErrors(result.ok ? {} : result.errors);
    if (!result.ok) return;
    setSaving(true);
    setNotice(null);
    try {
      const created = await api.createUser(result.payload);
      setUsers((current) => sortUsers([...current, created]));
      setForm(EMPTY_FORM);
      setFormOpen(false);
      setProblem(null);
      setNotice('admin.users.created');
    } catch (error) {
      setProblem(peopleErrorKey(error));
    } finally {
      setSaving(false);
    }
  };

  const setActive = async (user: AdminUser, active: boolean) => {
    setBusyUser(user.id);
    setConfirming(null);
    try {
      const updated = await api.setUserActive(user.id, active);
      setUsers((current) =>
        sortUsers(current.map((item) => (item.id === updated.id ? updated : item))),
      );
      setProblem(null);
    } catch (error) {
      setProblem(peopleErrorKey(error));
    } finally {
      setBusyUser(null);
    }
  };

  const shown = users.filter((user) => matchesSearch(user, search));

  return (
    <View style={styles.content} testID="users-section">
      <Text style={[styles.section, { color: theme.text }]}>{t('admin.users.title')}</Text>
      <Text style={{ color: theme.muted }}>{t('admin.users.adminsByCli')}</Text>

      {formOpen ? (
        <Card testID="user-form">
          <TextField
            label={t('admin.users.email')}
            value={form.email}
            onChangeText={(email) => setForm({ ...form, email })}
            error={fieldErrors.email ? t(fieldErrors.email) : undefined}
            keyboardType="email-address"
            ltr
            testID="user-email"
          />
          <TextField
            label={t('admin.users.displayName')}
            value={form.displayName}
            onChangeText={(displayName) => setForm({ ...form, displayName })}
            error={fieldErrors.displayName ? t(fieldErrors.displayName) : undefined}
            testID="user-name"
          />
          <TextField
            label={`${t('admin.users.password')} (${t('admin.users.passwordRule')})`}
            value={form.password}
            onChangeText={(password) => setForm({ ...form, password })}
            error={fieldErrors.password ? t(fieldErrors.password) : undefined}
            secureTextEntry
            ltr
            testID="user-password"
          />
          <Text style={{ color: theme.text, fontWeight: '700' }}>{t('admin.users.locale')}</Text>
          <View style={styles.row}>
            {LocaleSchema.options.map((locale: Locale) => (
              <Button
                key={locale}
                grow
                variant={form.locale === locale ? 'primary' : 'outline'}
                label={t(`admin.locales.${locale}`)}
                onPress={() => setForm({ ...form, locale })}
                testID={`user-locale-${locale}`}
              />
            ))}
          </View>
          <View style={styles.row}>
            <Button
              grow
              icon="check"
              label={t('admin.users.create')}
              busy={saving}
              onPress={() => void create()}
              testID="user-create"
            />
            <Button
              grow
              variant="outline"
              label={t('mobileFinance.cancel')}
              onPress={() =>
                discard.guard(entered, () => {
                  setFormOpen(false);
                  setFieldErrors({});
                })
              }
              testID="user-cancel"
            />
          </View>
          <DiscardConfirm guard={discard} />
        </Card>
      ) : (
        <Button
          icon="plus"
          label={t('admin.users.new')}
          onPress={() => {
            setFormOpen(true);
            setNotice(null);
          }}
          testID="user-new"
        />
      )}

      {notice ? (
        <Card testID="users-notice">
          <Text style={{ color: theme.text, fontWeight: '700' }}>{t(notice)}</Text>
        </Card>
      ) : null}
      {problem ? (
        <MessageCard
          messageKey={problem}
          onRetry={users.length === 0 ? () => void load() : undefined}
        />
      ) : null}

      <TextField
        label={t('mobilePeople.search')}
        value={search}
        onChangeText={setSearch}
        testID="users-search"
      />
      {!loading && users.length === 0 && problem === null ? (
        <Card>
          <Text style={{ color: theme.muted }}>{t('admin.users.none')}</Text>
        </Card>
      ) : null}
      {loading && users.length === 0 ? (
        <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
      ) : null}

      {shown.map((user) => (
        <Card key={user.id} testID={`user-${user.id}`}>
          <View style={styles.cardHead}>
            <Text style={[styles.name, { color: theme.text }]}>{user.displayName}</Text>
            <Pill
              label={user.isActive ? t('admin.users.active') : t('admin.users.inactive')}
              tone={user.isActive ? 'success' : 'neutral'}
            />
          </View>
          <Text style={[styles.ltr, { color: theme.muted }]}>{user.email}</Text>
          {user.isAdmin ? (
            <Pill label={t('admin.users.adminBadge')} tone="brand" icon="lock" />
          ) : confirming === user.id ? (
            <View style={styles.confirm}>
              <Text style={{ color: theme.danger, fontWeight: '700' }}>
                {t('admin.users.confirmDeactivate', { name: user.displayName })}
              </Text>
              <View style={styles.row}>
                <Button
                  grow
                  variant="danger"
                  label={t('admin.users.deactivate')}
                  onPress={() => void setActive(user, false)}
                  testID={`user-deactivate-yes-${user.id}`}
                />
                <Button
                  grow
                  variant="outline"
                  label={t('mobileFinance.cancel')}
                  onPress={() => setConfirming(null)}
                />
              </View>
            </View>
          ) : user.isActive ? (
            <Button
              variant="outline"
              label={t('admin.users.deactivate')}
              busy={busyUser === user.id}
              onPress={() => setConfirming(user.id)}
              testID={`user-deactivate-${user.id}`}
            />
          ) : (
            <Button
              variant="secondary"
              icon="refresh"
              label={t('admin.users.reactivate')}
              busy={busyUser === user.id}
              onPress={() => void setActive(user, true)}
              testID={`user-reactivate-${user.id}`}
            />
          )}
        </Card>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.md },
  section: { fontSize: typography.size.lg, fontWeight: '800' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  name: { fontSize: typography.size.lg, fontWeight: '800', flexShrink: 1 },
  ltr: ltrText,
  confirm: { gap: spacing.sm },
});
