'use client';

import { drumLength, type InstalledMaterial } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Textarea } from '@/shared/ui/form-controls';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { formatDateTime } from '@/shared/lib/format';
import {
  DECISION_LABEL,
  LINE_STATUS_ICON,
  LINE_STATUS_LABEL,
} from '@/features/execution-updates/model/line-review-model';
import { useMaterialLineReview } from '../hooks/use-material-line-review';
import type { InstalledMaterialsController } from '../hooks/use-installed-materials';
import {
  availableDecisions,
  reasonNeeded,
  renderMessage,
} from '../model/installed-materials-model';

/** Review status of a material line: a mark and a word, never colour alone. */
export function MaterialStatusBadge({ status }: { status: InstalledMaterial['status'] }) {
  const { t } = useI18n();
  return (
    <span
      data-material-status={status}
      className="inline-flex items-center gap-1 rounded-md border border-(--color-border) px-2 py-0.5 text-sm font-semibold"
    >
      <span aria-hidden="true">{LINE_STATUS_ICON[status]}</span>
      {t(LINE_STATUS_LABEL[status])}
    </span>
  );
}

/** Drum, bundle number, tube colour and address of the line, when it has them. */
function Details({ line }: { line: InstalledMaterial }) {
  const { t } = useI18n();
  const { drumStart, drumEnd, bundleNo, tubeColour, address } = line.details;
  const rows: React.ReactNode[] = [];
  if (drumStart !== null && drumEnd !== null) {
    rows.push(
      <li key="drum" data-detail="drum">
        {t('installedMaterials.view.drum', {
          start: drumStart,
          end: drumEnd,
          length: drumLength(drumStart, drumEnd),
        })}
      </li>,
    );
  }
  if (bundleNo !== null) {
    rows.push(
      <li key="bundleNo" data-detail="bundleNo">
        {t('installedMaterials.view.bundleNo', { value: bundleNo })}
      </li>,
    );
  }
  if (tubeColour !== null) {
    rows.push(
      <li key="tubeColour" data-detail="tubeColour">
        {t('installedMaterials.view.tubeColour', { value: tubeColour })}
      </li>,
    );
  }
  if (address !== null) {
    rows.push(
      <li key="address" data-detail="address">
        {t('installedMaterials.view.address', { value: address })}
      </li>,
    );
  }
  return rows.length === 0 ? null : (
    <ul className="m-0 flex list-none flex-col p-0 text-sm" dir="auto">
      {rows}
    </ul>
  );
}

/** Every saved version and every decision of the line (append-only), like the work lines' history. */
function MaterialHistory({ line }: { line: InstalledMaterial }) {
  const { t, locale } = useI18n();
  const count = line.versions.length + line.decisions.length;
  if (count === 0) return null;
  return (
    <details className="text-sm" data-material-history>
      <summary className="cursor-pointer">
        {t('installedMaterials.history.title', { count })}
      </summary>
      <ul className="m-0 flex list-none flex-col gap-1 p-0 pt-1">
        {line.versions.map((entry) => (
          <li key={`v${entry.versionNo}`} data-version={entry.versionNo}>
            <span className="font-semibold">
              {t('installedMaterials.history.version', { n: entry.versionNo })}
            </span>
            {' · '}
            {entry.removed ? (
              t('installedMaterials.history.removed')
            ) : (
              <>
                <Ltr>{entry.quantity}</Ltr> {line.unit}
              </>
            )}
            {' · '}
            {t('installedMaterials.history.savedBy', { name: entry.savedByName })}
            {' · '}
            <Ltr>{formatDateTime(entry.savedAt, locale)}</Ltr>
          </li>
        ))}
        {line.decisions.map((entry) => (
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
      </ul>
    </details>
  );
}

/** Approve / reject / return of one material line, with the reason where it is needed. */
function MaterialDecisions({
  controller,
  line,
}: {
  controller: InstalledMaterialsController;
  line: InstalledMaterial;
}) {
  const { t } = useI18n();
  const actions = useMaterialLineReview(controller, line);
  const { mode } = actions;
  return (
    <div className="flex flex-col gap-2" data-material-actions={line.id}>
      {mode === null ? (
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label={t('installedMaterials.review.select', { name: line.name })}
        >
          {availableDecisions(line.status).map((decision) => (
            <Button
              key={decision}
              variant={decision === 'approve' ? 'primary' : 'outline'}
              disabled={controller.busy}
              onClick={() => void actions.start(decision)}
            >
              {t(DECISION_LABEL[decision])}
            </Button>
          ))}
        </div>
      ) : (
        <form
          noValidate
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void actions.submit();
          }}
        >
          <Textarea
            id={`material-reason-${line.id}`}
            label={t(
              reasonNeeded(mode, line.status)
                ? 'updatesList.review.reason'
                : 'updatesList.review.reasonOptional',
            )}
            value={actions.reason}
            required
            onChange={(event) => actions.setReason(event.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={controller.busy}>
              {t(DECISION_LABEL[mode])}
            </Button>
            <Button variant="outline" onClick={actions.close}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      )}
      {actions.error ? <Notice kind="error">{renderMessage(t, actions.error)}</Notice> : null}
    </div>
  );
}

/** The line is in a client certificate in force: locked. A mark and a word, never colour alone. */
function InCertificateBadge() {
  const { t } = useI18n();
  return (
    <span
      data-in-certificate
      className="inline-flex items-center gap-1 rounded-md border border-(--color-border) px-2 py-0.5 text-sm font-semibold"
    >
      <span aria-hidden="true">■</span>
      {t('installedMaterials.badge.inCertificate')}
    </span>
  );
}

export function MaterialLineView({
  controller,
  line,
  canReview,
}: {
  controller: InstalledMaterialsController;
  line: InstalledMaterial;
  canReview: boolean;
}) {
  const { t } = useI18n();
  return (
    <li
      className="flex flex-col gap-1 border-t border-(--color-border) py-2 first:border-t-0"
      data-material={line.id}
    >
      <span className="flex flex-wrap items-center gap-2">
        <MaterialStatusBadge status={line.status} />
        <span className="font-semibold">{line.name}</span>
        {line.inCertificate ? <InCertificateBadge /> : null}
      </span>
      <span className="text-sm">
        <Ltr>{line.quantity}</Ltr> {line.unit}
        {' · '}
        {t('installedMaterials.group', { main: line.main })}
      </span>
      <Details line={line} />
      {line.status === 'returned' && line.reason ? (
        <p className="m-0 text-sm" data-return-reason>
          <span className="font-semibold">{t('installedMaterials.view.returnReason')}</span>{' '}
          {line.reason}
        </p>
      ) : null}
      {line.status === 'rejected' && line.reason ? (
        <p className="m-0 text-sm">
          <span className="font-semibold">{t('installedMaterials.view.rejectReason')}</span>{' '}
          {line.reason}
        </p>
      ) : null}
      <MaterialHistory line={line} />
      {canReview && !line.inCertificate ? (
        <MaterialDecisions controller={controller} line={line} />
      ) : null}
    </li>
  );
}
