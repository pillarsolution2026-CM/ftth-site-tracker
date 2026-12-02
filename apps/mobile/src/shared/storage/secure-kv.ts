import * as SecureStore from 'expo-secure-store';

/**
 * Small secrets of the installation (tokens, language, device id, data key). On the phone they
 * live in the OS keystore (Android Keystore / iOS Keychain); the web build has its own twin,
 * `secure-kv.web.ts` (ADR-072).
 */
export interface SecureValueOptions {
  /** Readable only while the device is unlocked, never copied to a backup or another device. */
  thisDeviceOnly?: boolean;
}

const optionsOf = (options?: SecureValueOptions): SecureStore.SecureStoreOptions | undefined =>
  options?.thisDeviceOnly
    ? { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }
    : undefined;

export function getSecureValue(key: string, options?: SecureValueOptions): Promise<string | null> {
  return SecureStore.getItemAsync(key, optionsOf(options));
}

export function setSecureValue(
  key: string,
  value: string,
  options?: SecureValueOptions,
): Promise<void> {
  return SecureStore.setItemAsync(key, value, optionsOf(options));
}

export function deleteSecureValue(key: string): Promise<void> {
  return SecureStore.deleteItemAsync(key);
}
