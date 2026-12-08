import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

/**
 * How many times this screen came back into view after its first showing: a screen opened on top of
 * it (a contract, a certificate…) was closed. A list passes it as `refreshKey`, so what changed in
 * the screen above (a contract approved, a certificate issued) shows on return without leaving and
 * entering again. The first showing is not counted: the list loads on mount anyway.
 */
export function useReturnCount(): number {
  const shown = useRef(false);
  const [returns, setReturns] = useState(0);
  useFocusEffect(
    useCallback(() => {
      if (shown.current) setReturns((count) => count + 1);
      shown.current = true;
    }, []),
  );
  return returns;
}
