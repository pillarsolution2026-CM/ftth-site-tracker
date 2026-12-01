'use client';

import { useState } from 'react';

/** Which entry is waiting for the user to confirm that it is discarded. */
export function useDiscardConfirm() {
  const [asking, setAsking] = useState<string | null>(null);
  return { asking, ask: (id: string) => setAsking(id), cancel: () => setAsking(null) };
}
