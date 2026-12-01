'use client';

import { useRef, useState } from 'react';
import type { ClientWarning, GpsFix, OfflineBundle, PhotoRequirement } from '@ftth/shared';
import type { Message } from '@/features/installed-materials/model/installed-materials-model';
import type { RecordingServices } from '../api/browser-services';
import type { MapFeature } from '../model/map-model';
import type { OutboxEntry } from '../model/outbox';
import { assignKeys } from '../model/photo-model';
import type { RecordingDraft } from '../model/recording-draft';
import { buildRecordOp } from '../model/recording-rules';
import {
  describeRejection,
  failedMessage,
  waitMessage,
  type RejectionView,
} from '../model/rejection';
import type { FormPhoto } from './use-photos';
import type { RecordingOutboxState } from './use-recording-outbox';

/** What the last save came to. */
export type SubmitResult =
  | { kind: 'sent' }
  /** Kept in this browser; it goes out on the next try (the panel lists it). */
  | { kind: 'queued'; message: Message }
  | { kind: 'rejected'; view: RejectionView }
  /** The push itself failed for good (400, 403, 413…): nothing was recorded, the form is kept. */
  | { kind: 'failed'; message: Message }
  | { kind: 'invalid' }
  | { kind: 'storage' };

interface Args {
  services: RecordingServices;
  projectId: string;
  userId: string;
  bundle: OfflineBundle | null;
  drawingId: string | null;
  feature: MapFeature | null;
  elementLabel: string | null;
  draft: RecordingDraft;
  photos: readonly FormPhoto[];
  requirements: readonly PhotoRequirement[];
  gps: GpsFix | null;
  warnings: readonly ClientWarning[];
  outbox: RecordingOutboxState;
  /** The form starts again on the same drawing (after a save that kept the work safe). */
  onSaved: () => void;
  /** The refused entry this form was opened from; removed once the new entry is stored. */
  replacingId: string | null;
  onReplaced: () => void;
}

/**
 * Save = one operation in the outbox, then pushed and its photos uploaded. A refused save keeps
 * the form and the next save carries a NEW `clientOpId` and NEW photo ids (a refused operation
 * may have consumed its ids); a save cut short keeps its entry, and a retry resends the same.
 */
export function useRecordingSubmit(args: Args) {
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const busy = useRef(false);

  const save = async () => {
    const { services, bundle, drawingId, draft, photos } = args;
    if (busy.current || !services.outbox || !bundle?.revision || !drawingId) return;
    busy.current = true;
    setSaving(true);
    setResult(null);
    try {
      const capturedAt = services.now();
      const keys = assignKeys(
        photos.map((photo) => photo.requirementKey),
        args.requirements,
      );
      let op;
      try {
        op = buildRecordOp({
          draft,
          bundle,
          drawingId,
          feature: args.feature,
          photos: photos.map((photo, i) => ({
            requirementKey: keys[i] ?? 'general',
            sha256: photo.sha256,
            sizeBytes: photo.sizeBytes,
            takenAt: photo.takenAt,
            gps: photo.gps,
          })),
          gps: args.gps,
          clientOpId: services.uuid(),
          capturedAt,
          warnings: args.warnings,
          newId: services.uuid,
        });
      } catch {
        setResult({ kind: 'invalid' });
        return;
      }
      const entry: OutboxEntry = {
        id: op.clientOpId,
        userId: args.userId,
        projectId: args.projectId,
        deviceId: services.deviceId(),
        op,
        photos: op.payload.photos.map((meta, i) => ({
          photoId: meta.photoId,
          bytes: photos[i]?.bytes ?? new ArrayBuffer(0),
          sizeBytes: meta.sizeBytes,
          stored: false,
        })),
        applied: false,
        updateId: null,
        createdAt: capturedAt.toISOString(),
        summary: {
          elementLabel: args.elementLabel,
          workType: op.payload.workType,
          lineCount: op.payload.lines.length,
        },
        attempts: 0,
        lastError: null,
        drawingId,
        refused: null,
      };
      try {
        await services.outbox.put(entry);
        // A refused save opened for editing goes only now, once its replacement is safe.
        if (args.replacingId) {
          await services.outbox.remove(args.userId, args.projectId, args.replacingId);
          args.onReplaced();
        }
      } catch {
        setResult({ kind: 'storage' });
        return;
      }
      await args.outbox.refresh();
      const lineKeys = draft.lines.map((line) => line.key);
      const outcome = await args.outbox.run(entry, { firstSave: true });
      if (outcome === null) return;
      if (outcome.kind === 'rejected') {
        setResult({
          kind: 'rejected',
          view: describeRejection(outcome.code, outcome.details, lineKeys),
        });
        return;
      }
      if (outcome.kind === 'failed' && outcome.phase === 'push') {
        // Not applied and not stored: the form keeps the work, the user sees why.
        setResult({ kind: 'failed', message: failedMessage(outcome.code) });
        return;
      }
      if (outcome.kind === 'done') setResult({ kind: 'sent' });
      else {
        setResult({
          kind: 'queued',
          message:
            outcome.kind === 'waiting' ? waitMessage(outcome.reason) : failedMessage(outcome.code),
        });
      }
      args.onSaved();
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return { saving, result, save, dismiss: () => setResult(null) };
}

export type RecordingSubmitState = ReturnType<typeof useRecordingSubmit>;
