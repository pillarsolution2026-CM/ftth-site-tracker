'use client';

import { useId, useState } from 'react';
import type { OfferedMaterial, UpdateListItem, UpdateMaterialsResponse } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Select } from '@/shared/ui/form-controls';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { compareDecimals } from '@/shared/lib/decimal';
import {
  useInstalledMaterials,
  type InstalledMaterialsController,
} from '../hooks/use-installed-materials';
import {
  activeDrafts,
  cableCheck,
  checkDraft,
  isEditableLine,
  patchCordCheck,
  renderMessage,
  visibleProblems,
} from '../model/installed-materials-model';
import { MaterialLineEditor } from './material-line-editor';
import { MaterialLineView } from './material-line-view';

/** Offered materials grouped by works main group, in list order. */
function AddMaterial({
  offered,
  onAdd,
}: {
  offered: readonly OfferedMaterial[];
  onAdd: (index: number) => void;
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
          onAdd(Number(pick));
          setPick('');
        }}
      >
        {t('installedMaterials.edit.addButton')}
      </Button>
    </div>
  );
}

/** Server-side warnings of the update: cable against blowing, the cabinet's patch cords. */
function ReadWarnings({ data }: { data: UpdateMaterialsResponse }) {
  const { t } = useI18n();
  const short = data.patchCords && compareDecimals(data.patchCords.missing, '0') > 0;
  if (!data.cableMismatch && !short) return null;
  return (
    <div className="flex flex-col gap-2">
      {data.cableMismatch ? (
        <Notice kind="warning" live={false}>
          <span data-cable-warning>
            {t('installedMaterials.warning.cable', {
              materials: data.cableMismatch.materials,
              works: data.cableMismatch.works,
            })}
          </span>
        </Notice>
      ) : null}
      {data.patchCords && short ? (
        <Notice kind="warning" live={false}>
          <span data-patch-warning>
            {t('installedMaterials.warning.patchCords', {
              missing: data.patchCords.missing,
              minimum: data.patchCords.minimum,
              recorded: data.patchCords.recorded,
            })}
          </span>
        </Notice>
      ) : null}
    </div>
  );
}

