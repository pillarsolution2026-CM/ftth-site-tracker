import { StyleSheet, Text, TextInput, View } from 'react-native';
import type { MessageKey } from '@ftth/i18n';
import {
  EMPTY_ODF_PORT_DRAFT,
  ODF_PORT_LIMITS,
  readOdfPortDrafts,
  type OdfPortDraft,
} from '@ftth/shared';
import { minTouchTarget, radius, spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../shared/ui/theme';

const FIELDS: readonly { field: keyof OdfPortDraft; label: MessageKey }[] = [
  { field: 'odf', label: 'odfPorts.odf' },
  { field: 'cassette', label: 'odfPorts.cassette' },
  { field: 'from', label: 'odfPorts.from' },
  { field: 'to', label: 'odfPorts.to' },
];

/** The rows to show: one blank row when nothing is typed yet. */
export const portRows = (drafts: readonly OdfPortDraft[]): OdfPortDraft[] =>
  drafts.length > 0 ? [...drafts] : [{ ...EMPTY_ODF_PORT_DRAFT }];

interface Props {
  /** Distinguishes the fields of the lines on one screen (test ids). */
  idPrefix: string;
  drafts: readonly OdfPortDraft[];
  onChange: (drafts: OdfPortDraft[]) => void;
}

/**
 * ADR-085: where the box's cable lands in the cabinet — ODF, cassette, ports from–to — one row per
 * cassette. Optional; shown only under a line that records them. A row with a problem says so at
 * once, under the row.
 */
export function OdfPortsEditor({ idPrefix, drafts, onChange }: Props) {
  const { t } = useI18n();
  const theme = useTheme();
  const rows = portRows(drafts);
  const read = readOdfPortDrafts(rows);
  const problem = 'problem' in read ? read : null;
  const set = (index: number, field: keyof OdfPortDraft, value: string) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, [field]: value } : row)));
  return (
    <View style={[styles.box, { borderColor: theme.border }]} testID={`${idPrefix}-odf-ports`}>
      <Text style={[styles.title, { color: theme.text }]}>{t('odfPorts.title')}</Text>
      {rows.map((row, index) => (
        <View key={index} style={styles.rowBox}>
          <View style={styles.row}>
            {FIELDS.map(({ field, label }) => (
              <View key={field} style={styles.cell}>
                {/* Centred over its box: «ODF» is Latin and would sit off it in Arabic. */}
                <Text style={[styles.label, { color: theme.text }]}>{t(label)}</Text>
                <TextInput
                  value={row[field]}
                  onChangeText={(value) => set(index, field, value)}
                  keyboardType="number-pad"
                  maxLength={3}
                  accessibilityLabel={t(label)}
                  style={[
                    styles.input,
                    {
                      color: theme.text,
                      borderColor: problem?.row === index ? theme.danger : theme.border,
                    },
                  ]}
                  testID={`${idPrefix}-odf-${String(index)}-${field}`}
                />
              </View>
            ))}
          </View>
          {problem?.row === index ? (
            <Text
              style={{ color: theme.danger }}
              testID={`${idPrefix}-odf-${String(index)}-problem`}
            >
              {t(`odfPorts.problems.${problem.problem}`, {
                odf: ODF_PORT_LIMITS.odf,
                cassette: ODF_PORT_LIMITS.cassette,
              })}
            </Text>
          ) : null}
          {rows.length > 1 ? (
            <Button
              variant="secondary"
              label={t('odfPorts.remove')}
              onPress={() => onChange(rows.filter((_, i) => i !== index))}
              testID={`${idPrefix}-odf-${String(index)}-remove`}
            />
          ) : null}
        </View>
      ))}
      {rows.length < ODF_PORT_LIMITS.ranges ? (
        <Button
          variant="secondary"
          label={t('odfPorts.add')}
          onPress={() => onChange([...rows, { ...EMPTY_ODF_PORT_DRAFT }])}
          testID={`${idPrefix}-odf-add`}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.sm },
  title: { fontWeight: '600' },
  rowBox: { gap: spacing.xs },
  row: { flexDirection: 'row', gap: spacing.xs },
  cell: { flex: 1, gap: spacing.xs },
  label: { textAlign: 'center' },
  input: {
    borderWidth: 2,
    borderRadius: radius.md,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.xs,
    fontSize: typography.size.md,
    textAlign: 'center',
    writingDirection: 'ltr',
  },
});
