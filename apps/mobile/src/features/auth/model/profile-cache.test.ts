import type { MeResponse } from '@ftth/shared';
import { testRandom } from '../../../shared/crypto/test-random';
import { createVault } from '../../../shared/crypto/vault';
import { createOfflineProfile } from '../../contractor/model/offline-profile';
import { createPortalCache } from '../../contractor/model/portal-cache';
import { createProfileCache, PROFILE_CACHE_FILE, PROFILE_CACHE_MAX_AGE_MS } from './profile-cache';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SUPERVISOR: MeResponse = {
  id: ID(1),
  email: 's@example.com',
  displayName: 'Mona',
  locale: 'ar',
  isAdmin: false,
  contractor: null,
  memberships: [
    { projectId: ID(9), projectName: 'North ring', role: 'supervisor', zoneIds: [], siteIds: [] },
  ],
};
const vault = createVault(async () => new Uint8Array(32).fill(7), testRandom);
const jwt = (sub: string) =>
  `h.${btoa(JSON.stringify({ sub })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}.s`;

function memoryFiles() {
  const files = new Map<string, string>();
  return {
    files,
    api: {
      readText: async (name: string) => files.get(name) ?? null,
      writeText: async (name: string, text: string) => void files.set(name, text),
      deleteText: async (name: string) => void files.delete(name),
    },
  };
}

describe('profile cache for an offline start (ADR-072)', () => {
  it('keeps the profile sealed: no name or project in clear on the device', async () => {
    const { files, api } = memoryFiles();
    await createProfileCache(vault, api, () => 1_000).write(SUPERVISOR);
    const stored = files.get(PROFILE_CACHE_FILE) ?? '';
    expect(stored).not.toContain('Mona');
    expect(stored).not.toContain('North ring');
    expect(await createProfileCache(vault, api, () => 2_000).read()).toEqual(SUPERVISOR);
  });

  it('refuses and wipes a profile older than a week', async () => {
    const { files, api } = memoryFiles();
    await createProfileCache(vault, api, () => 0).write(SUPERVISOR);
    expect(await createProfileCache(vault, api, () => PROFILE_CACHE_MAX_AGE_MS).read()).toEqual(
      SUPERVISOR,
    );
    expect(
      await createProfileCache(vault, api, () => PROFILE_CACHE_MAX_AGE_MS + 1).read(),
    ).toBeNull();
    expect(files.has(PROFILE_CACHE_FILE)).toBe(false);
  });

  it('opens offline for the supervisor of the stored session only', async () => {
    const { files, api } = memoryFiles();
    const portal = createPortalCache(vault, api);
    const profiles = createProfileCache(vault, api);
    await profiles.write(SUPERVISOR);
    expect(await createOfflineProfile(portal, async () => jwt(ID(1)), profiles)()).toEqual(
      SUPERVISOR,
    );
    // Another user's session (or none): the profile is wiped, the user signs in again.
    expect(await createOfflineProfile(portal, async () => jwt(ID(2)), profiles)()).toBeNull();
    expect(files.has(PROFILE_CACHE_FILE)).toBe(false);
    await profiles.write(SUPERVISOR);
    expect(await createOfflineProfile(portal, async () => null, profiles)()).toBeNull();
    expect(files.has(PROFILE_CACHE_FILE)).toBe(false);
  });
});