function EditPanel({
  controller,
  data,
}: {
  controller: InstalledMaterialsController;
  data: UpdateMaterialsResponse;
}) {
  const { t } = useI18n();
  const edit = controller.edit;
  if (!edit) return null;
  const cable = cableCheck(data, edit.drafts);
  const patch = patchCordCheck(data, edit.drafts);
  const patchShort = patch && compareDecimals(patch.missing, '0') > 0 ? patch : null;
  const failure = edit.failure;
  const general = failure && failure.draftKey === null ? failure : null;
  const hasProblems = activeDrafts(edit.drafts).some(
    (draft) => checkDraft(draft, data.hasCabinet).length > 0,
  );
  const decided = data.lines.filter((line) => !isEditableLine(line));
  return (
    <div className="flex flex-col gap-3" data-materials-edit>
      <p className="m-0 text-sm">{t('installedMaterials.edit.hint')}</p>
      {edit.reloaded ? <Notice kind="info">{t('installedMaterials.reload.done')}</Notice> : null}
      {general ? (
        <Notice kind="error">
          <div className="flex flex-col gap-2">
            <span>{renderMessage(t, general.message)}</span>
            {general.reload ? (
              <div>
                <Button variant="outline" onClick={() => void controller.reload()}>
                  {t('installedMaterials.reload.button')}
                </Button>
              </div>
            ) : null}
          </div>
        </Notice>
      ) : null}
      {edit.attempted && hasProblems ? (
        <Notice kind="error">{t('installedMaterials.edit.fixFirst')}</Notice>
      ) : null}
      <ul className="m-0 flex list-none flex-col p-0" aria-label={t('installedMaterials.title')}>
        {edit.drafts
          .filter((draft) => !draft.removed)
          .map((draft) => (
            <MaterialLineEditor
              key={draft.key}
              draft={draft}
              hasCabinet={data.hasCabinet}
              problems={visibleProblems(draft, data.hasCabinet, edit.attempted)}
              failure={failure && failure.draftKey === draft.key ? failure : null}
              cable={draft.kind === 'abf' ? cable : null}
              blowingQuantity={data.blowingQuantity}
              patchCords={draft.kind === 'patch_cord' ? patchShort : null}
              onChange={(patch) => controller.change(draft.key, patch)}
              onRemove={() => controller.remove(draft.key)}
            />
          ))}
      </ul>
      <AddMaterial offered={data.offered} onAdd={controller.add} />
      {decided.length > 0 ? (
        <section aria-label={t('installedMaterials.edit.notEditable')}>
          <p className="m-0 text-sm font-medium">{t('installedMaterials.edit.notEditable')}</p>
          <ul className="m-0 list-none p-0">
            {decided.map((line) => (
              <MaterialLineView
                key={line.id}
                controller={controller}
                line={line}
                canReview={false}
              />
            ))}
          </ul>
        </section>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button disabled={controller.busy} onClick={() => void controller.submit()}>
          {t('installedMaterials.edit.save')}
        </Button>
        <Button variant="outline" disabled={controller.busy} onClick={controller.cancelEdit}>
          {t('installedMaterials.edit.cancel')}
        </Button>
      </div>
    </div>
  );
}

function ReadPanel({
  controller,
  data,
}: {
  controller: InstalledMaterialsController;
  data: UpdateMaterialsResponse;
}) {
  const { t } = useI18n();
  const pending = data.lines.filter(
    (line) => line.status === 'pending' && !line.inCertificate,
  ).length;
  return (
    <div className="flex flex-col gap-3">
      <ReadWarnings data={data} />
      {data.lines.length === 0 ? (
        <p className="m-0">{t('installedMaterials.empty')}</p>
      ) : (
        <ul className="m-0 list-none p-0" aria-label={t('installedMaterials.title')}>
          {data.lines.map((line) => (
            <MaterialLineView
              key={line.id}
              controller={controller}
              line={line}
              canReview={data.canReview}
            />
          ))}
        </ul>
      )}
      {controller.reviewError ? (
        <Notice kind="error">{renderMessage(t, controller.reviewError)}</Notice>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {data.canEdit ? (
          <Button variant="outline" onClick={controller.startEdit}>
            {t('installedMaterials.edit.open')}
          </Button>
        ) : null}
        {data.canReview && pending > 0 ? (
          <Button disabled={controller.busy} onClick={() => void controller.approveAll()}>
            {t('installedMaterials.review.approveAll', { count: pending })}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** «المهمات» of one update: the counts always, the lines once expanded (fetched on demand). */
export function InstalledMaterialsSection({
  projectId,
  update,
}: {
  projectId: string;
  update: UpdateListItem;
}) {
  const { t } = useI18n();
  const controller = useInstalledMaterials(projectId, update.id);
  const { materials } = update;
  const panelId = `materials-panel-${update.id}`;
  const { data } = controller;
  return (
    <section aria-label={t('installedMaterials.title')} data-materials={update.id}>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="m-0 text-base font-semibold">{t('installedMaterials.title')}</h3>
        <span className="text-sm" data-material-counts>
          {materials.total === 0 ? (
            t('installedMaterials.counts.none')
          ) : (
            <>
              <span data-count="total">
                {t('installedMaterials.counts.total', { count: materials.total })}
              </span>
              {' · '}
              <span data-count="pending">
                <span aria-hidden="true">…</span>{' '}
                {t('installedMaterials.counts.pending', { count: materials.pending })}
              </span>
              {' · '}
              <span data-count="returned">
                <span aria-hidden="true">↩</span>{' '}
                {t('installedMaterials.counts.returned', { count: materials.returned })}
              </span>
            </>
          )}
        </span>
        <Button
          variant="outline"
          aria-expanded={controller.expanded}
          aria-controls={panelId}
          onClick={controller.toggle}
        >
          {t(
            controller.expanded
              ? 'installedMaterials.toggle.hide'
              : 'installedMaterials.toggle.show',
          )}
        </Button>
      </div>
      {controller.expanded ? (
        <div id={panelId} className="pt-2" data-materials-panel>
          {controller.loading ? <p role="status">{t('installedMaterials.loading')}</p> : null}
          {controller.errorCode ? <ErrorNotice code={controller.errorCode} /> : null}
          {data ? (
            controller.edit ? (
              <EditPanel controller={controller} data={data} />
            ) : (
              <ReadPanel controller={controller} data={data} />
            )
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
