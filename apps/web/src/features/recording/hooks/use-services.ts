'use client';

import { useEffect, useState } from 'react';
import type { RecordingServices } from '../api/browser-services';

/**
 * The browser's services, made once after the first render: they read `indexedDB`, `crypto` and
 * `localStorage`, which do not exist while the page is rendered on the server.
 */
export function useServices(make: () => RecordingServices): RecordingServices | null {
  const [services, setServices] = useState<RecordingServices | null>(null);
  useEffect(() => setServices(make()), [make]);
  return services;
}
