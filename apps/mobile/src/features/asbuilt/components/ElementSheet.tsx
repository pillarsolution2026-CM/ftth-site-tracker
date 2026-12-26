import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import { elementName } from '@ftth/i18n';
import type { DrawingState, ElementStage } from '@ftth/shared';
import { spacing } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { useField } from '../../sync/hooks/FieldProvider';
import { useBuiltState } from '../../sync/hooks/useBuiltState';
import type { AsBuiltDeps } from '../hooks/useAsBuiltEditor';
import {
  buildDataOp,
  buildSharedDigOp,
  buildTickOp,
  dataVersionOf,
  stagesOfElement,
} from '../model/element-state';
import { CabinetStages } from './CabinetStages';
import { ElementChange } from './ElementChange';
import { ElementFacts } from './ElementFacts';
import { ElementFinish } from './ElementFinish';
import { StageChecklist } from './StageChecklist';

/** The name of an element for a list: by its type and number, a route by its two ends. */
export function nameOfElement(
  locale: Parameters<typeof elementName>[0],
  state: DrawingState,
  elementId: string,
): string {
  const element = state.elements.get(elementId);
  if (element === undefined) return '';
  return elementName(locale, { type: element.type, code: element.code });
}

/**
 * The sheet of the picked element (ADR-097): what is left, «هل اكتمل؟» and «تغيير على العنصر».
 * Everything is saved on the device and sent with the next sync, so it works offline. The tools
 * that write are the As-Built tools: without their device services (`deps`) it only shows.
 */
export function ElementSheet({
  elementId,
  deps,
  onShow,
}: {
  elementId: string;
  /** The device services of the As-Built tools; absent = read only. */
  deps?: AsBuiltDeps;
  /** A touch on what holds a cabinet's stage takes the map to that element. */
  onShow?: (elementId: string) => void;
}) {
  const { locale } = useI18n();
  const { bundle, record, recordAsBuilt } = useField();
  const built = useBuiltState(bundle?.revision?.drawingId ?? null);
  const revisionId = bundle?.revision?.id ?? null;

  const onTick = useCallback(
    async (input: { stage: ElementStage; finished: boolean; sharedDig?: boolean }) => {
      if (!deps || !built || !revisionId) return;
      const when = { clientOpId: deps.newId(), capturedAt: deps.now().toISOString() };
      const base = { ...when, designRevisionId: revisionId };
      const op =
        input.sharedDig !== undefined
          ? buildSharedDigOp(base, built.own, elementId, input.sharedDig)
          : buildTickOp(base, { featureId: elementId, ...input });
      await record(op, []);
    },
    [built, deps, elementId, record, revisionId],
  );

  const onSend = useCallback(
    async (edit: Parameters<typeof buildDataOp>[1], note: string) => {
      if (!deps || !built || !revisionId) return;
      const op = buildDataOp(
        {
          clientOpId: deps.newId(),
          capturedAt: deps.now().toISOString(),
          designRevisionId: revisionId,
          featureId: elementId,
          baseVersion: dataVersionOf(built.source, elementId),
          note,
        },
        edit,
      );
      await recordAsBuilt([op]);
    },
    [built, deps, elementId, recordAsBuilt, revisionId],
  );

  if (!built) return null;
  const stages = stagesOfElement(built.state, elementId);
  return (
    <View style={styles.root} testID="element-sheet">
      <ElementFacts state={built.state} elementId={elementId} />
      {onShow ? (
        <CabinetStages
          state={built.state}
          elementId={elementId}
          nameOf={(id) => nameOfElement(locale, built.state, id)}
          onShow={onShow}
        />
      ) : null}
      <StageChecklist
        civil={stages.civil}
        installation={stages.installation}
        nameOf={(id) => nameOfElement(locale, built.state, id)}
      />
      {deps ? (
        <>
          <ElementFinish
            state={built.state}
            source={built.own}
            elementId={elementId}
            onTick={onTick}
          />
          <ElementChange state={built.state} elementId={elementId} onSend={onSend} />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ root: { gap: spacing.lg } });
