'use client';

import Link from 'next/link';
import type { ChangeEventHandler, ReactNode } from 'react';
import { ltr } from '@ftth/i18n';
import { DRAWING_KINDS, type DrawingKind } from '@ftth/shared';
import { Ltr } from '@/shared/ui/ltr';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Notice } from '@/shared/ui/notice';
import { FOCUS, LINK_TEXT, PANEL } from '@/shared/ui/page-intro';
import { Select } from '@/shared/ui/form-controls';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { ClientErrorCode } from '@/shared/api/bff-client';
import {
  drawingLabel,
  versionChoice,
  type UploadChoice,
  type UploadOptions,
  type UploadRefusal,
} from '../model/site-drawings';

export interface CadUploadViewProps {
  sites: { id: string; name: string }[];
  siteId: string | null;
  kind: DrawingKind | null;
  choice: UploadChoice | null;
  options: UploadOptions | null;
  onSiteChange: (siteId: string) => void;
  onKindChange: (kind: DrawingKind) => void;
  onChoiceChange: (choice: UploadChoice) => void;
  ready: boolean;
  onFileChange: ChangeEventHandler<HTMLInputElement>;
  progress: number | null;
  uploading: boolean;
  badName: boolean;
  errorCode: ClientErrorCode | null;
  refusal: UploadRefusal | null;
  lastName: string | null;
  /** The work order page, «المواقع» section; null when unknown. */
  workOrderHref: string | null;
}

const RADIO = `size-5 accent-(--color-brand) ${FOCUS}`;

/** A choice drawn as a tile; the radio inside stays the real control. */
const TILE =
  'inline-flex min-h-11 cursor-pointer flex-wrap items-center gap-2 rounded-lg border border-(--color-border) px-3 py-2 has-[:checked]:border-(--color-link) has-[:checked]:bg-(--color-brand)/10 has-[:checked]:font-semibold has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 dark:border-white/20';

const BOX = `${PANEL} flex scroll-mt-4 flex-col gap-4 p-4 sm:p-5`;

