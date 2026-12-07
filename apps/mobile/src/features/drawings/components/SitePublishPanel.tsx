import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { spacing } from '@ftth/ui-tokens';
import { ltr } from '@ftth/i18n';
import type { PublishReadiness } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../shared/ui/theme';
import type { PublishApi } from '../api/publish-api';
import {
  boxTypeIssueMessage,
  installationIssueMessage,
  mayPublish,
  publishTarget,
  revisionErrorMessage,
  visibleChecks,
  type Message,
} from '../model/publish';
import { ltrText } from '../../../shared/ui/ltr-text';

/**
 * «نشر الموقع» on the phone (ADR-049 part B, ADR-074 part 5-B): the checklist of the whole site
 * (each check with a word, never colour alone), then one publish of all its drafts with one
 * revision number. Open items only ask for the acknowledgement; a refusal shows its reason.
 */
export function SitePublishPanel({
  projectId,
  siteId,
  canPublish,
  api,
  reloadKey,
  onPublished,
}: {
  projectId: string;
  siteId: string;
  /** Admin / PM: the button is offered; others read the checklist. */
  canPublish: boolean;
  api: PublishApi;
  /** Changes when the drawings change, so the checklist is read again. */
  reloadKey: number;
  onPublished: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [readiness, setReadiness] = useState<PublishReadiness | null>(null);
  const [failed, setFailed] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [done, setDone] = useState(false);

  const load = useCallback(async () => {
    try {
      setReadiness(await api.siteReadiness(projectId, siteId));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [api, projectId, siteId]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const publish = async () => {
    if (!readiness) return;
    const target = publishTarget(readiness);
    if (!target || !mayPublish(readiness, acknowledged)) return;
    setBusy(true);
    setMessage(null);
    try {
      await api.publish(projectId, target, readiness.needsAcknowledgement && acknowledged);
      setDone(true);
      setAcknowledged(false);
      onPublished();
    } catch (error) {
      setMessage(revisionErrorMessage(error, t));
    } finally {
      setBusy(false);
      void load();
    }
  };

  if (!readiness) {
    return (
      <Text style={{ color: failed ? theme.danger : theme.muted }}>
        {failed ? t('design.publish.loadFailed') : t('design.publish.loading')}
      </Text>
    );
  }

  const installation = readiness.drawings.find(
    (d) => d.installation && !d.installation.ok,
  )?.installation;
  const boxTypes = readiness.drawings.find((d) => d.boxTypes && !d.boxTypes.ok)?.boxTypes;
  const cabinets = readiness.cabinets;

  return (
    <View style={[styles.panel, { borderColor: theme.border }]} testID={`publish-${siteId}`}>
      <Text style={{ color: theme.text, fontWeight: '800' }}>{t('design.publish.title')}</Text>
      {readiness.drawings.length > 0 ? (
        <View style={styles.panel}>
          <Text style={{ color: theme.text, fontWeight: '700' }}>
            {t('siteDrawings.publish.drawings')}
          </Text>
          {readiness.drawings.map((drawing) => (
            <Text
              key={drawing.drawingId}
              style={{ color: drawing.state === 'not_ready' ? theme.danger : theme.text }}
            >
              {drawing.state === 'not_ready' ? '❌' : drawing.state === 'draft' ? '✎' : '✓'}{' '}
              {drawing.drawingKind === 'general'
                ? t('siteDrawings.label.general')
                : t('siteDrawings.label.secondary', { n: ltr(drawing.ordinal) })}
              {' · '}
              {t(`siteDrawings.publish.drawingState.${drawing.state}`)}
            </Text>
          ))}
        </View>
      ) : null}
      {visibleChecks(readiness).map((check) => (
        <View key={check.key} style={styles.check} testID={`check-${check.key}`}>
          <Text style={{ color: check.ok ? theme.success : theme.danger }}>
            {check.ok ? '✅' : '❌'}{' '}
            {t(`design.publish.checks.${check.key}`, {
              count: check.count === null ? '' : ltr(check.count),
            })}{' '}
            ({check.ok ? t('design.publish.done') : t('design.publish.notDone')})
          </Text>
          {check.key === 'installation' && !check.ok && installation
            ? installation.issues.map((issue, index) => {
                const m = installationIssueMessage(issue);
                return (
                  <Text key={`${issue.code}-${String(index)}`} style={{ color: theme.muted }}>
                    ⚠ {t(m.key, m.params)}
                  </Text>
                );
              })
            : null}
          {check.key === 'box_types' && !check.ok && boxTypes
            ? boxTypes.issues.map((issue, index) => {
                const m = boxTypeIssueMessage(issue);
                return (
                  <Text key={`${issue.code}-${String(index)}`} style={{ color: theme.muted }}>
                    ⚠ {t(m.key, m.params)}
                  </Text>
                );
              })
            : null}
          {check.key === 'cabinets_match' && !check.ok && cabinets ? (
            <View>
              <Text style={{ color: theme.muted }}>
                {t('siteDrawings.cabinets.counts', {
                  general: ltr(cabinets.general.count),
                  secondary: ltr(cabinets.secondaries.reduce((sum, s) => sum + s.side.count, 0)),
                })}
              </Text>
              {(
                [
                  ['onlyGeneral', cabinets.missingInSecondaries],
                  ['onlySecondary', cabinets.missingInGeneral],
                  ['inSeveral', cabinets.inSeveralSecondaries],
                ] as const
              ).map(([key, list]) =>
                list.length > 0 ? (
                  <Text key={key} style={[styles.ltrList, { color: theme.muted }]}>
                    {t(`siteDrawings.cabinets.${key}`)}: {list.join(', ')}
                  </Text>
                ) : null,
              )}
            </View>
          ) : null}
          {check.key === 'cabinets_other_site' && !check.ok
            ? readiness.cabinetsInOtherSites.map((cabinet) => (
                <Text key={`${cabinet.name}-${cabinet.otherSiteId}`} style={{ color: theme.muted }}>
                  {t('siteDrawings.cabinets.otherSite', {
                    name: ltr(cabinet.name),
                    site: cabinet.otherSiteName,
                  })}
                </Text>
              ))
            : null}
        </View>
      ))}
      {readiness.warningCount > 0 ? (
        <Text style={{ color: theme.warning }}>
          ⚠ {t('design.publish.warnings', { count: ltr(readiness.warningCount) })}
        </Text>
      ) : null}
      {canPublish && readiness.needsAcknowledgement ? (
        <View style={styles.panel}>
          <Text style={{ color: theme.text }}>{t('design.publish.openItemsText')}</Text>
          <View style={styles.row}>
            <Switch
              value={acknowledged}
              onValueChange={setAcknowledged}
              testID={`publish-ack-${siteId}`}
            />
            <Text style={{ color: theme.text, flexShrink: 1 }}>
              {t('design.publish.acknowledge')}
            </Text>
          </View>
        </View>
      ) : null}
      {readiness.siteRevisionIds.length === 0 ? (
        <Text style={{ color: theme.muted }}>{t('siteDrawings.publish.noDraft')}</Text>
      ) : (
        <Text style={{ color: theme.text, fontWeight: '700' }}>
          {t('siteDrawings.publish.note')}
        </Text>
      )}
      {!readiness.canPublish && readiness.siteRevisionIds.length > 0 ? (
        <Text style={{ color: theme.muted }}>{t('design.publish.lockedHint')}</Text>
      ) : null}
      {message ? (
        <Text
          style={{ color: theme.danger, fontWeight: '700' }}
          testID={`publish-message-${siteId}`}
        >
          {t(message.key, message.params)}
        </Text>
      ) : null}
      {done ? (
        <Text style={{ color: theme.success, fontWeight: '700' }}>
          {t('mobileDrawings.published')}
        </Text>
      ) : null}
      {canPublish ? (
        <Button
          icon="upload"
          label={busy ? t('siteDrawings.publish.busy') : t('siteDrawings.publish.button')}
          busy={busy}
          disabled={!mayPublish(readiness, acknowledged)}
          onPress={() => void publish()}
          testID={`publish-yes-${siteId}`}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: spacing.xs },
  check: { gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  ltrList: ltrText,
});
