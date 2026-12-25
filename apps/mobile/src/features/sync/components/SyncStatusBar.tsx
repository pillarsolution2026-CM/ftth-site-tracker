import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ltr } from '@ftth/i18n';
import { minTouchTarget, spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { useTheme } from '../../../shared/ui/theme';
import { clockText } from '../../../shared/model/clock-text';
import { useField } from '../hooks/FieldProvider';

/** What the phone's outbox and last sync say, worded and toned for a bar or a button. */
export function useSyncStatus() {
  const { t } = useI18n();
  const theme = useTheme();
  const { summary, lastSyncAt, syncState, syncNow } = useField();

  const lines: string[] = [];
  if (summary.pending > 0) lines.push(t('field.sync.pending', { count: ltr(summary.pending) }));
  if (summary.photosWaiting > 0) {
    lines.push(t('field.sync.photosWaiting', { count: ltr(summary.photosWaiting) }));
  }
  if (summary.rejected > 0) lines.push(t('field.sync.rejected', { count: ltr(summary.rejected) }));
  if (lines.length === 0) lines.push(t('field.sync.allSynced'));

  const stateText =
    syncState === 'syncing'
      ? t('field.sync.syncing')
      : syncState === 'offline'
        ? t('field.sync.offline')
        : syncState === 'unauthorized'
          ? t('field.sync.unauthorized')
          : syncState === 'forbidden'
            ? t('field.sync.forbidden')
            : syncState === 'server_error'
              ? t('field.sync.serverError')
              : lastSyncAt
                ? t('field.sync.lastSync', { time: ltr(clockText(lastSyncAt, new Date())) })
                : t('field.sync.never');
  const attention =
    summary.rejected > 0 || syncState === 'forbidden' || syncState === 'unauthorized';
  const tone: 'danger' | 'warning' | 'success' = attention
    ? 'danger'
    : summary.pending > 0 || syncState === 'offline'
      ? 'warning'
      : 'success';
  const toneColor = { danger: theme.danger, warning: theme.warning, success: theme.success }[tone];
  const toneSoft = {
    danger: theme.dangerSoft,
    warning: theme.warningSoft,
    success: theme.successSoft,
  }[tone];
  const icon: IconName = attention
    ? 'alert'
    : syncState === 'offline'
      ? 'wifiOff'
      : summary.pending > 0
        ? 'upload'
        : 'checkCircle';

  return { lines, stateText, tone, toneColor, toneSoft, icon, syncState, syncNow };
}

/** Always-visible offline state (plan): unsynced count, waiting photos, last sync, and why. */
export function SyncStatusBar({ onOpenPending }: { onOpenPending: () => void }) {
  const { t } = useI18n();
  const theme = useTheme();
  const { lines, stateText, toneColor, toneSoft, icon, syncState, syncNow } = useSyncStatus();

  return (
    <View
      style={[styles.bar, { borderColor: toneColor, backgroundColor: theme.surface }, theme.shadow]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('field.pending.title')}
        onPress={onOpenPending}
        style={styles.info}
        testID="sync-status"
      >
        {/* Icon + text: status is never colour alone. */}
        <View style={[styles.marker, { backgroundColor: toneSoft }]}>
          <Icon name={icon} size={20} color={toneColor} />
        </View>
        <View style={styles.texts}>
          <Text style={[styles.main, { color: theme.text }]}>{lines.join(' · ')}</Text>
          <Text style={[styles.sub, { color: theme.muted }]}>{stateText}</Text>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('field.sync.syncNow')}
        onPress={syncNow}
        disabled={syncState === 'syncing'}
        style={({ pressed }) => [
          styles.syncButton,
          { backgroundColor: theme.brandSoft, opacity: pressed ? 0.8 : 1 },
        ]}
        testID="sync-now"
      >
        <Icon name="refresh" size={18} color={theme.dark ? theme.text : theme.brand} />
        <Text style={{ color: theme.dark ? theme.text : theme.brand, fontWeight: '700' }}>
          {t('field.sync.syncNow')}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderBottomWidth: 3,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  info: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    minHeight: minTouchTarget,
  },
  marker: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  texts: { flex: 1 },
  main: { fontSize: typography.size.md, fontWeight: '700' },
  sub: { fontSize: typography.size.sm },
  syncButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing.md,
    borderRadius: 12,
    justifyContent: 'center',
  },
});
