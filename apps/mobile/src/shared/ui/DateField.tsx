import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { minTouchTarget, spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../i18n/I18nProvider';
import {
  changePart,
  clampDate,
  daysInMonth,
  splitDate,
  yearChoices,
  type DateParts,
} from '../model/date-parts';
import { Button } from './Button';
import { Icon } from './Icon';
import { useTheme } from './theme';
import { todayOnPhone, type DateFieldProps } from './date-field-types';

const PARTS: {
  part: keyof DateParts;
  label: 'datePicker.day' | 'datePicker.month' | 'datePicker.year';
}[] = [
  { part: 'day', label: 'datePicker.day' },
  { part: 'month', label: 'datePicker.month' },
  { part: 'year', label: 'datePicker.year' },
];

const LABELS = Object.fromEntries(PARTS.map(({ part, label }) => [part, label])) as Record<
  keyof DateParts,
  (typeof PARTS)[number]['label']
>;

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

/**
 * A day picked, never typed: three buttons (day, month, year), each opening a list to choose
 * from. Nothing can be mistyped (no hidden marks, Arabic digits or day-first dates). The
 * iPhone web app uses Safari's own date wheel instead (DateField.web.tsx).
 */
export function DateField({
  label,
  value,
  onChange,
  error,
  min,
  max,
  clearable = false,
  testID,
}: DateFieldProps) {
  const { t } = useI18n();
  const theme = useTheme();
  const [open, setOpen] = useState<keyof DateParts | null>(null);
  const shown = splitDate(value);
  const base = shown ??
    splitDate(clampDate(todayOnPhone(), min, max)) ?? {
      year: new Date().getFullYear(),
      month: 1,
      day: 1,
    };
  const limits = { min, max };

  const options = (part: keyof DateParts): number[] => {
    if (part === 'day') return range(1, daysInMonth(base.year, base.month));
    if (part === 'month') return range(1, 12);
    return yearChoices(base.year, limits);
  };

  const pick = (part: keyof DateParts, choice: number) => {
    setOpen(null);
    onChange(changePart(base, part, choice, limits));
  };

  return (
    <View
      style={styles.wrapper}
      accessibilityValue={{ text: value === '' ? t('datePicker.empty') : value }}
      testID={testID}
    >
      <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
      <View style={styles.row}>
        {PARTS.map(({ part, label: partLabel }) => (
          <Pressable
            key={part}
            accessibilityRole="button"
            accessibilityLabel={`${t(partLabel)} ${shown ? shown[part] : t('datePicker.empty')}`}
            onPress={() => setOpen(part)}
            style={[
              styles.part,
              {
                borderColor: error ? theme.danger : theme.border,
                backgroundColor: theme.surfaceAlt,
              },
            ]}
            testID={testID ? `${testID}-${part}` : undefined}
          >
            <Text style={[styles.partLabel, { color: theme.muted }]}>{t(partLabel)}</Text>
            <Text style={[styles.partValue, { color: theme.text }]}>
              {shown ? String(shown[part]) : '—'}
            </Text>
          </Pressable>
        ))}
      </View>
      {clearable && value !== '' ? (
        <Button
          variant="ghost"
          label={t('datePicker.clear')}
          onPress={() => onChange('')}
          testID={testID ? `${testID}-clear` : undefined}
        />
      ) : null}
      {error ? (
        <View style={styles.errorRow}>
          <Icon name="alert" size={16} color={theme.danger} />
          <Text accessibilityRole="alert" style={[styles.error, { color: theme.danger }]}>
            {error}
          </Text>
        </View>
      ) : null}
      <Modal
        visible={open !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(null)}
      >
        <Pressable style={styles.backdrop} onPress={() => setOpen(null)}>
          <Pressable style={[styles.sheet, { backgroundColor: theme.surface }]}>
            {open ? (
              <>
                <Text style={[styles.sheetTitle, { color: theme.text }]}>{t(LABELS[open])}</Text>
                <ScrollView contentContainerStyle={styles.grid}>
                  {options(open).map((choice) => {
                    const selected = shown !== null && shown[open] === choice;
                    return (
                      <Pressable
                        key={choice}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => pick(open, choice)}
                        style={[
                          styles.choice,
                          {
                            borderColor: selected ? theme.brand : theme.border,
                            backgroundColor: selected ? theme.brandSoft : theme.surfaceAlt,
                          },
                        ]}
                        testID={testID ? `${testID}-${open}-${choice}` : undefined}
                      >
                        <Text style={[styles.choiceText, { color: theme.text }]}>{choice}</Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
                <Button
                  variant="outline"
                  label={t('datePicker.close')}
                  onPress={() => setOpen(null)}
                />
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: spacing.xs + 2 },
  label: { fontSize: typography.size.sm + 1, fontWeight: '700' },
  row: { flexDirection: 'row', gap: spacing.sm },
  part: {
    flex: 1,
    minHeight: minTouchTarget + 8,
    borderWidth: 1.5,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xs,
  },
  partLabel: { fontSize: typography.size.sm },
  partValue: { fontSize: typography.size.lg, fontWeight: '700', writingDirection: 'ltr' },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  error: { fontSize: typography.size.sm + 1, fontWeight: '600', flex: 1 },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
  sheet: {
    maxHeight: '75%',
    padding: spacing.lg,
    gap: spacing.md,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
  },
  sheetTitle: { fontSize: typography.size.lg, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  choice: {
    minWidth: minTouchTarget + 12,
    minHeight: minTouchTarget,
    borderWidth: 1.5,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  choiceText: { fontSize: typography.size.lg, fontWeight: '700', writingDirection: 'ltr' },
});
