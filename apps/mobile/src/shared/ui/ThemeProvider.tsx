import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Appearance } from 'react-native';
import { secureThemeStorage, type ThemeChoice, type ThemeChoiceStorage } from './theme-choice';

interface ThemeChoiceValue {
  choice: ThemeChoice;
  setChoice: (choice: ThemeChoice) => void;
}

const ThemeChoiceContext = createContext<ThemeChoiceValue | null>(null);

/** Native parts (status bar, pickers) follow the choice too. */
function applyToNative(choice: ThemeChoice) {
  try {
    Appearance.setColorScheme?.(choice === 'system' ? 'unspecified' : choice);
  } catch {
    // Older runtimes and the web build: the app's own colours still follow the choice.
  }
}

/** Keeps the light / dark / like-the-phone choice of the settings screen, across restarts. */
export function ThemeProvider({
  children,
  storage = secureThemeStorage,
}: {
  children: ReactNode;
  storage?: ThemeChoiceStorage;
}) {
  const [choice, setState] = useState<ThemeChoice>('system');

  useEffect(() => {
    let live = true;
    void storage
      .read()
      .then((stored) => {
        if (live && stored) {
          setState(stored);
          applyToNative(stored);
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [storage]);

  const setChoice = useCallback(
    (next: ThemeChoice) => {
      setState(next);
      applyToNative(next);
      void storage.write(next).catch(() => undefined);
    },
    [storage],
  );

  const value = useMemo(() => ({ choice, setChoice }), [choice, setChoice]);
  return <ThemeChoiceContext.Provider value={value}>{children}</ThemeChoiceContext.Provider>;
}

/** Outside the provider (tests), the app follows the phone. */
export function useThemeChoice(): ThemeChoiceValue {
  return useContext(ThemeChoiceContext) ?? { choice: 'system', setChoice: () => undefined };
}
