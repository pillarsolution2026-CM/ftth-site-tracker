import { MeResponseSchema, type MeResponse } from '@ftth/shared';
import type { Vault } from '../../../shared/crypto/vault';

/**
 * The profile of the last online sign-in, kept so a supervisor's app opens with no network: the
 * phone after a restart in airplane mode, the web build with no signal (ADR-072). It names the
 * user and their projects, so it is sealed with the device key (ADR-025) like the contractor's
 * cache, and wiped on sign-out or when the session ends.
 */
export const PROFILE_CACHE_FILE = 'profile.sealed';

/**
 * TUNABLE: how long a saved profile may open the app offline, from the last time /auth/me
 * answered on this device; the same week as the contractor's cache (portal-cache.ts).
 */
export const PROFILE_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface ProfileCache {
  /** Null when nothing is saved, the file is unreadable or altered, or it is too old (wiped). */
  read(): Promise<MeResponse | null>;
  write(me: MeResponse): Promise<void>;
  clear(): Promise<void>;
}

export interface ProfileCacheFiles {
  readText(name: string): Promise<string | null>;
  writeText(name: string, text: string): Promise<void>;
  deleteText(name: string): Promise<void>;
}

export function createProfileCache(
  vault: Pick<Vault, 'sealText' | 'openText'>,
  files: ProfileCacheFiles,
  now: () => number = Date.now,
): ProfileCache {
  return {
    async read() {
      try {
        const sealed = await files.readText(PROFILE_CACHE_FILE);
        if (!sealed) return null;
        const raw = JSON.parse(await vault.openText(sealed)) as { me?: unknown; savedAt?: unknown };
        const me = MeResponseSchema.safeParse(raw.me);
        const age = now() - Number(raw.savedAt);
        if (!me.success || !(age >= 0 && age <= PROFILE_CACHE_MAX_AGE_MS)) {
          await files.deleteText(PROFILE_CACHE_FILE);
          return null;
        }
        return me.data;
      } catch {
        return null;
      }
    },
    async write(me) {
      const text = JSON.stringify({ me, savedAt: now() });
      await files.writeText(PROFILE_CACHE_FILE, await vault.sealText(text));
    },
    async clear() {
      await files.deleteText(PROFILE_CACHE_FILE);
    },
  };
}
