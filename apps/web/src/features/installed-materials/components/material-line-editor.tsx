'use client';

import type { MessageKey } from '@ftth/i18n';
import type { MaterialDetailKey } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { normalizeDecimalInput } from '@/shared/lib/decimal';
import {
  drumDifferenceOf,
  renderMessage,
  ruleOf,
  type DraftField,
  type DraftProblem,
  type Failure,
  type MaterialDraft,
} from '../model/installed-materials-model';

interface Check {
  materials?: string;
  works?: string;
  minimum?: string;
  recorded?: string;
  missing?: string;
}

interface Props {
  draft: MaterialDraft;
  hasCabinet: boolean;
  problems: DraftProblem[];
  /** The refused save, when it names this line. */
  failure: Failure | null;
  /** Live cable check (blown cable lines only) and blowing total. */
  cable: Check | null;
  blowingQuantity: string;
  /** Live patch cord check (patch cord lines only). */
  patchCords: Check | null;
  onChange: (patch: Partial<MaterialDraft>) => void;
  onRemove: () => void;
}

const NUMERIC: readonly DraftField[] = ['quantity', 'drumStart', 'drumEnd', 'bundleNo'];

/** One editable line: only the fields its kind allows, the required ones marked, live checks. */
export function MaterialLineEditor({
  draft,
  hasCabinet,
  problems,
  failure,
  cable,
  blowingQuantity,
  patchCords,
  onChange,
  onRemove,
}: Props) {
  const { t } = useI18n();
  const rule = ruleOf(draft, hasCabinet);
  const allowed = (key: MaterialDetailKey) => rule.allowed.includes(key);
  const required = (key: MaterialDetailKey) => rule.required.includes(key);
  const base = `material-${draft.key}`;

  /** Fields with an input on screen; a problem of any other field is shown on the line. */
  const shown = new Set<DraftField>(['quantity', 'line']);
  if (allowed('drum')) ['drumStart', 'drumEnd'].forEach((field) => shown.add(field as DraftField));
  if (allowed('bundleNo')) shown.add('bundleNo');
  if (allowed('tubeColour')) shown.add('tubeColour');
  if (allowed('address')) shown.add('address');
  const fieldOf = (field: DraftField): DraftField => (shown.has(field) ? field : 'line');

  const errorOf = (field: DraftField): string | undefined => {
    const problem = problems.find((entry) => fieldOf(entry.field) === field);
    if (problem) return renderMessage(t, problem.message);
    return failure && fieldOf(failure.field) === field
      ? renderMessage(t, failure.message)
      : undefined;
  };
  const lineErrors = [
    ...problems.filter((entry) => fieldOf(entry.field) === 'line').map((entry) => entry.message),
    ...(failure && fieldOf(failure.field) === 'line' ? [failure.message] : []),
  ];
  const lineErrorId = `${base}-line-error`;

  const label = (key: MessageKey, isRequired: boolean, params: Record<string, string> = {}) =>
    isRequired ? t('installedMaterials.field.required', { label: t(key, params) }) : t(key, params);

  const numeric = (field: DraftField, value: string) => {
    if (NUMERIC.includes(field)) onChange({ [field]: normalizeDecimalInput(value) });
    else onChange({ [field]: value });
  };

  const difference = allowed('drum') ? drumDifferenceOf(draft) : null;

  return (
    <li
      role="group"
      aria-label={draft.name}
      aria-describedby={lineErrors.length > 0 ? lineErrorId : undefined}
      className="flex flex-col gap-2 border-t border-(--color-border) py-3 first:border-t-0"
      data-material-draft={draft.key}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{draft.name}</span>
        <Button
          variant="outline"
          onClick={onRemove}
          aria-label={t('installedMaterials.edit.removeLine', { name: draft.name })}
        >
          {t('installedMaterials.edit.remove')}
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Input
          id={`${base}-quantity`}
          label={label('installedMaterials.field.quantity', true, { unit: draft.unit })}
          value={draft.quantity}
          inputMode="decimal"
          dir="ltr"
          required
          error={errorOf('quantity')}
          onChange={(event) => numeric('quantity', event.target.value)}
        />
        {allowed('drum') ? (
          <>
            <Input
              id={`${base}-drumStart`}
              label={label('installedMaterials.field.drumStart', required('drum'))}
              value={draft.drumStart}
              inputMode="decimal"
              dir="ltr"
              required={required('drum')}
              error={errorOf('drumStart')}
              onChange={(event) => numeric('drumStart', event.target.value)}
            />
            <Input
              id={`${base}-drumEnd`}
              label={label('installedMaterials.field.drumEnd', required('drum'))}
              value={draft.drumEnd}
              inputMode="decimal"
              dir="ltr"
              required={required('drum')}
              error={errorOf('drumEnd')}
              onChange={(event) => numeric('drumEnd', event.target.value)}
            />
          </>
        ) : null}
        {allowed('bundleNo') ? (
          <Input
            id={`${base}-bundleNo`}
            label={label('installedMaterials.field.bundleNo', required('bundleNo'))}
            value={draft.bundleNo}
            inputMode="numeric"
            dir="ltr"
            required={required('bundleNo')}
            error={errorOf('bundleNo')}
            onChange={(event) => numeric('bundleNo', event.target.value)}
          />
        ) : null}
        {allowed('tubeColour') ? (
          <Input
            id={`${base}-tubeColour`}
            label={label('installedMaterials.field.tubeColour', required('tubeColour'))}
            value={draft.tubeColour}
            required={required('tubeColour')}
            maxLength={60}
            error={errorOf('tubeColour')}
            onChange={(event) => numeric('tubeColour', event.target.value)}
          />
        ) : null}
        {allowed('address') ? (
          <Input
            id={`${base}-address`}
            label={label('installedMaterials.field.address', required('address'))}
            value={draft.address}
            required={required('address')}
            maxLength={300}
            error={errorOf('address')}
            onChange={(event) => numeric('address', event.target.value)}
          />
        ) : null}
      </div>
      {difference !== null ? (
        <p className="m-0 text-sm" data-drum-difference>
          {t('installedMaterials.live.drumDifference', { length: difference, unit: draft.unit })}
        </p>
      ) : null}
      {cable ? (
        <div className="flex flex-col gap-1" data-cable-check>
          <Notice kind="warning" live={false}>
            {t('installedMaterials.live.cable', {
              materials: cable.materials ?? '—',
              works: cable.works ?? '—',
            })}
          </Notice>
        </div>
      ) : draft.kind === 'abf' ? (
        <p className="m-0 text-sm">
          {t('installedMaterials.live.blowing', { quantity: blowingQuantity })}
        </p>
      ) : null}
      {patchCords ? (
        <div data-patch-check>
          <Notice kind="warning" live={false}>
            {t('installedMaterials.live.patchCords', {
              recorded: patchCords.recorded ?? '—',
              minimum: patchCords.minimum ?? '—',
              missing: patchCords.missing ?? '—',
            })}
          </Notice>
        </div>
      ) : null}
      {lineErrors.length > 0 ? (
        <div id={lineErrorId} role="alert" className="flex flex-col gap-1">
          {lineErrors.map((message, position) => (
            <p key={position} className="m-0 flex items-start gap-1 text-sm">
              <span aria-hidden="true">⚠</span>
              <span>{renderMessage(t, message)}</span>
            </p>
          ))}
        </div>
      ) : null}
    </li>
  );
}
