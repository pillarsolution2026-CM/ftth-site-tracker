const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILES = new Set(['certificate.xlsx', 'certificate.pdf']);

/**
 * The contractor-portal calls the BFF exposes (all GET): `/api/contractor/me` → `/contractor/me`
 * and, ADR-063 part 6, his own certificates: `me/certificates`, `me/certificates/:id` and
 * `me/certificates/:id/certificate.{xlsx|pdf}`.
 */
export function contractorUpstreamPath(segments: readonly string[]): string | null {
  const [me, resource, id, file] = segments;
  if (me !== 'me') return null;
  if (segments.length === 1) return '/contractor/me';
  if (resource !== 'certificates') return null;
  if (segments.length === 2) return '/contractor/me/certificates';
  if (id === undefined || !UUID.test(id)) return null;
  if (segments.length === 3) return `/contractor/me/certificates/${id}`;
  if (segments.length === 4 && file !== undefined && FILES.has(file)) {
    return `/contractor/me/certificates/${id}/${file}`;
  }
  return null;
}
