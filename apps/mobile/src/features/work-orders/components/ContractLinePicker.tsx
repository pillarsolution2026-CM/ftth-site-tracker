import { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { spacing } from '@ftth/ui-tokens';
import { ltr } from '@ftth/i18n';
import type { ContractItemAvailability } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import { unitText } from '../../../shared/model/unit-text';
import { checkLine, filterItems, type LineSelection } from '../model/work-orders';

const PAGE = 30;

/**
 * The web's contract-item picker (ADR-028): search by code or description, tick an item, type its
 * quantity. Above what is left is a warning only (the server decides). Items already in the work
 * order cannot be picked again.
 */
export function ContractLinePicker({
  items,
  selection,
  onToggle,
  onQuantity,
  inOrder = [],
}: {
  items: readonly ContractItemAvailability[];
  selection: readonly LineSelection[];
  onToggle: (contractItemId: string) => void;
  onQuantity: (contractItemId: string, quantity: string) => void;
  /** Contract items already lines of the work order. */
  inOrder?: readonly string[];
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE);
  const rows = filterItems(items, search);

  return (
    <View style={styles.picker} testID="wo-line-picker">
      <TextField
        label={`${t('items.picker.search')} (${t('items.picker.searchPlaceholder')})`}
        value={search}
        onChangeText={(text) => {
          setSearch(text);
          setShown(PAGE);
        }}
        testID="wo-line-search"
      />
      <Text style={{ color: theme.muted }} testID="wo-line-selected">
        {t('items.picker.selected', { count: selection.length })}
      </Text>
      {items.length === 0 ? (
        <Text style={{ color: theme.muted }}>{t('items.picker.empty')}</Text>
      ) : rows.length === 0 ? (
        <Text style={{ color: theme.muted }}>{t('items.picker.noMatch')}</Text>
      ) : null}
      {rows.slice(0, shown).map((item) => {
        const picked = selection.find((line) => line.contractItemId === item.contractItemId);
        const already = inOrder.includes(item.contractItemId);
        const issues = picked ? checkLine(item, picked.quantity) : [];
        return (
          <View
            key={item.contractItemId}
            style={[styles.row, { borderColor: theme.border, opacity: already ? 0.6 : 1 }]}
            testID={`wo-line-${item.code}`}
          >
            <View style={styles.line}>
              <Switch
                value={picked !== undefined}
                disabled={already}
                onValueChange={() => onToggle(item.contractItemId)}
                accessibilityLabel={t('items.picker.chooseFor', { code: item.code })}
                testID={`wo-line-pick-${item.code}`}
              />
              <Text style={{ color: theme.text, fontWeight: '800' }}>{ltr(item.code)}</Text>
              {already ? (
                <Text style={{ color: theme.muted }}>{t('items.picker.inOrder')}</Text>
              ) : null}
            </View>
            <Text style={{ color: theme.text }}>{item.description}</Text>
            <Text style={{ color: theme.muted }}>
              {t('items.unit')}: {unitText(item.unit)}
            </Text>
            <Text style={{ color: theme.muted }}>
              {t('items.picker.available')}: {ltr(item.availableQuantity)} ·{' '}
              {t('items.contractQuantity')}: {ltr(item.contractQuantity)}
            </Text>
            {picked ? (
              <>
                <TextField
                  label={t('items.picker.quantityFor', { code: item.code })}
                  value={picked.quantity}
                  onChangeText={(text) => onQuantity(item.contractItemId, text)}
                  keyboardType="decimal-pad"
                  ltr
                  error={
                    issues.includes('invalidQuantity') && picked.quantity.trim() !== ''
                      ? t('items.picker.invalidQuantity')
                      : undefined
                  }
                  testID={`wo-line-qty-${item.code}`}
                />
                {issues.includes('exceeds') ? (
                  <Text style={{ color: theme.warning }} testID={`wo-line-exceeds-${item.code}`}>
                    ▲ {t('items.picker.exceeds', { available: ltr(item.availableQuantity) })}
                  </Text>
                ) : null}
              </>
            ) : null}
          </View>
        );
      })}
      {rows.length > shown ? (
        <Button
          variant="outline"
          label={t('mobilePeople.showMore', { count: rows.length - shown })}
          onPress={() => setShown(shown + PAGE)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  picker: { gap: spacing.sm },
  row: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.xs },
  line: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
});
