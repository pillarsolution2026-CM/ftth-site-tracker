import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { elementName, ltr } from '@ftth/i18n';
import {
  WORK_TYPES,
  civilNotFinished,
  ownCrewPerformers,
  performerKeyOf,
  performerScopeOf,
  shiftDay,
  workDayOf,
  type CatalogItem,
  type GpsFix,
  type ElementKey,
  type GroupedLines,
  type LineDimensions,
  type LinePerformer,
  type MaterialDraft,
  type OdfPortDraft,
  type OfferedMaterial,
} from '@ftth/shared';
import { minTouchTarget, spacing, typography } from '@ftth/ui-tokens';
import { isZeroQuantity } from '../../../shared/model/quantity';
import { DateField } from '../../../shared/ui/DateField';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { DiscardConfirm, useDiscardGuard, useLeaveGuard } from '../../../shared/ui/DiscardConfirm';
import { IconBadge, Pill } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import { useTheme } from '../../../shared/ui/theme';
import { partText } from '../../../shared/model/part-text';
import { unitText } from '../../../shared/model/unit-text';
import { PhotoSourceButtons } from '../../camera/components/PhotoSourceButtons';
import type { CaptureRequest, PhotoSource } from '../../camera/hooks/usePhotoCapture';
import { useField } from '../../sync/hooks/FieldProvider';
import { useBuiltState } from '../../sync/hooks/useBuiltState';
import {
  acknowledge,
  buildRecordOp,
  canSave,
  chooseWorkType,
  computeWarnings,
  contractorLeft,
  contractorOverruns,
  currentDrawingKind,
  dimensionsOf,
  discardEntries,
  elementOfDraft,
  enteredQuantity,
  featureOf,
  goBack,
  goNext,
  groupBack,
  groupedLinesFor,
  groupView,
  hasEntries,
  hasCabinetOf,
  itemsForActivity,
  lineMaterialsBlocked,
  lineMaterialsIncomplete,
  linePortsBlocked,
  mainGroupOf,
  needsPart,
  partOfLine,
  portsOfLine,
  workLineNeedsBox,
  workLineRecordsPorts,
  materialCount,
  materialsOfLine,
  missingPhotos,
  nextBlocked,
  openMain,
  offeredMaterialsFor,
  openSub,
  parseDimensions,
  parseTypedQuantity,
  registeredBy,
  setWorkDate,
  photoRequirementsFor,
  ROOT_PATH,
  setLineMaterials,
  setLinePorts,
  setWorkDimensions,
  setWorkQuantity,
  startDraft,
  startPlanningDraft,
  stepProblems,
  stepsOf,
  stepWork,
  unsyncedTotals,
  usesGroups,
  visibleProblems,
  workDateOf,
  workQuantity,
  type CapturedPhoto,
  type ContractorOverrun,
  type GroupPath,
  type UpdateDraft,
  type UpdateStep,
  type UpdateTarget,
} from '../model/update-wizard';
import { LineMaterials } from './LineMaterials';
import { OdfPortsEditor } from './OdfPortsEditor';
import { PartStep } from './PartStep';

export interface UpdateWizardDeps {
  capturePhoto(request: CaptureRequest): Promise<CapturedPhoto | null>;
  locate(): Promise<GpsFix | null>;
  newId(): string;
  now(): Date;
  author: string;
}

interface UpdateWizardScreenProps {
  /** A tapped element, or the «التخطيط» button of a drawing (ADR-056). */
  target: UpdateTarget;
  deps: UpdateWizardDeps;
  onDone: () => void;
  onCancel: () => void;
}

/**
 * The «تحديث» tool in fixed steps with a progress bar and a way back on every step (plan). The
 * materials of a works line are recorded under it on the work step (ADR-066).
 */
