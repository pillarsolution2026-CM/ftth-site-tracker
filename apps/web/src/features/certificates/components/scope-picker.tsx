'use client';

import Link from 'next/link';
import type { CertificateOptionsResponse, CertificatePart } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { DiscardConfirm, useDiscardGuard } from '@/shared/ui/discard-confirm';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Checkbox, Select, Textarea } from '@/shared/ui/form-controls';
import { Input } from '@/shared/ui/input';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { PageHeader } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { ClientErrorCode } from '@/shared/api/bff-client';
import type { MessageKey } from '@ftth/i18n';
import { useScopePicker, type PickerMode } from '../hooks/use-scope-picker';
import {
  cabinetKey,
  partAvailable,
  type PartChoice,
  type ScopeDraft,
  type ScopeErrors,
} from '../model/certificate-model';
import { LoadingState } from '@/shared/ui/list-state';
import { byOptionElementOrder, optionElementName } from '@/shared/lib/element-name';

const LINK =
  'inline-flex min-h-11 items-center text-(--color-link) underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)';
const PARTS: CertificatePart[] = ['civil', 'installation', 'both'];

function PartSelect({
  id,
  label,
  value,
  open,
  onChange,
}: {
  id: string;
  label: string;
  value: PartChoice;
  open: { civilOpen: boolean; installationOpen: boolean };
  onChange: (part: PartChoice) => void;
}) {
  const { t } = useI18n();
  return (
    <Select
      id={id}
      label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as PartChoice)}
    >
      <option value="">{t('certificates.picker.partNone')}</option>
      {PARTS.map((part) => (
        <option key={part} value={part} disabled={!partAvailable(open, part)}>
          {t(`certificates.parts.${part}`)}
        </option>
      ))}
    </Select>
  );
}

interface ScopePickerViewProps {
  /** Something picked or typed since the page opened: «إلغاء» asks first. */
  changed?: boolean;
  /** Goes back once the user agreed to drop it. */
  onLeave?: () => void;
  mode: PickerMode;
  options: CertificateOptionsResponse;
  draft: ScopeDraft;
  errors: ScopeErrors | null;
  backPath: string;
  pending: boolean;
  errorKey: MessageKey | null;
  versionChanged: boolean;
  reason: string;
  reasonMissing: boolean;
  confirmNoPlanning: boolean;
  onReason: (value: string) => void;
  onConfirmNoPlanning: (value: boolean) => void;
  onToggleSite: (siteId: string) => void;
  onCabinetPart: (key: string, part: PartChoice) => void;
  onElementPart: (featureId: string, part: PartChoice) => void;
  onCut: (itemId: string, text: string) => void;
  onSubmit: () => void;
}

