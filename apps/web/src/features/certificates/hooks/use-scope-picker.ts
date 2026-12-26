'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { MessageKey } from '@ftth/i18n';
import { errorCodeOf } from '@/shared/api/bff-client';
import { useProject } from '@/features/projects/hooks/project-access-context';
import {
  useCertificateOptions,
  useCertificateQuery,
  useCreateCertificate,
  useReviseCertificate,
  useUpdateCertificateScope,
} from '../api/queries';
import {
  buildScope,
  certificateErrorKey,
  EMPTY_SCOPE_DRAFT,
  isVersionChanged,
  optionsWithStored,
  scopeToDraft,
  type PartChoice,
  type ScopeDraft,
  type ScopeErrors,
} from '../model/certificate-model';
import { useCertificateNumbers } from './use-certificate-numbers';
import { useNumberRows } from './use-number-rows';

export type PickerMode = 'create' | 'edit' | 'revise';

/** State of the scope picker: new draft, edit of a draft, or the scope of a revision. */
export function useScopePicker(projectId: string, certificateId: string | null, basePath: string) {
  const router = useRouter();
  const { can } = useProject();
  const canWrite = can('certificates:write');
  const options = useCertificateOptions(projectId, canWrite);
  const existing = useCertificateQuery(projectId, certificateId ?? '', canWrite && !!certificateId);
  const create = useCreateCertificate(projectId);
  const update = useUpdateCertificateScope(projectId, certificateId ?? '');
  const revise = useReviseCertificate(projectId, certificateId ?? '');

  // The draft starts from the certificate being edited (loaded once).
  const [edited, setEdited] = useState<ScopeDraft | null>(null);
  const [loadedFrom, setLoadedFrom] = useState<string | null>(null);
  const certificate = existing.data ?? null;
  if (certificate && loadedFrom !== `${certificate.id}:${certificate.version}`) {
    setLoadedFrom(`${certificate.id}:${certificate.version}`);
    setEdited(scopeToDraft(certificate.scope));
  }
  const draft = edited ?? EMPTY_SCOPE_DRAFT;
  const offered =
    options.data && certificate ? optionsWithStored(options.data, certificate) : options.data;
  const [errors, setErrors] = useState<ScopeErrors | null>(null);
  const [reason, setReason] = useState('');
  const [reasonMissing, setReasonMissing] = useState(false);
  const [confirmNoPlanning, setConfirmNoPlanning] = useState(false);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);
  const [versionChanged, setVersionChanged] = useState(false);

  const mode: PickerMode = !certificateId
    ? 'create'
    : certificate && certificate.status !== 'draft'
      ? 'revise'
      : 'edit';

  // A revision starts from the numbers of the issued version; only the ones changed here go in the request.
  const numbers = useCertificateNumbers(
    projectId,
    certificateId ?? '',
    canWrite && mode === 'revise',
  );
  const original = new Map((numbers.data?.rows ?? []).map((row) => [row.featureId, row.number]));
  const numberRows = useNumberRows(
    numbers.data?.rows ?? null,
    (row) => original.get(row.featureId) ?? row.number,
  );

  const change = (next: (current: ScopeDraft) => ScopeDraft) => {
    setEdited((current) => next(current ?? EMPTY_SCOPE_DRAFT));
    setErrors(null);
  };

  const toggleSite = (siteId: string) =>
    change((current) => ({
      ...current,
      siteIds: current.siteIds.includes(siteId)
        ? current.siteIds.filter((id) => id !== siteId)
        : [...current.siteIds, siteId],
    }));
  const setCabinetPart = (key: string, part: PartChoice) =>
    change((current) => ({ ...current, cabinets: { ...current.cabinets, [key]: part } }));
  const setElementPart = (featureId: string, part: PartChoice) =>
    change((current) => ({ ...current, elements: { ...current.elements, [featureId]: part } }));
  const setCut = (itemId: string, text: string) =>
    change((current) => ({ ...current, cuts: { ...current.cuts, [itemId]: text } }));

  const done = (id: string) => router.push(`${basePath}/${id}`);
  const fail = (error: unknown) => {
    setVersionChanged(isVersionChanged(error));
    setErrorKey(certificateErrorKey(error));
  };

  const submit = () => {
    if (!offered) return;
    setErrorKey(null);
    setVersionChanged(false);
    const result = buildScope(offered, draft, certificate?.scope ?? null);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors(null);
    if (mode === 'create') {
      create.mutate({ scope: result.scope }, { onSuccess: (c) => done(c.id), onError: fail });
      return;
    }
    if (!certificate || !certificateId) return;
    if (mode === 'edit') {
      update.mutate(
        { scope: result.scope, expectedVersion: certificate.version },
        { onSuccess: (c) => done(c.id), onError: fail },
      );
      return;
    }
    if (numberRows.invalid.length > 0) return;
    if (reason.trim() === '') {
      setReasonMissing(true);
      return;
    }
    setReasonMissing(false);
    revise.mutate(
      {
        scope: result.scope,
        confirmNoPlanning,
        numbers: numberRows.edits,
        reason: reason.trim(),
        expectedVersion: certificate.version,
      },
      { onSuccess: (c) => done(c.id), onError: fail },
    );
  };

  const loadError = options.error ?? existing.error;
  return {
    canWrite,
    mode,
    /** Something picked or typed since the page opened: «إلغاء» asks first (owner trial 2026-12-21). */
    changed:
      reason.trim() !== '' ||
      numberRows.changed ||
      (edited !== null &&
        JSON.stringify(edited) !==
          JSON.stringify(certificate ? scopeToDraft(certificate.scope) : EMPTY_SCOPE_DRAFT)),
    leave: (path: string) => router.push(path),
    options: offered ?? null,
    certificate,
    draft,
    errors,
    loadErrorCode: loadError ? errorCodeOf(loadError) : null,
    pending: create.isPending || update.isPending || revise.isPending,
    errorKey,
    versionChanged,
    reason,
    reasonMissing,
    confirmNoPlanning,
    setReason,
    numberRows,
    numbersLoading: numbers.loading,
    setConfirmNoPlanning,
    toggleSite,
    setCabinetPart,
    setElementPart,
    setCut,
    submit,
  };
}
