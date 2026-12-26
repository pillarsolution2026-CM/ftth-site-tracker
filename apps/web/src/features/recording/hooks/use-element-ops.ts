'use client';

import { useCallback, useRef, useState } from 'react';
import type { SyncOp } from '@ftth/shared';
import type { Message } from '@/features/installed-materials/model/installed-materials-model';
import type { RecordingServices } from '../api/browser-services';
import { sendOp, type SendOutcome } from '../model/element-ops';
import { describeRejection, failedMessage, waitMessage } from '../model/rejection';

/** What the last «خلص» or data change came to, for the notice under its buttons. */
export type ElementOpResult =
  | { kind: 'sent' }
  /** The connection is lost: the same operation is sent again by «retry», with the same id. */
  | { kind: 'waiting'; message: Message }
  | { kind: 'rejected'; message: Message };

interface Args {
  services: RecordingServices;
  projectId: string;
  userId: string;
  /** The server took the operation: the state of the drawing changed. */
  onSent: () => void;
}

export const messageOfOutcome = (outcome: Exclude<SendOutcome, { kind: 'done' }>): Message =>
  outcome.kind === 'waiting'
    ? waitMessage(outcome.reason)
    : outcome.kind === 'rejected'
      ? describeRejection(outcome.code, outcome.details, []).message
      : failedMessage(outcome.code);

/**
 * Sends «خلص» and data changes of one element through the same push client as the recordings.
 * An operation that did not reach the server is kept with its `clientOpId` until it is taken or
 * refused, so «إعادة المحاولة» is an idempotent resend (it lives while the page is open).
 */
export function useElementOps({ services, projectId, userId, onSent }: Args) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ElementOpResult | null>(null);
  /** Which operation the result is about: a tick or a data change. */
  const [lastKind, setLastKind] = useState<SyncOp['kind'] | null>(null);
  const waiting = useRef<SyncOp | null>(null);
  const running = useRef(false);

  const run = useCallback(
    async (op: SyncOp): Promise<boolean> => {
      if (running.current) return false;
      running.current = true;
      setBusy(true);
      setLastKind(op.kind);
      try {
        const outcome = await sendOp(services.api, {
          projectId,
          deviceId: services.deviceId(),
          userId,
          op,
        });
        if (outcome.kind === 'done') {
          waiting.current = null;
          setResult({ kind: 'sent' });
          onSent();
          return true;
        }
        const message = messageOfOutcome(outcome);
        if (outcome.kind === 'waiting') {
          waiting.current = op;
          setResult({ kind: 'waiting', message });
        } else {
          waiting.current = null;
          setResult({ kind: 'rejected', message });
        }
        return false;
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
    [services, projectId, userId, onSent],
  );

  return {
    busy,
    result,
    lastKind,
    send: run,
    /** The operation that is waiting for the connection, sent again as it is. */
    retry: () => (waiting.current ? run(waiting.current) : Promise.resolve(false)),
    canRetry: result?.kind === 'waiting',
    /** An operation that could not even be built (a value the contract refuses). */
    invalid: () => {
      waiting.current = null;
      setResult({ kind: 'rejected', message: failedMessage('VALIDATION_FAILED') });
    },
    clear: () => {
      waiting.current = null;
      setResult(null);
    },
  };
}

export type ElementOpsState = ReturnType<typeof useElementOps>;
