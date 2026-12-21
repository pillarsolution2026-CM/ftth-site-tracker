import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import { radius, spacing } from '@ftth/ui-tokens';
import { useI18n } from '../i18n/I18nProvider';
import { Button } from './Button';
import { useTheme } from './theme';

/**
 * Asks before what the user typed is dropped (owner trial 2026-12-21): leaving a form with
 * «رجوع» or «إلغاء» while something is entered shows «حذف التعديلات» or «إلغاء» first. Nothing
 * entered: the action runs at once.
 */
export function useDiscardGuard() {
  const [pending, setPending] = useState<{ run: () => void } | null>(null);
  return {
    asking: pending !== null,
    /** Runs `action` now when nothing would be lost, or asks first. */
    guard: (dirty: boolean, action: () => void) => {
      if (dirty) setPending({ run: action });
      else action();
    },
    /** «حذف التعديلات»: what was typed goes, and the action runs. */
    discard: () => {
      const run = pending?.run;
      setPending(null);
      run?.();
    },
    /** «إلغاء»: stay, with everything as it was typed. */
    keep: () => setPending(null),
  };
}

export type DiscardGuard = ReturnType<typeof useDiscardGuard>;

/** Whether `value` differs from what it was when the form opened (anything typed since). */
export function useChanged(value: unknown): boolean {
  const [start] = useState(() => JSON.stringify(value));
  return JSON.stringify(value) !== start;
}

/**
 * The same for a form that opens and closes inside a section that stays on screen: what it held
 * when it opened is taken again each time `openedAs` changes (null or false: closed, never
 * changed).
 */
export function useEditedSince(value: unknown, openedAs: unknown): boolean {
  const [start, setStart] = useState(() => ({ key: openedAs, json: JSON.stringify(value) }));
  if (start.key !== openedAs) {
    setStart({ key: openedAs, json: JSON.stringify(value) });
    return false;
  }
  if (openedAs === null || openedAs === false || openedAs === undefined) return false;
  return JSON.stringify(value) !== start.json;
}

interface LeaveGuardApi {
  register(id: symbol, dirty: boolean): void;
  leave(action: () => void): void;
}

const LeaveGuardContext = createContext<LeaveGuardApi | null>(null);

/**
 * Leaving a screen — its «رجوع», a step of its path, Android's back button — while a form on it
 * has something typed asks first, at the bottom of the screen. `back` is what Android's back
 * does once the user agrees. Without this provider (tests) the hooks below change nothing.
 */
export function LeaveGuardProvider({ children, back }: { children: ReactNode; back: () => void }) {
  const dirty = useRef(new Set<symbol>());
  const guard = useDiscardGuard();
  const latest = useRef({ guard, back });
  latest.current = { guard, back };
  const api = useMemo<LeaveGuardApi>(
    () => ({
      register: (id, isDirty) => {
        if (isDirty) dirty.current.add(id);
        else dirty.current.delete(id);
      },
      leave: (action) =>
        latest.current.guard.guard(dirty.current.size > 0, () => {
          dirty.current.clear();
          action();
        }),
    }),
    [],
  );
  useEffect(() => {
    // The iPhone web app has no back button (the call does nothing there).
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      const { guard: current, back: goBack } = latest.current;
      if (current.asking) {
        current.keep();
        return true;
      }
      if (dirty.current.size === 0) return false;
      current.guard(true, () => {
        dirty.current.clear();
        goBack();
      });
      return true;
    });
    return () => subscription.remove();
  }, []);
  return (
    <LeaveGuardContext.Provider value={api}>
      <View style={styles.fill}>
        {children}
        {guard.asking ? (
          <View style={styles.overlay}>
            <DiscardConfirm guard={guard} testID="leave" />
          </View>
        ) : null}
      </View>
    </LeaveGuardContext.Provider>
  );
}

/** A form with something typed: leaving its screen asks first (see `LeaveGuardProvider`). */
export function useLeaveGuard(dirty: boolean) {
  const api = useContext(LeaveGuardContext);
  const id = useRef(Symbol('form')).current;
  useEffect(() => {
    api?.register(id, dirty);
  }, [api, id, dirty]);
  useEffect(() => () => api?.register(id, false), [api, id]);
}

/** Wraps a press that leaves the screen: it asks first when a form on it has something typed. */
export function useGuardedLeave(): (action: () => void) => void {
  const api = useContext(LeaveGuardContext);
  return useCallback((action: () => void) => (api ? api.leave(action) : action()), [api]);
}

/** The question itself, shown where the user pressed (above the screen's buttons). */
export function DiscardConfirm({
  guard,
  text,
  testID = 'discard',
}: {
  guard: DiscardGuard;
  /** What goes, when the screen can say it better than the general sentence. */
  text?: string | undefined;
  testID?: string;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  if (!guard.asking) return null;
  return (
    <View
      accessibilityRole="alert"
      style={[styles.box, { backgroundColor: theme.dangerSoft, borderColor: theme.danger }]}
      testID={testID}
    >
      <Text style={{ color: theme.danger, fontWeight: '700' }}>{t('common.discard.title')}</Text>
      <Text style={{ color: theme.text }}>{text ?? t('common.discard.text')}</Text>
      <View style={styles.row}>
        <Button
          grow
          variant="danger"
          label={t('common.discard.yes')}
          onPress={guard.discard}
          testID={`${testID}-yes`}
        />
        <Button
          grow
          variant="outline"
          label={t('common.discard.no')}
          onPress={guard.keep}
          testID={`${testID}-no`}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  overlay: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.xl,
  },
  // A whole line of its own, also inside a row of buttons that wraps.
  box: {
    width: '100%',
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
