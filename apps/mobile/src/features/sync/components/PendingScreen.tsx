import { useEffect, useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { ltr } from '@ftth/i18n';
import type { ExecutionUpdate } from '@ftth/shared';
import { radius, spacing, statusTokens, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../shared/ui/theme';
import { useField } from '../hooks/FieldProvider';
import { OwnEditsList } from '../../asbuilt/components/OwnEditsList';
import { rejectionKey } from '../../asbuilt/model/own-edits';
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
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <SyncStatusBar onOpenPending={() => undefined} />
      <Text style={[styles.title, { color: theme.text }]}>{t('field.pending.title')}</Text>
      <FlatList
        data={rows}
        keyExtractor={(row) => row.entry.clientOpId}
        contentContainerStyle={styles.list}
        ListEmptyComponent={<Text style={{ color: theme.text }}>{t('field.pending.empty')}</Text>}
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
                : t('field.pending.kinds.placementPoint');
          const featureId = row.type === 'correction' ? null : row.op.payload.featureId;
          return (
            <View
              style={[styles.row, { borderColor: token.color }]}
              testID={`entry-${entry.clientOpId}`}
            >
              <Text style={[styles.rowTitle, { color: theme.text }]}>
                {kindLabel}
                {row.type === 'correction' ? '' : ` · ${ltr(codeOf(featureId))}`} ·{' '}
                {ltr(new Date(row.op.capturedAt).toLocaleString())}
              </Text>
              <Text style={{ color: theme.text }}>
                {t(`field.pending.states.${entry.state}`)}
                {entry.attempts > 0
                  ? ` · ${t('field.pending.attempts', { count: ltr(entry.attempts) })}`
                  : ''}
              </Text>
              {entry.rejection ? (
                <Text style={{ color: theme.danger }}>{t(rejectionKey(entry.rejection))}</Text>
              ) : null}
              {review ? (
                <Text style={{ color: theme.text }}>
                  {t(`field.pending.updateStatus.${review.status}`)}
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
                        style={[styles.line, { borderColor: lineToken.color }]}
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
      <View style={styles.footer}>
        <Button variant="secondary" label={t('field.update.back')} onPress={onBack} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  title: { fontSize: typography.size.xl, fontWeight: '700', padding: spacing.lg },
  list: { padding: spacing.lg, gap: spacing.md },
  row: { borderWidth: 2, borderRadius: radius.md, padding: spacing.md, gap: spacing.xs },
  rowTitle: { fontWeight: '600' },
  line: { borderStartWidth: 4, paddingStart: spacing.sm, gap: spacing.xs },
  footer: { padding: spacing.lg },
});
