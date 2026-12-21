'use client';

import { useEffect, useRef } from 'react';
import type { MessageKey } from '@ftth/i18n';
import { MATERIAL_KINDS, type MaterialChoice, type MaterialSpecKey } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { DiscardConfirm, useChanged, useDiscardGuard } from '@/shared/ui/discard-confirm';
import { Card } from '@/shared/ui/card';
import { Checkbox, Select } from '@/shared/ui/form-controls';
import { Input } from '@/shared/ui/input';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useChoiceEditor } from '../hooks/use-choice-editor';
import type { ChoiceTarget } from '../model/materials-model';

interface ChoiceEditorProps {
  target: ChoiceTarget;
  knownMains: readonly string[];
  pending: boolean;
  errorKey: MessageKey | null;
  onSave: (choice: MaterialChoice) => void;
  onCancel: () => void;
}

const SPEC_HINT: Partial<Record<MaterialSpecKey, MessageKey>> = {
  size: 'materials.editor.sizeHint',
  splitter: 'materials.editor.splitterHint',
};

/**
 * Sets what the system reads from a name: kind, only the specs of that kind, and the works main
 * group. The choice holds for every list and every contract.
 */
export function ChoiceEditor({
  target,
  knownMains,
  pending,
  errorKey,
  onSave,
  onCancel,
}: ChoiceEditorProps) {
  const { t } = useI18n();
  const editor = useChoiceEditor(target, onSave);
  const { draft, errors } = editor;
  // Something typed is asked about before «إلغاء» drops it (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const entered = useChanged(draft);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const hasErrors = Boolean(errors.kind ?? errors.main) || Object.keys(errors.specs).length > 0;
  const mainRequired = draft.kind === 'other';

  return (
    <Card>
      <form
        noValidate
        aria-labelledby="choice-editor-title"
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          editor.submit();
        }}
      >
        <h3
          id="choice-editor-title"
          ref={heading}
          tabIndex={-1}
          className="text-lg font-semibold outline-none"
        >
          {t('materials.editor.title')} <bdi>{target.name}</bdi>
        </h3>
        <Notice kind="info" live={false}>
          {t('materials.editor.allContracts')}
        </Notice>
        <Select
          id="choice-kind"
          label={t('materials.editor.kind')}
          value={draft.kind}
          error={errors.kind ? t(errors.kind) : undefined}
          onChange={(event) => editor.setKind(event.target.value)}
        >
          <option value="">{t('materials.editor.kindPlaceholder')}</option>
          {MATERIAL_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t(`materials.kind.${kind}`)}
            </option>
          ))}
        </Select>
        {editor.fields.map(({ key, required }) => {
          const withoutSplitter = draft.kind === 'box' && key === 'splitter';
          const off = withoutSplitter && draft.specs.splitter === '0';
          const hint = SPEC_HINT[key];
          return (
            <div key={key} className="flex flex-col gap-1">
              <Input
                id={`choice-spec-${key}`}
                label={`${t(`materials.spec.${key}`)} (${t(
                  required ? 'materials.editor.required' : 'materials.editor.optional',
                )})`}
                dir="ltr"
                inputMode={key === 'size' ? 'text' : 'decimal'}
                value={off ? '' : (draft.specs[key] ?? '')}
                disabled={off}
                error={errors.specs[key] ? t(errors.specs[key]) : undefined}
                onChange={(event) => editor.setSpec(key, event.target.value)}
              />
              {hint ? <p className="m-0 text-sm text-(--color-textMuted)">{t(hint)}</p> : null}
              {withoutSplitter ? (
                <Checkbox
                  id="choice-without-splitter"
                  label={t('materials.editor.withoutSplitter')}
                  checked={off}
                  onChange={(event) => editor.setSpec('splitter', event.target.checked ? '0' : '')}
                />
              ) : null}
            </div>
          );
        })}
        <Input
          id="choice-main"
          label={`${t('materials.editor.main')} (${t(
            mainRequired ? 'materials.editor.required' : 'materials.editor.optional',
          )})`}
          list="choice-main-options"
          value={draft.main}
          error={errors.main ? t(errors.main) : undefined}
          onChange={(event) => editor.setMain(event.target.value)}
        />
        <datalist id="choice-main-options">
          {knownMains.map((main) => (
            <option key={main} value={main} />
          ))}
        </datalist>
        <p className="m-0 text-sm text-(--color-textMuted)">
          {editor.defaultMain
            ? t('materials.editor.mainDefault', { main: editor.defaultMain })
            : t('materials.editor.mainNoDefault')}
        </p>
        {hasErrors ? <Notice kind="error">{t('materials.editor.fixErrors')}</Notice> : null}
        {errorKey ? <Notice kind="error">{t(errorKey)}</Notice> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? t('common.saving') : t('materials.editor.save')}
          </Button>
          <Button variant="outline" onClick={() => discard.guard(entered, onCancel)}>
            {t('common.cancel')}
          </Button>
        </div>
        <DiscardConfirm guard={discard} id="choice-discard" />
      </form>
    </Card>
  );
}
