'use client';

import { useCallback, useRef, useState } from 'react';
import type { GpsFix } from '@ftth/shared';
import { GpsError, type GpsFailure, type RecordingServices } from '../api/browser-services';

export type GpsStatus = 'idle' | 'locating' | 'ok' | GpsFailure;

/**
 * The browser's position (ADR-067): asked by a button and once when the first photo is added.
 * A refusal or no GPS is a warning the user accepts before saving (`GPS_UNAVAILABLE`), not a block.
 */
export function useGps(position: RecordingServices['position']) {
  const [fix, setFix] = useState<GpsFix | null>(null);
  const [status, setStatus] = useState<GpsStatus>('idle');
  const pending = useRef<Promise<GpsFix | null> | null>(null);

  const request = useCallback((): Promise<GpsFix | null> => {
    if (pending.current) return pending.current;
    setStatus('locating');
    const run = position().then(
      (next) => {
        setFix(next);
        setStatus('ok');
        return next;
      },
      (error: unknown) => {
        setFix(null);
        setStatus(error instanceof GpsError ? error.reason : 'unavailable');
        return null;
      },
    );
    pending.current = run;
    void run.finally(() => {
      pending.current = null;
    });
    return run;
  }, [position]);

  return { fix, status, request };
}

export type GpsState = ReturnType<typeof useGps>;
