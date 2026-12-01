'use client';

import { useEffect, useState } from 'react';
import { groupBack, openMain, openSub, ROOT_PATH, type GroupPath } from '../model/group-nav';

/** Where the user is in main group › sub group; back to the top when the element or activity changes. */
export function useGroupPath(resetKey: string) {
  const [path, setPath] = useState<GroupPath>(ROOT_PATH);
  useEffect(() => setPath(ROOT_PATH), [resetKey]);
  return {
    path,
    openMain: (main: string) => setPath(openMain(main)),
    openSub: (sub: string) => setPath((current) => openSub(current, sub)),
    back: () => setPath(groupBack),
  };
}