export function ScopePickerView(props: ScopePickerViewProps) {
  const { t, locale } = useI18n();
  // Leaving with something picked or typed asks first (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const { mode, options, draft, errors } = props;
  const title =
    mode === 'create'
      ? t('certificates.picker.createTitle')
      : mode === 'edit'
        ? t('certificates.picker.editTitle')
        : t('certificates.picker.reviseTitle');
  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit();
      }}
    >
      <PageHeader className="mb-0">
        <h1 className="text-xl font-semibold">{title}</h1>
        <Link
          href={props.backPath}
          className={LINK}
          onClick={(event) => {
            const { onLeave } = props;
            if (!props.changed || !onLeave) return;
            event.preventDefault();
            discard.guard(true, onLeave);
          }}
        >
          {t('common.cancel')}
        </Link>
      </PageHeader>
      <DiscardConfirm guard={discard} id="picker-discard" />
      <Notice kind="info">{t('certificates.picker.planningNote')}</Notice>
      {props.errorKey ? (
        <Notice kind="warning">
          <p>{t(props.errorKey)}</p>
        </Notice>
      ) : null}
      {errors?.sites ? <Notice kind="error">{t('certificates.picker.noSites')}</Notice> : null}
      {errors?.empty ? (
        <Notice kind="error">{t('certificates.picker.nothingPicked')}</Notice>
      ) : null}

      <fieldset className="flex flex-col gap-4 border-0 p-0">
        <legend className="mb-2 text-lg font-semibold">{t('certificates.picker.sites')}</legend>
        {options.sites.map((site) => {
          const checked = draft.siteIds.includes(site.id);
          const cabinets = options.cabinets.filter((c) => c.siteId === site.id);
          const elements = options.mainElements
            .filter((e) => e.siteId === site.id)
            .sort(byOptionElementOrder);
          return (
            <section key={site.id} className="rounded-md border border-(--color-border) p-3">
              <Checkbox
                id={`cert-site-${site.id}`}
                label={site.name}
                checked={checked}
                onChange={() => props.onToggleSite(site.id)}
              />
              {checked ? (
                <div className="mt-2 flex flex-col gap-3">
                  <h3 className="m-0 text-base font-semibold">
                    {t('certificates.picker.cabinets')}
                  </h3>
                  {cabinets.length === 0 ? (
                    <p className="m-0 text-sm">{t('certificates.picker.noCabinets')}</p>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-3">
                      {cabinets.map((cabinet) => {
                        const key = cabinetKey(cabinet.siteId, cabinet.cabinetName);
                        return (
                          <PartSelect
                            key={key}
                            id={`cert-cabinet-${key}`}
                            label={cabinet.cabinetName}
                            value={draft.cabinets[key] ?? ''}
                            open={cabinet}
                            onChange={(part) => props.onCabinetPart(key, part)}
                          />
                        );
                      })}
                    </div>
                  )}
                  <h3 className="m-0 text-base font-semibold">
                    {t('certificates.picker.elements')}
                  </h3>
                  {elements.length === 0 ? (
                    <p className="m-0 text-sm">{t('certificates.picker.noElements')}</p>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-3">
                      {elements.map((element) => (
                        <PartSelect
                          key={element.featureId}
                          id={`cert-element-${element.featureId}`}
                          label={optionElementName(locale, element)}
                          value={draft.elements[element.featureId] ?? ''}
                          open={element}
                          onChange={(part) => props.onElementPart(element.featureId, part)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              ) : null}
            </section>
          );
        })}
      </fieldset>

      <fieldset className="flex flex-col gap-3 border-0 p-0">
        <legend className="mb-2 text-lg font-semibold">{t('certificates.picker.cuts')}</legend>
        {options.clientCuts.length === 0 ? (
          <p className="m-0 text-sm">{t('certificates.picker.noCuts')}</p>
        ) : (
          options.clientCuts.map((cut) => {
            const problem = errors?.cuts[cut.workOrderItemId];
            return (
              <div key={cut.workOrderItemId} className="grid gap-2 sm:grid-cols-2">
                <p className="m-0">
                  <Ltr>{cut.code}</Ltr> {cut.description}
                  <br />
                  <span className="text-sm">
                    {t('certificates.picker.cutOpen')}: <Ltr>{cut.open}</Ltr> <Ltr>{cut.unit}</Ltr>
                  </span>
                </p>
                <Input
                  id={`cert-cut-${cut.workOrderItemId}`}
                  dir="ltr"
                  inputMode="decimal"
                  label={t('certificates.picker.cutAdd')}
                  value={draft.cuts[cut.workOrderItemId] ?? ''}
                  error={problem ? t(problem) : undefined}
                  onChange={(event) => props.onCut(cut.workOrderItemId, event.target.value)}
                />
              </div>
            );
          })
        )}
      </fieldset>

      {mode === 'revise' ? (
        <div className="flex flex-col gap-3">
          <Textarea
            id="cert-revise-reason"
            label={t('certificates.revise.reason')}
            rows={2}
            required
            value={props.reason}
            error={props.reasonMissing ? t('validation.required') : undefined}
            onChange={(event) => props.onReason(event.target.value)}
          />
          <Checkbox
            id="cert-revise-confirm-planning"
            label={t('certificates.checks.confirmNoPlanning')}
            checked={props.confirmNoPlanning}
            onChange={(event) => props.onConfirmNoPlanning(event.target.checked)}
          />
        </div>
      ) : null}

      <div>
        <Button type="submit" disabled={props.pending}>
          {props.pending ? t('common.saving') : t('common.save')}
        </Button>
      </div>
    </form>
  );
}

export function ScopePickerPage({
  projectId,
  certificateId,
  basePath,
}: {
  projectId: string;
  certificateId: string | null;
  basePath: string;
}) {
  const state = useScopePicker(projectId, certificateId, basePath);
  const backPath = certificateId ? `${basePath}/${certificateId}` : basePath;
  if (!state.canWrite) return <ErrorNotice code="FORBIDDEN" />;
  if (state.loadErrorCode) return <ErrorNotice code={state.loadErrorCode as ClientErrorCode} />;
  if (!state.options || (certificateId && !state.certificate)) {
    return <LoadingState />;
  }
  return (
    <ScopePickerView
      mode={state.mode}
      options={state.options}
      draft={state.draft}
      errors={state.errors}
      backPath={backPath}
      changed={state.changed}
      onLeave={() => state.leave(backPath)}
      pending={state.pending}
      errorKey={state.errorKey}
      versionChanged={state.versionChanged}
      reason={state.reason}
      reasonMissing={state.reasonMissing}
      confirmNoPlanning={state.confirmNoPlanning}
      onReason={state.setReason}
      onConfirmNoPlanning={state.setConfirmNoPlanning}
      onToggleSite={state.toggleSite}
      onCabinetPart={state.setCabinetPart}
      onElementPart={state.setElementPart}
      onCut={state.setCut}
      onSubmit={state.submit}
    />
  );
}
