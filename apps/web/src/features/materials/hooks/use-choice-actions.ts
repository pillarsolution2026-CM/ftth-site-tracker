'use client';

import { useState } from 'react';
import type { MessageKey } from '@ftth/i18n';
import type { MaterialChoice } from '@ftth/shared';
import { useSetMaterialChoice } from '../api/queries';
import { isConflict, materialsErrorKey, type ChoiceTarget } from '../model/materials-model';

/**
 * Opening the choice editor on a name, saving the choice and going back to the rule. A choice
 * holds for all contracts, so the mutation refreshes every list; a 409 closes the editor, says
 * the choice changed, and the refetch brings the current version.
 */
export function useChoiceActions() {
  const mutation = useSetMaterialChoice();
  const [target, setTarget] = useState<ChoiceTarget | null>(null);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);
  const [saved, setSaved] = useState(false);

  const run = (item: ChoiceTarget, choice: MaterialChoice | null) => {
    setErrorKey(null);
    setSaved(false);
    mutation.mutate(
      { name: item.name, choice, expectedVersion: item.choiceVersion },
      {
        onSuccess: () => {
          setTarget(null);
          setSaved(true);
        },
        onError: (error) => {
          setErrorKey(materialsErrorKey(error));
          if (isConflict(error)) setTarget(null);
        },
      },
    );
  };

  return {
    target,
    pending: mutation.isPending,
    saved,
    /** Shown inside the editor while it is open, otherwise at the top of the list. */
    editorErrorKey: target ? errorKey : null,
    pageErrorKey: target ? null : errorKey,
    start: (item: ChoiceTarget) => {
      setErrorKey(null);
      setSaved(false);
      setTarget(item);
    },
    cancel: () => {
      setErrorKey(null);
      setTarget(null);
    },
    save: (choice: MaterialChoice) => {
      if (target) run(target, choice);
    },
    resetToRule: (item: ChoiceTarget) => run(item, null),
  };
}

export type ChoiceActions = ReturnType<typeof useChoiceActions>;
