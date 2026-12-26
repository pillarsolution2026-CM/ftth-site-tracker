import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing } from '@ftth/ui-tokens';
import { ltr } from '@ftth/i18n';
import {
  DIFF_CHANGES,
  FEATURE_TYPES,
  type DesignRevisionDetail,
  type DrawingProblemList,
} from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Pill } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import type { PublishApi } from '../api/publish-api';
import { isBuilding, mayDiscard, revisionErrorMessage, type Message } from '../model/publish';

/**
 * One revision of a drawing on the phone (ADR-074 part 5-B): its state, what was built (counts,
 * route length, text links, changes against the last published one), the drawing errors that
 * block publishing, and «إهمال» of a draft for admin / PM. Fixing errors stays on the web.
 */
export function RevisionPanel({
  projectId,
  revisionId,
  canWrite,
  api,
  onChanged,
  reloadKey = 0,
}: {
  projectId: string;
  revisionId: string;
  canWrite: boolean;
  api: PublishApi;
  onChanged: () => void;
  /**
   * Changes when the screen read its drawings again (user test item 45: after «نشر الموقع» the
   * open panel still said «مسودة لم تُنشر»): the panel reads its revision again too.
   */
  reloadKey?: number;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [revision, setRevision] = useState<DesignRevisionDetail | null>(null);
  const [problems, setProblems] = useState<DrawingProblemList | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const load = useCallback(async () => {
    try {
      const detail = await api.getRevision(projectId, revisionId);
      setRevision(detail);
      setProblems(detail.counts ? await api.problems(projectId, revisionId) : null);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [api, projectId, revisionId]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  useEffect(() => {
    if (!revision || !isBuilding(revision.status)) return undefined;
    const timer = setTimeout(() => void load(), 4000);
    return () => clearTimeout(timer);
  }, [revision, load]);

  const discard = async () => {
    setBusy(true);
    setConfirming(false);
    setMessage(null);
    try {
      setRevision(await api.discard(projectId, revisionId));
      onChanged();
    } catch (error) {
      setMessage(revisionErrorMessage(error, t));
    } finally {
      setBusy(false);
    }
  };

  if (!revision) {
    return (
      <Text style={{ color: failed ? theme.danger : theme.muted }}>
        {failed ? t('siteDrawings.loadFailed') : '…'}
      </Text>
    );
  }

  const counts = revision.counts;
  const blocking = problems?.items.filter((item) => item.severity === 'error') ?? [];
  const warnings = problems?.items.filter((item) => item.severity !== 'error') ?? [];

  return (
    <View style={styles.panel} testID={`revision-${revisionId}`}>
      <View style={styles.row}>
        <Text style={{ color: theme.text, fontWeight: '800' }}>
          {t('design.revision')}{' '}
          {revision.revNo === null ? t('design.draftLabel') : ltr(revision.revNo)}
        </Text>
        <Pill
          label={t(`design.status.${revision.status}`)}
          tone={
            revision.status === 'published'
              ? 'success'
              : revision.status === 'failed'
                ? 'danger'
                : 'brand'
          }
        />
      </View>
      {isBuilding(revision.status) ? (
        <Text style={{ color: theme.muted }}>{t('design.notBuilt')}</Text>
      ) : null}
      {revision.status === 'failed' ? (
        <Text style={{ color: theme.danger, fontWeight: '700' }}>
          {t(`design.failure.${revision.errorCode ?? 'INTERNAL'}`)}
        </Text>
      ) : null}
      {counts ? (
        <View style={styles.panel}>
          <Text style={{ color: theme.text, fontWeight: '700' }}>{t('design.counts.title')}</Text>
          <Text style={{ color: theme.text }}>
            {FEATURE_TYPES.filter((type) => counts.features[type] > 0)
              .map((type) => `${t(`featureType.${type}`)}: ${ltr(counts.features[type])}`)
              .join(' · ')}
          </Text>
          <Text style={{ color: theme.text }}>
            {t('design.counts.routeLength')}: {ltr(counts.routeLengthM)}
          </Text>
        </View>
      ) : null}
      {revision.diffCounts && revision.baseRevisionId ? (
        <View style={styles.panel}>
          <Text style={{ color: theme.text, fontWeight: '700' }}>
            {t('design.diffCounts.title')}
          </Text>
          <Text style={{ color: theme.text }}>
            {DIFF_CHANGES.filter((change) => (revision.diffCounts?.[change] ?? 0) > 0)
              .map(
                (change) =>
                  `${t(`design.change.${change}`)}: ${ltr(revision.diffCounts?.[change] ?? 0)}`,
              )
              .join(' · ')}
          </Text>
        </View>
      ) : null}
      {revision.textLinkCounts && revision.textLinkCounts.review > 0 ? (
        <Text style={{ color: theme.warning }}>
          {t('design.linkStatus.review')}: {ltr(revision.textLinkCounts.review)}
        </Text>
      ) : null}
      {problems ? (
        <View style={styles.panel} testID={`problems-${revisionId}`}>
          <Text style={{ color: theme.text, fontWeight: '700' }}>
            {t('design.problems.heading', { total: ltr(problems.total) })}
          </Text>
          {problems.items.length === 0 ? (
            <Text style={{ color: theme.success }}>{t('design.problems.none')}</Text>
          ) : null}
          {[...blocking, ...warnings].map((problem) => (
            <View key={problem.code} style={styles.problem}>
              <Text
                style={{
                  color: problem.severity === 'error' ? theme.danger : theme.warning,
                  fontWeight: '700',
                }}
              >
                {problem.severity === 'error' ? '⛔' : '⚠'}{' '}
                {t(`design.problems.code.${problem.code}`)} (×{ltr(problem.count)})
              </Text>
              <Text style={{ color: theme.muted }}>{t(`design.problems.${problem.code}.fix`)}</Text>
            </View>
          ))}
          {problems.total > 0 ? (
            <Text style={{ color: theme.muted }}>{t('mobileDrawings.fixOnWeb')}</Text>
          ) : null}
        </View>
      ) : null}
      {message ? (
        <Text
          style={{ color: theme.danger, fontWeight: '700' }}
          testID={`revision-message-${revisionId}`}
        >
          {t(message.key, message.params)}
        </Text>
      ) : null}
      {canWrite && mayDiscard(revision.status) ? (
        confirming ? (
          <View style={styles.panel}>
            <Text style={{ color: theme.danger, fontWeight: '700' }}>
              {t('design.actions.discardTitle')}
            </Text>
            <Text style={{ color: theme.muted }}>{t('design.actions.discardText')}</Text>
            <View style={styles.row}>
              <Button
                grow
                variant="danger"
                label={t('design.actions.discardConfirm')}
                onPress={() => void discard()}
                testID={`revision-discard-yes-${revisionId}`}
              />
              <Button
                grow
                variant="outline"
                label={t('design.actions.cancel')}
                onPress={() => setConfirming(false)}
              />
            </View>
          </View>
        ) : (
          <Button
            variant="outline"
            icon="close"
            label={busy ? t('design.actions.discarding') : t('design.actions.discard')}
            busy={busy}
            onPress={() => setConfirming(true)}
            testID={`revision-discard-${revisionId}`}
          />
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: spacing.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  problem: { gap: 2 },
});
