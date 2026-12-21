import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { minTouchTarget, spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../i18n/I18nProvider';
import { Button } from './Button';
import { Icon } from './Icon';
import { useTheme } from './theme';
import { selectedLabel, type SelectFieldProps } from './select-field-types';

/** The phone's version (Android): the list opens in a sheet; a pick closes it. */
export function SelectField({ label, value, options, onChange, error, testID }: SelectFieldProps) {
  const { t } = useI18n();
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const shown = selectedLabel(options, value);

  const pick = (choice: string) => {
    setOpen(false);
    if (choice !== value) onChange(choice);
  };

  return (
    <View style={styles.wrapper} testID={testID}>
      <View style={styles.line}>
        <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${shown}`}
          accessibilityValue={{ text: value }}
          onPress={() => setOpen(true)}
          style={[
            styles.box,
            {
              borderColor: error ? theme.danger : theme.border,
              backgroundColor: theme.surfaceAlt,
            },
          ]}
          testID={testID ? `${testID}-box` : undefined}
        >
          <Text style={[styles.boxText, { color: theme.text }]}>{shown}</Text>
          <Icon name="chevronDown" size={18} color={theme.muted} />
        </Pressable>
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={[styles.error, { color: theme.danger }]}>
          {error}
        </Text>
      ) : null}
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={[styles.sheet, { backgroundColor: theme.surface }]} onPress={noop}>
            <Text style={[styles.sheetTitle, { color: theme.text }]}>{label}</Text>
            <ScrollView contentContainerStyle={styles.list}>
              {options.map((option) => {
                const selected = option.value === value;
                const disabled = option.disabled === true;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected, disabled }}
                    disabled={disabled}
                    onPress={() => pick(option.value)}
                    style={[
                      styles.choice,
                      {
                        borderColor: selected ? theme.brand : theme.border,
                        backgroundColor: selected ? theme.brandSoft : theme.surfaceAlt,
                      },
                      disabled ? styles.choiceDisabled : null,
                    ]}
                    testID={testID ? `${testID}-option-${option.value || 'none'}` : undefined}
                  >
                    <Text
                      style={[styles.choiceText, { color: disabled ? theme.muted : theme.text }]}
                    >
                      {option.label}
                    </Text>
                    {selected ? <Icon name="check" size={18} color={theme.brand} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
            <Button
              variant="outline"
              label={t('datePicker.close')}
              onPress={() => setOpen(false)}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

/** The sheet takes the touch itself: a tap on a disabled choice does not close it like the backdrop. */
const noop = () => undefined;

const styles = StyleSheet.create({
  wrapper: { gap: 4, paddingVertical: spacing.xs },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: { width: 116, fontSize: typography.size.sm + 1, fontWeight: '700' },
  box: {
    flex: 1,
    minHeight: minTouchTarget,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  boxText: { flex: 1, fontSize: typography.size.md },
  error: { fontSize: typography.size.sm, fontWeight: '600', marginStart: 116 + spacing.sm },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 0, 0, 0.4)' },
  sheet: {
    maxHeight: '75%',
    padding: spacing.lg,
    gap: spacing.md,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
  },
  sheetTitle: { fontSize: typography.size.lg, fontWeight: '800' },
  list: { gap: spacing.sm },
  choice: {
    minHeight: minTouchTarget,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  choiceDisabled: { opacity: 0.55 },
  choiceText: { flex: 1, fontSize: typography.size.md },
});
