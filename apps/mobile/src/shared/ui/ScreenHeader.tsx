import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { minTouchTarget, spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../i18n/I18nProvider';
import { Icon, type IconName } from './Icon';
import { useTheme } from './theme';
import { ltrText } from './ltr-text';
import { useSafeInsets } from './safe-insets';
import { useGuardedLeave } from './DiscardConfirm';

/** One place on the path «المشروع ‹ الموقع ‹ الرسمة»; pressing it goes there. */
export interface Crumb {
  label: string;
  onPress?: (() => void) | undefined;
  /** Codes and file names read left to right. */
  ltr?: boolean;
}

/** Where the user is in the five steps of a drawing (1-based). */
export interface StepInfo {
  index: number;
  total: number;
  label: string;
  /** What comes after this step, said in the bar. */
  next?: string | undefined;
}

/**
 * The top of every screen (owner's UX round, 2026-12-12): back in the same place, the screen's
 * name, the path to it, and — inside the drawing flow — which step this is and what comes next.
 */
export function ScreenHeader({
  title,
  onBack,
  crumbs = [],
  step,
  right,
  subtitle,
}: {
  title: string;
  onBack?: (() => void) | undefined;
  crumbs?: readonly Crumb[];
  step?: StepInfo | undefined;
  right?: ReactNode;
  subtitle?: string | undefined;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const insets = useSafeInsets();
  // Leaving with a form half typed asks first (owner trial 2026-12-21).
  const leave = useGuardedLeave();
  return (
    <View
      style={[
        styles.top,
        { backgroundColor: theme.surface, borderColor: theme.border },
        { paddingTop: spacing.lg + insets.top },
      ]}
      testID="screen-header"
    >
      <View style={styles.titleRow}>
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('mobileUx.back')}
            onPress={() => leave(onBack)}
            style={({ pressed }) => [
              styles.back,
              { backgroundColor: theme.brandSoft, opacity: pressed ? 0.8 : 1 },
            ]}
            testID="screen-back"
          >
            <Icon
              name={locale === 'ar' ? 'chevronForward' : 'chevronBack'}
              size={22}
              color={theme.dark ? theme.text : theme.brand}
              strokeWidth={2.5}
            />
          </Pressable>
        ) : null}
        {/* The amber marker of every page title, as on the web. */}
        <View style={[styles.marker, { backgroundColor: theme.accent }]} />
        <View style={styles.titleText}>
          <Text
            accessibilityRole="header"
            style={[styles.title, { color: theme.text }]}
            testID="screen-title"
          >
            {title}
          </Text>
          {subtitle ? <Text style={{ color: theme.muted }}>{subtitle}</Text> : null}
        </View>
        {right}
      </View>
      {crumbs.length > 0 ? (
        <View style={styles.crumbs} accessibilityLabel={t('mobileUx.youAreHere')} testID="crumbs">
          {crumbs.map((crumb, index) => {
            const last = index === crumbs.length - 1;
            const chip = (
              <Text
                style={[
                  styles.crumb,
                  crumb.ltr ? styles.ltr : null,
                  {
                    backgroundColor: last ? theme.brandSoft : theme.surfaceAlt,
                    color: last ? (theme.dark ? theme.text : theme.brand) : theme.muted,
                    fontWeight: last ? '800' : '600',
                  },
                ]}
              >
                {crumb.label}
              </Text>
            );
            return (
              <View key={`${String(index)}-${crumb.label}`} style={styles.crumbRow}>
                {index > 0 ? <Text style={{ color: theme.muted }}>‹</Text> : null}
                {crumb.onPress && !last ? (
                  <Pressable
                    accessibilityRole="link"
                    onPress={() => leave(crumb.onPress ?? (() => undefined))}
                    hitSlop={8}
                  >
                    {chip}
                  </Pressable>
                ) : (
                  chip
                )}
              </View>
            );
          })}
        </View>
      ) : null}
      {step ? <StepProgress step={step} /> : null}
    </View>
  );
}