export function UpdateWizardScreen({ target, deps, onDone, onCancel }: UpdateWizardScreenProps) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const { bundle, entries, record } = useField();
  const [draft, setDraft] = useState<UpdateDraft>(() =>
    target.kind === 'feature' ? startDraft(target.feature) : startPlanningDraft(target.drawingId),
  );
  const feature = featureOf(draft);
  // ADR-097: the drawing as the phone knows it, with its own unsent work (null: nothing stored).
  const built = useBuiltState(bundle?.revision?.drawingId ?? null);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  // ADR-057: a typed work date that is not valid yet blocks the work step; a date change that
  // drops contractor lines says so.
  const [dateInvalid, setDateInvalid] = useState(false);
  const [droppedLines, setDroppedLines] = useState(false);
  // User test item 26: «nothing chosen yet» shows only once «التالي» was pressed on the step.
  const [nextPressedOn, setNextPressedOn] = useState<ReadonlySet<UpdateStep>>(new Set());
  // User test item 27: a typed quantity that is not a quantity keeps «التالي» closed.
  const [badQuantities, setBadQuantities] = useState<ReadonlySet<string>>(new Set());
  const markBadQuantity = (key: string, bad: boolean) =>
    setBadQuantities((current) => {
      if (current.has(key) === bad) return current;
      const next = new Set(current);
      if (bad) next.add(key);
      else next.delete(key);
      return next;
    });

  const locate = () => {
    setLocating(true);
    void deps
      .locate()
      .then((gps) => setDraft((d) => ({ ...d, gps })))
      .finally(() => setLocating(false));
  };
  // One fix when the tool opens; the location step can ask again.
  useEffect(locate, []);

  const requirements = useMemo(
    () => (bundle ? photoRequirementsFor(bundle, draft.workType) : []),
    [bundle, draft.workType],
  );
  // Lines the server did not count yet when the bundle was built.
  const unsynced = useMemo(
    () => unsyncedTotals(entries, bundle?.serverTime ?? ''),
    [bundle, entries],
  );
  const unsyncedByItem = unsynced.byItem;
  // Owner trial 2026-12-21: «رجوع» from the lines, «إلغاء» and Android's back ask before what
  // was typed is dropped; «رجوع» from the later steps leads back to the lines and loses nothing.
  const discard = useDiscardGuard();
  const entered = hasEntries(draft);
  useLeaveGuard(entered);

  if (!bundle || !bundle.revision) return null;
  const warnings = computeWarnings(draft, {
    crsEpsg: bundle.project.crsEpsg,
    gpsWarningDistanceM: bundle.settings.gpsWarningDistanceM,
    catalog: bundle.catalog,
    unsyncedByItem,
  });
  const steps = stepsOf(draft);
  const stepIndex = steps.indexOf(draft.step);
  // ADR-097: installations on an element whose civil is not finished: a warning, never a block.
  const civilOpen =
    draft.workType === 'installation' &&
    feature !== null &&
    built !== null &&
    civilNotFinished(built.state, feature.id);
  const back = () => {
    if (stepIndex === 0) discard.guard(entered, onCancel);
    else if (draft.step === 'work') discard.guard(entered, () => setDraft(discardEntries));
    else setDraft(goBack);
  };
  // ADR-057: today in Cairo; the work date is today or earlier.
  const today = workDayOf(deps.now());
  const workDate = workDateOf(draft, today);
  const contractorContext = {
    catalog: bundle.catalog,
    unsyncedByContractorLine: unsynced.byContractorLine,
    today,
    materials: bundle.materials,
  };
  const problems = stepProblems(draft, draft.step, requirements, contractorContext);
  const shownProblems =
    draft.step === 'review' ? problems : visibleProblems(problems, nextPressedOn.has(draft.step));
  const overruns = contractorOverruns(draft, bundle.catalog, unsynced.byContractorLine);
  const items = itemsForActivity(bundle.catalog, draft.workType);
  // Lines with something that blocks «التالي», to mark the groups that hold them (owner trial
  // 2026-12-21: the message belongs where the supervisor types, not only at the end of the page).
  const blockedItemIds = new Set([
    ...overruns.map((overrun) => overrun.itemId),
    ...draft.work
      .filter((line) => {
        const item = bundle.catalog.find((candidate) => candidate.id === line.itemId);
        const offered = item ? offeredMaterialsFor(bundle, draft, item) : [];
        return (
          lineMaterialsBlocked(
            draft,
            line,
            item,
            workLineNeedsBox(draft, line.performer, item, offered),
          ) ||
          linePortsBlocked(draft, line) ||
          // A field still empty marks its group once «التالي» said it (PR 7).
          (nextPressedOn.has('work') && lineMaterialsIncomplete(draft, line))
        );
      })
      .map((line) => line.itemId),
  ]);
  const revisionId = bundle.revision.id;

  const save = async () => {
    setBusy(true);
    try {
      const op = buildRecordOp(
        draft,
        {
          clientOpId: deps.newId(),
          capturedAt: deps.now().toISOString(),
          designRevisionId: revisionId,
        },
        warnings.warnings,
      );
      await record(
        op,
        draft.photos.map((photo) => ({
          photoId: photo.photoId,
          fileUri: photo.fileUri,
          sizeBytes: photo.sizeBytes,
        })),
      );
      onDone();
    } finally {
      setBusy(false);
    }
  };

  const takePhoto = async (requirementKey: string, source: PhotoSource) => {
    setBusy(true);
    try {
      const photo = await deps.capturePhoto({
        requirementKey,
        source,
        gps: draft.gps,
        watermark: {
          featureCode: feature?.code ?? null,
          featureType: feature?.type ?? 'planning',
          author: deps.author,
        },
      });
      if (photo) setDraft((d) => ({ ...d, photos: [...d.photos, photo] }));
    } finally {
      setBusy(false);
    }
  };

  // ADR-056: under groups the lines are reached element › main group › sub group; an older
  // server sends no map and keeps the flat list.
  const element = elementOfDraft(draft, currentDrawingKind(bundle));
  const groups = usesGroups(bundle) ? groupedLinesFor(bundle, element, items) : null;

  const itemsView = (renderItem: (item: CatalogItem) => ReactNode) =>
    groups ? (
      <GroupedItems
        element={element}
        groups={groups}
        draft={draft}
        blockedItemIds={blockedItemIds}
        renderItem={renderItem}
      />
    ) : items.length === 0 ? (
      <Text style={{ color: theme.text }}>{t('field.update.noItems')}</Text>
    ) : (
      items.map(renderItem)
    );

  const hasCabinet = hasCabinetOf(draft);
  const workList = () =>
    itemsView((item) => (
      <WorkItemCard
        key={`work-${item.id}`}
        item={item}
        draft={draft}
        offered={offeredMaterialsFor(bundle, draft, item)}
        hasCabinet={hasCabinet}
        showEmpty={nextPressedOn.has('work')}
        onMaterials={(performer, materials) =>
          setDraft((d) => setLineMaterials(d, item.id, performer, materials))
        }
        onPorts={(performer, ports) => setDraft((d) => setLinePorts(d, item.id, performer, ports))}
        workDate={workDate}
        unsyncedByContractorLine={unsynced.byContractorLine}
        overrun={warnings.overrunItemIds.includes(item.id)}
        exceeded={overruns.filter((overrun) => overrun.itemId === item.id)}
        draftTotal={enteredQuantity(draft, item.id)}
        onStep={(performer, delta) => setDraft((d) => stepWork(d, item.id, performer, delta))}
        onType={(performer, quantity) =>
          setDraft((d) => setWorkQuantity(d, item.id, performer, quantity))
        }
        onBadQuantity={markBadQuantity}
        onDimensions={(performer, dimensions) =>
          setDraft((d) => setWorkDimensions(d, item.id, performer, dimensions))
        }
      />
    ));

  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      <View style={[styles.header, { backgroundColor: theme.surface }, theme.shadow]}>
        <View style={styles.titleRow}>
          <IconBadge name={feature ? 'folder' : 'list'} />
          <Text style={[styles.title, { color: theme.text }]}>
            {feature ? elementName(locale, feature) : t('field.update.groups.planning')}
          </Text>
        </View>
        <Text style={[styles.stepText, { color: theme.muted }]} testID="step-indicator">
          {t('field.update.stepOf', {
            current: ltr(stepIndex + 1),
            total: ltr(steps.length),
          })}{' '}
          — {draft.step === 'part' ? t('executedPart.title') : t(`field.steps.${draft.step}`)}
        </Text>
        <View style={styles.progress}>
          {steps.map((step, index) => (
            <View
              key={step}
              style={[
                styles.progressStep,
                { backgroundColor: index <= stepIndex ? theme.brand : theme.border },
              ]}
            />
          ))}
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        {draft.step === 'activity'
          ? WORK_TYPES.map((workType) => (
              <Choice
                key={workType}
                label={t(`items.workTypes.${workType}`)}
                selected={draft.workType === workType}
                onPress={() => setDraft((d) => chooseWorkType(d, workType))}
                testID={`activity-${workType}`}
              />
            ))
          : null}
        {draft.step === 'work' ? (
          <>
            <WorkDateBar
              workDate={workDate}
              today={today}
              onInvalid={setDateInvalid}
              onPick={(day) => {
                const next = setWorkDate(draft, day, today, bundle.catalog);
                setDroppedLines(next.work.length < draft.work.length);
                setDraft(next);
              }}
            />
            {droppedLines ? <Notice text={t('field.update.workDate.dropped')} /> : null}
            {civilOpen ? <Notice text={t('executedPart.civilOpen')} testID="civil-open" /> : null}
            {workList()}
          </>
        ) : null}
        {draft.step === 'part' && feature ? (
          <PartStep
            draft={draft}
            feature={feature}
            catalog={bundle.catalog}
            onDraft={(change) => setDraft(change)}
          />
        ) : null}
        {draft.step === 'location' ? (
          <>
            <Text style={[styles.label, { color: theme.text }]}>{t('field.update.label')}</Text>
            <TextInput
              value={draft.label}
              onChangeText={(label) => setDraft((d) => ({ ...d, label }))}
              maxLength={200}
              style={[
                styles.input,
                { color: theme.text, borderColor: theme.border, backgroundColor: theme.surfaceAlt },
              ]}
              testID="label-input"
            />
            <Text style={[styles.label, { color: theme.text }]}>{t('field.update.note')}</Text>
            <TextInput
              value={draft.note}
              onChangeText={(note) => setDraft((d) => ({ ...d, note }))}
              maxLength={2000}
              multiline
              style={[
                styles.input,
                styles.note,
                { color: theme.text, borderColor: theme.border, backgroundColor: theme.surfaceAlt },
              ]}
              testID="note-input"
            />
            <Text style={{ color: theme.text }} testID="gps-status">
              {locating
                ? t('field.update.gpsLocating')
                : draft.gps && feature === null
                  ? draft.gps.accuracyM === null
                    ? ''
                    : t('field.update.gpsAccuracy', {
                        accuracy: ltr(Math.round(draft.gps.accuracyM)),
                      })
                  : draft.gps && warnings.gpsDistanceM !== null
                    ? `${t('field.update.gpsDistance', { distance: ltr(warnings.gpsDistanceM.toFixed(1)) })} · ${
                        draft.gps.accuracyM === null
                          ? ''
                          : t('field.update.gpsAccuracy', {
                              accuracy: ltr(Math.round(draft.gps.accuracyM)),
                            })
                      }`
                    : t('field.update.gpsUnavailable')}
            </Text>
            <Button
              variant="secondary"
              label={t('field.update.gpsRetry')}
              onPress={locate}
              busy={locating}
            />
          </>
        ) : null}
        {draft.step === 'photos' ? (
          <>
            {requirements.map((requirement) => {
              const missing = missingPhotos(draft, [requirement])[0];
              return (
                <View
                  key={requirement.key}
                  style={[
                    styles.photoRow,
                    {
                      backgroundColor: theme.surface,
                      borderColor: missing ? theme.border : theme.success,
                    },
                    theme.shadow,
                  ]}
                >
                  <IconBadge
                    name={missing ? 'camera' : 'checkCircle'}
                    tone={missing ? 'warning' : 'success'}
                  />
                  <Text style={{ color: theme.text, flex: 1, fontWeight: '600' }}>
                    {missing
                      ? // The generic requirement of ADR-023 has no name to show (item 29).
                        requirement.key === 'general'
                        ? t('field.update.photoGeneral', { count: ltr(missing.minCount) })
                        : t('field.update.photoRequired', {
                            count: ltr(missing.minCount),
                            key: requirement.key,
                          })
                      : `✓ ${t('field.update.photosComplete')}`}
                  </Text>
                  <PhotoSourceButtons
                    onPick={(source) => void takePhoto(requirement.key, source)}
                    busy={busy}
                    testIdPrefix={`photo-${requirement.key}`}
                  />
                </View>
              );
            })}
            <Pill
              icon="camera"
              tone={draft.photos.length > 0 ? 'success' : 'neutral'}
              label={t('field.update.summaryPhotos', { count: ltr(draft.photos.length) })}
            />
          </>
        ) : null}
        {draft.step === 'review' ? (
          <>
            <Text
              style={[
                styles.review,
                { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border },
              ]}
              testID="review-summary"
            >
              {t(`items.workTypes.${draft.workType ?? 'civil'}`)} ·{' '}
              {t('field.update.summaryLines', { count: ltr(draft.work.length) })} ·{' '}
              {t('field.update.summaryMaterials', { count: ltr(materialCount(draft)) })} ·{' '}
              {t('field.update.summaryPhotos', { count: ltr(draft.photos.length) })}
            </Text>
            <Text style={{ color: theme.text }} testID="review-work-date">
              {t('field.update.workDate.label')}: {ltr(workDate)}
            </Text>
            <ReviewLines draft={draft} catalog={bundle.catalog} />
            {civilOpen ? (
              <Notice text={t('executedPart.civilOpen')} testID="civil-open-review" />
            ) : null}
            {warnings.warnings.map((warning) => (
              <View key={warning} style={[styles.warning, { backgroundColor: theme.warningSoft }]}>
                <Icon name="alert" size={20} color={theme.warning} />
                <Text
                  style={[styles.warningText, { color: theme.text }]}
                  testID={`warning-${warning}`}
                >
                  {t(`field.warnings.${warning}`, {
                    distance: ltr(bundle.settings.gpsWarningDistanceM),
                  })}
                </Text>
              </View>
            ))}
            {warnings.warnings.some((w) => !draft.acknowledged.includes(w)) ? (
              <Button
                variant="secondary"
                icon="check"
                label={t('field.update.acknowledge')}
                onPress={() => setDraft((d) => acknowledge(d, warnings.warnings))}
                testID="acknowledge"
              />
            ) : null}
          </>
        ) : null}
        {shownProblems.map((problem) => (
          <View key={problem} style={[styles.problem, { backgroundColor: theme.dangerSoft }]}>
            <Icon name="alert" size={18} color={theme.danger} />
            <Text
              style={[styles.problemText, { color: theme.danger }]}
              testID={`problem-${problem}`}
            >
              {problem === 'PART_MISSING'
                ? t('executedPart.required')
                : t(`field.problems.${problem}`)}
            </Text>
          </View>
        ))}
      </ScrollView>

      {discard.asking ? (
        <View style={styles.discard}>
          <DiscardConfirm
            guard={discard}
            text={draft.step === 'work' ? t('field.update.discardText') : undefined}
          />
        </View>
      ) : null}
      <View
        style={[
          styles.footer,
          { borderColor: theme.border, backgroundColor: theme.surface },
          theme.shadow,
        ]}
      >
        <Button
          variant="outline"
          grow
          label={stepIndex === 0 ? t('field.update.cancel') : t('field.update.back')}
          onPress={back}
          testID="wizard-back"
        />
        {draft.step === 'review' ? (
          <Button
            grow
            icon="check"
            label={t('field.update.save')}
            onPress={() => void save()}
            busy={busy}
            disabled={!canSave(draft, requirements, warnings.warnings, contractorContext)}
            testID="wizard-save"
          />
        ) : (
          <Button
            grow
            label={t('field.update.next')}
            onPress={() => {
              // What is missing is said now, at the step (item 26).
              if (problems.length > 0) {
                setNextPressedOn((current) => new Set(current).add(draft.step));
                return;
              }
              setDraft((d) => goNext(d, requirements, contractorContext));
            }}
            disabled={
              nextBlocked(problems) ||
              busy ||
              (draft.step === 'work' && (dateInvalid || badQuantities.size > 0))
            }
            testID="wizard-next"
          />
        )}
      </View>
    </View>
  );
}

