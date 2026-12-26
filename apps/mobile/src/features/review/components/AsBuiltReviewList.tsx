import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ltr } from '@ftth/i18n';
import { spacing, typography } from '@ftth/ui-tokens';
import type { AsBuiltEdit, AsBuiltEditDetail, AsBuiltReviewRefusal } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, Pill } from '../../../shared/ui/Card';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import { ApiError } from '../../auth/api/api-client';
import type { AsBuiltReviewApi } from '../api/asbuilt-review-api';
import { asBuiltRefusalOf, asBuiltReviewOptions } from '../model/asbuilt-review';
import { ComparisonDrawing } from './ComparisonDrawing';
import { ltrText } from '../../../shared/ui/ltr-text';

type Problem =
  { kind: 'offline' } | { kind: 'failed' } | { kind: 'refused'; reason: AsBuiltReviewRefusal };

function problemOf(error: unknown): Problem {
  const reason = asBuiltRefusalOf(error);
  if (reason) return { kind: 'refused', reason };
  if (error instanceof ApiError && error.code === 'NETWORK') return { kind: 'offline' };
  return { kind: 'failed' };
}

/**
 * The As-Built edits waiting for review, on the phone (ADR-073 step 3): what changed, by whom,
 * the server's flags explained, approve or reject with a reason. The comparison drawing stays on
 * the web. Online only.
 */
