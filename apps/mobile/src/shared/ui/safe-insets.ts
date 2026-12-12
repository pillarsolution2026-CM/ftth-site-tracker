import { useContext } from 'react';
import { SafeAreaInsetsContext, type EdgeInsets } from 'react-native-safe-area-context';

const NONE: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * The phone's status bar and gesture bar sizes. Android draws the app edge to edge, so a screen's
 * own header and bottom bar must step clear of them. Zero outside a SafeAreaProvider (tests, web).
 */
export function useSafeInsets(): EdgeInsets {
  return useContext(SafeAreaInsetsContext) ?? NONE;
}
