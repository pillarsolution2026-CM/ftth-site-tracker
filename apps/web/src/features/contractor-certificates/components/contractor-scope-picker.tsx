'use client';

import Link from 'next/link';
import type { ContractorCertificateOptionsResponse } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { Button } from '@/shared/ui/button';
import { DiscardConfirm, useDiscardGuard } from '@/shared/ui/discard-confirm';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Checkbox, Select, Textarea } from '@/shared/ui/form-controls';
import { Input } from '@/shared/ui/input';
import { Notice } from '@/shared/ui/notice';
import { PageHeader } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { ClientErrorCode } from '@/shared/api/bff-client';
import { useContractorScopePicker, type PickerMode } from '../hooks/use-contractor-scope-picker';
import {
  cabinetKey,
  openPartKeys,
  type ScopeDraft,
  type ScopeErrors,
} from '../model/contractor-certificate-model';
import { LoadingState } from '@/shared/ui/list-state';
import { byOptionElementOrder, optionElementName } from '@/shared/lib/element-name';

const LINK =
  'inline-flex min-h-11 items-center text-(--color-link) underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)';

interface PickerViewProps {
  /** Something picked or typed since the page opened: «إلغاء» asks first. */
  changed?: boolean;
  /** Goes back once the user agreed to drop it. */
  onLeave?: () => void;
  mode: PickerMode;
  contractors: { id: string; name: string }[];
  contractorId: string | null;
  /** Name of the fixed contractor (edit / revise). */
  contractorName: string | null;
  contractorMissing: boolean;
  options: ContractorCertificateOptionsResponse | null;
  optionsLoading: boolean;
  draft: ScopeDraft;
  errors: ScopeErrors | null;
  backPath: string;
  pending: boolean;
  errorKey: MessageKey | null;
  versionChanged: boolean;
  reason: string;
  reasonMissing: boolean;
  reviseDate: string;
  reviseDateError: boolean;
  onReason: (value: string) => void;
  onReviseDate: (value: string) => void;
  onContractor: (id: string) => void;
  onToggleSite: (siteId: string) => void;
  onToggleCabinet: (siteId: string, cabinetName: string) => void;
  onToggleElement: (featureId: string) => void;
  onSubmit: () => void;
}

