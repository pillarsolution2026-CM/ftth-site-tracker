import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { DataEditProblem, DrawingState, ElementChanges, ItemStatus } from '@ftth/shared';
import { minTouchTarget, radius, spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../shared/ui/theme';
import {
  changesOf,
  dataActionsOf,
  formOf,
  type DataAction,
  type DataForm,
} from '../model/element-state';

export interface ElementChangeProps {
  state: DrawingState;
  elementId: string;
  /** Queues the edit on the device (`asbuilt_edit.record`); it is sent when the network is there. */
  onSend(
    edit: DataAction | { kind: 'change'; changes: ElementChanges },
    note: string,
  ): Promise<void>;
}

/** The words of a refusal the phone already knows (the review answers with the same codes). */
export const problemKey = (problem: DataEditProblem) =>
  `field.pending.rejections.${problem}` as const;

/**
 * «تغيير على العنصر» (ADR-097): cancel and restore, box ↔ ring, and the element's own data (number
 * or name, type, new or existing). Nothing is deleted: every change goes to review, works offline,
 * and what the rules refuse is said with its reason instead of being offered.
 */
export function ElementChange({ state, elementId, onSend }: ElementChangeProps) {
  const { t } = useI18n();
  const theme = useTheme();
  const element = state.elements.get(elementId);
  const current = formOf(state, elementId);
  const [typed, setTyped] = useState<DataForm | null>(null);
  const [note, setNote] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  if (element === undefined || current === null) return null;
  const form = typed ?? current;
  const actions = dataActionsOf(state, elementId);
  const cancelled = element.cancelled === 'yes';
  const changes = changesOf(current, form);

  const send = async (edit: Parameters<typeof onSend>[0]) => {
    setBusy(true);
    setSent(false);
    try {
      await onSend(edit, note);
      setSent(true);
      setConfirmCancel(false);
      setTyped(null);
      setNote('');
    } finally {
      setBusy(false);
    }
  };

  const labelOf = (action: DataAction): string =>
    action.kind === 'cancel'
      ? t('elementChange.cancel')
      : action.kind === 'restore'
        ? t('elementChange.restore')
        : action.to === 'ring'
          ? t('elementChange.toRing')
          : t('elementChange.toBox');

  return (
    <View style={styles.root} testID="element-change">
      <Text style={[styles.title, { color: theme.text }]}>{t('elementChange.title')}</Text>
      <Text style={{ color: theme.muted, fontSize: typography.size.sm }}>
        {t('elementChange.hint')}
      </Text>
      {cancelled ? (
        <Text style={[styles.cancelled, { color: theme.danger }]} testID="element-cancelled">
          ✕ {t('builtDrawing.badge.cancelled')}
        </Text>
      ) : null}
      {element.cancelled === 'waiting' ? (
        <Text style={{ color: theme.text }} testID="change-pending">
          ⏳ {t('builtDrawing.badge.cancelWaiting')}
        </Text>
      ) : element.waiting ? (
        <Text style={{ color: theme.text }} testID="change-pending">
          ⏳ {t('elementChange.pending')}
        </Text>
      ) : null}

      {actions.map(({ action, problem }) => {
        const key = action.kind === 'convert' ? `convert-${action.to}` : action.kind;
        return (
          <View key={key} style={styles.action} testID={`action-${key}`}>
            {action.kind === 'convert' && action.to === 'ring' ? (
              <Text style={{ color: theme.muted, fontSize: typography.size.sm }}>
                {t('elementChange.toRingHint')}
              </Text>
            ) : null}
            {problem !== null ? (
              <Text style={{ color: theme.muted }} testID={`why-not-${key}`}>
                {labelOf(action)}: {t(problemKey(problem))}
              </Text>
            ) : action.kind === 'cancel' && confirmCancel ? (
              <View style={styles.action}>
                <Text style={{ color: theme.text }} testID="cancel-confirm">
                  {t('elementChange.cancelConfirm')}
                </Text>
                <View style={styles.row}>
                  <Button
                    variant="danger"
                    label={t('elementChange.send')}
                    busy={busy}
                    onPress={() => void send(action)}
                    testID="cancel-confirm-send"
                  />
                  <Button
                    variant="outline"
                    label={t('elementChange.keep')}
                    onPress={() => setConfirmCancel(false)}
                    testID="cancel-confirm-keep"
                  />
                </View>
              </View>
            ) : (
              <Button
                variant={action.kind === 'cancel' ? 'danger' : 'secondary'}
                label={labelOf(action)}
                busy={busy}
                onPress={() =>
                  action.kind === 'cancel' ? setConfirmCancel(true) : void send(action)
                }
                testID={`do-${key}`}
              />
            )}
          </View>
        );
      })}

      {cancelled ? null : (
        <View style={styles.form} testID="data-form">
          <Text style={[styles.label, { color: theme.text }]}>{t('elementChange.data')}</Text>
          <Text style={{ color: theme.text }}>{t('elementChange.code')}</Text>
          <TextInput
            value={form.code}
            onChangeText={(code) => setTyped({ ...form, code })}
            maxLength={64}
            autoCapitalize="none"
            style={[styles.input, { color: theme.text, borderColor: theme.border }]}
            testID="change-code"
          />
          <Text style={{ color: theme.text }}>{t('elementChange.kind')}</Text>
          <TextInput
            value={form.kind}
            onChangeText={(kind) => setTyped({ ...form, kind })}
            maxLength={64}
            autoCapitalize="none"
            style={[styles.input, { color: theme.text, borderColor: theme.border }]}
            testID="change-kind"
          />
          <Text style={{ color: theme.text }}>{t('elementChange.status')}</Text>
          <View style={styles.row} accessibilityRole="radiogroup">
            {(['new', 'existing'] as const satisfies readonly ItemStatus[]).map((status) => {
              const selected = form.status === status;
              return (
                <Pressable
                  key={status}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => setTyped({ ...form, status })}
                  style={[
                    styles.choice,
                    {
                      borderColor: selected ? theme.brand : theme.border,
                      backgroundColor: selected ? theme.brandSoft : theme.surface,
                    },
                  ]}
                  testID={`change-status-${status}`}
                >
                  <Text style={{ color: theme.text, fontWeight: selected ? '800' : '600' }}>
                    {selected ? '✓ ' : ''}
                    {status === 'new'
                      ? t('elementChange.statusNew')
                      : t('elementChange.statusExisting')}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={{ color: theme.text }}>{t('elementChange.note')}</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            maxLength={2000}
            multiline
            style={[styles.input, styles.note, { color: theme.text, borderColor: theme.border }]}
            testID="change-note"
          />
          {changes === null && typed !== null ? (
            <Text style={{ color: theme.muted }} testID="change-nothing">
              {t('elementChange.nothing')}
            </Text>
          ) : null}
          <Button
            label={t('elementChange.send')}
            busy={busy}
            disabled={changes === null}
            onPress={() => changes && void send({ kind: 'change', changes })}
            testID="change-send"
          />
        </View>
      )}
      {sent ? (
        <Text style={{ color: theme.text }} testID="change-sent">
          ✓ {t('elementChange.queued')}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.sm },
  title: { fontSize: typography.size.lg, fontWeight: '800' },
  label: { fontWeight: '700' },
  cancelled: { fontWeight: '800', fontSize: typography.size.lg },
  action: { gap: spacing.xs },
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  form: { gap: spacing.sm },
  input: {
    borderWidth: 2,
    borderRadius: radius.md,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.md,
  },
  note: { minHeight: 72, textAlignVertical: 'top' },
  choice: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing.lg,
    borderWidth: 2,
    borderRadius: radius.lg,
    justifyContent: 'center',
  },
});
