import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import type { SupervisorSitesResponse } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, Pill } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import { MessageCard } from '../../finance/components/ProblemCard';
import type { PeopleApi } from '../api/people-api';
import {
  groupSitesByWorkOrder,
  peopleErrorKey,
  sameSet,
  sitesErrorKey,
  toggleSite,
} from '../model/people';

/**
 * «توزيع المواقع على المشرفين» (ADR-054, ADR-074 part 3-A): admin or PM. Each supervisor holds
 * the sites he sees and records on; none = he sees nothing. One save replaces his sites.
 */
export function SupervisorSitesSection({
  projectId,
  api,
  reloadKey = 0,
}: {
  projectId: string;
  api: PeopleApi;
  /** Bumped after a team change, to reload the supervisors. */
  reloadKey?: number;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [data, setData] = useState<SupervisorSitesResponse | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.supervisorSites(projectId));
      setProblem(null);
    } catch (error) {
      setProblem(peopleErrorKey(error));
    }
  }, [api, projectId]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const groups = data ? groupSitesByWorkOrder(data.sites) : [];
  const siteName = new Map((data?.sites ?? []).map((site) => [site.siteId, site.name]));

  const save = async (userId: string) => {
    setSaving(true);
    try {
      const updated = await api.replaceSupervisorSites(projectId, userId, picked);
      setData((current) =>
        current
          ? {
              ...current,
              supervisors: current.supervisors.map((item) =>
                item.userId === updated.userId ? updated : item,
              ),
            }
          : current,
      );
      setProblem(null);
      setSaved(userId);
      setOpen(null);
    } catch (error) {
      setProblem(sitesErrorKey(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.section} testID="sites-section">
      <Text style={[styles.title, { color: theme.text }]}>{t('supervisorSites.title')}</Text>
      <Text style={{ color: theme.muted }}>{t('supervisorSites.note')}</Text>
      {problem ? <MessageCard messageKey={problem} onRetry={() => void load()} /> : null}
      {data === null && problem === null ? (
        <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
      ) : null}
      {data && data.supervisors.length === 0 ? (
        <Card>
          <Text style={{ color: theme.muted }}>{t('supervisorSites.noSupervisors')}</Text>
        </Card>
      ) : null}
      {data && data.supervisors.length > 0 && data.sites.length === 0 ? (
        <Card>
          <Text style={{ color: theme.muted }}>{t('supervisorSites.noSites')}</Text>
        </Card>
      ) : null}

      {data?.supervisors.map((supervisor) => {
        const isOpen = open === supervisor.userId;
        return (
          <Card key={supervisor.userId} testID={`supervisor-${supervisor.userId}`}>
            <View style={styles.cardHead}>
              <Text style={[styles.name, { color: theme.text }]}>{supervisor.displayName}</Text>
              <Pill
                label={t('supervisorSites.count', { count: supervisor.siteIds.length })}
                tone={supervisor.siteIds.length === 0 ? 'warning' : 'brand'}
              />
            </View>
            {supervisor.isActive ? null : <Pill label={t('admin.users.inactive')} tone="neutral" />}
            {!isOpen ? (
              <>
                <Text style={{ color: theme.muted }}>
                  {supervisor.siteIds.length === 0
                    ? t('mobilePeople.noSitesYet')
                    : supervisor.siteIds.map((id) => siteName.get(id) ?? '—').join(' · ')}
                </Text>
                {saved === supervisor.userId ? (
                  <Text style={{ color: theme.brand, fontWeight: '700' }}>
                    {t('supervisorSites.saved')}
                  </Text>
                ) : null}
                {data.sites.length > 0 ? (
                  <Button
                    variant="secondary"
                    icon="pencil"
                    label={t('mobilePeople.editSites')}
                    onPress={() => {
                      setOpen(supervisor.userId);
                      setPicked([...supervisor.siteIds]);
                      setSaved(null);
                    }}
                    testID={`supervisor-edit-${supervisor.userId}`}
                  />
                ) : null}
              </>
            ) : (
              <View style={styles.picker}>
                {groups.map((group) => (
                  <View key={group.workOrderId} style={styles.picker}>
                    <Text style={{ color: theme.text, fontWeight: '700' }}>
                      {t('supervisorSites.workOrder')} {group.workOrderNumber}
                    </Text>
                    <View style={styles.row}>
                      {group.sites.map((site) => {
                        const on = picked.includes(site.siteId);
                        return (
                          <Button
                            key={site.siteId}
                            variant={on ? 'primary' : 'outline'}
                            icon={on ? 'check' : undefined}
                            label={site.name}
                            onPress={() =>
                              setPicked((current) => toggleSite(current, site.siteId, data.sites))
                            }
                            testID={`site-${supervisor.userId}-${site.siteId}`}
                          />
                        );
                      })}
                    </View>
                  </View>
                ))}
                <Text style={{ color: theme.muted }}>
                  {t('supervisorSites.count', { count: picked.length })}
                </Text>
                <View style={styles.row}>
                  <Button
                    grow
                    icon="check"
                    label={t('supervisorSites.save')}
                    busy={saving}
                    disabled={sameSet(picked, supervisor.siteIds)}
                    onPress={() => void save(supervisor.userId)}
                    testID={`supervisor-save-${supervisor.userId}`}
                  />
                  <Button
                    grow
                    variant="outline"
                    label={t('mobileFinance.cancel')}
                    onPress={() => setOpen(null)}
                  />
                </View>
              </View>
            )}
          </Card>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  title: { fontSize: typography.size.lg, fontWeight: '800' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  name: { fontSize: typography.size.lg, fontWeight: '800', flexShrink: 1 },
  picker: { gap: spacing.sm },
});
