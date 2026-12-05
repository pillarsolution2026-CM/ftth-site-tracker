/** The web twin (ADR-072, the iPhone web app): the browser's file chooser. */
export interface PickedFile {
  name: string;
  size: number | null;
  mimeType: string;
  uri: string;
  file?: Blob;
}

export class PickerUnavailableError extends Error {
  constructor() {
    super('Picking a file needs a newer app');
    this.name = 'PickerUnavailableError';
  }
}

export function hasExtension(name: string, extensions: readonly string[]): boolean {
  const lower = name.toLowerCase();
  return extensions.some((extension) => lower.endsWith(`.${extension.toLowerCase()}`));
}

export function pickFile(
  extensions: readonly string[],
): Promise<{ file: PickedFile } | { wrongType: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = extensions.map((extension) => `.${extension}`).join(',');
    input.onchange = () => {
      const chosen = input.files?.[0];
      if (!chosen) return resolve(null);
      if (!hasExtension(chosen.name, extensions)) return resolve({ wrongType: chosen.name });
      resolve({
        file: {
          name: chosen.name,
          size: chosen.size,
          mimeType: chosen.type || 'application/octet-stream',
          uri: '',
          file: chosen,
        },
      });
    };
    input.click();
  });
}

export function appendPickedFile(form: FormData, field: string, file: PickedFile): void {
  if (file.file) form.append(field, file.file, file.name);
}

/** The picked file's bytes (the browser's File). */
export async function readPickedBytes(file: PickedFile): Promise<Uint8Array> {
  if (!file.file) throw new Error('No file');
  return new Uint8Array(await file.file.arrayBuffer());
}
