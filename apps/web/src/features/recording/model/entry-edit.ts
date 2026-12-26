import type { OfflineBundle, RecordedMaterial } from '@ftth/shared';
import type { MaterialDraft } from '@/features/installed-materials/model/installed-materials-model';
import type { OutboxEntry } from './outbox';
import type { ProcessedPhoto } from './photo-model';
import { emptyDraft, lineKeyOf, type DraftLine, type RecordingDraft } from './recording-draft';

const NO_DIMENSIONS = { lengthM: '', widthM: '', depthM: '' };

function materialDraft(
  material: RecordedMaterial,
  index: number,
  offered: OfflineBundle['materials'],
): MaterialDraft {
  const found = offered?.find((candidate) => candidate.name === material.name);
  const { details } = material;
  return {
    key: `edit-${index}`,
    id: null,
    name: material.name,
    unit: found?.unit ?? '',
    kind: found?.state.kind ?? null,
    main: found?.state.main ?? '',
    quantity: material.quantity,
    drumStart: details.drumStart ?? '',
    drumEnd: details.drumEnd ?? '',
    bundleNo: details.bundleNo === null ? '' : String(details.bundleNo),
    tubeColour: details.tubeColour ?? '',
    address: details.address ?? '',
  };
}

/**
 * A refused entry opened for editing: its operation back as the form's draft. Warnings are asked
 * again and the saved ids are not kept (a save carries a new clientOpId and new photo ids).
 */
export function draftOfEntry(
  entry: Pick<OutboxEntry, 'op'>,
  bundle: Pick<OfflineBundle, 'materials'>,
): RecordingDraft {
  const payload = entry.op.payload;
  const lines: DraftLine[] = payload.lines
    .filter((line) => line.role === 'work' && line.performer !== null)
    .map((line) => {
      const performer = line.performer ?? { kind: 'self' as const };
      return {
        key: lineKeyOf(line.workOrderItemId, performer),
        itemId: line.workOrderItemId,
        performer,
        quantity: line.quantity,
        dimensions: line.dimensions ?? NO_DIMENSIONS,
        materials: (line.materials ?? []).map((m, i) => materialDraft(m, i, bundle.materials)),
        ...(line.part ? { ownPart: true, part: line.part } : {}),
      };
    });
  return {
    ...emptyDraft(payload.workDate),
    target:
      payload.featureId === null
        ? { kind: 'planning' }
        : { kind: 'feature', featureId: payload.featureId },
    workType: payload.workType,
    lines,
    label: payload.label ?? '',
    note: payload.note ?? '',
  };
}

/** The entry's photos as the form holds them (the very bytes that were hashed). */
export function photosOfEntry(
  entry: Pick<OutboxEntry, 'op' | 'photos'>,
): (ProcessedPhoto & { requirementKey: string })[] {
  return entry.op.payload.photos.flatMap((meta, i) => {
    const stored = entry.photos[i];
    if (!stored) return [];
    return [
      {
        bytes: stored.bytes,
        blob: new Blob([stored.bytes], { type: 'image/jpeg' }),
        sha256: meta.sha256,
        sizeBytes: meta.sizeBytes,
        takenAt: meta.takenAt,
        gps: meta.gps,
        requirementKey: meta.requirementKey,
      },
    ];
  });
}
