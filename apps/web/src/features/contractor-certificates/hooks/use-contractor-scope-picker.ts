'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { MessageKey } from '@ftth/i18n';
import { errorCodeOf } from '@/shared/api/bff-client';
import { useProject } from '@/features/projects/hooks/project-access-context';
import {
  useContractorCertificateOptions,
  useContractorCertificateQuery,
  useCreateContractorCertificate,
  useReviseContractorCertificate,
  useUpdateContractorCertificateScope,
} from '../api/queries';
import {
  buildScope,
  cabinetKey,
  contractorCertificateErrorKey,
  EMPTY_SCOPE_DRAFT,
  isIsoDate,
  isVersionChanged,
  optionsWithStored,
  scopeToDraft,
  type ScopeDraft,
  type ScopeErrors,
} from '../model/contractor-certificate-model';

export type PickerMode = 'create' | 'edit' | 'revise';

/**
 * State of the picker: a new draft (contractor first), the edit of a draft, or the scope of a
 * revision. The contractor is fixed after creation; picking another one in a new draft refetches
 * the options and resets every pick.
 */
export function useContractorScopePicker(
  projectId: string,
  certificateId: string | null,
  basePath: string,
) {
  const router = useRouter();
  const { can } = useProject();
  const canWrite = can('certificates:write');
  const existing = useContractorCertificateQuery(
    projectId,
    certificateId ?? '',
    canWrite && !!certificateId,
  );
  const certificate = existing.data ?? null;

  const [pickedContractor, setPickedContractor] = useState('');
  const contractorId = certificateId
    ? (certificate?.contractorId ?? null)
    : pickedContractor || null;
  const registered = useContractorCertificateOptions(projectId, null, canWrite && !certificateId);
  const options = useContractorCertificateOptions(
    projectId,
    contractorId,
    canWrite && !!contractorId,
  );

  const create = useCreateContractorCertificate(projectId);
  const update = useUpdateContractorCertificateScope(projectId, certificateId ?? '');
  const revise = useReviseContractorCertificate(projectId, certificateId ?? '');

  // The draft starts from the certificate being edited (loaded once per version).
  const [edited, setEdited] = useState<ScopeDraft | null>(null);
  const [loadedFrom, setLoadedFrom] = useState<string | null>(null);
  if (certificate && loadedFrom !== `${certificate.id}:${certificate.version}`) {
    setLoadedFrom(`${certificate.id}:${certificate.version}`);
    setEdited(scopeToDraft(certificate.scope));
  }
  const draft = edited ?? EMPTY_SCOPE_DRAFT;
  const offered =
    options.data && certificate ? optionsWithStored(options.data, certificate.scope) : options.data;
  const [errors, setErrors] = useState<ScopeErrors | null>(null);
  const [contractorMissing, setContractorMissing] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonMissing, setReasonMissing] = useState(false);
  const [reviseDate, setReviseDate] = useState('');
  const [reviseDateError, setReviseDateError] = useState(false);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);
  const [versionChanged, setVersionChanged] = useState(false);

  const mode: PickerMode = !certificateId
    ? 'create'
    : certificate && certificate.status !== 'draft'
      ? 'revise'
      : 'edit';

  const change = (next: (current: ScopeDraft) => ScopeDraft) => {
    setEdited((current) => next(current ?? EMPTY_SCOPE_DRAFT));
    setErrors(null);
  };

  const chooseContractor = (id: string) => {
    setPickedContractor(id);
    setEdited(null);
    setErrors(null);
    setContractorMissing(false);
  };
  const toggleSite = (siteId: string) =>
    change((current) => ({
      ...current,
      siteIds: current.siteIds.includes(siteId)
        ? current.siteIds.filter((id) => id !== siteId)
        : [...current.siteIds, siteId],
    }));
  const toggleCabinet = (siteId: string, cabinetName: string) =>
    change((current) => {
      const key = cabinetKey(siteId, cabinetName);
      return { ...current, cabinets: { ...current.cabinets, [key]: !current.cabinets[key] } };
    });
  const toggleElement = (featureId: string) =>
    change((current) => ({
      ...current,
      elements: { ...current.elements, [featureId]: !current.elements[featureId] },
    }));

  const done = (id: string) => router.push(`${basePath}/${id}`);
  const fail = (error: unknown) => {
    setVersionChanged(isVersionChanged(error));
    setErrorKey(contractorCertificateErrorKey(error));
  };

  const submit = () => {
    setErrorKey(null);
    setVersionChanged(false);
    if (!contractorId) {
      setContractorMissing(true);
      return;
    }
    if (!offered) return;
    const result = buildScope(offered, draft, certificate?.scope ?? null);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors(null);
    if (mode === 'create') {
      create.mutate(
        { contractorId, scope: result.scope },
        { onSuccess: (created) => done(created.id), onError: fail },
      );
      return;
    }
    if (!certificate || !certificateId) return;
    if (mode === 'edit') {
      update.mutate(
        { scope: result.scope, expectedVersion: certificate.version },
        { onSuccess: (saved) => done(saved.id), onError: fail },
      );
      return;
    }
    const trimmed = reason.trim();
    setReasonMissing(trimmed === '');
    const dateBad = reviseDate !== '' && !isIsoDate(reviseDate);
    setReviseDateError(dateBad);
    if (trimmed === '' || dateBad) return;
    revise.mutate(
      {
        scope: result.scope,
        reason: trimmed,
        ...(reviseDate === '' ? {} : { issueDate: reviseDate }),
        expectedVersion: certificate.version,
      },
      { onSuccess: (saved) => done(saved.id), onError: fail },
    );
  };

  const loadError = (certificateId ? null : registered.error) ?? existing.error ?? options.error;
  return {
    canWrite,
    mode,
    /** Something picked or typed since the page opened: «إلغاء» asks first (owner trial 2026-12-21). */
    changed:
      reason.trim() !== '' ||
      (edited !== null &&
        JSON.stringify(edited) !==
          JSON.stringify(certificate ? scopeToDraft(certificate.scope) : EMPTY_SCOPE_DRAFT)),
    leave: (path: string) => router.push(path),
    certificate,
    contractorId,
    /** Everyone registered on the work order (new drafts only). */
    contractors: registered.data?.contractors ?? [],
    contractorsLoading: !certificateId && registered.isPending,
    optionsLoading: !!contractorId && options.isPending,
    options: contractorId ? (offered ?? null) : null,
    draft,
    errors,
    contractorMissing,
    loadErrorCode: loadError ? errorCodeOf(loadError) : null,
    pending: create.isPending || update.isPending || revise.isPending,
    errorKey,
    versionChanged,
    reason,
    reasonMissing,
    reviseDate,
    reviseDateError,
    setReason,
    setReviseDate,
    chooseContractor,
    toggleSite,
    toggleCabinet,
    toggleElement,
    submit,
  };
}
