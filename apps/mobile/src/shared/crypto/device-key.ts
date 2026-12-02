import * as Crypto from 'expo-crypto';
import { getSecureValue, setSecureValue } from '../storage/secure-kv';
import { base64ToBytes, bytesToBase64, createVault, KEY_BYTES, type Vault } from './vault';

const KEY_NAME = 'ftth.data_key.v1';

/**
 * The installation's data key lives only in the OS keystore (Android Keystore / iOS Keychain),
 * readable while the phone is unlocked and never copied to another device or backup. Losing it
 * (app uninstalled) makes the local data unreadable, which is the point. The web build keeps it in
 * IndexedDB instead (ADR-072), next to the data: weaker, stated in the ADR.
 */
async function deviceKey(): Promise<Uint8Array> {
  const options = { thisDeviceOnly: true };
  const stored = await getSecureValue(KEY_NAME, options);
  if (stored) {
    const key = base64ToBytes(stored);
    if (key.length === KEY_BYTES) return key;
  }
  const created = Crypto.getRandomBytes(KEY_BYTES);
  await setSecureValue(KEY_NAME, bytesToBase64(created), options);
  return created;
}

let vault: Vault | null = null;

export function deviceVault(): Vault {
  vault ??= createVault(deviceKey, (count) => Crypto.getRandomBytes(count));
  return vault;
}
