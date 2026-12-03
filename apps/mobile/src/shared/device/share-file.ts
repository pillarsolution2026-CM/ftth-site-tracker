import { File, Paths } from 'expo-file-system';

/** The installed app has no share module yet (an APK older than ADR-074 part 2-B). */
export class ShareUnavailableError extends Error {
  constructor() {
    super('Sharing needs a newer app');
    this.name = 'ShareUnavailableError';
  }
}

interface SharingModule {
  isAvailableAsync(): Promise<boolean>;
  shareAsync(url: string, options?: { mimeType?: string; dialogTitle?: string }): Promise<void>;
}

/**
 * Loaded on first use, not at import: an older APK has no native share module, and importing it
 * there would break the whole screen instead of this one button.
 */
function sharing(): SharingModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-sharing') as SharingModule;
  } catch {
    return null;
  }
}

/**
 * Saves a downloaded file in the app's cache and opens the system share sheet (WhatsApp, Drive,
 * mail, «حفظ في الملفات»…). ADR-074 part 2-B.
 */
export async function shareFile(name: string, bytes: Uint8Array, mimeType: string): Promise<void> {
  const module = sharing();
  if (!module || !(await module.isAvailableAsync().catch(() => false))) {
    throw new ShareUnavailableError();
  }
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(bytes);
  await module.shareAsync(file.uri, { mimeType, dialogTitle: name });
}