/** One numbered part of the form: ✓ once answered. */
function Part({ n, done, children }: { n: number; done: boolean; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className={`mt-1 inline-flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
          done
            ? 'bg-(--status-approved) text-white'
            : 'border-2 border-(--color-link) text-(--color-link) dark:border-sky-300 dark:text-sky-300'
        }`}
      >
        {done ? '✓' : n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">{children}</div>
    </div>
  );
}

/**
 * The upload dialog (ADR-049 part B): the site from the work order, the kind, then «new drawing»
 * or «new version of …» (a General that exists takes only a new version), then the file.
 */
export function CadUploadView({
  sites,
  siteId,
  kind,
  choice,
  options,
  onSiteChange,
  onKindChange,
  onChoiceChange,
  ready,
  onFileChange,
  progress,
  uploading,
  badName,
  errorCode,
  refusal,
  lastName,
  workOrderHref,
}: CadUploadViewProps) {
  const { t } = useI18n();
  if (sites.length === 0) {
    return (
      <section id="cad-upload" aria-labelledby="cad-upload-title" className={BOX}>
        <h2 id="cad-upload-title" className="text-lg font-bold">
          {t('siteDrawings.upload.title')}
        </h2>
        <Notice kind="warning">{t('siteDrawings.upload.noSites')}</Notice>
        {workOrderHref ? (
          <Link
            href={workOrderHref}
            className={`inline-flex min-h-11 items-center underline ${LINK_TEXT} ${FOCUS}`}
          >
            {t('siteDrawings.upload.openWorkOrder')}
          </Link>
        ) : null}
      </section>
    );
  }
  const busy = uploading;
  const hint = !siteId
    ? t('siteDrawings.upload.pickSiteFirst')
    : !kind
      ? t('siteDrawings.upload.pickKindFirst')
      : !choice
        ? t('siteDrawings.upload.pickTargetFirst')
        : t('siteDrawings.upload.hint');
  return (
    <section id="cad-upload" aria-labelledby="cad-upload-title" className={BOX}>
      <h2 id="cad-upload-title" className="text-lg font-bold">
        <span aria-hidden="true">⬆ </span>
        {t('siteDrawings.upload.title')}
      </h2>
      <Part n={1} done={siteId !== null}>
        <Select
          id="upload-site"
          label={t('siteDrawings.upload.site')}
          value={siteId ?? ''}
          disabled={busy}
          onChange={(event) => onSiteChange(event.target.value)}
        >
          <option value="">{t('siteDrawings.upload.pickSite')}</option>
          {sites.map((site) => (
            <option key={site.id} value={site.id}>
              {site.name}
            </option>
          ))}
        </Select>
      </Part>
      <Part n={2} done={kind !== null}>
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" disabled={busy || !siteId}>
          <legend className="mb-2 font-semibold">{t('siteDrawings.upload.kindLegend')}</legend>
          <div className="flex flex-wrap gap-2">
            {DRAWING_KINDS.map((option) => (
              <label key={option} className={TILE}>
                <input
                  type="radio"
                  name="cad-upload-kind"
                  value={option}
                  checked={kind === option}
                  onChange={() => onKindChange(option)}
                  className={RADIO}
                />
                {t(`drawingKind.${option}`)}
              </label>
            ))}
          </div>
        </fieldset>
      </Part>
      {kind && options ? (
        <Part n={3} done={choice !== null}>
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" disabled={busy}>
            <legend className="mb-2 font-semibold">{t('siteDrawings.upload.targetLegend')}</legend>
            {kind === 'general' && !options.canCreate ? (
              <p className="text-sm text-(--color-textMuted)">
                {t('siteDrawings.upload.generalExistsHint')}
              </p>
            ) : null}
            <div className="flex flex-col gap-2">
              {options.canCreate ? (
                <TargetRadio
                  value="new_drawing"
                  checked={choice === 'new_drawing'}
                  onChange={onChoiceChange}
                  label={t(
                    kind === 'general'
                      ? 'siteDrawings.upload.newGeneral'
                      : 'siteDrawings.upload.newDrawing',
                  )}
                />
              ) : null}
              {options.versions.map((drawing) => {
                const label = drawingLabel(drawing);
                return (
                  <TargetRadio
                    key={drawing.id}
                    value={versionChoice(drawing.id)}
                    checked={choice === versionChoice(drawing.id)}
                    onChange={onChoiceChange}
                    label={t('siteDrawings.upload.newVersion', {
                      drawing: t(label.key, { n: ltr(label.ordinal ?? 1) }),
                    })}
                    note={
                      drawing.currentFileName
                        ? t('siteDrawings.upload.currentFile', {
                            file: ltr(drawing.currentFileName),
                          })
                        : null
                    }
                  />
                );
              })}
            </div>
          </fieldset>
        </Part>
      ) : null}
      <Part n={kind && options ? 4 : 3} done={false}>
        <label htmlFor="cad-file-input" className="font-semibold">
          {t('siteDrawings.upload.label')}
        </label>
        <p className="text-sm text-(--color-textMuted)">{hint}</p>
        {badName ? <Notice kind="error">{t('errors.UNSUPPORTED_FILE')}</Notice> : null}
        {refusal ? <Notice kind="error">{t(refusal.key, refusal.params)}</Notice> : null}
        {errorCode ? <ErrorNotice code={errorCode} /> : null}
        <input
          id="cad-file-input"
          type="file"
          accept=".dwg,.dxf"
          disabled={busy || !ready}
          onChange={onFileChange}
          className={`min-h-11 max-w-full rounded-lg border border-dashed border-(--color-border) p-2 text-sm file:me-3 file:min-h-9 file:cursor-pointer file:rounded-md file:border-0 file:bg-(--color-brand) file:px-4 file:font-semibold file:text-(--color-brandContrast) disabled:opacity-60 dark:border-white/25 ${FOCUS}`}
        />
        {uploading ? (
          <div role="status" className="flex flex-wrap items-center gap-2">
            <span>
              {t('siteDrawings.upload.uploading')} <Ltr>{lastName}</Ltr>
            </span>
            <progress
              value={progress ?? 0}
              max={1}
              aria-label={t('common.uploading')}
              className="w-full max-w-md accent-(--color-brand)"
            />
            <Ltr>{Math.round((progress ?? 0) * 100)}%</Ltr>
          </div>
        ) : null}
      </Part>
    </section>
  );
}

function TargetRadio({
  value,
  checked,
  onChange,
  label,
  note,
}: {
  value: UploadChoice;
  checked: boolean;
  onChange: (choice: UploadChoice) => void;
  label: string;
  note?: string | null;
}) {
  return (
    <label className={TILE}>
      <input
        type="radio"
        name="cad-upload-target"
        value={value}
        checked={checked}
        onChange={() => onChange(value)}
        className={RADIO}
      />
      {label}
      {note ? <span className="text-sm text-(--color-textMuted)">({note})</span> : null}
    </label>
  );
}
