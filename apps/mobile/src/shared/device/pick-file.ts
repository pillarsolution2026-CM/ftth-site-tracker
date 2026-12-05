import { readFileBytes } from './files';

/** A file the user picked from the phone's storage (ADR-074 part 5). */
export interface PickedFile {
  name: string;
  /** Bytes, when the system says. */
  size: number | null;
  mimeType: string;
  /** Native: the file's `file://` or `content://` address. */
  uri: string;
  /** Web only: the browser's File. */
  file?: Blob;
}

/** The installed app has no picker module yet (an APK older than ADR-074 part 5). */
export class PickerUnavailableError extends Error {
  constructor() {
    super('Picking a file needs a newer app');
    this.name = 'PickerUnavailableError';
  }
}

interface PickerModule {
  getDocumentAsync(options: { type?: string | string[]; copyToCacheDirectory?: boolean }): Promise<{
    canceled: boolean;
    assets: { name: string; size?: number; mimeType?: string; uri: string }[] | null;
  }>;
}

/** Loaded on first use: an older APK has no native picker, and only this button should fail. */
function picker(): PickerModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-document-picker') as PickerModule;
  } catch {
    return null;
  }
}

/**
 * Opens the system file picker (Files, Drive, Downloads…) and answers the chosen file, or null
 * when the user cancels. `extensions` only filters the answer (Android does not know .dwg / .dxf
 * types): a file with another extension is answered as null with `wrongType`.
 */
export async function pickFile(
  extensions: readonly string[],
): Promise<{ file: PickedFile } | { wrongType: string } | null> {
  const module = picker();
  if (!module) throw new PickerUnavailableError();
  let result: Awaited<ReturnType<PickerModule['getDocumentAsync']>>;
  try {
    result = await module.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  } catch {
    throw new PickerUnavailableError();
  }
  const asset = result.canceled ? undefined : result.assets?.[0];
  if (!asset) return null;
  if (!hasExtension(asset.name, extensions)) return { wrongType: asset.name };
  return {
    file: {
      name: asset.name,
      size: asset.size ?? null,
      mimeType: asset.mimeType ?? 'application/octet-stream',
      uri: asset.uri,
    },
  };
}

export function hasExtension(name: string, extensions: readonly string[]): boolean {
  const lower = name.toLowerCase();
  return extensions.some((extension) => lower.endsWith(`.${extension.toLowerCase()}`));
}

/** Puts the picked file in a multipart form (React Native reads it from its address). */
export function appendPickedFile(form: FormData, field: string, file: PickedFile): void {
  form.append(field, { uri: file.uri, name: file.name, type: file.mimeType } as unknown as Blob);
}

/** The picked file's bytes (read from its address in the app's cache). */
export async function readPickedBytes(file: PickedFile): Promise<Uint8Array> {
  return readFileBytes(file.uri);
}
