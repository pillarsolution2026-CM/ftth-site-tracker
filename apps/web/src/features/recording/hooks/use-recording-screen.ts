'use client';

import { useEffect, useMemo, useState } from 'react';
import { workDayOf, type PhotoRequirement, type WorkType } from '@ftth/shared';
import { useDiscardGuard } from '@/shared/ui/discard-confirm';
import type { RecordingServices } from '../api/browser-services';
import { elementOfTarget, groupedLinesFor, itemsForActivity, usesGroups } from '../model/group-nav';
import { draftOfEntry, photosOfEntry } from '../model/entry-edit';
import type { MapFeature } from '../model/map-model';
import type { OutboxEntry } from '../model/outbox';
import { assignKeys, missingPhotos, photoRequirementsOf } from '../model/photo-model';
import { isDraftDirty, workDateOf } from '../model/recording-draft';
import {
  allAcknowledged,
  computeWarnings,
  recordingProblems,
  unsyncedTotals,
  type Problem,
} from '../model/recording-rules';
import { useGps } from './use-gps';
import { usePhotos } from './use-photos';
import { useRecordingBundle } from './use-recording-bundle';
import { useRecordingDraft } from './use-recording-draft';
import { useRecordingOutbox } from './use-recording-outbox';
import { useRecordingSubmit } from './use-recording-submit';

export interface RecordingIdentity {
  userId: string;
  displayName: string;
}

interface Args {
  projectId: string;
  services: RecordingServices;
  identity: RecordingIdentity;
  /** An element's name as shown (ADR-091), kept with an update waiting in the outbox. */
  nameOf: (feature: MapFeature) => string;
}

const NO_REQUIREMENTS: PhotoRequirement[] = [{ key: 'general', minCount: 1 }];