export function AsBuiltReviewList({
  projectId,
  reviewerId,
  api,
}: {
  projectId: string;
  reviewerId: string;
  api: AsBuiltReviewApi;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [items, setItems] = useState<AsBuiltEdit[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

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

  const act = useCallback(
    async (run: () => Promise<unknown>) => {
      setBusy(true);
      try {
        await run();
        setProblem(null);
        await load(0);
      } catch (error) {
        const next = problemOf(error);
        setProblem(next);
        // Reviewed by someone else or no longer approvable: show the list as it is now.
        if (next.kind === 'refused') await load(0);
      } finally {
        setBusy(false);
      }
    },
    [load],
  );

  const message =
    problem === null
      ? null
      : problem.kind === 'refused'
        ? t(`asbuiltReview.error.${problem.reason}`)
        : t(`mobileReview.${problem.kind}`);

  return (
    <View style={styles.list}>
      {message ? (
        <Card testID="asbuilt-review-problem">
          <Text style={{ color: theme.danger, fontWeight: '700' }}>{message}</Text>
          <Button
            variant="outline"
            icon="refresh"
            label={t('mobileReview.retry')}
            onPress={() => void load(0)}
          />
        </Card>
      ) : null}
      {!loading && items.length === 0 && problem === null ? (
        <Card testID="asbuilt-review-empty">
          <Text style={{ color: theme.muted }}>{t('mobileReview.emptyAsBuilt')}</Text>
        </Card>
      ) : null}
      {items.map((edit) => (
        <EditCard
          key={edit.id}
          edit={edit}
          reviewerId={reviewerId}
          busy={busy}
          loadDetail={() => api.detail(projectId, edit.id)}
          onApprove={() => void act(() => api.approve(projectId, edit.id))}
          onReject={(reason) => void act(() => api.reject(projectId, edit.id, reason))}
        />
      ))}
      {items.length < total ? (
        <Button
          variant="outline"
          label={t('mobileReview.loadMore')}
          busy={loading}
          onPress={() => void load(items.length)}
          testID="asbuilt-review-more"
        />
      ) : null}
    </View>
  );
}

function EditCard({
  edit,
  reviewerId,
  busy,
  loadDetail,
  onApprove,
  onReject,
}: {
  edit: AsBuiltEdit;
  reviewerId: string;
  busy: boolean;
  loadDetail: () => Promise<AsBuiltEditDetail>;
  onApprove: () => void;
  onReject: (reason: string) => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const options = asBuiltReviewOptions(edit, reviewerId);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const testID = `asbuilt-edit-${edit.id}`;
  const [detail, setDetail] = useState<AsBuiltEditDetail | null>(null);
  const [drawingState, setDrawingState] = useState<'closed' | 'loading' | 'open' | 'failed'>(
    'closed',
  );
  const toggleDrawing = () => {
    if (drawingState === 'open') {
      setDrawingState('closed');
      return;
    }
    if (detail) {
      setDrawingState('open');
      return;
    }
    setDrawingState('loading');
    loadDetail()
      .then((loaded) => {
        setDetail(loaded);
        setDrawingState('open');
      })
      .catch(() => setDrawingState('failed'));
  };
  return (
    <Card testID={testID}>
      <Text style={[styles.title, { color: theme.text }]}>
        {t(`asbuiltReview.kind.${edit.kind}`)} · {t(`featureType.${edit.featureType}`)}
      </Text>
      <Text style={{ color: theme.muted }}>
        {t('asbuiltReview.detail.supervisor')}: {edit.userName}
      </Text>
      {edit.lengthM !== null ? (
        <Text style={{ color: theme.text }}>
          {t('asbuiltReview.detail.proposedLength')}: <Text style={styles.ltr}>{edit.lengthM}</Text>{' '}
          m
        </Text>
      ) : null}
      {edit.label !== null ? (
        <Text style={{ color: theme.text }}>
          {t('asbuiltReview.detail.label')}: {edit.label}
        </Text>
      ) : null}
      {edit.kind === 'convert' && edit.convertTo !== null ? (
        <Text style={{ color: theme.text }} testID={`${testID}-convert`}>
          {t('elementChange.from', {
            value: t(`featureType.${edit.convertTo === 'ring' ? 'box' : 'ring'}`),
          })}
          {' → '}
          {t('elementChange.to', { value: t(`featureType.${edit.convertTo}`) })}
        </Text>
      ) : null}
      {edit.kind === 'change' && edit.changes !== null ? (
        <View testID={`${testID}-change`}>
          {edit.changes.code !== undefined ? (
            <Text style={{ color: theme.text }}>
              {t('elementChange.code')}:{' '}
              {detail?.design?.code
                ? `${t('elementChange.from', { value: ltr(detail.design.code) })} → `
                : ''}
              {t('elementChange.to', { value: ltr(edit.changes.code) })}
            </Text>
          ) : null}
          {edit.changes.kind !== undefined ? (
            <Text style={{ color: theme.text }}>
              {t('elementChange.kind')}: {t('elementChange.to', { value: ltr(edit.changes.kind) })}
            </Text>
          ) : null}
          {edit.changes.status !== undefined ? (
            <Text style={{ color: theme.text }}>
              {t('elementChange.status')}:{' '}
              {t('elementChange.to', {
                value:
                  edit.changes.status === 'new'
                    ? t('elementChange.statusNew')
                    : t('elementChange.statusExisting'),
              })}
            </Text>
          ) : null}
        </View>
      ) : null}
      {edit.note ? (
        <Text style={{ color: theme.text }}>
          {t('asbuiltReview.detail.note')}: {edit.note}
        </Text>
      ) : null}
      {edit.flags.map((flag) => (
        <View key={flag} style={styles.flag}>
          <Pill tone="warning" icon="alert" label={t(`asbuiltReview.flag.${flag}`)} />
          <Text style={{ color: theme.muted }}>{t(`asbuiltReview.flagExplain.${flag}`)}</Text>
        </View>
      ))}
      <Button
        variant="outline"
        icon="map"
        label={t(drawingState === 'open' ? 'mobileReview.hideDrawing' : 'mobileReview.showDrawing')}
        busy={drawingState === 'loading'}
        onPress={toggleDrawing}
        testID={`${testID}-drawing`}
      />
      {drawingState === 'failed' ? (
        <Text style={{ color: theme.danger }}>{t('mobileReview.failed')}</Text>
      ) : null}
      {drawingState === 'open' && detail ? <ComparisonDrawing detail={detail} /> : null}
      {options.self ? (
        <Text style={{ color: theme.muted }} testID={`${testID}-self`}>
          {t('asbuiltReview.error.SELF_REVIEW')}
        </Text>
      ) : asking ? (
        <View style={styles.reason}>
          <Text style={{ color: theme.muted }}>{t('asbuiltReview.rejectDialog.text')}</Text>
          <TextField
            label={t('asbuiltReview.rejectDialog.reason')}
            value={reason}
            onChangeText={(text) => {
              setReason(text);
              setMissing(false);
            }}
            error={missing ? t('asbuiltReview.rejectDialog.reasonRequired') : undefined}
            testID={`${testID}-reason`}
          />
          <View style={styles.row}>
            <Button
              grow
              variant="danger"
              label={t('asbuiltReview.rejectDialog.confirm')}
              disabled={busy}
              onPress={() => {
                if (reason.trim() === '') {
                  setMissing(true);
                  return;
                }
                onReject(reason);
              }}
              testID={`${testID}-reject-send`}
            />
            <Button
              grow
              variant="outline"
              label={t('asbuiltReview.actions.cancel')}
              onPress={() => {
                setAsking(false);
                setReason('');
                setMissing(false);
              }}
            />
          </View>
        </View>
      ) : (
        <>
          {options.stale ? (
            <Text style={{ color: theme.warning }}>{t('asbuiltReview.notApprovable.stale')}</Text>
          ) : null}
          <View style={styles.row}>
            {options.approve ? (
              <Button
                grow
                icon="check"
                label={t('asbuiltReview.actions.approve')}
                disabled={busy}
                onPress={onApprove}
                testID={`${testID}-approve`}
              />
            ) : null}
            <Button
              grow
              variant="danger"
              label={t('asbuiltReview.actions.reject')}
              disabled={busy}
              onPress={() => setAsking(true)}
              testID={`${testID}-reject`}
            />
          </View>
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md },
  title: { fontSize: typography.size.lg, fontWeight: '800' },
  flag: { gap: spacing.xs },
  reason: { gap: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  ltr: ltrText,
});
