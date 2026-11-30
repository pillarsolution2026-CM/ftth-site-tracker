'use client';

import { useState } from 'react';
import type { MessageKey } from '@ftth/i18n';
import type { MaterialRow } from '@ftth/shared';
import { MaterialNameSchema, MaterialUnitSchema } from '@ftth/shared';
import { useMaterialsAdminQuery, useSetBaseMaterial } from '../api/queries';
import { materialsErrorKey, previewReading } from '../model/materials-model';
import { useChoiceActions } from './use-choice-actions';

/** The admin page: lists, the add form, taking a material out (after a confirm), the editor. */
export function useMaterialsAdmin() {
  const query = useMaterialsAdminQuery();
  const base = useSetBaseMaterial();
  const choice = useChoiceActions();
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('');
  const [fieldError, setFieldError] = useState<MessageKey | null>(null);
  const [baseErrorKey, setBaseErrorKey] = useState<MessageKey | null>(null);
  const [removing, setRemoving] = useState<MaterialRow | null>(null);

  const add = () => {
    setBaseErrorKey(null);
    if (
      !MaterialNameSchema.safeParse(name).success ||
      !MaterialUnitSchema.safeParse(unit).success
    ) {
      setFieldError('materials.add.invalid');
      return;
    }
    setFieldError(null);
    base.mutate(
      { name, unit, active: true },
      {
        onSuccess: () => {
          setName('');
          setUnit('');
        },
        onError: (error) => setBaseErrorKey(materialsErrorKey(error, 'materials.add.exists')),
      },
    );
  };

  const confirmRemove = () => {
    if (!removing) return;
    setBaseErrorKey(null);
    base.mutate(
      { name: removing.name, unit: removing.unit, active: false },
      {
        onSuccess: () => setRemoving(null),
        onError: (error) => setBaseErrorKey(materialsErrorKey(error)),
      },
    );
  };

  return {
    loading: query.isPending,
    loadErrorKey: query.error ? materialsErrorKey(query.error) : null,
    reload: () => void query.refetch(),
    base: query.data?.base ?? [],
    unread: query.data?.unread ?? [],
    knownMains: query.data?.knownMains ?? [],
    choice,
    add: {
      name,
      unit,
      setName,
      setUnit,
      reading: previewReading(name),
      nameTyped: name.trim() !== '',
      fieldError,
      pending: base.isPending && removing === null,
      submit: add,
    },
    baseErrorKey,
    removing,
    removePending: base.isPending && removing !== null,
    askRemove: (row: MaterialRow) => {
      setBaseErrorKey(null);
      setRemoving(row);
    },
    cancelRemove: () => {
      setBaseErrorKey(null);
      setRemoving(null);
    },
    confirmRemove,
  };
}

export type MaterialsAdminModel = ReturnType<typeof useMaterialsAdmin>;
