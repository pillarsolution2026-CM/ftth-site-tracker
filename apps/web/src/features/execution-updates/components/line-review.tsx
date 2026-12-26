'use client';

import type { LineReviewState, UpdateListItem, UpdateListLine } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { DiscardConfirm, useDiscardGuard, useEditedSince } from '@/shared/ui/discard-confirm';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/form-controls';
import { ltr } from '@ftth/i18n';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { formatDateTime } from '@/shared/lib/format';
import type { LineReviewController } from '../hooks/use-line-review';
import type { LineActionsState } from '../hooks/use-line-actions';
import { MaterialsEditor } from '@/features/installed-materials/components/materials-editor';
import { OdfPortsEditor } from '@/features/installed-materials/components/odf-ports-editor';
import {
  lineQuantityOf,
  renderMessage,
} from '@/features/installed-materials/model/installed-materials-model';
import { CorrectionPart } from './line-part';
import {
  availableDecisions,
  DECISION_LABEL,
  correctionNeedsBox,
  formQuantity,
  formVolume,
  isDimensioned,
  isLocked,
  isReviewable,
  LINE_STATUS_ICON,
  LINE_STATUS_LABEL,
  lineKey,
  lineStatusOf,
  reasonNeeded,
  takesMaterials,
} from '../model/line-review-model';

/** Review status of a line: a mark and a word, never colour alone. */
export function LineStatusBadge({ line }: { line: UpdateListLine }) {
  const { t } = useI18n();
  const status = lineStatusOf(line);
  return (
    <span
      data-line-status={status}
      className="inline-flex items-center gap-1 rounded-md border border-(--color-border) px-2 py-0.5 text-sm font-semibold"
    >
      <span aria-hidden="true">{LINE_STATUS_ICON[status]}</span>
      {t(LINE_STATUS_LABEL[status])}
    </span>
  );
}

