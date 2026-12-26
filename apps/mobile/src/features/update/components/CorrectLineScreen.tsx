import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ltr } from '@ftth/i18n';
import type { CatalogItem, ExecutionUpdate, LinePart, OfflineFeature } from '@ftth/shared';
import { minTouchTarget, radius, spacing, statusTokens, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import {
  DiscardConfirm,
  useChanged,
  useDiscardGuard,
  useLeaveGuard,
} from '../../../shared/ui/DiscardConfirm';
import { useTheme } from '../../../shared/ui/theme';
import { unitText } from '../../../shared/model/unit-text';
import { useField } from '../../sync/hooks/FieldProvider';
import {
  buildCorrectionOp,
  correctionEditsPart,
  correctionNeedsBox,
  correctionProblems,
  correctionRecordsPorts,
  NOTE_MAX_LENGTH,
  offeredForCorrection,
  quantityOf,
  startCorrection,
  type CorrectionDraft,
  type DimensionTexts,
  type ReviewedLine,
} from '../model/line-correction';
import { ExecutedPartPicker } from './ExecutedPartPicker';
import { LineMaterials } from './LineMaterials';
import { useRoutePicture } from '../hooks/useRoutePicture';
import { offeredPartKinds } from '../model/part-picker';
import { OdfPortsEditor } from './OdfPortsEditor';

export interface CorrectLineDeps {
  newId(): string;
  now(): Date;
}

const DIMENSIONS = [
  { field: 'lengthM', label: 'length' },
  { field: 'widthM', label: 'width' },
  { field: 'depthM', label: 'depth' },
] as const;

/**
 * ADR-071 (mobile M2): the supervisor answers a returned line offline — the right quantity (or
 * L × W × D of a digging line), a note, and the line's materials as they should be. Saved in the
 * outbox like an update and sent when the network returns; the server applies the web's rules.
 */
export function CorrectLineScreen({
  update,
  reviewed,
  deps,
  onDone,
  onCancel,
}: {
  update: ExecutionUpdate;
  reviewed: ReviewedLine;
  deps: CorrectLineDeps;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const { bundle, record } = useField();
  const [draft, setDraft] = useState<CorrectionDraft>(() => startCorrection(update, reviewed));
  const [busy, setBusy] = useState(false);
  // «إلغاء» or Android's back with something typed asks first (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const entered = useChanged(draft);
  useLeaveGuard(entered);
  const item = bundle?.catalog.find((candidate) => candidate.id === reviewed.line.workOrderItemId);
  const feature = bundle?.features.find((candidate) => candidate.id === update.featureId);
  const offered = bundle ? offeredForCorrection(bundle, item, update) : [];
  const ctx = {
    item,
    hasCabinet: feature?.hasCabinet ?? false,
    needsBox: correctionNeedsBox(update, reviewed.line, item, offered),
    recordsPorts: correctionRecordsPorts(update, reviewed.line, item),
    editsPart: correctionEditsPart(update, reviewed.line),
  };
  const problems = correctionProblems(draft, ctx);
  const quantity = quantityOf(draft);
  const unit = unitText(item?.unit);
  const idPrefix = `correct-${reviewed.review.lineNo}`;

  const save = async () => {
    setBusy(true);
    try {
      const op = buildCorrectionOp(draft, ctx, {
        clientOpId: deps.newId(),
        capturedAt: deps.now().toISOString(),
      });
      await record(op, []);
      onDone();
    } finally {
      setBusy(false);
    }
  };

  // Each message under the box it is about (owner trial 2026-12-21), not at the end of the page.
  const problemText = (problem: (typeof problems)[number]) =>
    problems.includes(problem) ? (
      <Text style={{ color: theme.danger }} testID={`correct-problem-${problem}`}>
        {t(`field.correct.problems.${problem}`)}
      </Text>
    ) : null;

  const editDimension = (field: keyof DimensionTexts, text: string) =>
    setDraft((d) => (d.dimensions ? { ...d, dimensions: { ...d.dimensions, [field]: text } } : d));

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={[styles.title, { color: theme.text }]}>
          {t('field.correct.title', { lineNo: ltr(reviewed.review.lineNo) })}
        </Text>
        <Text style={{ color: theme.text }}>
          {item ? `${ltr(item.code)} — ${item.description}` : ''}
        </Text>
        {reviewed.review.reason ? (
          <View style={[styles.reason, { borderColor: statusTokens.inProgress.color }]}>
            <Text style={{ color: theme.text }} testID="correct-reason">
              {t('field.correct.reason', { reason: reviewed.review.reason })}
            </Text>
          </View>
        ) : null}
        <Text style={{ color: theme.text }}>
          {t('field.correct.recorded', { quantity: ltr(reviewed.review.quantity), unit })}
        </Text>

        {draft.dimensions ? (
          <>
            <Text style={{ color: theme.text, fontSize: typography.size.sm }}>
              {t('field.update.groups.dimensionsHint')}
            </Text>
            <View style={styles.row}>
              {DIMENSIONS.map(({ field, label }) => (
                <View key={field} style={styles.cell}>
                  <Text style={{ color: theme.text }}>{t(`field.update.groups.${label}`)}</Text>
                  <TextInput
                    value={draft.dimensions?.[field] ?? ''}
                    onChangeText={(text) => editDimension(field, text)}
                    keyboardType="decimal-pad"
                    maxLength={19}
                    style={[
                      styles.input,
                      styles.number,
                      {
                        color: theme.text,
                        borderColor: problems.includes('DIMENSIONS_INVALID')
                          ? theme.danger
                          : theme.border,
                      },
                    ]}
                    testID={`${idPrefix}-${label}`}
                  />
                </View>
              ))}
            </View>
            {problemText('DIMENSIONS_INVALID')}
            <Text style={[styles.quantity, { color: theme.text }]} testID={`${idPrefix}-volume`}>
              {quantity === null ? '—' : ltr(quantity)} {unit}
            </Text>
          </>
        ) : (
          <View style={styles.field} testID={`${idPrefix}-quantity-field`}>
            <Text style={[styles.label, { color: theme.text }]}>
              {t('field.correct.quantity', { unit })}
            </Text>
            <TextInput
              value={draft.quantity}
              onChangeText={(text) => setDraft((d) => ({ ...d, quantity: text }))}
              keyboardType="decimal-pad"
              maxLength={19}
              style={[
                styles.input,
                styles.number,
                {
                  color: theme.text,
                  borderColor: problems.includes('QUANTITY_INVALID') ? theme.danger : theme.border,
                },
              ]}
              testID={`${idPrefix}-quantity`}
            />
            {problemText('QUANTITY_INVALID')}
          </View>
        )}

        <Text style={[styles.label, { color: theme.text }]}>{t('field.correct.note')}</Text>
        <TextInput
          value={draft.note}
          onChangeText={(note) => setDraft((d) => ({ ...d, note }))}
          maxLength={NOTE_MAX_LENGTH}
          multiline
          style={[
            styles.input,
            styles.note,
            {
              color: theme.text,
              borderColor: problems.includes('NOTE_TOO_LONG') ? theme.danger : theme.border,
            },
          ]}
          testID={`${idPrefix}-note`}
        />
        {problemText('NOTE_TOO_LONG')}

        <LineMaterials
          idPrefix={idPrefix}
          drafts={draft.materials}
          onChange={(materials) => setDraft((d) => ({ ...d, materials }))}
          offered={offered}
          hasCabinet={ctx.hasCabinet}
          line={{ main: item?.group?.main ?? null, quantity, needsBox: ctx.needsBox }}
        />

        {/* Right under the materials; their own fields say what is wrong. */}
        {problemText('MATERIALS')}
        {ctx.recordsPorts ? (
          <OdfPortsEditor
            idPrefix={idPrefix}
            drafts={draft.odfPorts}
            onChange={(odfPorts) => setDraft((d) => ({ ...d, odfPorts }))}
          />
        ) : null}
        {ctx.editsPart && feature ? (
          <CorrectPart
            feature={feature}
            itemId={reviewed.line.workOrderItemId}
            item={item}
            part={draft.part}
            onChange={(part) => setDraft((d) => ({ ...d, part }))}
          />
        ) : null}
        <Text style={{ color: theme.text, fontSize: typography.size.sm }}>
          {t('field.correct.offlineHint')}
        </Text>
      </ScrollView>
      {discard.asking ? (
        <View style={styles.discard}>
          <DiscardConfirm guard={discard} />
        </View>
      ) : null}
      <View style={[styles.footer, { borderColor: theme.border }]}>
        <Button
          variant="secondary"
          label={t('field.update.cancel')}
          onPress={() => discard.guard(entered, onCancel)}
          testID="correct-cancel"
        />
        <Button
          label={t('field.correct.save')}
          onPress={() => void save()}
          busy={busy}
          disabled={problems.length > 0}
          testID="correct-save"
        />
      </View>
    </View>
  );
}

/** ADR-097: the executed part of the returned line; leaving it as it is keeps it. */
function CorrectPart({
  feature,
  itemId,
  item,
  part,
  onChange,
}: {
  feature: OfflineFeature;
  itemId: string;
  item: CatalogItem | undefined;
  part: LinePart | null;
  onChange(part: LinePart | null): void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const picture = useRoutePicture(feature);
  return (
    <View style={styles.field} testID="correct-part">
      <Text style={[styles.label, { color: theme.text }]}>{t('executedPart.title')}</Text>
      <ExecutedPartPicker
        line={picture.line}
        executed={picture.stretchesOf([itemId])}
        kinds={offeredPartKinds(item ? [item] : [])}
        part={part}
        shown={picture.shownOf(part)}
        onChange={onChange}
        scene={picture.scene}
        testIdPrefix="correct-part"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { padding: spacing.lg, gap: spacing.md },
  title: { fontSize: typography.size.xl, fontWeight: '700' },
  label: { fontWeight: '600' },
  reason: { borderWidth: 2, borderRadius: radius.md, padding: spacing.md },
  row: { flexDirection: 'row', gap: spacing.sm },
  cell: { flex: 1, gap: spacing.xs },
  field: { gap: spacing.md },
  input: {
    borderWidth: 2,
    borderRadius: radius.md,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.md,
  },
  number: { textAlign: 'center', writingDirection: 'ltr' },
  note: { minHeight: 88, textAlignVertical: 'top' },
  quantity: { fontSize: typography.size.lg, fontWeight: '700' },
  discard: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
    padding: spacing.lg,
    borderTopWidth: 1,
  },
});
