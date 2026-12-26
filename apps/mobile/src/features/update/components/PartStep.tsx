import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ltr } from '@ftth/i18n';
import {
  type CatalogItem,
  type LinePart,
  type LinePerformer,
  type OfflineFeature,
} from '@ftth/shared';
import { radius, spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { partText } from '../../../shared/model/part-text';
import { useTheme } from '../../../shared/ui/theme';
import { useRoutePicture } from '../hooks/useRoutePicture';
import {
  linesOnCommonPart,
  lineKeyOf,
  ownPartOf,
  partOfLine,
  setLinePart,
  setPart,
  type UpdateDraft,
  type WorkLine,
} from '../model/update-wizard';
import { offeredPartKinds } from '../model/part-picker';
import { ExecutedPartPicker } from './ExecutedPartPicker';

/**
 * The step «الجزء المنفّذ» of a route (ADR-097): one part for the whole recording, and any works
 * line may have another. Without the stored state of the drawing the route's own line from the
 * bundle is used, and the recording is never blocked.
 */
export function PartStep({
  draft,
  feature,
  catalog,
  onDraft,
}: {
  draft: UpdateDraft;
  feature: OfflineFeature;
  catalog: readonly CatalogItem[];
  onDraft(change: (draft: UpdateDraft) => UpdateDraft): void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const { line, scene, stretchesOf: stretchesOfIds, shownOf } = useRoutePicture(feature);
  const itemOf = (itemId: string) => catalog.find((item) => item.id === itemId);
  const stretchesOf = (lines: readonly WorkLine[]) =>
    stretchesOfIds(lines.map((workLine) => workLine.itemId));

  const common = linesOnCommonPart(draft);
  const several = draft.work.length > 1;
  const commonItems = common.flatMap((workLine) => itemOf(workLine.itemId) ?? []);
  const commonShown = shownOf(draft.part ?? null);

  return (
    <View style={styles.root} testID="part-step">
      <Text style={[styles.title, { color: theme.text }]}>{t('executedPart.title')}</Text>
      <Text style={{ color: theme.muted }}>{t('executedPart.hint')}</Text>

      {common.length > 0 ? (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {several ? (
            <Text style={[styles.label, { color: theme.text }]}>
              {t('executedPart.sameForAll')}
            </Text>
          ) : (
            <LineTitle item={itemOf(common[0]?.itemId ?? '')} />
          )}
          <ExecutedPartPicker
            line={line}
            executed={stretchesOf(common)}
            kinds={offeredPartKinds(commonItems)}
            part={draft.part ?? null}
            shown={commonShown}
            onChange={(part) => onDraft((d) => setPart(d, part))}
            scene={scene}
            testIdPrefix="part-common"
          />
        </View>
      ) : null}

      {several
        ? draft.work.map((workLine) => (
            <OwnPart
              key={lineKeyOf(workLine.itemId, workLine.performer)}
              workLine={workLine}
              draft={draft}
              item={itemOf(workLine.itemId)}
              renderPicker={(performer, item) => {
                const own = ownPartOf(draft, workLine.itemId, performer);
                return (
                  <ExecutedPartPicker
                    line={line}
                    executed={stretchesOf([workLine])}
                    kinds={offeredPartKinds(item ? [item] : [])}
                    part={own}
                    shown={shownOf(own)}
                    onChange={(part) =>
                      onDraft((d) => setLinePart(d, workLine.itemId, performer, part))
                    }
                    scene={scene}
                    testIdPrefix={`part-${workLine.itemId}`}
                  />
                );
              }}
              word={(part) => partText(t, part, shownOf(part)?.lengthM ?? null)}
              onAsAll={() =>
                onDraft((d) => setLinePart(d, workLine.itemId, workLine.performer, null))
              }
            />
          ))
        : null}
    </View>
  );
}

function LineTitle({ item }: { item: CatalogItem | undefined }) {
  const theme = useTheme();
  if (!item) return null;
  return (
    <Text style={[styles.label, { color: theme.text }]}>
      {ltr(item.code)} — {item.description}
    </Text>
  );
}

function OwnPart({
  workLine,
  draft,
  item,
  renderPicker,
  word,
  onAsAll,
}: {
  workLine: WorkLine;
  draft: UpdateDraft;
  item: CatalogItem | undefined;
  renderPicker(performer: LinePerformer, item: CatalogItem | undefined): ReactNode;
  word(part: LinePart | null): string;
  onAsAll(): void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const own = ownPartOf(draft, workLine.itemId, workLine.performer);
  // «جزء مختلف لهذا البند» opens the picker of the line; until it is marked the line follows the
  // common part.
  const [open, setOpen] = useState(own !== null);
  const effective = open ? own : partOfLine(draft, workLine.itemId, workLine.performer);
  return (
    <View
      style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
      testID={`part-line-${workLine.itemId}`}
    >
      <LineTitle item={item} />
      <Text style={{ color: theme.text }} testID={`part-line-word-${workLine.itemId}`}>
        {word(effective)}
      </Text>
      {!open && own === null ? (
        <Button
          variant="secondary"
          label={t('executedPart.otherForLine')}
          onPress={() => setOpen(true)}
          testID={`part-other-${workLine.itemId}`}
        />
      ) : (
        <>
          {renderPicker(workLine.performer, item)}
          <Button
            variant="outline"
            label={t('executedPart.asAll')}
            onPress={() => {
              setOpen(false);
              onAsAll();
            }}
            testID={`part-as-all-${workLine.itemId}`}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.md },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  label: { fontSize: typography.size.md, fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
});
