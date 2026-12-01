'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Message } from '@/features/installed-materials/model/installed-materials-model';
import type { RecordingServices } from '../api/browser-services';
import type { OutboxEntry } from '../model/outbox';
import { describeRejection, failedMessage, waitMessage } from '../model/rejection';
import { discardKind, runEntry, type EntryOutcome } from '../model/submit-engine';

interface Args {
  services: RecordingServices;
  projectId: string;
  userId: string;
  /** An entry finished for good (sent or refused): the quantities left changed. */
  onFinished: () => void;
}

/** What a run that did not finish says to the user (null: it finished). */
export function outcomeMessage(outcome: EntryOutcome): Message | null {
  switch (outcome.kind) {
    case 'done':
      return null;
    case 'waiting':
      return waitMessage(outcome.reason);
    case 'failed':
      return failedMessage(outcome.code);
    case 'rejected':
      return describeRejection(outcome.code, outcome.details, []).message;
  }
}

/** The unfinished entries of this user and project, and the ways to send or drop them. */
export function useRecordingOutbox({ services, projectId, userId, onFinished }: Args) {
  const { outbox, api } = services;
  const [entries, setEntries] = useState<OutboxEntry[]>([]);
  const [notes, setNotes] = useState<Record<string, Message>>({});
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const running = useRef(new Set<string>());

  const refresh = useCallback(async () => {
    if (!outbox) return;
    try {
      setEntries(await outbox.list(userId, projectId));
    } catch {
      setEntries([]);
    }
  }, [outbox, userId, projectId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Runs one entry; a second call for the same entry while it runs does nothing. */
  const run = useCallback(
    async (
      entry: OutboxEntry,
      options: { firstSave?: boolean } = {},
    ): Promise<EntryOutcome | null> => {
      if (!outbox || running.current.has(entry.id)) return null;
      running.current.add(entry.id);
      setBusy(new Set(running.current));
      try {
        const outcome = await runEntry(entry, {
          transport: api,
          store: outbox,
          firstSave: options.firstSave === true,
        });
        const message = outcomeMessage(outcome);
        setNotes((current) => {
          const others = Object.fromEntries(
            Object.entries(current).filter(([id]) => id !== entry.id),
          );
          return message ? { ...others, [entry.id]: message } : others;
        });
        if (outcome.kind === 'done' || outcome.kind === 'rejected') onFinished();
        return outcome;
      } finally {
        running.current.delete(entry.id);
        setBusy(new Set(running.current));
        await refresh();
      }
    },
    [outbox, api, onFinished, refresh],
  );

  /**
   * An unapplied entry may be dropped; an applied one only when its photo was given up (the work
   * is recorded and that photo stays missing).
   */
  const discard = useCallback(
    async (entry: OutboxEntry) => {
      if (!outbox || discardKind(entry) === null) return;
      await outbox.remove(entry.userId, entry.projectId, entry.id);
      await refresh();
    },
    [outbox, refresh],
  );

  return {
    entries,
    notes,
    busy,
    refresh,
    run,
    /** A retry from the panel: a refusal keeps the entry (the form may be cleared already). */
    retry: (entry: OutboxEntry) => run(entry),
    discard,
  };
}

export type RecordingOutboxState = ReturnType<typeof useRecordingOutbox>;