/** A thin bar of the five steps with «خطوة ٢ من ٥: …» and what comes after. */
export function StepProgress({ step }: { step: StepInfo }) {
  const { t } = useI18n();
  const theme = useTheme();
  return (
    <View style={styles.progress} testID="step-progress">
      <View style={styles.bars}>
        {Array.from({ length: step.total }, (_, i) => (
          <View
            key={i}
            style={[
              styles.bar,
              {
                backgroundColor:
                  i + 1 < step.index
                    ? theme.success
                    : i + 1 === step.index
                      ? theme.brand
                      : theme.border,
              },
            ]}
          />
        ))}
      </View>
      <View style={styles.progressText}>
        <Text style={{ color: theme.dark ? theme.text : theme.brand, fontWeight: '800' }}>
          {t('mobileUx.stepOf', { n: step.index, total: step.total, label: step.label })}
        </Text>
        {step.next ? (
          <Text style={{ color: theme.muted, flexShrink: 1 }}>
            {t('mobileUx.thenNext', { next: step.next })}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** The steps as numbered circles: done ✓ green, the current one blue, the rest empty. */
export function StepTracker({
  labels,
  current,
  testID,
}: {
  labels: readonly string[];
  /** 1-based; above the count means every step is done. */
  current: number;
  testID?: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.tracker} testID={testID}>
      {labels.map((label, i) => {
        const n = i + 1;
        const done = n < current;
        const here = n === current;
        return (
          <View
            key={label}
            style={styles.trackerStep}
            accessibilityState={{ selected: here }}
            testID={
              testID
                ? `${testID}-${String(n)}${here ? '-current' : done ? '-done' : ''}`
                : undefined
            }
          >
            <View
              style={[
                styles.dot,
                {
                  backgroundColor: done ? theme.success : here ? theme.brand : theme.surface,
                  borderColor: done ? theme.success : here ? theme.brand : theme.border,
                },
              ]}
            >
              {done ? (
                <Icon name="check" size={14} color={theme.surface} strokeWidth={3} />
              ) : (
                <Text
                  style={{ color: here ? theme.brandContrast : theme.muted, fontWeight: '800' }}
                >
                  {String(n)}
                </Text>
              )}
            </View>
            <Text
              style={[
                styles.trackerLabel,
                {
                  color: here ? (theme.dark ? theme.text : theme.brand) : theme.muted,
                  fontWeight: here ? '800' : '500',
                },
              ]}
            >
              {label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** The bottom of a step: one line on where the main button leads, then the button(s). */
export function NextBar({ hint, children }: { hint?: string | null; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View
      style={[styles.next, { backgroundColor: theme.surface, borderColor: theme.border }]}
      testID="next-bar"
    >
      {hint ? <Text style={{ color: theme.muted }}>{hint}</Text> : null}
      {children}
    </View>
  );
}

/** A short coloured line after something happened: what happened, and what comes next. */
export function Notice({
  text,
  tone = 'success',
  icon,
  testID,
}: {
  text: string;
  tone?: 'success' | 'danger' | 'warning' | 'brand';
  icon?: IconName;
  testID?: string;
}) {
  const theme = useTheme();
  const [bg, fg] = (
    {
      success: [theme.successSoft, theme.success],
      danger: [theme.dangerSoft, theme.danger],
      warning: [theme.warningSoft, theme.warning],
      brand: [theme.brandSoft, theme.dark ? theme.text : theme.brand],
    } as const
  )[tone];
  return (
    <View
      accessibilityRole="alert"
      style={[styles.notice, { backgroundColor: bg }]}
      testID={testID}
    >
      <Icon name={icon ?? (tone === 'success' ? 'checkCircle' : 'alert')} size={18} color={fg} />
      <Text style={{ color: fg, fontWeight: '700', flex: 1 }}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  marker: { width: 5, alignSelf: 'stretch', minHeight: 24, borderRadius: 3 },
  top: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.sm,
    borderBottomWidth: 1,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  back: {
    width: minTouchTarget,
    height: minTouchTarget,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleText: { flex: 1, gap: 2 },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  crumbs: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  crumbRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  crumb: {
    fontSize: typography.size.sm,
    borderRadius: 999,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  ltr: ltrText,
  progress: { gap: spacing.xs },
  bars: { flexDirection: 'row', gap: 4 },
  bar: { flex: 1, height: 5, borderRadius: 3 },
  progressText: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  tracker: { flexDirection: 'row' },
  trackerStep: { flex: 1, alignItems: 'center', gap: 4 },
  dot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackerLabel: { fontSize: 12, textAlign: 'center' },
  next: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
    gap: spacing.sm,
    borderTopWidth: 1,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: 12,
    padding: spacing.md,
  },
});
