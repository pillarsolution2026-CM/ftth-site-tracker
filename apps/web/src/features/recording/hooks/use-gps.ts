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
  const run = useRef(0);
  const pending = useRef<Promise<GpsFix | null> | null>(null);

  const request = useCallback((): Promise<GpsFix | null> => {
    if (pending.current) return pending.current;
    setStatus('locating');
    const mine = run.current;
    const asked = position().then(
      (next) => {
        if (mine !== run.current) return null;
        setFix(next);
        setStatus('ok');
        return next;
      },
      (error: unknown) => {
        if (mine !== run.current) return null;
        setFix(null);
        setStatus(error instanceof GpsError ? error.reason : 'unavailable');
        return null;
      },
    );
    pending.current = asked;
    void asked.finally(() => {
      if (pending.current === asked) pending.current = null;
    });
    return asked;
  }, [position]);

  /** A new recording or another element: a fix taken elsewhere must not be reused (the phone asks per update). */
  const reset = useCallback(() => {
    run.current += 1;
    pending.current = null;
    setFix(null);
    setStatus('idle');
  }, []);

  return { fix, status, request, reset };
}

export type GpsState = ReturnType<typeof useGps>;
