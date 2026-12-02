/**
 * The API address of the web build (ADR-072): the build's `EXPO_PUBLIC_API_URL` when set, else the
 * API host next to the page — `https://api.<host>` (staging.ftthtracker… → api.staging.ftthtracker…),
 * or port 3001 of a local machine. One web image then serves staging and production.
 */
export function webApiUrl(
  configured: string | undefined,
  location: { protocol: string; hostname: string; host: string },
): string {
  const fromBuild = configured?.trim();
  if (fromBuild) return fromBuild.replace(/\/+$/, '');
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    return `${location.protocol}//${location.hostname}:3001`;
  }
  return `https://api.${location.host}`;
}
