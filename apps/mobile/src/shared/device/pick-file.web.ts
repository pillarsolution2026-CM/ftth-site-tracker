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

/** How long after the page gets focus back with no file we take the chooser as closed. */
const CANCEL_GRACE_MS = 4_000;

type PickAnswer = { file: PickedFile } | { wrongType: string } | null;

function answerFor(chosen: File | undefined, extensions: readonly string[]): PickAnswer {
  if (!chosen) return null;
  if (!hasExtension(chosen.name, extensions)) return { wrongType: chosen.name };
  return {
    file: {
      name: chosen.name,
      size: chosen.size,
      mimeType: chosen.type || 'application/octet-stream',
      uri: '',
      file: chosen,
    },
  };
}

/**
 * Opens the browser's chooser. Must be called in the tap handler before any `await`: Safari opens
 * it only from a user gesture. Closing the chooser with no file answers `null`, so the button that
 * opened it stops waiting: the `cancel` event where the browser sends it, else the page getting
 * focus back with no file after a grace time (the same way as the camera, `pickImageFile`).
 */
export function pickFile(
  extensions: readonly string[],
  doc: Document = document,
  win: Window = window,
): Promise<PickAnswer> {
  const input = doc.createElement('input');
  input.type = 'file';
  input.accept = acceptFor(extensions);
  input.style.position = 'fixed';
  input.style.left = '-10000px';
  doc.body.appendChild(input);

  return new Promise<PickAnswer>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      win.removeEventListener('focus', onFocus);
      input.remove();
      resolve(answerFor(input.files?.[0], extensions));
    };
    const onFocus = () => win.setTimeout(finish, CANCEL_GRACE_MS);
    input.addEventListener('change', finish);
    input.addEventListener('cancel', finish);
    win.addEventListener('focus', onFocus);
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
