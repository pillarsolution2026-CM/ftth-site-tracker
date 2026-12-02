import type { MeResponse } from '@ftth/shared';
import { base64ToBytes } from '../../../shared/crypto/vault';
import type { ProfileCache } from '../../auth/model/profile-cache';
import type { PortalCache } from './portal-cache';

/** The `sub` (user id) of a JWT, read without verifying: only a local consistency check. */
export function tokenSubject(token: string | null): string | null {
  try {
    const payload = token?.split('.')[1];
    if (!payload) return null;
    const json = new TextDecoder().decode(
      base64ToBytes(payload.replace(/-/g, '+').replace(/_/g, '/')),
    );
    const sub = (JSON.parse(json) as { sub?: unknown }).sub;
    return typeof sub === 'string' ? sub : null;
  } catch {
    return null;
  }
}

/**
 * The saved profile for an offline start, only when it is fresh (each cache enforces its age) and
 * belongs to the user of the stored session; anything else is wiped and the user signs in again.
 * The contractor's snapshot first (ADR-053), then the profile any user's last online start left
 * (ADR-072: a supervisor opens offline too).
 */
export function createOfflineProfile(
  cache: PortalCache,
  accessToken: () => Promise<string | null>,
  profiles?: Pick<ProfileCache, 'read' | 'clear'>,
) {
  return async (): Promise<MeResponse | null> => {
    const subject = tokenSubject(await accessToken());
    const saved = await cache.read();
    if (saved) {
      if (subject === saved.me.id) return saved.me;
      await cache.clear();
    }
    const profile = await profiles?.read();
    if (!profile) return null;
    if (subject !== profile.id) {
      await profiles?.clear();
      return null;
    }
    return profile;
  };
}
