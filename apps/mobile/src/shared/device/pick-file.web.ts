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

/** File types Safari on the iPhone maps to a kind it knows. */
const KNOWN_TO_IPHONE = new Set(['pdf', 'xlsx', 'xls', 'docx', 'doc', 'csv', 'jpg', 'jpeg', 'png']);

/**
 * The chooser's filter. A type the iPhone does not know (.dwg, .dxf, .kml, .kmz) may leave those
 * files grey in «Files», so nothing could be picked: the chooser then shows every file and the
 * extension is checked after picking, as on Android (a wrong one is answered as `wrongType`).
 */
export function acceptFor(extensions: readonly string[]): string {
  return extensions.every((extension) => KNOWN_TO_IPHONE.has(extension.toLowerCase()))
    ? extensions.map((extension) => `.${extension}`).join(',')
    : '';
}

export function pickFile(
  extensions: readonly string[],
): Promise<{ file: PickedFile } | { wrongType: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = acceptFor(extensions);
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
