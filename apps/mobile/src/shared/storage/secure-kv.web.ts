import { idbStore } from '../web/idb';

/**
 * The web twin of the keystore (ADR-072): the browser has no keystore, so the values live in
 * IndexedDB of this site. Weaker than the phone: anyone holding the unlocked browser can read
 * them. The phone's `thisDeviceOnly` option has no meaning here.
 */
const store = () => idbStore('secure');

export async function getSecureValue(key: string): Promise<string | null> {
  const value = await store().get<string>(key);
  return typeof value === 'string' ? value : null;
}

export function setSecureValue(key: string, value: string): Promise<void> {
  return store().set(key, value);
}

export function deleteSecureValue(key: string): Promise<void> {
  return store().delete(key);
}
