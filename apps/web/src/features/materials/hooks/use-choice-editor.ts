'use client';

import { useState } from 'react';
import type { MaterialChoice, MaterialKind, MaterialSpecKey } from '@ftth/shared';
import {
  buildChoice,
  draftOf,
  kindDefaultMain,
  specFields,
  withKind,
  type ChoiceDraft,
  type ChoiceErrors,
  type ChoiceTarget,
} from '../model/materials-model';

/** The form state of the choice editor: draft, per-field errors, validation before sending. */
export function useChoiceEditor(target: ChoiceTarget, onSave: (choice: MaterialChoice) => void) {
  const [draft, setDraft] = useState<ChoiceDraft>(() => draftOf(target.state));
  const [errors, setErrors] = useState<ChoiceErrors>({ specs: {} });

  return {
    draft,
    errors,
    fields: specFields(draft.kind),
    defaultMain: kindDefaultMain(draft.kind),
    setKind: (value: string) => {
      setDraft((all) => withKind(all, value === '' ? '' : (value as MaterialKind)));
      setErrors({ specs: {} });
    },
    setSpec: (key: MaterialSpecKey, value: string) =>
      setDraft((all) => ({ ...all, specs: { ...all.specs, [key]: value } })),
    setMain: (value: string) => setDraft((all) => ({ ...all, main: value })),
    submit: () => {
      const built = buildChoice(draft);
      if (built.ok) {
        setErrors({ specs: {} });
        onSave(built.choice);
      } else {
        setErrors(built.errors);
      }
    },
  };
}
