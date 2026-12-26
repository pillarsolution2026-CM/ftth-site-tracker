import { useEffect, useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { ltr } from '@ftth/i18n';
import { cairoDateTimeOf, lineStateCounts, type ExecutionUpdate } from '@ftth/shared';
import { spacing, statusTokens, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, IconBadge } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import { useTheme } from '../../../shared/ui/theme';
import { useField } from '../hooks/FieldProvider';
import { OwnEditsList } from '../../asbuilt/components/OwnEditsList';
import { rejectionText } from '../../asbuilt/model/own-edits';
import { pendingRows, reviewFor } from '../model/pending-rows';
import { SyncStatusBar } from './SyncStatusBar';
import { CorrectLineScreen, type CorrectLineDeps } from '../../update/components/CorrectLineScreen';
import {
  canCorrect,
  correctionOf,
  reviewedLines,
  type ReviewedLine,
} from '../../update/model/line-correction';

const LINE_TOKEN = {
  pending: statusTokens.inProgress,
  approved: statusTokens.executed,
  rejected: statusTokens.rejected,
  returned: statusTokens.inProgress,
} as const;

const STATE_TOKEN = {
  pending: statusTokens.inProgress,
  applied: statusTokens.executed,
  rejected: statusTokens.rejected,
} as const;

/**
 * User test item 42: the state of a pulled update from its lines — one word when they agree,
 * otherwise each state with its count («معتمد (1) · مُرجَع للتصحيح (1)»), never «بانتظار
 * المراجعة» over lines already decided. A server older than ADR-071 sends no line states.
 */
function reviewStatesText(review: ExecutionUpdate, t: ReturnType<typeof useI18n>['t']): string {
  const counts = lineStateCounts(reviewedLines(review).map(({ review: line }) => line.status));
  if (counts.length === 0) return t(`field.pending.updateStatus.${review.status}`);
  if (counts.length === 1 && counts[0]) return t(`field.pending.lineStatus.${counts[0].status}`);
  return counts
    .map(({ status, count }) => `${t(`field.pending.lineStatus.${status}`)} (${ltr(count)})`)
    .join(' · ');
}

/**
 * «في الانتظار»: every update saved on this device, its sync state and the server's review, line
 * by line (ADR-071); a returned line of his own is corrected from here, offline.
 */
export function PendingScreen({
  onBack,
  correctionDeps,
}: {
  onBack: () => void;
  /** Ids and clock of a correction (ADR-071); without them no correction is offered. */
  correctionDeps?: CorrectLineDeps;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const { entries: allEntries, store, bundle, userId } = useField();
  const [correcting, setCorrecting] = useState<{
    update: ExecutionUpdate;
    reviewed: ReviewedLine;
  } | null>(null);
  // Execution updates here; As-Built edits are listed with their status below.
  const rows = useMemo(() => pendingRows(allEntries), [allEntries]);
  const [remote, setRemote] = useState<Map<string, ExecutionUpdate>>(new Map());

  useEffect(() => {
    let active = true;
    void (async () => {
      const byOp = new Map<string, ExecutionUpdate>();
      const updateRows = rows.flatMap((row) => (row.type === 'update' ? [row] : []));
      // A «التخطيط» update has no element: it is stored under the empty id.
      for (const featureId of new Set(
        updateRows.map((row) => (row.type === 'update' ? (row.op.payload.featureId ?? '') : '')),
      )) {
        for (const update of await store.remoteUpdatesFor(featureId))
          byOp.set(update.clientOpId, update);
      }
      if (active) setRemote(byOp);
    })();
    return () => {
      active = false;
    };
  }, [rows, store]);

  const codeOf = (featureId: string | null) =>
    featureId === null
      ? t('field.update.groups.planning')
      : (bundle?.features.find((f) => f.id === featureId)?.code ?? '');
  const itemCodeOf = (itemId: string) =>
    bundle?.catalog.find((item) => item.id === itemId)?.code ?? '';

  if (correcting && correctionDeps) {
    return (
      <CorrectLineScreen
        update={correcting.update}
        reviewed={correcting.reviewed}
        deps={correctionDeps}
        onDone={() => setCorrecting(null)}
        onCancel={() => setCorrecting(null)}
      />
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      <SyncStatusBar onOpenPending={() => undefined} />
      <View style={styles.titleRow}>
        <Icon name="upload" size={24} color={theme.text} />
        <Text style={[styles.title, { color: theme.text }]}>{t('field.pending.title')}</Text>
      </View>
      <FlatList
        data={rows}
        keyExtractor={(row) => row.entry.clientOpId}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Card style={styles.empty}>
            <IconBadge name="checkCircle" tone="success" size={56} />
            <Text style={{ color: theme.muted, fontWeight: '600', textAlign: 'center' }}>
              {t('field.pending.empty')}
            </Text>
          </Card>
        }
        ListFooterComponent={<OwnEditsList />}
        renderItem={({ item: row }) => {
          const entry = row.entry;
          const token = STATE_TOKEN[entry.state];
          const review = reviewFor(row, remote);
          const kindLabel =
            row.type === 'update'
              ? t(`items.workTypes.${row.op.payload.workType}`)
              : row.type === 'correction'
                ? t('field.pending.kinds.correction', { lineNo: ltr(row.op.payload.lineNo) })
                : row.type === 'tick'
                  ? t(
                      row.op.payload.finished
                        ? `elementFinish.${row.op.payload.stage}`
                        : 'elementFinish.undo',
                    )
                  : t('field.pending.kinds.placementPoint');
          const featureId = row.type === 'correction' ? null : row.op.payload.featureId;
          const refusal = entry.rejection
            ? rejectionText(entry.rejection, entry.rejectionDetails)
            : null;
          return (
            <View
              style={[
                styles.row,
                {
                  borderColor: theme.border,
                  borderStartColor: token.color,
                  backgroundColor: theme.surface,
                },
                theme.shadow,
              ]}
              testID={`entry-${entry.clientOpId}`}
            >
              <Text style={[styles.rowTitle, { color: theme.text }]}>
                {kindLabel}
                {row.type === 'correction' ? '' : ` · ${ltr(codeOf(featureId))}`}
              </Text>
              <View style={styles.metaRow}>
                <Icon name="clock" size={14} color={theme.muted} />
                <Text style={[styles.meta, { color: theme.muted }]}>
                  {ltr(cairoDateTimeOf(row.op.capturedAt))}
                </Text>
              </View>
              <Text style={[styles.state, { color: token.color }]}>
                {t(`field.pending.states.${entry.state}`)}
                {entry.attempts > 0
                  ? ` · ${t('field.pending.attempts', { count: ltr(entry.attempts) })}`
                  : ''}
              </Text>
              {refusal ? (
                <Text style={{ color: theme.danger }}>{t(refusal.key, refusal.params)}</Text>
              ) : null}
              {review ? (
                <Text
                  style={{ color: theme.text, fontWeight: '600' }}
                  testID={`review-states-${review.id}`}
                >
                  {reviewStatesText(review, t)}
                  {review.reviewReason
                    ? ` · ${t('field.pending.reviewReason', { reason: review.reviewReason })}`
                    : ''}
                </Text>
              ) : null}
              {review
                ? reviewedLines(review).map((reviewed) => {
                    const { review: line } = reviewed;
                    const lineToken = LINE_TOKEN[line.status];
                    const saved = correctionOf(allEntries, review.id, line);
                    return (
                      <View
                        key={line.lineNo}
                        style={[
                          styles.line,
                          { borderColor: lineToken.color, backgroundColor: theme.surfaceAlt },
                        ]}
                        testID={`line-${review.id}-${line.lineNo}`}
                      >
                        <Text style={{ color: theme.text }}>
                          {t('field.pending.line', {
                            lineNo: ltr(line.lineNo),
                            code: ltr(itemCodeOf(reviewed.line.workOrderItemId)),
                            quantity: ltr(line.quantity),
                          })}{' '}
                          · {t(`field.pending.lineStatus.${line.status}`)}
                        </Text>
                        {line.reason ? (
                          <Text style={{ color: theme.text }}>
                            {t('field.pending.reviewReason', { reason: line.reason })}
                          </Text>
                        ) : null}
                        {saved ? (
                          <Text style={{ color: theme.text }} testID={`saved-${line.lineNo}`}>
                            {t('field.pending.correctionSaved', {
                              state: t(`field.pending.states.${saved.state}`),
                            })}
                          </Text>
                        ) : null}
                        {correctionDeps && canCorrect(review, reviewed, userId, allEntries) ? (
                          <Button
                            variant="secondary"
                            label={t('field.pending.correct')}
                            onPress={() => setCorrecting({ update: review, reviewed })}
                            testID={`correct-${review.id}-${line.lineNo}`}
                          />
                        ) : null}
                      </View>
                    );
                  })
                : null}
            </View>
          );
        }}
      />
      <View style={[styles.footer, { backgroundColor: theme.surface }, theme.shadow]}>
        <Button variant="outline" label={t('field.update.back')} onPress={onBack} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  list: { padding: spacing.lg, gap: spacing.md },
  empty: { alignItems: 'center', gap: spacing.md, padding: spacing.xl },
  row: {
    borderWidth: 1,
    borderStartWidth: 5,
    borderRadius: 16,
    padding: spacing.md,
    gap: spacing.xs + 2,
  },
  rowTitle: { fontWeight: '800', fontSize: typography.size.md + 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  meta: { fontSize: typography.size.sm },
  state: { fontWeight: '700' },
  line: {
    borderStartWidth: 4,
    borderRadius: 10,
    padding: spacing.sm,
    paddingStart: spacing.md,
    gap: spacing.xs,
  },
  footer: { padding: spacing.lg, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
});
