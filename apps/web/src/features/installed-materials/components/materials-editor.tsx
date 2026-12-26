'use client';

import { useId, useState } from 'react';
import { BLOWING_MAIN_GROUP, type OfferedMaterial } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Select } from '@/shared/ui/form-controls';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import {
  draftOfOffered,
  lineProblemsOf,
  prefillQuantity,
  renderMessage,
  visibleProblems,
  type MaterialDraft,
  type MaterialFailure,
  type MaterialsLine,
} from '../model/installed-materials-model';
import { MaterialLineEditor } from './material-line-editor';

/** Offered materials grouped by works main group, in list order. */
function AddMaterial({
  offered,
  onAdd,
}: {
  offered: readonly OfferedMaterial[];
  onAdd: (offered: OfferedMaterial) => void;
}) {
  const { t } = useI18n();
  const [pick, setPick] = useState('');
  const pickId = useId();
  if (offered.length === 0) {
    return <p className="m-0 text-sm">{t('installedMaterials.edit.nothingOffered')}</p>;
  }
  const groups = new Map<string, { item: OfferedMaterial; index: number }[]>();
  offered.forEach((item, index) => {
    const main = item.state.main ?? '';
    groups.set(main, [...(groups.get(main) ?? []), { item, index }]);
  });
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Select
        id={pickId}
        label={t('installedMaterials.edit.add')}
        value={pick}
        onChange={(event) => setPick(event.target.value)}
      >
        <option value="">{t('installedMaterials.edit.pick')}</option>
        {[...groups.entries()].map(([main, entries]) => (
          <optgroup key={main} label={main}>
            {entries.map(({ item, index }) => (
              <option key={index} value={String(index)}>
                {item.name}
              </option>
            ))}
          </optgroup>
        ))}
      </Select>
      <Button
        variant="outline"
        disabled={pick === ''}
        onClick={() => {
          const chosen = offered[Number(pick)];
          if (chosen) onAdd(chosen);
          setPick('');
        }}
      >
        {t('installedMaterials.edit.addButton')}
      </Button>
    </div>
  );
}

export interface MaterialsEditorProps {
  /** Distinguishes the fields of several editors on one screen. */
  idBase: string;
  drafts: readonly MaterialDraft[];
  onChange: (drafts: MaterialDraft[]) => void;
  /** What may be added, from the contract's list (`UpdateListLine.offeredMaterials`). */
  offered: readonly OfferedMaterial[];
  /** The element belongs to a cabinet (`materialDetailRule`). */
  hasCabinet: boolean;
  /** The works line these materials belong to, with its quantity as it stands now. */
  line: MaterialsLine;
  /** A save was tried: the fields still empty are marked too. */
  attempted: boolean;
  /** The refused request; beside its material when it names one, else on the list. */
  failure: MaterialFailure | null;
}

/**
 * The materials of ONE works line: list, add from the offered ones, remove, the fields each kind
 * takes, with live checks (the same shared function as the server). Controlled and independent of
 * where it is used (the correction of a returned line, the recording of a new line).
 */
export function MaterialsEditor({
  idBase,
  drafts,
  onChange,
  offered,
  hasCabinet,
  line,
  attempted,
  failure,
}: MaterialsEditorProps) {
  const { t } = useI18n();
  const blowing = line.main === BLOWING_MAIN_GROUP;
  // Every problem at once (user test item 39: one at a time, and the cable one hid behind a drum
  // difference). The details and the drum are each material's own fields (`checkDraft`).
  const live = lineProblemsOf(line, drafts);
  // A refusal that names a material shows beside it; every other one is the list's.
  const beside = (problem: MaterialFailure | null, index: number) =>
    problem !== null && problem.index === index ? problem : null;
  const onList = (problem: MaterialFailure | null) =>
    problem !== null && (problem.index === null || problem.index >= drafts.length);
  const liveOnList = live.filter(
    (problem) => onList(problem) && !(failure !== null && failure.problem === problem.problem),
  );

  return (
    <section
      className="flex flex-col gap-2"
      aria-label={t('installedMaterials.title')}
      data-materials-editor={idBase}
    >
      <p className="m-0 text-sm font-medium">{t('installedMaterials.title')}</p>
      <p className="m-0 text-sm">{t('installedMaterials.edit.hint')}</p>
      {drafts.length === 0 ? (
        <p className="m-0 text-sm" data-materials-none>
          {t('installedMaterials.edit.none')}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0" aria-label={t('installedMaterials.title')}>
          {drafts.map((draft, index) => (
            <MaterialLineEditor
              key={draft.key}
              draft={draft}
              hasCabinet={hasCabinet}
              problems={visibleProblems(draft, hasCabinet, attempted)}
              failure={
                beside(failure, index) ?? live.find((problem) => problem.index === index) ?? null
              }
              blowingQuantity={blowing ? line.quantity : null}
              onChange={(patch) =>
                onChange(
                  drafts.map((entry) => (entry.key === draft.key ? { ...entry, ...patch } : entry)),
                )
              }
              onRemove={() => onChange(drafts.filter((entry) => entry.key !== draft.key))}
            />
          ))}
        </ul>
      )}
      {onList(failure) && failure ? (
        <Notice kind="error">
          <span data-materials-problem={failure.problem}>{renderMessage(t, failure.message)}</span>
        </Notice>
      ) : null}
      {liveOnList.map((problem) => (
        <Notice key={problem.problem} kind="warning" live={false}>
          <span data-materials-problem={problem.problem}>{renderMessage(t, problem.message)}</span>
        </Notice>
      ))}
      <AddMaterial
        offered={offered}
        onAdd={(chosen) =>
          onChange([...drafts, draftOfOffered(chosen, prefillQuantity(chosen, line, drafts))])
        }
      />
    </section>
  );
}
