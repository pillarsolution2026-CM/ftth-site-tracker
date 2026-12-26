import { Fragment, useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import {
  correctionSignOf,
  formatOdfPorts,
  type LineDecisionInput,
  type LineReviewDecision,
  type UpdateListItem,
  type UpdateListLine,
} from '@ftth/shared';
import { partText } from '../../../shared/model/part-text';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { TabBar } from '../../../shared/ui/TabBar';
import { Card, Pill } from '../../../shared/ui/Card';
import { TextField } from '../../../shared/ui/TextField';
import { Icon } from '../../../shared/ui/Icon';
import { useTheme } from '../../../shared/ui/theme';
import { ApiError } from '../../auth/api/api-client';
import type { AsBuiltReviewApi } from '../api/asbuilt-review-api';
import type { ReviewApi } from '../api/review-api';
import { AsBuiltReviewList } from './AsBuiltReviewList';
import { LineMaterials } from './LineMaterials';
import { UpdatePhotos } from './UpdatePhotos';
import {
  conflictReasonOf,
  decisionFor,
  linesToReview,
  needsReason,
  type ExplainedConflict,
} from '../model/review-inbox';
import { ltrText } from '../../../shared/ui/ltr-text';
import { unitText } from '../../../shared/model/unit-text';
import { elementName, ltr } from '@ftth/i18n';
import { useGuardedLeave } from '../../../shared/ui/DiscardConfirm';

type Problem =
  { kind: 'offline' } | { kind: 'failed' } | { kind: 'conflict'; reason: ExplainedConflict };

/**
 * ADR-092 (user test item 11): the word said after a decision went through, kept where the card
 * was (the card leaves the list once none of its lines waits) until the next decision.
 */
interface Done {
  updateId: string;
  /** Where the card was in the list. */
  index: number;
  text: string;
}

/** A decision request and the word to say once it goes through. */
interface Sending {
  decisions: LineDecisionInput[];
  done: Done;
}

function problemOf(error: unknown): Problem {
  const reason = conflictReasonOf(error);
  if (reason) return { kind: 'conflict', reason };
  if (error instanceof ApiError && error.code === 'NETWORK') return { kind: 'offline' };
  return { kind: 'failed' };
}

/**
 * «مراجعة الشغل» on the phone (ADR-073 step 2): the lines waiting for review in one project,
 * decided one by one or a whole update at once, with the web's rules (ADR-063). Online only.
 */
export function ReviewScreen({
  projectId,
  api,
  asBuilt,
  onBack,
}: {
  projectId: string;
  api: ReviewApi;
  /** ADR-073 step 3: the As-Built edits tab; without it only the recorded work is shown. */
  asBuilt?: { api: AsBuiltReviewApi; reviewerId: string } | undefined;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  // Leaving with a form half typed asks first (owner trial 2026-12-21).
  const leave = useGuardedLeave();
  const [items, setItems] = useState<UpdateListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** The decisions waiting for the reviewer to confirm the ABOVE_WORK_ORDER warning. */
  const [aboveFor, setAboveFor] = useState<Sending | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [tab, setTab] = useState<'work' | 'asbuilt'>('work');

  const load = useCallback(
    async (offset: number) => {
      setLoading(true);
      try {
        const page = await api.listPending(projectId, offset);
        setItems((current) => (offset === 0 ? page.items : [...current, ...page.items]));
        setTotal(page.total);
        setProblem(null);
      } catch (error) {
        setProblem(problemOf(error));
      } finally {
        setLoading(false);
      }
    },
    [api, projectId],
  );

  useEffect(() => {
    void load(0);
  }, [load]);

  const send = useCallback(
    async (sending: Sending, confirmAboveWorkOrder: boolean) => {
      setBusy(true);
      setDone(null);
      try {
        await api.decide(projectId, sending.decisions, confirmAboveWorkOrder);
        setAboveFor(null);
        setProblem(null);
        setDone(sending.done);
        await load(0);
      } catch (error) {
        const next = problemOf(error);
        if (next.kind === 'conflict' && next.reason === 'ABOVE_WORK_ORDER') {
          setAboveFor(sending);
        } else {
          setProblem(next);
          // Someone else decided or corrected in between: show the line as it is now.
          if (next.kind === 'conflict') await load(0);
        }
      } finally {
        setBusy(false);
      }
    },
    [api, load, projectId],
  );

  const message =
    problem === null
      ? null
      : problem.kind === 'conflict'
        ? t(`updatesList.review.conflict.${problem.reason}`)
        : t(`mobileReview.${problem.kind}`);
  const loadPhoto = useCallback(
    (photoId: string) => api.photo(projectId, photoId),
    [api, projectId],
  );
  // The card of the last decision left the list: its word stays where the card was.
  const doneAlone = done !== null && !items.some((update) => update.id === done.updateId);
  const doneAt = done === null ? 0 : Math.min(done.index, items.length);
  const doneNote = doneAlone && done ? <DoneNote done={done} /> : null;

  return (
    <ScrollView style={{ backgroundColor: theme.canvas }} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Button
          variant="ghost"
          icon="chevronBack"
          label={t('mobileReview.back')}
          onPress={() => leave(onBack)}
        />
        <Text style={[styles.title, { color: theme.text }]}>{t('mobileReview.title')}</Text>
        <Text style={{ color: theme.muted }}>{t('mobileReview.hint')}</Text>
      </View>

      {asBuilt ? (
        <TabBar
          value={tab}
          onChange={setTab}
          tabs={[
            { key: 'work', label: t('mobileReview.tabWork'), testID: 'review-tab-work' },
            { key: 'asbuilt', label: t('mobileReview.tabAsBuilt'), testID: 'review-tab-asbuilt' },
          ]}
        />
      ) : null}

      {tab === 'asbuilt' && asBuilt ? (
        <AsBuiltReviewList
          projectId={projectId}
          reviewerId={asBuilt.reviewerId}
          api={asBuilt.api}
        />
      ) : (
        <>
          {message ? (
            <Card testID="review-problem">
              <Text style={{ color: theme.danger, fontWeight: '700' }}>{message}</Text>
              <Button
                variant="outline"
                icon="refresh"
                label={t('mobileReview.retry')}
                onPress={() => void load(0)}
              />
            </Card>
          ) : null}

          {aboveFor ? (
            <Card testID="review-above">
              <Text style={{ color: theme.warning, fontWeight: '700' }}>
                {t('updatesList.review.above.title')}
              </Text>
              <View style={styles.row}>
                <Button
                  grow
                  label={t('updatesList.review.above.confirm')}
                  busy={busy}
                  onPress={() => void send(aboveFor, true)}
                  testID="review-above-confirm"
                />
                <Button
                  grow
                  variant="outline"
                  label={t('mobileReview.cancel')}
                  onPress={() => setAboveFor(null)}
                />
              </View>
            </Card>
          ) : null}

          {items.length === 0 ? doneNote : null}
          {!loading && items.length === 0 && problem === null ? (
            <Card testID="review-empty">
              <Text style={{ color: theme.muted }}>{t('mobileReview.empty')}</Text>
            </Card>
          ) : null}

          {items.map((update, index) => (
            <Fragment key={update.id}>
              {index === doneAt ? doneNote : null}
              <UpdateCard
                update={update}
                busy={busy}
                done={done?.updateId === update.id ? done : null}
                loadPhoto={loadPhoto}
                onDecide={(decisions, text) =>
                  void send({ decisions, done: { updateId: update.id, index, text } }, false)
                }
              />
            </Fragment>
          ))}
          {items.length > 0 && doneAt >= items.length ? doneNote : null}

          {items.length < total ? (
            <Button
              variant="outline"
              label={t('mobileReview.loadMore')}
              busy={loading}
              onPress={() => void load(items.length)}
              testID="review-more"
            />
          ) : null}
          {loading && items.length === 0 ? (
            <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

/** «تم اعتماد البند · بوكس 1-4/2»: the decision went through (ADR-092). */
function DoneNote({ done }: { done: Done }) {
  const theme = useTheme();
  return (
    <View
      style={[styles.done, { backgroundColor: theme.successSoft }]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID={`review-done-${done.updateId}`}
    >
      <Icon name="checkCircle" size={18} color={theme.success} />
      <Text style={[styles.grow, { color: theme.success, fontWeight: '700' }]}>{done.text}</Text>
    </View>
  );
}

function UpdateCard({
  update,
  busy,
  done,
  loadPhoto,
  onDecide,
}: {
  update: UpdateListItem;
  busy: boolean;
  /** The last decision was on this card and some of its lines still wait. */
  done: Done | null;
  loadPhoto: (photoId: string) => Promise<string>;
  onDecide: (decisions: LineDecisionInput[], doneText: string) => void;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const lines = linesToReview(update);
  // ADR-092 (user test item 11): approving every line asks first.
  const [confirmAll, setConfirmAll] = useState(false);
  // ADR-091 (user test item 10): «بوكس 1-4/3», a route by the codes at its ends and its length.
  const element = update.featureType
    ? elementName(locale, {
        type: update.featureType,
        code: update.featureCode,
        lengthM: update.featureLengthM,
        routeEnds: update.routeEnds,
      })
    : (update.featureCode ?? '—');
  return (
    <Card testID={`review-update-${update.id}`}>
      {done ? <DoneNote done={done} /> : null}
      <Text style={[styles.element, { color: theme.text }]}>{element}</Text>
      <Text style={{ color: theme.muted }}>
        {[update.siteName, update.supervisorName, update.workDate].filter(Boolean).join(' · ')}
      </Text>
      {update.flags.length > 0 ? (
        <View style={styles.flags}>
          {update.flags.map((flag) => (
            <Pill key={flag} tone="warning" icon="alert" label={t(`updatesList.flags.${flag}`)} />
          ))}
        </View>
      ) : null}
      {update.note ? (
        <Text style={{ color: theme.text }}>
          {t('updatesList.field.note')}: {update.note}
        </Text>
      ) : null}
      {lines.map((line) => (
        <LineRow
          key={line.lineNo}
          line={line}
          busy={busy}
          onDecide={(decision, reason) =>
            onDecide(
              [decisionFor(update.id, line, decision, reason)],
              `${t(`updatesList.review.done.${decision}`)} · ${element}`,
            )
          }
        />
      ))}
      {lines.length > 1 && !confirmAll ? (
        <Button
          icon="checkCircle"
          label={t('mobileReview.approveAll', { count: lines.length })}
          disabled={busy}
          onPress={() => setConfirmAll(true)}
          testID={`review-approve-all-${update.id}`}
        />
      ) : null}
      {lines.length > 1 && confirmAll ? (
        <View style={styles.reason}>
          <Text style={{ color: theme.text, fontWeight: '700' }}>
            {t('updatesList.review.confirmApproveAll', { count: lines.length })}
          </Text>
          <View style={styles.row}>
            <Button
              grow
              icon="checkCircle"
              label={t('updatesList.review.confirmYes')}
              busy={busy}
              onPress={() =>
                onDecide(
                  lines.map((line) => decisionFor(update.id, line, 'approve', null)),
                  `${t('updatesList.review.done.approveMany', { count: lines.length })} · ${element}`,
                )
              }
              testID={`review-approve-all-confirm-${update.id}`}
            />
            <Button
              grow
              variant="outline"
              label={t('mobileReview.cancel')}
              onPress={() => setConfirmAll(false)}
              testID={`review-approve-all-cancel-${update.id}`}
            />
          </View>
        </View>
      ) : null}
      {/* ADR-092 (user test item 9): the photos, loaded when asked. */}
      <UpdatePhotos
        photos={update.photos ?? []}
        load={loadPhoto}
        testID={`review-photos-${update.id}`}
      />
    </Card>
  );
}

/**
 * Who did the line, after the quantity: the contractor and his part, or the own crew's part on a
 * line split by scope (ADR-083); nothing for the own crew on a line not split.
 */
function performerText(performer: UpdateListLine['performer'], self: string): string {
  if (performer === null) return '';
  if (performer.kind === 'contractor') {
    return performer.scope
      ? ` · ${performer.contractorName} — ${performer.scope}`
      : ` · ${performer.contractorName}`;
  }
  return performer.scope ? ` · ${self} — ${performer.scope}` : '';
}

function LineRow({
  line,
  busy,
  onDecide,
}: {
  line: UpdateListLine;
  busy: boolean;
  onDecide: (decision: LineReviewDecision, reason: string | null) => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [asking, setAsking] = useState<LineReviewDecision | null>(null);
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const quantity = line.review?.quantity ?? line.quantity;
  const testID = `review-line-${line.lineNo}`;
  // ADR-092 (user test item 12): a line the supervisor corrected says so.
  const sign = correctionSignOf(line.review);
  return (
    <View style={[styles.line, { borderColor: theme.border }]} testID={testID}>
      <Text style={{ color: theme.text, fontWeight: '700' }}>
        {ltr(line.itemCode)} — {line.itemDescription}
      </Text>
      {/* Quantity and unit each after its own label (owner trial 2026-12-07). */}
      <Text style={{ color: theme.text }}>
        {t('items.quantity')}: {ltr(quantity)} · {t('items.unit')}: {unitText(line.unit)}
        {performerText(line.performer, t('field.update.performerSelf'))}
      </Text>
      {line.part !== null ? (
        <Text style={{ color: theme.text }} testID={`${testID}-part`}>
          {t('executedPart.title')}: {partText(t, line.part)}
        </Text>
      ) : null}
      {sign ? (
        <View
          style={[styles.corrected, { backgroundColor: theme.warningSoft }]}
          testID={`${testID}-corrected`}
        >
          <Text style={{ color: theme.text, fontWeight: '700' }}>
            {t('updatesList.review.corrected.title', {
              name: sign.correctedByName,
              before: ltr(sign.quantityBefore),
              after: ltr(sign.quantityAfter),
              unit: unitText(line.unit),
            })}
          </Text>
          {sign.returnReason ? (
            <Text style={{ color: theme.text }}>
              {t('updatesList.review.returnReason')} {sign.returnReason}
            </Text>
          ) : null}
          {sign.note ? (
            <Text style={{ color: theme.text }}>
              {t('updatesList.review.corrected.note', { note: sign.note })}
            </Text>
          ) : null}
        </View>
      ) : null}
      {/* ADR-092 (user test item 9): the materials recorded under the line. */}
      <LineMaterials materials={line.materials} missing={line.materialsMissing} testID={testID} />
      {/* ADR-085: where the box lands in the cabinet, when recorded. */}
      {line.odfPorts.length > 0 ? (
        <Text style={{ color: theme.text }} testID={`${testID}-odf-ports`}>
          {t('odfPorts.label')} {ltr(formatOdfPorts(line.odfPorts))}
        </Text>
      ) : null}
      {asking === 'approve' ? (
        <View style={styles.reason}>
          {/* ADR-092 (user test item 11): one tap no longer approves. */}
          <Text style={{ color: theme.text, fontWeight: '700' }}>
            {t('updatesList.review.confirmApprove', {
              code: ltr(line.itemCode),
              quantity: ltr(quantity),
              unit: unitText(line.unit),
            })}
          </Text>
          <View style={styles.row}>
            <Button
              grow
              icon="check"
              label={t('updatesList.review.confirmYes')}
              busy={busy}
              onPress={() => onDecide('approve', null)}
              testID={`${testID}-confirm`}
            />
            <Button
              grow
              variant="outline"
              label={t('mobileReview.cancel')}
              onPress={() => setAsking(null)}
              testID={`${testID}-cancel`}
            />
          </View>
        </View>
      ) : asking ? (
        <View style={styles.reason}>
          <TextField
            label={t('updatesList.review.reason')}
            value={reason}
            onChangeText={(text) => {
              setReason(text);
              setMissing(false);
            }}
            error={missing ? t('updatesList.review.reasonRequired') : undefined}
            testID={`${testID}-reason`}
          />
          <View style={styles.row}>
            <Button
              grow
              variant={asking === 'reject' ? 'danger' : 'secondary'}
              label={t('mobileReview.send')}
              disabled={busy}
              onPress={() => {
                if (needsReason(asking, reason)) {
                  setMissing(true);
                  return;
                }
                onDecide(asking, reason);
              }}
              testID={`${testID}-send`}
            />
            <Button
              grow
              variant="outline"
              label={t('mobileReview.cancel')}
              onPress={() => {
                setAsking(null);
                setReason('');
                setMissing(false);
              }}
              testID={`${testID}-cancel`}
            />
          </View>
        </View>
      ) : (
        <View style={styles.row}>
          <Button
            grow
            icon="check"
            label={t('updatesList.review.decision.approve')}
            disabled={busy}
            onPress={() => setAsking('approve')}
            testID={`${testID}-approve`}
          />
          <Button
            grow
            variant="danger"
            label={t('updatesList.review.decision.reject')}
            disabled={busy}
            onPress={() => setAsking('reject')}
            testID={`${testID}-reject`}
          />
          <Button
            grow
            variant="outline"
            label={t('updatesList.review.decision.return')}
            disabled={busy}
            onPress={() => setAsking('return')}
            testID={`${testID}-return`}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  header: { gap: spacing.xs },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  element: { fontSize: typography.size.lg, fontWeight: '800' },
  flags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  line: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.xs },
  reason: { gap: spacing.sm },
  corrected: { borderRadius: 12, padding: spacing.sm, gap: 2 },
  done: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: 12,
    padding: spacing.md,
  },
  grow: { flexShrink: 1 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  ltr: ltrText,
});
