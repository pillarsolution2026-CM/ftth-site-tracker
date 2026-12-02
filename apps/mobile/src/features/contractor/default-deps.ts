import { deviceVault } from '../../shared/crypto/device-key';
import { deleteText, readText, writeText } from '../../shared/device/files';
import { authApi } from '../auth/api/default-api';
import { createProfileCache } from '../auth/model/profile-cache';
import { createOfflineProfile } from './model/offline-profile';
import { createPortalCache } from './model/portal-cache';

/** Production wiring: the sealed cache in the app's document directory, the real API. */
export const portalCache = createPortalCache(
  {
    sealText: (plain) => deviceVault().sealText(plain),
    openText: (sealed) => deviceVault().openText(sealed),
  },
  { readText, writeText, deleteText },
);
/** The last online profile of any user, sealed, for an offline start (ADR-072). */
export const profileCache = createProfileCache(
  {
    sealText: (plain) => deviceVault().sealText(plain),
    openText: (sealed) => deviceVault().openText(sealed),
  },
  { readText, writeText, deleteText },
);
export const portalApi = authApi;
/** Everything kept for the signed-in user: wiped on sign-out and when the session ends. */
export const clearPortalCache = async () => {
  await Promise.all([portalCache.clear(), profileCache.clear()]);
};
export const offlineProfile = createOfflineProfile(
  portalCache,
  () => authApi.accessToken(),
  profileCache,
);
export const rememberProfile = (me: Parameters<typeof profileCache.write>[0]) =>
  profileCache.write(me);