export function ContractorScopePickerView(props: PickerViewProps) {
  const { t, locale } = useI18n();
  // Leaving with something picked or typed asks first (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const { mode, options, draft, errors } = props;
  const title =
    mode === 'create'
      ? t('contractorCertificates.picker.createTitle')
      : mode === 'edit'
        ? t('contractorCertificates.picker.editTitle')
        : t('contractorCertificates.picker.reviseTitle');

  /** "Open work: civil، planning" or "No open work", as one plain string for the checkbox. */
  const markerOf = (open: {
    civilOpen: boolean;
    installationOpen: boolean;
    planningOpen: boolean;
  }): string => {
    const parts = openPartKeys(open).map((key) => t(key));
    return parts.length === 0
      ? t('contractorCertificates.picker.noOpenWork')
      : t('contractorCertificates.picker.openWork', { parts: parts.join('، ') });
  };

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
      <Notice kind="info">{t('contractorCertificates.picker.planningNote')}</Notice>
      {props.errorKey ? (
        <Notice kind="warning">
          <p className="m-0">{t(props.errorKey)}</p>
        </Notice>
      ) : null}
      {errors?.sites ? (
        <Notice kind="error">{t('contractorCertificates.picker.noSites')}</Notice>
      ) : null}
      {errors?.empty ? (
        <Notice kind="error">{t('contractorCertificates.picker.nothingPicked')}</Notice>
      ) : null}

      {mode === 'create' ? (
        <Select
          id="ccert-contractor"
          label={t('contractorCertificates.picker.contractor')}
          value={props.contractorId ?? ''}
          error={
            props.contractorMissing ? t('contractorCertificates.picker.noContractor') : undefined
          }
          hint={t('contractorCertificates.picker.contractorFixed')}
          onChange={(event) => props.onContractor(event.target.value)}
        >
          <option value="">{t('contractorCertificates.picker.contractorPick')}</option>
          {props.contractors.map((contractor) => (
            <option key={contractor.id} value={contractor.id}>
              {contractor.name}
            </option>
          ))}
        </Select>
      ) : (
        <p className="m-0">
          <span className="text-sm text-(--color-textMuted)">
            {t('contractorCertificates.picker.contractor')}:{' '}
          </span>
          <strong>{props.contractorName ?? '—'}</strong>
        </p>
      )}
      {mode === 'create' && props.contractors.length === 0 ? (
        <p className="m-0 text-sm">{t('contractorCertificates.picker.noContractors')}</p>
      ) : null}

      {!props.contractorId ? (
        <p className="m-0 text-sm">{t('contractorCertificates.picker.contractorFirst')}</p>
      ) : null}
      {props.contractorId && props.optionsLoading ? (
        <p role="status">{t('contractorCertificates.picker.loadingOptions')}</p>
      ) : null}

      {options && props.contractorId ? (
        <fieldset className="flex flex-col gap-4 border-0 p-0">
          <legend className="mb-2 text-lg font-semibold">
            {t('contractorCertificates.picker.sites')}
          </legend>
          {options.sites.map((site) => {
            const checked = draft.siteIds.includes(site.id);
            const cabinets = options.cabinets.filter((c) => c.siteId === site.id);
            const elements = options.mainElements
              .filter((e) => e.siteId === site.id)
              .sort(byOptionElementOrder);
            return (
              <section key={site.id} className="rounded-md border border-(--color-border) p-3">
                <Checkbox
                  id={`ccert-site-${site.id}`}
                  label={site.name}
                  checked={checked}
                  onChange={() => props.onToggleSite(site.id)}
                />
                {checked ? (
                  <div className="mt-2 flex flex-col gap-2">
                    <h3 className="m-0 text-base font-semibold">
                      {t('contractorCertificates.picker.cabinets')}
                    </h3>
                    {cabinets.length === 0 ? (
                      <p className="m-0 text-sm">{t('contractorCertificates.picker.noCabinets')}</p>
                    ) : (
                      cabinets.map((cabinet) => {
                        const key = cabinetKey(cabinet.siteId, cabinet.cabinetName);
                        return (
                          <Checkbox
                            key={key}
                            id={`ccert-cabinet-${key}`}
                            label={`${cabinet.cabinetName} — ${markerOf(cabinet)}`}
                            checked={draft.cabinets[key] === true}
                            onChange={() =>
                              props.onToggleCabinet(cabinet.siteId, cabinet.cabinetName)
                            }
                          />
                        );
                      })
                    )}
                    <h3 className="m-0 text-base font-semibold">
                      {t('contractorCertificates.picker.elements')}
                    </h3>
                    {elements.length === 0 ? (
                      <p className="m-0 text-sm">{t('contractorCertificates.picker.noElements')}</p>
                    ) : (
                      elements.map((element) => (
                        <Checkbox
                          key={element.featureId}
                          id={`ccert-element-${element.featureId}`}
                          label={`${optionElementName(locale, element)} — ${markerOf(element)}`}
                          checked={draft.elements[element.featureId] === true}
                          onChange={() => props.onToggleElement(element.featureId)}
                        />
                      ))
                    )}
                  </div>
                ) : null}
              </section>
            );
          })}
        </fieldset>
      ) : null}

      {mode === 'revise' ? (
        <div className="flex flex-col gap-3">
          <Textarea
            id="ccert-revise-reason"
            label={t('contractorCertificates.revise.reason')}
            rows={2}
            required
            value={props.reason}
            error={props.reasonMissing ? t('validation.required') : undefined}
            onChange={(event) => props.onReason(event.target.value)}
          />
          <Input
            id="ccert-revise-date"
            type="date"
            dir="ltr"
            label={t('contractorCertificates.revise.issueDate')}
            value={props.reviseDate}
            error={props.reviseDateError ? t('validation.date') : undefined}
            onChange={(event) => props.onReviseDate(event.target.value)}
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

export function ContractorScopePickerPage({
  projectId,
  certificateId,
  basePath,
}: {
  projectId: string;
  certificateId: string | null;
  basePath: string;
}) {
  const state = useContractorScopePicker(projectId, certificateId, basePath);
  const backPath = certificateId ? `${basePath}/${certificateId}` : basePath;
  if (!state.canWrite) return <ErrorNotice code="FORBIDDEN" />;
  if (state.loadErrorCode) return <ErrorNotice code={state.loadErrorCode as ClientErrorCode} />;
  if ((certificateId && !state.certificate) || state.contractorsLoading) {
    return <LoadingState />;
  }
  return (
    <ContractorScopePickerView
      mode={state.mode}
      contractors={state.contractors}
      contractorId={state.contractorId}
      contractorName={state.certificate?.header.contractorName ?? null}
      contractorMissing={state.contractorMissing}
      options={state.options}
      optionsLoading={state.optionsLoading}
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
      reviseDate={state.reviseDate}
      reviseDateError={state.reviseDateError}
      onReason={state.setReason}
      onReviseDate={state.setReviseDate}
      onContractor={state.chooseContractor}
      onToggleSite={state.toggleSite}
      onToggleCabinet={state.toggleCabinet}
      onToggleElement={state.toggleElement}
      onSubmit={state.submit}
    />
  );
}
