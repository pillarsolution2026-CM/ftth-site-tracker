import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import {
  ASSIGNABLE_ROLES,
  type AdminUser,
  type AssignableRole,
  type Assignment,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, Pill } from '../../../shared/ui/Card';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import { MessageCard } from '../../finance/components/ProblemCard';
import type { PeopleApi } from '../api/people-api';
import { assignableUsers, matchesSearch, peopleErrorKey, sortAssignments } from '../model/people';
import { ltrText } from '../../../shared/ui/ltr-text';

/**
 * «فريق المشروع» (ADR-074 part 3-A), platform admin only: who holds which role on the project,
 * add a user with a role, remove one. A supervisor's sites are set in the next section.
 */
export function TeamSection({
  projectId,
  api,
  onChanged,
}: {
  projectId: string;
  api: PeopleApi;
  /** Called after a change, so the supervisor list reloads. */
  onChanged?: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [items, setItems] = useState<Assignment[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [adding, setAdding] = useState(false);
  const [role, setRole] = useState<AssignableRole>('supervisor');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [assignments, userList] = await Promise.all([
        api.listAssignments(projectId),
        api.listUsers(),
      ]);
      setItems(sortAssignments(assignments.items));
      setUsers(assignableUsers(userList.items));
      setProblem(null);
    } catch (error) {
      setProblem(peopleErrorKey(error));
    } finally {
      setLoading(false);
    }
  }, [api, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const assign = async (user: AdminUser) => {
    setBusy(user.id);
    try {
      const created = await api.assign(projectId, user.id, role);
      setItems((current) => sortAssignments([...current, created]));
      setProblem(null);
      setAdding(false);
      setSearch('');
      onChanged?.();
    } catch (error) {
      setProblem(peopleErrorKey(error));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (assignment: Assignment) => {
    setBusy(assignment.id);
    setConfirming(null);
    try {
      await api.unassign(projectId, assignment.id);
      setItems((current) => current.filter((item) => item.id !== assignment.id));
      setProblem(null);
      onChanged?.();
    } catch (error) {
      setProblem(peopleErrorKey(error));
    } finally {
      setBusy(null);
    }
  };

  // A user already holding the picked role is not offered again.
  const taken = new Set(items.filter((item) => item.role === role).map((item) => item.userId));
  const candidates = users.filter((user) => !taken.has(user.id) && matchesSearch(user, search));

  return (
    <View style={styles.section} testID="team-section">
      <Text style={[styles.title, { color: theme.text }]}>{t('admin.assignments.title')}</Text>
      {problem ? (
        <MessageCard
          messageKey={problem}
          onRetry={items.length === 0 ? () => void load() : undefined}
        />
      ) : null}
      {loading && items.length === 0 ? (
        <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
      ) : null}
      {!loading && items.length === 0 && problem === null ? (
        <Card>
          <Text style={{ color: theme.muted }}>{t('admin.assignments.none')}</Text>
        </Card>
      ) : null}

      {items.map((item) => (
        <Card key={item.id} testID={`assignment-${item.id}`}>
          <View style={styles.cardHead}>
            <Text style={[styles.name, { color: theme.text }]}>{item.userDisplayName}</Text>
            <Pill label={t(`roles.${item.role}`)} tone="brand" icon="user" />
          </View>
          <Text style={[styles.ltr, { color: theme.muted }]}>{item.userEmail}</Text>
          {item.userIsActive ? null : <Pill label={t('admin.users.inactive')} tone="warning" />}
          {confirming === item.id ? (
            <View style={styles.confirm}>
              <Text style={{ color: theme.danger, fontWeight: '700' }}>
                {t('admin.assignments.confirmRemove', {
                  name: item.userDisplayName,
                  role: t(`roles.${item.role}`),
                })}
              </Text>
              <View style={styles.row}>
                <Button
                  grow
                  variant="danger"
                  label={t('admin.assignments.remove')}
                  onPress={() => void remove(item)}
                  testID={`assignment-remove-yes-${item.id}`}
                />
                <Button
                  grow
                  variant="outline"
                  label={t('mobileFinance.cancel')}
                  onPress={() => setConfirming(null)}
                />
              </View>
            </View>
          ) : (
            <Button
              variant="outline"
              icon="close"
              label={t('admin.assignments.remove')}
              busy={busy === item.id}
              onPress={() => setConfirming(item.id)}
              testID={`assignment-remove-${item.id}`}
            />
          )}
        </Card>
      ))}

      {adding ? (
        <Card testID="assign-form">
          <Text style={{ color: theme.text, fontWeight: '700' }}>
            {t('admin.assignments.role')}
          </Text>
          <View style={styles.row}>
            {ASSIGNABLE_ROLES.map((option) => (
              <Button
                key={option}
                grow
                variant={role === option ? 'primary' : 'outline'}
                label={t(`roles.${option}`)}
                onPress={() => setRole(option)}
                testID={`assign-role-${option}`}
              />
            ))}
          </View>
          <TextField
            label={t('mobilePeople.search')}
            value={search}
            onChangeText={setSearch}
            testID="assign-search"
          />
          <Text style={{ color: theme.muted }}>{t('mobilePeople.pickUser')}</Text>
          {candidates.length === 0 ? (
            <Text style={{ color: theme.muted }}>{t('mobilePeople.noCandidates')}</Text>
          ) : null}
          {candidates.slice(0, 30).map((user) => (
            <Button
              key={user.id}
              variant="secondary"
              icon="user"
              label={`${user.displayName} · ${user.email}`}
              busy={busy === user.id}
              onPress={() => void assign(user)}
              testID={`assign-user-${user.id}`}
            />
          ))}
          <Button
            variant="outline"
            label={t('mobileFinance.cancel')}
            onPress={() => {
              setAdding(false);
              setSearch('');
            }}
          />
        </Card>
      ) : (
        <Button
          icon="plus"
          label={t('admin.assignments.add')}
          onPress={() => setAdding(true)}
          testID="assign-new"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  title: { fontSize: typography.size.lg, fontWeight: '800' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  name: { fontSize: typography.size.lg, fontWeight: '800', flexShrink: 1 },
  ltr: ltrText,
  confirm: { gap: spacing.sm },
});