/** The whole recording screen as one view model: the bundle, the form, the photos, the outbox. */
export function useRecordingScreen({ projectId, services, identity, nameOf }: Args) {
  const source = useRecordingBundle(services.api, projectId);
  const { bundle, features } = source;
  const today = workDayOf(services.now());
  const catalog = useMemo(() => bundle?.catalog ?? [], [bundle]);
  const form = useRecordingDraft(catalog, today);
  const { draft } = form;
  const gps = useGps(services.position);
  const photos = usePhotos({ codec: services.codec, now: services.now, uuid: services.uuid });
  const refresh = source.refresh;
  const outbox = useRecordingOutbox({
    services,
    projectId,
    userId: identity.userId,
    onFinished: () => void refresh(),
  });

  const target = draft.target;
  const feature =
    target?.kind === 'feature'
      ? (features.find((candidate) => candidate.id === target.featureId) ?? null)
      : null;
  const element = bundle
    ? elementOfTarget(draft, feature, source.drawing?.kind ?? 'general')
    : null;
  const items = useMemo(() => itemsForActivity(catalog, draft.workType), [catalog, draft.workType]);
  const groups = useMemo(
    () =>
      bundle && element && usesGroups(bundle) ? groupedLinesFor(bundle, element, items) : null,
    [bundle, element, items],
  );

  const unsynced = useMemo(
    () => unsyncedTotals(outbox.entries, bundle?.serverTime ?? ''),
    [outbox.entries, bundle],
  );
  const requirements = bundle
    ? photoRequirementsOf(bundle.settings, draft.workType)
    : NO_REQUIREMENTS;
  const keys = assignKeys(
    photos.photos.map((photo) => photo.requirementKey),
    requirements,
  );
  const missing = missingPhotos(
    keys.map((requirementKey) => ({ requirementKey })),
    requirements,
  );
  const missingCount = missing.reduce((sum, requirement) => sum + requirement.minCount, 0);

  const warned = bundle
    ? computeWarnings(draft, {
        bundle,
        feature,
        gps: gps.fix,
        unsyncedByItem: unsynced.byItem,
      })
    : { gpsDistanceM: null, warnings: [], overrunItemIds: [] };
  const found: Problem[] = bundle
    ? recordingProblems(draft, {
        bundle,
        feature,
        today,
        unsyncedByContractorLine: unsynced.byContractorLine,
        photoCount: photos.photos.length,
        photosMissing: missingCount,
      })
    : [];
  const accepted = allAcknowledged(draft, warned.warnings);
  const problems: Problem[] = accepted ? found : [...found, { code: 'WARNINGS_NOT_ACCEPTED' }];
  // A save was tried while something blocked it: fields still empty are marked too.
  const [attempted, setAttempted] = useState(false);

  /** The refused entry the form was opened from (removed when its replacement is stored). */
  const [replacingId, setReplacingId] = useState<string | null>(null);

  const clearForm = () => {
    form.reset();
    photos.clear();
    gps.reset();
    setAttempted(false);
    setReplacingId(null);
  };

  const submit = useRecordingSubmit({
    services,
    projectId,
    userId: identity.userId,
    bundle,
    drawingId: source.drawing?.drawingId ?? bundle?.revision?.drawingId ?? null,
    feature,
    elementLabel: feature ? nameOf(feature) : null,
    draft,
    photos: photos.photos,
    requirements,
    gps: gps.fix,
    warnings: warned.warnings,
    outbox,
    onSaved: clearForm,
    replacingId,
    onReplaced: () => setReplacingId(null),
  });

  // A leave-the-page guard while the form holds work that is not saved yet.
  const dirty = isDraftDirty(draft, photos.photos.length);
  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);

  // User test item 40: «تم الحفظ والإرسال» of the last save goes once the next recording is
  // under way, so it is never read as the state of the new one.
  const lastKind = submit.result?.kind ?? null;
  const dismissResult = submit.dismiss;
  useEffect(() => {
    if (dirty && (lastKind === 'sent' || lastKind === 'queued')) dismissResult();
  }, [dirty, lastKind, dismissResult]);

  const addPhotos = async (files: readonly File[], requirementKey: string | null) => {
    // The first photo asks for the position once, so it can go into the watermark.
    const context = async () => ({
      gps: gps.fix ?? (gps.status === 'idle' ? await gps.request() : null),
      featureType: feature?.type ?? 'planning',
      featureCode: feature?.code ?? null,
      author: identity.displayName,
    });
    await photos.add(files, requirementKey, context());
  };

  /**
   * Another drawing or element starts a new recording: the lines go, and so do the photos (their
   * watermark names the old element) and the fix. Asked first when there is something to lose.
   */
  const discard = useDiscardGuard<'drawing' | 'element' | 'activity'>();
  const startOver = (action: () => void, where: 'drawing' | 'element') => {
    const work = draft.lines.length + photos.photos.length + photos.processing > 0;
    if (submit.saving) return;
    discard.guard(
      work,
      () => {
        clearForm();
        action();
      },
      where,
    );
  };

  return {
    source,
    bundle,
    today,
    day: workDateOf(draft, today),
    form,
    draft,
    feature,
    element,
    items,
    groups,
    unsynced,
    gps,
    photos,
    requirements,
    missing,
    missingCount,
    warned,
    problems,
    outbox,
    submit,
    dirty,
    unsupported: services.outbox === null || services.codec === null,
    attempted,
    canSave: problems.length === 0 && photos.processing === 0 && !submit.saving,
    /** The save button: saves when nothing blocks, else marks what is missing. */
    trySave: () => {
      const blocked = problems.length > 0 || photos.processing > 0;
      setAttempted(blocked);
      if (!blocked) void submit.save();
    },
    addPhotos,
    pickFeature: (picked: { id: string; code: string | null }) => {
      if (!source.switching && picked.id !== feature?.id) {
        startOver(() => form.pickFeature(picked), 'element');
      }
    },
    pickPlanning: () => {
      if (!source.switching && target?.kind !== 'planning') startOver(form.pickPlanning, 'element');
    },
    /** Another activity drops the lines of this one: asked first (owner trial 2026-12-21). */
    chooseWorkType: (workType: WorkType) => {
      const drops = draft.workType !== null && draft.workType !== workType;
      discard.guard(
        drops && draft.lines.length > 0,
        () => form.chooseWorkType(workType),
        'activity',
      );
    },
    /** «حذف التعديلات / إلغاء» before typed work is dropped, shown where the user chose. */
    discard,
    /**
     * A refused entry back into an EMPTY form (right drawing picked): a save then carries a new
     * clientOpId and new photo ids, and the entry goes only once the new one is stored.
     */
    openForEdit: (entry: OutboxEntry) => {
      if (dirty || !bundle) return;
      if (entry.drawingId && entry.drawingId !== source.drawing?.drawingId) {
        source.selectDrawing(entry.drawingId);
      }
      form.load(draftOfEntry(entry, bundle));
      photos.load(photosOfEntry(entry));
      setAttempted(false);
      setReplacingId(entry.id);
    },
    canOpenForEdit: !dirty,
    selectDrawing: (id: string) => startOver(() => source.selectDrawing(id), 'drawing'),
    selectSite: (id: string | null) => startOver(() => source.selectSite(id), 'drawing'),
  };
}

export type RecordingScreenModel = ReturnType<typeof useRecordingScreen>;