/** Every decision and correction of the line (append-only): who, when, why, quantity before → after. */
export function LineHistory({ review }: { review: LineReviewState }) {
  const { t, locale } = useI18n();
  const count = review.decisions.length + review.corrections.length;
  if (count === 0) return null;
  return (
    <details className="text-sm" data-line-history>
      <summary className="cursor-pointer">{t('updatesList.review.history', { count })}</summary>
      <ul className="m-0 flex list-none flex-col gap-1 p-0 pt-1">
        {review.decisions.map((entry) => (
          <li key={`d${entry.decisionNo}`} data-decision={entry.decision}>
            <span className="font-semibold">{t(DECISION_LABEL[entry.decision])}</span>
            {' · '}
            {entry.decidedByName}
            {' · '}
            <Ltr>{formatDateTime(entry.decidedAt, locale)}</Ltr>
            {entry.reason
              ? ` · ${t('updatesList.review.reasonIs', { reason: entry.reason })}`
              : null}
          </li>
        ))}
        {review.corrections.map((entry) => (
          <li key={`c${entry.correctionNo}`} data-correction={entry.correctionNo}>
            <span className="font-semibold">{t('updatesList.review.correction')}</span>
            {' · '}
            {entry.correctedByName}
            {' · '}
            <Ltr>{formatDateTime(entry.correctedAt, locale)}</Ltr>
            {' · '}
            <Ltr>{`${entry.quantityBefore} → ${entry.quantityAfter}`}</Ltr>
            {entry.note ? ` · ${entry.note}` : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

function DimensionField({
  id,
  label,
  value,
  error,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      id={id}
      label={label}
      value={value}
      error={error}
      inputMode="decimal"
      dir="ltr"
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

interface LineActionsProps {
  projectId: string;
  review: LineReviewController;
  update: UpdateListItem;
  line: UpdateListLine;
  /** The line's form state (`useLineActions`), held by the row so its materials can hide while editing. */
  actions: LineActionsState;
}

/** Messages shown on their own box (not again under the buttons). */
const FIELD_MESSAGES: ReadonlySet<string> = new Set([
  'updatesList.review.correct.invalidQuantity',
  'updatesList.review.correct.invalidDimensions',
]);

/**
 * Approve / reject / return (QC) and «صحّح الكمية» (the supervisor of a returned line): the
 * correction edits the quantity and the line's materials together (ADR-066).
 */
export function LineActions({ projectId, review, update, line, actions }: LineActionsProps) {
  const { t } = useI18n();
  const key = lineKey(update.id, line.lineNo);
  const state = line.review;
  const { mode } = actions;
  const dimensioned = isDimensioned(line);
  const volume = formVolume(actions.form);
  const bulkError = review.lineErrors.get(key) ?? null;
  // A wrong number is said on its own box as soon as it is typed, an empty one once a send was
  // tried (owner trial 2026-12-21: not under the buttons, away from the box).
  const wrong = (text: string) =>
    (text.trim() !== '' || actions.attempted) && lineQuantityOf(text) === null;
  const dimensionError = (text: string) =>
    wrong(text) ? t('updatesList.review.correct.invalidDimensions') : undefined;
  const formError = actions.error && !FIELD_MESSAGES.has(actions.error.key) ? actions.error : null;
  // A reason or a correction typed is asked about before «إلغاء» drops it (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const entered = useEditedSince(mode === 'correct' ? actions.form : actions.reason, mode);

  return (
    <div className="flex flex-col gap-2" data-line-actions={key}>
      {isLocked(line) ? (
        <p className="m-0 text-sm" data-locked>
          <span aria-hidden="true">🔒</span> {t('updatesList.review.locked')}
        </p>
      ) : null}
      {state?.status === 'returned' && state.reason ? (
        <p className="m-0 text-sm" data-return-reason>
          <span className="font-semibold">{t('updatesList.review.returnReason')}</span>{' '}
          {state.reason}
        </p>
      ) : null}
      {state?.status === 'rejected' && state.reason ? (
        <p className="m-0 text-sm">
          <span className="font-semibold">{t('updatesList.review.rejectReason')}</span>{' '}
          {state.reason}
        </p>
      ) : null}
      {isReviewable(line) && mode === null ? (
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label={t('updatesList.review.actions')}
        >
          {availableDecisions(line).map((decision) => (
            <Button
              key={decision}
              variant={decision === 'approve' ? 'primary' : 'outline'}
              disabled={review.busy}
              onClick={() => actions.startDecision(decision)}
            >
              {t(DECISION_LABEL[decision])}
            </Button>
          ))}
        </div>
      ) : null}
      {line.canCorrect && mode === null ? (
        <div>
          <Button variant="outline" onClick={actions.startCorrection}>
            {t('updatesList.review.correct.open')}
          </Button>
        </div>
      ) : null}
      {mode !== null && mode !== 'correct' ? (
        <form
          noValidate
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void actions.submitDecision();
          }}
        >
          {mode === 'approve' ? (
            <p className="m-0 font-semibold" data-confirm-approve>
              {t('updatesList.review.confirmApprove', {
                code: ltr(line.itemCode),
                quantity: ltr(line.review?.quantity ?? line.quantity),
                unit: line.unit,
              })}
            </p>
          ) : null}
          {mode !== 'approve' || reasonNeeded(mode, state) ? (
            <Textarea
              id={`reason-${key}`}
              label={t(
                reasonNeeded(mode, state)
                  ? 'updatesList.review.reason'
                  : 'updatesList.review.reasonOptional',
              )}
              value={actions.reason}
              required
              onChange={(event) => actions.setReason(event.target.value)}
            />
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={review.busy}>
              {mode === 'approve' ? t('updatesList.review.confirmYes') : t(DECISION_LABEL[mode])}
            </Button>
            <Button variant="outline" onClick={() => discard.guard(entered, actions.close)}>
              {t('common.cancel')}
            </Button>
          </div>
          <DiscardConfirm guard={discard} id={`discard-${key}`} />
        </form>
      ) : null}
      {mode === 'correct' ? (
        <form
          noValidate
          className="flex flex-col gap-2"
          aria-label={t('updatesList.review.correct.open')}
          onSubmit={(event) => {
            event.preventDefault();
            void actions.submitCorrection();
          }}
        >
          {dimensioned ? (
            <>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <DimensionField
                  id={`len-${key}`}
                  label={t('updatesList.review.correct.length')}
                  value={actions.form.lengthM}
                  error={dimensionError(actions.form.lengthM)}
                  onChange={(lengthM) => actions.setForm({ ...actions.form, lengthM })}
                />
                <DimensionField
                  id={`wid-${key}`}
                  label={t('updatesList.review.correct.width')}
                  value={actions.form.widthM}
                  error={dimensionError(actions.form.widthM)}
                  onChange={(widthM) => actions.setForm({ ...actions.form, widthM })}
                />
                <DimensionField
                  id={`dep-${key}`}
                  label={t('updatesList.review.correct.depth')}
                  value={actions.form.depthM}
                  error={dimensionError(actions.form.depthM)}
                  onChange={(depthM) => actions.setForm({ ...actions.form, depthM })}
                />
              </div>
              <p className="m-0 text-sm" data-volume>
                {t('updatesList.review.correct.volume')} <Ltr>{volume ?? '—'}</Ltr>{' '}
                {t('qc.cubicUnit')}
              </p>
            </>
          ) : (
            <Input
              id={`qty-${key}`}
              label={t('updatesList.review.correct.quantity', { unit: line.unit })}
              value={actions.form.quantity}
              error={
                wrong(actions.form.quantity)
                  ? t('updatesList.review.correct.invalidQuantity')
                  : undefined
              }
              inputMode="decimal"
              dir="ltr"
              required
              onChange={(event) =>
                actions.setForm({ ...actions.form, quantity: event.target.value })
              }
            />
          )}
          {takesMaterials(line) ? (
            <MaterialsEditor
              idBase={key}
              drafts={actions.form.materials}
              onChange={(materials) => actions.setForm({ ...actions.form, materials })}
              offered={line.offeredMaterials}
              hasCabinet={update.hasCabinet}
              line={{
                main: line.mainGroup,
                quantity: formQuantity(line, actions.form),
                needsBox: correctionNeedsBox(line, update.featureType),
              }}
              attempted={actions.attempted}
              failure={actions.materialFailure}
            />
          ) : null}
          <CorrectionPart
            projectId={projectId}
            update={update}
            line={line}
            value={actions.form.part}
            onChange={(part) => actions.setForm({ ...actions.form, part })}
          />
          {line.recordsOdfPorts ? (
            <OdfPortsEditor
              idBase={key}
              drafts={actions.form.odfPorts}
              onChange={(odfPorts) => actions.setForm({ ...actions.form, odfPorts })}
            />
          ) : null}
          <Textarea
            id={`note-${key}`}
            label={t('updatesList.review.correct.note')}
            value={actions.form.note}
            onChange={(event) => actions.setForm({ ...actions.form, note: event.target.value })}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={review.busy}>
              {t('updatesList.review.correct.send')}
            </Button>
            <Button variant="outline" onClick={() => discard.guard(entered, actions.close)}>
              {t('common.cancel')}
            </Button>
          </div>
          <DiscardConfirm guard={discard} id={`discard-${key}`} />
        </form>
      ) : null}
      {formError ? <Notice kind="error">{renderMessage(t, formError)}</Notice> : null}
      {bulkError ? (
        <Notice kind="error">
          <span data-line-error>{renderMessage(t, bulkError)}</span>
        </Notice>
      ) : null}
    </div>
  );
}
