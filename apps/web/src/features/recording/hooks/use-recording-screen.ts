'use client';

import { useEffect, useMemo, useState } from 'react';
import { workDayOf, type PhotoRequirement } from '@ftth/shared';
import type { RecordingServices } from '../api/browser-services';
import { elementOfTarget, groupedLinesFor, itemsForActivity, usesGroups } from '../model/group-nav';
import { draftOfEntry, photosOfEntry } from '../model/entry-edit';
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
}

const NO_REQUIREMENTS: PhotoRequirement[] = [{ key: 'general', minCount: 1 }];

/** The whole recording screen as one view model: the bundle, the form, the photos, the outbox. */
export function useRecordingScreen({ projectId, services, identity }: Args) {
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
    elementLabel: feature ? `${feature.type} ${feature.code ?? ''}`.trim() : null,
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

  const addPhotos = async (files: readonly File[], requirementKey: string | null) => {
    // The first photo asks for the position once, so it can go into the watermark.
    const fix = gps.fix ?? (gps.status === 'idle' ? await gps.request() : null);
    await photos.add(files, requirementKey, {
      gps: fix,
      featureType: feature?.type ?? 'planning',
      featureCode: feature?.code ?? null,
      author: identity.displayName,
    });
  };

  const switchDrawing = (action: () => void) => {
    action();
    clearForm();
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
    selectDrawing: (id: string) => switchDrawing(() => source.selectDrawing(id)),
    selectSite: (id: string | null) => switchDrawing(() => source.selectSite(id)),
  };
}

export type RecordingScreenModel = ReturnType<typeof useRecordingScreen>;
