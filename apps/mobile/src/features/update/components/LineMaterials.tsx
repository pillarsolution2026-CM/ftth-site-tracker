import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ltr, type MessageKey } from '@ftth/i18n';
import {
  BLOWING_MAIN_GROUP,
  draftOfOffered,
  drumDifferenceOf,
  lineProblemsOf,
  normalizeDecimalInput,
  prefillQuantity,
  ruleOf,
  TUBE_COLOURS,
  isTubeColour,
  visibleProblems,
  type DraftField,
  type MaterialDetailKey,
  type MaterialDraft,
  type MaterialMessage,
  type MaterialsLine,
  type OfferedMaterial,
} from '@ftth/shared';
import { minTouchTarget, radius, spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../shared/ui/theme';
import { unitText } from '../../../shared/model/unit-text';
import { TUBE_SWATCH, tubeColourText } from '../../../shared/model/tube-colour';

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

/** Fills a shared message, translating the parameters that are messages themselves first. */
export function renderMaterialMessage(t: Translate, message: MaterialMessage): string {
  const nested = Object.fromEntries(
    Object.entries(message.nested ?? {}).map(([name, inner]) => [
      name,
      renderMaterialMessage(t, inner),
    ]),
  );
  return t(message.key, { ...message.params, ...nested });
}

interface LineMaterialsProps {
  /** Distinguishes the fields of the lines on one screen (test ids). */
  idPrefix: string;
  drafts: readonly MaterialDraft[];
  onChange: (drafts: MaterialDraft[]) => void;
  /** The contract's materials of the line's main group and the element (`offeredForLine`). */
  offered: readonly OfferedMaterial[];
  /** The element belongs to a cabinet (`materialDetailRule`). */
  hasCabinet: boolean;
  /** The works line: its main group and its quantity as it stands now. */
  line: MaterialsLine;
  /** A required field still empty is red (default); the wizard waits for «التالي» (PR 7). */
  showEmpty?: boolean;
}

/**
 * The materials installed with ONE works line (ADR-066), recorded with it in the same update: add
 * from the offered list, remove, only the fields the kind takes, the same live checks as the web
 * and the server (`@ftth/shared` material drafts). Required fields are marked from the start; a
 * field still empty turns red only once «التالي» was pressed (`showEmpty`, PR 7), a wrong value at
 * once.
 */
export function LineMaterials({
  idPrefix,
  drafts,
  onChange,
  offered,
  hasCabinet,
  line,
  showEmpty = true,
}: LineMaterialsProps) {
  const { t } = useI18n();
  const theme = useTheme();
  const [picking, setPicking] = useState(false);
  if (offered.length === 0 && drafts.length === 0) return null;
  // Every problem at once (user test item 39); the details and the drum are each material's own.
  const live = lineProblemsOf(line, drafts);
  const besideOf = (index: number) =>
    live.filter((problem) => problem.index === index).map((problem) => problem.message);
  const onList = live.filter((problem) => problem.index === null || problem.index >= drafts.length);

  return (
    <View style={[styles.box, { borderColor: theme.border }]} testID={`${idPrefix}-materials`}>
      <Text style={[styles.title, { color: theme.text }]}>{t('field.update.materialsUnder')}</Text>
      {drafts.map((draft, index) => (
        <MaterialCard
          key={draft.key}
          idPrefix={`${idPrefix}-material-${index}`}
          draft={draft}
          hasCabinet={hasCabinet}
          showEmpty={showEmpty}
          lineMessages={besideOf(index)}
          blowingQuantity={line.main === BLOWING_MAIN_GROUP ? line.quantity : null}
          onChange={(patch) =>
            onChange(
              drafts.map((entry) => (entry.key === draft.key ? { ...entry, ...patch } : entry)),
            )
          }
          onRemove={() => onChange(drafts.filter((entry) => entry.key !== draft.key))}
        />
      ))}
      {onList.map((problem) => (
        <Text
          key={problem.problem}
          style={{ color: theme.danger }}
          testID={`${idPrefix}-materials-problem`}
        >
          ⚠ {renderMaterialMessage(t, problem.message)}
        </Text>
      ))}
      {offered.length === 0 ? (
        <Text style={{ color: theme.text }}>{t('installedMaterials.edit.nothingOffered')}</Text>
      ) : picking ? (
        <View style={styles.picker}>
          <Text style={[styles.title, { color: theme.text }]}>
            {t('installedMaterials.edit.pick')}
          </Text>
          {offered.map((item, index) => (
            <Pressable
              key={`${item.name}-${index}`}
              accessibilityRole="button"
              onPress={() => {
                onChange([...drafts, draftOfOffered(item, prefillQuantity(item, line, drafts))]);
                setPicking(false);
              }}
              style={[styles.option, { borderColor: theme.border }]}
              testID={`${idPrefix}-offer-${index}`}
            >
              <Text style={{ color: theme.text }}>
                {item.name} · {unitText(item.unit)}
              </Text>
            </Pressable>
          ))}
          <Button
            variant="secondary"
            label={t('field.update.cancel')}
            onPress={() => setPicking(false)}
            testID={`${idPrefix}-offer-cancel`}
          />
        </View>
      ) : (
        <Button
          variant="secondary"
          label={t('installedMaterials.edit.add')}
          onPress={() => setPicking(true)}
          testID={`${idPrefix}-add-material`}
        />
      )}
    </View>
  );
}

const FIELD_LABEL: Record<Exclude<DraftField, 'line' | 'quantity'>, MessageKey> = {
  drumStart: 'installedMaterials.field.drumStart',
  drumEnd: 'installedMaterials.field.drumEnd',
  bundleNo: 'installedMaterials.field.bundleNo',
  tubeColour: 'installedMaterials.field.tubeColour',
  address: 'installedMaterials.field.address',
};
const DETAIL_OF: Record<Exclude<DraftField, 'line' | 'quantity'>, MaterialDetailKey> = {
  drumStart: 'drum',
  drumEnd: 'drum',
  bundleNo: 'bundleNo',
  tubeColour: 'tubeColour',
  address: 'address',
};
const NUMERIC: readonly DraftField[] = ['quantity', 'drumStart', 'drumEnd', 'bundleNo'];

function MaterialCard({
  idPrefix,
  draft,
  hasCabinet,
  lineMessages,
  blowingQuantity,
  onChange,
  onRemove,
  showEmpty,
}: {
  idPrefix: string;
  draft: MaterialDraft;
  hasCabinet: boolean;
  showEmpty: boolean;
  /** The shared line checks that name this material. */
  lineMessages: readonly MaterialMessage[];
  blowingQuantity: string | null;
  onChange: (patch: Partial<MaterialDraft>) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const rule = ruleOf(draft, hasCabinet);
  const problems = visibleProblems(draft, hasCabinet, showEmpty);
  const fields = (['drumStart', 'drumEnd', 'bundleNo', 'tubeColour', 'address'] as const).filter(
    (field) => rule.allowed.includes(DETAIL_OF[field]),
  );
  const shown = new Set<DraftField>(['quantity', ...fields]);
  const fieldOf = (field: DraftField): DraftField => (shown.has(field) ? field : 'line');
  const errorOf = (field: DraftField) =>
    problems.find((problem) => fieldOf(problem.field) === field)?.message ?? null;
  const lineErrors = [
    ...problems.filter((problem) => fieldOf(problem.field) === 'line').map((p) => p.message),
    ...lineMessages,
  ];
  const edit = (field: DraftField, value: string) =>
    onChange({ [field]: NUMERIC.includes(field) ? normalizeDecimalInput(value) : value });
  const label = (key: MessageKey, required: boolean, params?: Record<string, string>) =>
    required ? t('installedMaterials.field.required', { label: t(key, params) }) : t(key, params);
  const difference = rule.allowed.includes('drum') ? drumDifferenceOf(draft) : null;

  /**
   * The tube colour is picked from the owner's twelve (ADR-095, user test item 33: typed by hand,
   * one colour came out in several spellings); one typed before the list is kept and shown.
   */
  const colourPicker = (required: boolean) => {
    const error = errorOf('tubeColour');
    const typed = draft.tubeColour.trim();
    const options: string[] = [...TUBE_COLOURS];
    if (typed !== '' && !isTubeColour(typed)) options.push(typed);
    return (
      <View key="tubeColour" style={styles.field}>
        <Text style={{ color: theme.text }}>{label(FIELD_LABEL.tubeColour, required)}</Text>
        <View
          style={styles.colours}
          accessibilityRole="radiogroup"
          accessibilityLabel={t('installedMaterials.edit.pickColour')}
          testID={`${idPrefix}-tubeColour`}
        >
          {options.map((colour) => {
            const selected = draft.tubeColour === colour;
            return (
              <Pressable
                key={colour}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => onChange({ tubeColour: colour })}
                style={[
                  styles.colour,
                  {
                    borderColor: selected ? theme.brand : error ? theme.danger : theme.border,
                    backgroundColor: selected ? theme.brandSoft : theme.surface,
                  },
                ]}
                testID={`${idPrefix}-tubeColour-${colour}`}
              >
                <View
                  style={[
                    styles.swatch,
                    {
                      backgroundColor: TUBE_SWATCH[colour] ?? 'transparent',
                      borderColor: theme.border,
                    },
                  ]}
                />
                <Text style={{ color: theme.text, fontWeight: selected ? '800' : '400' }}>
                  {isTubeColour(colour)
                    ? tubeColourText(t, colour)
                    : t('installedMaterials.edit.typedColour', { value: colour })}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {error ? (
          <Text style={{ color: theme.danger }} testID={`${idPrefix}-tubeColour-error`}>
            {renderMaterialMessage(t, error)}
          </Text>
        ) : null}
      </View>
    );
  };

  const input = (
    field: Exclude<DraftField, 'line'>,
    text: string,
    required: boolean,
    keyboard: 'decimal-pad' | 'number-pad' | 'default',
    maxLength: number,
  ) => {
    const error = errorOf(field);
    return (
      <View key={field} style={styles.field}>
        <Text style={{ color: theme.text }}>
          {field === 'quantity'
            ? label('installedMaterials.field.quantity', true, { unit: draft.unit })
            : label(FIELD_LABEL[field], required)}
        </Text>
        <TextInput
          value={text}
          onChangeText={(value) => edit(field, value)}
          keyboardType={keyboard}
          maxLength={maxLength}
          style={[
            styles.input,
            keyboard === 'default' ? null : styles.number,
            { color: theme.text, borderColor: error ? theme.danger : theme.border },
          ]}
          testID={`${idPrefix}-${field}`}
        />
        {error ? (
          <Text style={{ color: theme.danger }} testID={`${idPrefix}-${field}-error`}>
            {renderMaterialMessage(t, error)}
          </Text>
        ) : null}
      </View>
    );
  };

  return (
    <View style={[styles.card, { borderColor: theme.border }]} testID={idPrefix}>
      <View style={styles.cardHeader}>
        <Text style={[styles.title, { color: theme.text, flex: 1 }]}>{draft.name}</Text>
        <Button
          variant="secondary"
          label={t('installedMaterials.edit.remove')}
          onPress={onRemove}
          testID={`${idPrefix}-remove`}
        />
      </View>
      {input('quantity', draft.quantity, true, 'decimal-pad', 19)}
      {fields.map((field) =>
        field === 'tubeColour'
          ? colourPicker(rule.required.includes('tubeColour'))
          : input(
              field,
              draft[field],
              rule.required.includes(DETAIL_OF[field]),
              field === 'bundleNo'
                ? 'number-pad'
                : field.startsWith('drum')
                  ? 'decimal-pad'
                  : 'default',
              field === 'address' ? 300 : 19,
            ),
      )}
      {difference !== null ? (
        <Text style={{ color: theme.text }} testID={`${idPrefix}-drum-difference`}>
          {t('installedMaterials.live.drumDifference', {
            length: ltr(difference),
            unit: unitText(draft.unit),
          })}
        </Text>
      ) : null}
      {draft.kind === 'abf' && blowingQuantity !== null ? (
        <Text style={{ color: theme.text }}>
          {t('installedMaterials.live.blowing', { quantity: ltr(blowingQuantity) })}
        </Text>
      ) : null}
      {lineErrors.map((message, position) => (
        <Text key={position} style={{ color: theme.danger }} testID={`${idPrefix}-line-error`}>
          ⚠ {renderMaterialMessage(t, message)}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.sm },
  title: { fontWeight: '600' },
  picker: { gap: spacing.xs },
  colours: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  colour: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.sm,
    borderWidth: 2,
    borderRadius: radius.md,
  },
  swatch: { width: 18, height: 18, borderRadius: 9, borderWidth: 1 },
  option: {
    borderWidth: 2,
    borderRadius: radius.md,
    padding: spacing.md,
    minHeight: minTouchTarget,
    justifyContent: 'center',
  },
  card: { borderWidth: 1, borderRadius: radius.md, padding: spacing.sm, gap: spacing.xs },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  field: { gap: spacing.xs },
  input: {
    borderWidth: 2,
    borderRadius: radius.md,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.md,
    fontSize: typography.size.md,
  },
  number: { textAlign: 'center', writingDirection: 'ltr' },
});