function ItemCard({
  item,
  overrun,
  draftTotal,
  children,
}: {
  item: CatalogItem;
  overrun: boolean;
  /** What the supervisor typed on this line in this update ('0' when nothing). */
  draftTotal: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  return (
    <View
      style={[
        styles.item,
        { borderColor: overrun ? theme.warning : theme.border, backgroundColor: theme.surface },
        theme.shadow,
      ]}
    >
      <Text style={[styles.itemTitle, { color: theme.text }]}>
        {ltr(item.code)} — {item.description}
      </Text>
      {/* The unit once, on its own line; the quantities below are numbers only (owner trial
          2026-12-07: a Latin unit after a number was shuffled on the iPhone). */}
      <Text style={{ color: theme.muted }} testID={`unit-${item.code}`}>
        {t('items.unit')}: {unitText(item.unit)}
      </Text>
      <Text style={{ color: theme.text }}>
        {t('field.update.recorded', {
          recorded: ltr(item.recordedQuantity),
          quantity: ltr(item.quantity),
        })}
        {overrun ? ' ⚠' : ''}
      </Text>
      {overrun ? (
        <Text style={{ color: theme.warning }} testID={`item-overrun-${item.code}`}>
          {t('field.warnings.ITEM_OVERRUN')}
        </Text>
      ) : null}
      {isZeroQuantity(draftTotal) ? null : (
        <Text style={[styles.itemTitle, { color: theme.text }]} testID={`entered-${item.code}`}>
          {t('field.update.groups.entered', { quantity: ltr(draftTotal) })}
        </Text>
      )}
      {children}
    </View>
  );
}

/**
 * A work item with one stepper per performer: each contractor of the work-order line (name, scope,
 * quantity left) and «الشركة نفسها», always offered. A line is split by raising several steppers.
 */
function WorkItemCard({
  item,
  draft,
  offered,
  hasCabinet,
  showEmpty,
  onMaterials,
  onPorts,
  workDate,
  unsyncedByContractorLine,
  overrun,
  exceeded,
  draftTotal,
  onStep,
  onType,
  onBadQuantity,
  onDimensions,
}: {
  item: CatalogItem;
  draft: UpdateDraft;
  /** ADR-066: what may be recorded under a works line of this item. */
  offered: readonly OfferedMaterial[];
  hasCabinet: boolean;
  /** «التالي» was pressed on the step: a material field still empty is red now (PR 7). */
  showEmpty: boolean;
  onMaterials: (performer: LinePerformer, materials: MaterialDraft[]) => void;
  /** ADR-085: the box's ports in the cabinet typed under the line. */
  onPorts: (performer: LinePerformer, ports: OdfPortDraft[]) => void;
  workDate: string;
  unsyncedByContractorLine: Readonly<Record<string, string>>;
  overrun: boolean;
  /** The contractors of this line whose typed quantity is above what is left of them. */
  exceeded: readonly ContractorOverrun[];
  draftTotal: string;
  onStep: (performer: LinePerformer, delta: number) => void;
  /** A quantity typed in the box between the buttons (item 27). */
  onType: (performer: LinePerformer, quantity: string) => void;
  onBadQuantity: (key: string, bad: boolean) => void;
  onDimensions: (performer: LinePerformer, dimensions: LineDimensions | null) => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const performers: { performer: LinePerformer; title: string; detail: string | null }[] = [
    // ADR-057: a contractor is offered from his registration day on.
    ...item.contractors
      .filter((contractor) => registeredBy(contractor, workDate))
      .map((contractor) => ({
        performer: { kind: 'contractor', contractorLineId: contractor.contractorLineId } as const,
        title: contractor.contractorName,
        detail: `${
          contractor.scope === null
            ? t('field.update.performerWholeLine')
            : t('field.update.performerScope', { scope: contractor.scope })
        } · ${t('field.update.performerLeftQuantity', {
          left: ltr(contractorLeft(contractor, unsyncedByContractorLine)),
        })}`,
      })),
    // ADR-083: on a line its contractors split by scope, the own crew names the part it did.
    ...ownCrewPerformers(item.contractors).map((performer) => ({
      performer,
      title: t('field.update.performerSelf'),
      detail:
        performer.kind === 'self' && performer.scope
          ? t('field.update.performerScope', { scope: performer.scope })
          : null,
    })),
  ];
  return (
    <ItemCard item={item} overrun={overrun} draftTotal={draftTotal}>
      {performers.map(({ performer, title, detail }) => {
        const key = performerKeyOf(performer);
        const over =
          performer.kind === 'contractor'
            ? exceeded.find(
                (overrun) => overrun.contractor.contractorLineId === performer.contractorLineId,
              )
            : undefined;
        return (
          <View
            key={key}
            style={[styles.performer, { borderColor: over ? theme.danger : theme.border }]}
            testID={`work-${item.code}-${key}`}
          >
            <Text style={[styles.itemTitle, { color: theme.text }]}>{title}</Text>
            {detail ? <Text style={{ color: theme.text }}>{detail}</Text> : null}
            {item.needsDimensions ? (
              <DimensionsEditor
                initial={dimensionsOf(draft, item.id, performer)}
                quantity={workQuantity(draft, item.id, performer)}
                unit={item.unit}
                onChange={(dimensions) => onDimensions(performer, dimensions)}
                idPrefix={`work-${item.code}-${key}`}
              />
            ) : (
              <Stepper
                quantity={workQuantity(draft, item.id, performer)}
                onStep={(delta) => onStep(performer, delta)}
                onType={(quantity) => onType(performer, quantity)}
                onBad={(bad) => onBadQuantity(`${item.id}|${key}`, bad)}
                idPrefix={`work-${item.code}-${key}`}
              />
            )}
            {/* At the number being changed, as soon as it goes over (owner trial 2026-12-21). */}
            {over ? (
              <Text
                style={{ color: theme.danger }}
                testID={`contractor-exceeded-${over.contractor.contractorLineId}`}
              >
                {t('field.update.performerExceededQuantity', {
                  name: over.contractor.contractorName,
                  left: ltr(over.left),
                  unit: unitText(item.unit),
                })}
              </Text>
            ) : null}
            {/* The materials go with a works line once it has a quantity (ADR-066). */}
            {isZeroQuantity(workQuantity(draft, item.id, performer)) ? null : (
              <LineMaterials
                idPrefix={`work-${item.code}-${key}`}
                drafts={materialsOfLine(draft, item.id, performer)}
                onChange={(materials) => onMaterials(performer, materials)}
                offered={offered}
                hasCabinet={hasCabinet}
                showEmpty={showEmpty}
                line={{
                  main: mainGroupOf(item),
                  quantity: workQuantity(draft, item.id, performer),
                  needsBox: workLineNeedsBox(draft, performer, item, offered),
                }}
              />
            )}
            {/* ADR-085: only under the box line given whole or its part «لحام البوكس». */}
            {!isZeroQuantity(workQuantity(draft, item.id, performer)) &&
            workLineRecordsPorts(draft, performer, item) ? (
              <OdfPortsEditor
                idPrefix={`work-${item.code}-${key}`}
                drafts={portsOfLine(draft, item.id, performer)}
                onChange={(ports) => onPorts(performer, ports)}
              />
            ) : null}
          </View>
        );
      })}
    </ItemCard>
  );
}

const DIMENSION_FIELDS = [
  { field: 'lengthM', label: 'length' },
  { field: 'widthM', label: 'width' },
  { field: 'depthM', label: 'depth' },
] as const;

/**
 * Length, width and depth of a digging line in metres (ADR-056): a decimal keypad, up to 4
 * decimals, above zero. The quantity under them is the volume, shown and never typed.
 */
function DimensionsEditor({
  initial,
  quantity,
  unit,
  onChange,
  idPrefix,
}: {
  initial: LineDimensions | null;
  quantity: string;
  unit: string;
  onChange: (dimensions: LineDimensions | null) => void;
  idPrefix: string;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [texts, setTexts] = useState({
    lengthM: initial?.lengthM ?? '',
    widthM: initial?.widthM ?? '',
    depthM: initial?.depthM ?? '',
  });
  const invalid = (text: string) =>
    text.trim() !== '' && parseDimensions({ lengthM: text, widthM: '1', depthM: '1' }) === null;
  const edit = (field: (typeof DIMENSION_FIELDS)[number]['field'], text: string) => {
    const next = { ...texts, [field]: text };
    setTexts(next);
    onChange(parseDimensions(next));
  };
  return (
    <View style={styles.dimensions}>
      <Text style={{ color: theme.text, fontSize: typography.size.sm }}>
        {t('field.update.groups.dimensionsHint')}
      </Text>
      <View style={styles.dimensionRow}>
        {DIMENSION_FIELDS.map(({ field, label }) => (
          <View key={field} style={styles.dimensionCell}>
            <Text style={{ color: theme.text }}>{t(`field.update.groups.${label}`)}</Text>
            <TextInput
              value={texts[field]}
              onChangeText={(text) => edit(field, text)}
              keyboardType="decimal-pad"
              inputMode="decimal"
              maxLength={19}
              style={[
                styles.input,
                styles.dimensionInput,
                {
                  color: theme.text,
                  borderColor: invalid(texts[field]) ? theme.danger : theme.border,
                  backgroundColor: theme.surfaceAlt,
                },
              ]}
              testID={`${idPrefix}-${label}`}
            />
          </View>
        ))}
      </View>
      {DIMENSION_FIELDS.some(({ field }) => invalid(texts[field])) ? (
        <Text style={{ color: theme.danger }} testID={`${idPrefix}-dimensions-invalid`}>
          {t('field.update.groups.dimensionsInvalid')}
        </Text>
      ) : null}
      <Text style={[styles.quantity, { color: theme.text }]} testID={`${idPrefix}-qty`}>
        {ltr(quantity)}
      </Text>
      <Text style={{ color: theme.text, fontSize: typography.size.sm }}>
        {t('field.update.groups.volume', { unit: unitText(unit) })}
      </Text>
    </View>
  );
}

/** element › main group › sub group › line (ADR-056) with a way back and a breadcrumb. */
function GroupedItems({
  element,
  groups,
  draft,
  blockedItemIds,
  renderItem,
}: {
  element: ElementKey;
  groups: readonly GroupedLines<CatalogItem>[];
  draft: UpdateDraft;
  /** Lines with something that blocks «التالي»: their groups are marked. */
  blockedItemIds: ReadonlySet<string>;
  renderItem: (item: CatalogItem) => ReactNode;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [path, setPath] = useState<GroupPath>(ROOT_PATH);
  if (groups.length === 0) {
    return (
      <Text style={{ color: theme.text }} testID="groups-empty">
        {t('field.update.groups.noGroups')}
      </Text>
    );
  }
  const view = groupView(groups, path);
  const crumbs = [
    t(`field.update.groups.elements.${element}`),
    ...(view.level === 'main' ? [] : [view.main]),
    ...(view.level === 'lines' ? [view.sub] : []),
  ];
  const entered = (lines: readonly CatalogItem[]) =>
    lines.filter((line) => !isZeroQuantity(enteredQuantity(draft, line.id))).length;
  const groupButton = (kind: 'main' | 'sub', name: string, lines: readonly CatalogItem[]) => {
    const blocked = lines.some((line) => blockedItemIds.has(line.id));
    return (
      <Pressable
        key={`${kind}-${name}`}
        accessibilityRole="button"
        onPress={() =>
          setPath((current) => (kind === 'main' ? openMain(name) : openSub(current, name)))
        }
        style={({ pressed }) => [
          styles.choice,
          {
            borderColor: blocked ? theme.danger : theme.border,
            backgroundColor: theme.surface,
            opacity: pressed ? 0.85 : 1,
          },
          theme.shadow,
        ]}
        testID={`group-${kind}-${name}`}
      >
        <Text style={{ color: theme.text, fontSize: typography.size.lg, fontWeight: '700' }}>
          {name}
        </Text>
        <Text style={{ color: theme.muted }}>
          {t('field.update.groups.lineCount', { count: ltr(lines.length) })}
          {entered(lines) > 0
            ? ` · ${t('field.update.groups.enteredLines', { count: ltr(entered(lines)) })}`
            : ''}
        </Text>
        {blocked ? (
          <Text style={{ color: theme.danger }} testID={`group-problem-${kind}-${name}`}>
            {t('field.update.groups.hasProblem')}
          </Text>
        ) : null}
      </Pressable>
    );
  };
  return (
    <>
      <View style={styles.breadcrumb}>
        {path.main !== null ? (
          <Button
            variant="secondary"
            label={t('field.update.groups.up')}
            onPress={() => setPath(groupBack)}
            testID="group-back"
          />
        ) : null}
        <Text style={{ color: theme.text, flex: 1 }} testID="group-breadcrumb">
          {crumbs.join(' › ')}
        </Text>
      </View>
      {view.level === 'main' ? view.mains.map((m) => groupButton('main', m.name, m.lines)) : null}
      {view.level === 'sub' ? (
        <>
          {view.subs.map((s) => groupButton('sub', s.name, s.lines))}
          {view.direct.map(renderItem)}
        </>
      ) : null}
      {view.level === 'lines' ? view.lines.map(renderItem) : null}
    </>
  );
}

/**
 * The quantity of a works line: typed in the box (decimal keypad, Arabic digits accepted), or
 * stepped with the buttons around it (user test item 27: 70 m took 7 taps of «+10»).
 */
function Stepper({
  quantity,
  onStep,
  onType,
  onBad,
  idPrefix,
}: {
  quantity: string;
  onStep: (delta: number) => void;
  onType: (quantity: string) => void;
  onBad: (bad: boolean) => void;
  idPrefix: string;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [text, setText] = useState(isZeroQuantity(quantity) ? '' : quantity);
  // A button step replaces what is shown; what is being typed stays while it means the same.
  useEffect(() => {
    setText((current) =>
      parseTypedQuantity(current) === quantity ? current : isZeroQuantity(quantity) ? '' : quantity,
    );
  }, [quantity]);
  const bad = parseTypedQuantity(text) === null;
  // Reports this field's state; a line that leaves the screen no longer holds «التالي».
  useEffect(() => {
    onBad(bad);
  }, [bad]);
  useEffect(() => () => onBad(false), []);
  return (
    <View style={styles.block}>
      <View style={styles.stepper}>
        {[-10, -1].map((delta) => (
          <StepButton
            key={delta}
            delta={delta}
            onPress={() => onStep(delta)}
            testID={`${idPrefix}-${delta}`}
          />
        ))}
        <TextInput
          value={text}
          onChangeText={(next) => {
            setText(next);
            const parsed = parseTypedQuantity(next);
            if (parsed !== null) onType(parsed);
          }}
          keyboardType="decimal-pad"
          inputMode="decimal"
          maxLength={19}
          placeholder="0"
          placeholderTextColor={theme.muted}
          accessibilityLabel={t('field.update.quantity')}
          style={[
            styles.quantityInput,
            {
              color: theme.text,
              borderColor: bad ? theme.danger : theme.border,
              backgroundColor: theme.surfaceAlt,
            },
          ]}
          testID={`${idPrefix}-qty`}
        />
        {[1, 10].map((delta) => (
          <StepButton
            key={delta}
            delta={delta}
            onPress={() => onStep(delta)}
            testID={`${idPrefix}-+${delta}`}
          />
        ))}
      </View>
      {bad ? (
        <Text style={{ color: theme.danger }} testID={`${idPrefix}-qty-invalid`}>
          {t('field.correct.problems.QUANTITY_INVALID')}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * What will be saved, line by line (user test item 28: the review showed counts only): the
 * line, who did it, the quantity and the materials under it; then the label and the note.
 */
function ReviewLines({ draft, catalog }: { draft: UpdateDraft; catalog: readonly CatalogItem[] }) {
  const { t } = useI18n();
  const theme = useTheme();
  return (
    <View style={styles.block} testID="review-lines">
      {draft.work.map((line) => {
        const item = catalog.find((candidate) => candidate.id === line.itemId);
        const key = `${line.itemId}|${performerKeyOf(line.performer)}`;
        const contractor =
          line.performer.kind === 'contractor'
            ? item?.contractors.find(
                (candidate) =>
                  line.performer.kind === 'contractor' &&
                  candidate.contractorLineId === line.performer.contractorLineId,
              )
            : undefined;
        const scope = item ? performerScopeOf(line.performer, item.contractors) : null;
        const materials = materialsOfLine(draft, line.itemId, line.performer);
        return (
          <View
            key={key}
            style={[
              styles.reviewLine,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
            testID={`review-line-${item?.code ?? line.itemId}`}
          >
            <Text style={[styles.itemTitle, { color: theme.text }]}>
              {item ? `${ltr(item.code)} — ${item.description}` : ltr(line.itemId)}
            </Text>
            <Text style={{ color: theme.text }}>
              {contractor ? contractor.contractorName : t('field.update.performerSelf')}
              {scope ? ` · ${t('field.update.performerScope', { scope })}` : ''}
            </Text>
            <Text style={{ color: theme.text, fontWeight: '700' }}>
              {t('field.update.reviewQuantity', {
                quantity: ltr(line.quantity),
                unit: unitText(item?.unit ?? ''),
              })}
            </Text>
            {needsPart(draft) ? (
              <Text
                style={{ color: theme.text }}
                testID={`review-part-${item?.code ?? line.itemId}`}
              >
                {t('executedPart.title')}:{' '}
                {partText(t, partOfLine(draft, line.itemId, line.performer))}
              </Text>
            ) : null}
            {materials.length > 0 ? (
              <Text style={{ color: theme.text }}>
                {t('field.update.reviewMaterials')}{' '}
                {materials
                  .map((material) => `${material.name} (${ltr(material.quantity)})`)
                  .join('، ')}
              </Text>
            ) : null}
          </View>
        );
      })}
      {draft.label.trim() ? (
        <Text style={{ color: theme.text }} testID="review-label">
          {t('field.update.label')}: {draft.label.trim()}
        </Text>
      ) : null}
      {draft.note.trim() ? (
        <Text style={{ color: theme.text }} testID="review-note">
          {t('field.update.note')}: {draft.note.trim()}
        </Text>
      ) : null}
    </View>
  );
}

function StepButton({
  delta,
  onPress,
  testID,
}: {
  delta: number;
  onPress: () => void;
  testID: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={delta > 0 ? `+${delta}` : String(delta)}
      onPress={onPress}
      style={({ pressed }) => [
        styles.stepButton,
        {
          borderColor: delta > 0 ? theme.brand : theme.border,
          backgroundColor: delta > 0 ? theme.brandSoft : theme.surfaceAlt,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
      testID={testID}
    >
      <Text
        style={{ color: delta > 0 && !theme.dark ? theme.brand : theme.text, fontWeight: '800' }}
      >
        {ltr(delta > 0 ? `+${delta}` : String(delta))}
      </Text>
    </Pressable>
  );
}

function Choice({
  label,
  selected,
  onPress,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choice,
        styles.choiceRow,
        {
          borderColor: selected ? theme.brand : theme.border,
          backgroundColor: selected ? theme.brandSoft : theme.surface,
          opacity: pressed ? 0.85 : 1,
        },
        theme.shadow,
      ]}
      testID={testID}
    >
      <View style={[styles.radio, { borderColor: selected ? theme.brand : theme.muted }]}>
        {selected ? <View style={[styles.radioDot, { backgroundColor: theme.brand }]} /> : null}
      </View>
      <Text
        style={{
          color: theme.text,
          fontSize: typography.size.lg,
          fontWeight: selected ? '800' : '600',
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function Notice({ text, testID }: { text: string; testID?: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.notice, { backgroundColor: theme.brandSoft }]} testID={testID}>
      <Icon name="alert" size={16} color={theme.dark ? theme.text : theme.brand} />
      <Text style={[styles.noticeText, { color: theme.text }]}>{text}</Text>
    </View>
  );
}

/**
 * ADR-057: «تاريخ الشغل» — today or any earlier day, typed (YYYY-MM-DD) or stepped a day at a time.
 * No later day: the next-day button stops at today.
 */
function WorkDateBar({
  workDate,
  today,
  onPick,
  onInvalid,
}: {
  workDate: string;
  today: string;
  onPick: (day: string) => void;
  onInvalid: (invalid: boolean) => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  // Picked, never typed: the picker stops at today, so the day is always valid.
  useEffect(() => {
    onInvalid(false);
  }, [workDate]);
  const picked = (value: string) => {
    if (value !== '' && value <= today && value !== workDate) onPick(value);
  };
  return (
    <View
      style={[
        styles.item,
        { borderColor: theme.border, backgroundColor: theme.surface },
        theme.shadow,
      ]}
      testID="work-date"
    >
      {/* The date on its own line, readable in full; the day buttons below it. */}
      <DateField
        label={t('field.update.workDate.label')}
        value={workDate}
        onChange={picked}
        max={today}
        testID="work-date-input"
      />
      <View style={styles.stepperRow}>
        <Button
          grow
          variant="secondary"
          label={t('field.update.workDate.previous')}
          onPress={() => onPick(shiftDay(workDate, -1))}
          testID="work-date-previous"
        />
        <Button
          grow
          variant="secondary"
          label={t('field.update.workDate.next')}
          onPress={() => onPick(shiftDay(workDate, 1))}
          disabled={workDate >= today}
          testID="work-date-next"
        />
      </View>
      {workDate !== today ? (
        <Button
          variant="secondary"
          label={t('field.update.workDate.today')}
          onPress={() => onPick(today)}
          testID="work-date-today"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    padding: spacing.lg,
    gap: spacing.sm,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  title: { flex: 1, fontSize: typography.size.xl, fontWeight: '800' },
  stepText: { fontWeight: '600' },
  progress: { flexDirection: 'row', gap: 6 },
  progressStep: { flex: 1, height: 6, borderRadius: 3 },
  body: { padding: spacing.lg, gap: spacing.md },
  label: { fontWeight: '600' },
  input: {
    borderWidth: 1.5,
    borderRadius: 14,
    fontSize: typography.size.md,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.md,
  },
  note: { minHeight: 88, textAlignVertical: 'top' },
  photoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: 18,
    padding: spacing.md,
    flexWrap: 'wrap',
  },
  review: {
    borderWidth: 1,
    borderRadius: 16,
    padding: spacing.lg,
    fontSize: typography.size.md,
    fontWeight: '700',
    overflow: 'hidden',
  },
  warning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: 14,
    padding: spacing.md,
  },
  warningText: { flex: 1, fontWeight: '600' },
  problem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: 12,
    padding: spacing.sm + 2,
  },
  problemText: { flex: 1, fontWeight: '700' },
  discard: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
    padding: spacing.lg,
    borderTopWidth: 1,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
  },
  item: { borderWidth: 1, borderRadius: 18, padding: spacing.lg, gap: spacing.sm },
  itemTitle: { fontWeight: '800' },
  block: { gap: spacing.xs },
  performer: {
    borderTopWidth: 1,
    paddingTop: spacing.sm,
    gap: spacing.xs,
  },
  breadcrumb: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  dimensions: { gap: spacing.xs },
  dimensionRow: { flexDirection: 'row', gap: spacing.sm },
  dimensionCell: { flex: 1, gap: spacing.xs },
  dimensionInput: { textAlign: 'center', writingDirection: 'ltr' },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dateInput: {
    textAlign: 'center',
    writingDirection: 'ltr',
    fontSize: typography.size.lg,
    fontWeight: '700',
  },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, writingDirection: 'ltr' },
  stepButton: {
    minWidth: minTouchTarget,
    minHeight: minTouchTarget,
    borderWidth: 1.5,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quantity: { minWidth: 72, textAlign: 'center', fontSize: typography.size.xl, fontWeight: '800' },
  // What the four buttons leave in the row (86 px on a 360 px phone), never wider than 120.
  quantityInput: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 56,
    maxWidth: 120,
    minHeight: minTouchTarget,
    borderWidth: 1.5,
    borderRadius: 12,
    textAlign: 'center',
    writingDirection: 'ltr',
    // 16 px or more: Safari does not zoom the page when the box is tapped.
    fontSize: typography.size.xl,
    fontWeight: '800',
  },
  reviewLine: { borderWidth: 1, borderRadius: 14, padding: spacing.md, gap: spacing.xs },
  choice: {
    borderWidth: 1.5,
    borderRadius: 16,
    padding: spacing.lg,
    minHeight: minTouchTarget,
    gap: spacing.xs,
  },
  choiceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: { width: 12, height: 12, borderRadius: 6 },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    borderRadius: 12,
    padding: spacing.md,
  },
  noticeText: { flex: 1, fontSize: typography.size.sm, lineHeight: 20 },
});
