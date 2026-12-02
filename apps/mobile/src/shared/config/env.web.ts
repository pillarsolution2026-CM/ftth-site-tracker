import { webApiUrl } from './api-url';

/** Base URL of the API for the web build (ADR-072); `env.ts` is the phone's. */
export const API_URL: string = requireHttpsOutsideDev(
  webApiUrl(process.env.EXPO_PUBLIC_API_URL, window.location),
  typeof __DEV__ === 'boolean' ? __DEV__ : true,
);

/** Same rule as the phone, except the local machine (a developer's own API over http). */
export function requireHttpsOutsideDev(url: string, dev: boolean): string {
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url);
  if (!dev && !local && !url.startsWith('https://')) {
    throw new Error('The API must use https outside a local machine');
  }
  return url;
}
