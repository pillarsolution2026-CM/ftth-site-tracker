import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { ltr } from '@ftth/i18n';
import type { PublishCheck, PublishReadiness } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../shared/ui/theme';
import type { PublishApi } from '../api/publish-api';
import {
  boxTypeIssueMessage,
  installationIssueMessage,
  mayPublish,
  publishTarget,
  checklistSummary,
  revisionErrorMessage,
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
  onReady,
  onPublished,
}: {
  projectId: string;
  siteId: string;
  /** Admin / PM: the button is offered; others read the checklist. */
  canPublish: boolean;
  api: PublishApi;
  /** Changes when the drawings change, so the checklist is read again. */
  reloadKey: number;
  /** Told whether the site may be published, so the step tracker moves to «نشر». */
  onReady?: (ready: boolean) => void;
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
  const [showDone, setShowDone] = useState(false);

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

  useEffect(() => {
    if (readiness) onReady?.(readiness.canPublish && readiness.siteRevisionIds.length > 0);
  }, [readiness, onReady]);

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

  const summary = checklistSummary(readiness);
  const drawingName = (drawing: PublishReadiness['drawings'][number]) =>
    drawing.drawingKind === 'general'
      ? t('siteDrawings.label.general')
      : t('siteDrawings.label.secondary', { n: ltr(drawing.ordinal) });

  const details = (check: PublishCheck) => (
    <>
      {check.key === 'installation' && installation
        ? installation.issues.map((issue, index) => {
            const m = installationIssueMessage(issue);
            return (
              <Text key={`${issue.code}-${String(index)}`} style={{ color: theme.muted }}>
                • {t(m.key, m.params)}
              </Text>
            );
          })
        : null}
      {check.key === 'box_types' && boxTypes
        ? boxTypes.issues.map((issue, index) => {
            const m = boxTypeIssueMessage(issue);
            return (
              <Text key={`${issue.code}-${String(index)}`} style={{ color: theme.muted }}>
                • {t(m.key, m.params)}
              </Text>
            );
          })
        : null}
      {check.key === 'cabinets_match' && cabinets ? (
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
      {check.key === 'cabinets_other_site'
        ? readiness.cabinetsInOtherSites.map((cabinet) => (
            <Text key={`${cabinet.name}-${cabinet.otherSiteId}`} style={{ color: theme.muted }}>
              {t('siteDrawings.cabinets.otherSite', {
                name: ltr(cabinet.name),
                site: cabinet.otherSiteName,
              })}
            </Text>
          ))
        : null}
    </>
  );

  const ready = summary.built && readiness.canPublish;
  return (
    <View style={[styles.panel, { borderColor: theme.border }]} testID={`publish-${siteId}`}>
      <Text style={[styles.title, { color: theme.text }]}>{t('mobileUx.publish.title')}</Text>
      {!summary.built ? (
        <Text style={{ color: theme.muted }} testID={`publish-not-built-${siteId}`}>
          {t('mobileUx.publish.noDraft')}
        </Text>
      ) : (
        <>
          <View
            style={[
              styles.summary,
              { backgroundColor: ready ? theme.successSoft : theme.dangerSoft },
            ]}
            testID={`publish-summary-${siteId}`}
          >
            <Text style={{ color: ready ? theme.success : theme.danger, fontWeight: '800' }}>
              {ready
                ? `✓ ${t('mobileUx.publish.ready')}`
                : t('mobileUx.publish.notReady', { count: ltr(Math.max(summary.missingCount, 1)) })}
            </Text>
            {!ready ? (
              <Text style={{ color: theme.muted }}>{t('mobileUx.publish.notReadyHint')}</Text>
            ) : null}
          </View>
          {summary.notReadyDrawings.map((drawing, index) => (
            <View
              key={drawing.drawingId}
              style={[styles.item, { borderColor: theme.border }]}
              testID={`missing-drawing-${drawing.drawingId}`}
            >
              <Text style={[styles.itemTitle, { color: theme.text }]}>
                {ltr(index + 1)}.{' '}
                {t('mobileUx.publish.drawingNotReady', { drawing: drawingName(drawing) })}
              </Text>
              <Text style={{ color: theme.muted }}>{t('mobileUx.publish.drawingNotReadyFix')}</Text>
            </View>
          ))}
          {summary.missing.map((check, index) => (
            <View
              key={check.key}
              style={[styles.item, { borderColor: theme.border }]}
              testID={`check-${check.key}`}
            >
              <View style={styles.row}>
                <Text style={[styles.itemTitle, { color: theme.text, flex: 1 }]}>
                  {ltr(summary.notReadyDrawings.length + index + 1)}.{' '}
                  {t(`mobileUx.publish.missing.${check.key}`)}
                </Text>
                {check.count !== null && check.count > 0 ? (
                  <Text
                    style={[
                      styles.count,
                      { color: theme.danger, backgroundColor: theme.dangerSoft },
                    ]}
                  >
                    {ltr(check.count)}
                  </Text>
                ) : null}
              </View>
              <Text style={{ color: theme.muted }}>{t(`mobileUx.publish.fix.${check.key}`)}</Text>
              {details(check)}
            </View>
          ))}
          {summary.done.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showDone }}
              onPress={() => setShowDone((value) => !value)}
              style={styles.row}
              testID={`publish-done-toggle-${siteId}`}
            >
              <Text style={{ color: theme.success, fontWeight: '800', flex: 1 }}>
                ✓ {t('mobileUx.publish.doneCount', { count: ltr(summary.done.length) })}
              </Text>
              <Text style={{ color: theme.dark ? theme.text : theme.brand, fontWeight: '700' }}>
                {showDone ? t('mobileUx.hide') : t('mobileUx.show')}
              </Text>
            </Pressable>
          ) : null}
          {showDone
            ? summary.done.map((check) => (
                <Text key={check.key} style={{ color: theme.muted }} testID={`done-${check.key}`}>
                  ✓ {t(`mobileUx.publish.done.${check.key}`)}
                </Text>
              ))
            : null}
          {readiness.warningCount > 0 ? (
            <Text style={{ color: theme.warning }}>
              ⚠ {t('design.publish.warnings', { count: ltr(readiness.warningCount) })}
            </Text>
          ) : null}
        </>
      )}
      {canPublish && summary.built && readiness.needsAcknowledgement ? (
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
      {message ? (
        <Text
          style={{ color: theme.danger, fontWeight: '700' }}
          testID={`publish-message-${siteId}`}
        >
          {t(message.key, message.params)}
        </Text>
      ) : null}
      {done ? (
        <Text style={{ color: theme.success, fontWeight: '700' }} testID={`published-${siteId}`}>
          ✓ {t('mobileUx.publish.published')}
        </Text>
      ) : null}
      {canPublish && summary.built ? (
        <>
          <Text style={{ color: theme.muted }}>{t('mobileUx.publish.publishes')}</Text>
          <Button
            icon="upload"
            label={busy ? t('siteDrawings.publish.busy') : t('siteDrawings.publish.button')}
            busy={busy}
            disabled={!mayPublish(readiness, acknowledged)}
            onPress={() => void publish()}
            testID={`publish-yes-${siteId}`}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: spacing.sm, paddingTop: spacing.sm },
  title: { fontSize: typography.size.md, fontWeight: '800' },
  summary: { borderRadius: 12, padding: spacing.md, gap: 2 },
  item: { gap: 2, borderTopWidth: 1, paddingTop: spacing.sm },
  itemTitle: { fontWeight: '800' },
  count: { fontWeight: '800', borderRadius: 999, paddingHorizontal: 8, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  ltrList: ltrText,
});
