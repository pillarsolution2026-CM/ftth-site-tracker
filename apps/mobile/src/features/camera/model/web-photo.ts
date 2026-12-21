/**
 * Browser pieces of the photo pipeline (ADR-072). The phone takes the picture with expo-image-picker
 * and burns the watermark with view-shot; the browser opens its camera through a file input and
 * draws the same watermark on a canvas.
 */

/** How long after the page gets focus back with no file we take the picker as cancelled. */
const CANCEL_GRACE_MS = 4_000;

/**
 * Opens the camera (`camera`) or the photo library / file chooser (`library`: no `capture`
 * attribute, so Safari offers Photo Library / Choose File). Must be called in the tap handler
 * before any `await`: Safari opens a picker only from a user gesture.
 */
export function pickImageFile(
  source: 'camera' | 'library' = 'camera',
  doc: Document = document,
  win: Window = window,
): Promise<File | null> {
  const input = doc.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  if (source === 'camera') input.setAttribute('capture', 'environment');
  input.style.position = 'fixed';
  input.style.left = '-10000px';
  doc.body.appendChild(input);

  return new Promise<File | null>((resolve) => {
    let done = false;
    const finish = (file: File | null) => {
      if (done) return;
      done = true;
      win.removeEventListener('focus', onFocus);
      input.remove();
      resolve(file);
    };
    const onFocus = () => win.setTimeout(() => finish(input.files?.[0] ?? null), CANCEL_GRACE_MS);
    input.addEventListener('change', () => finish(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => finish(null));
    win.addEventListener('focus', onFocus);
    input.click();
  });
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('The photo could not be read'));
    };
    image.src = url;
  });
}

/** Same look as the phone's composer: a dark band at the bottom, 34 px bold white lines, LTR. */
export const WATERMARK_STYLE = {
  padding: 16,
  fontSize: 34,
  lineHeight: 41,
  band: 'rgba(0,0,0,0.55)',
  text: '#FFFFFF',
} as const;

/**
 * Resizes the picture to `size` (browsers already apply the EXIF rotation when they draw an image),
 * burns the watermark lines and returns the JPEG bytes at `quality` (0–1).
 */
export async function composeWatermarkedJpeg(
  file: Blob,
  size: { width: number; height: number },
  lines: string[],
  quality: number,
  doc: Document = document,
): Promise<Uint8Array<ArrayBuffer>> {
  const image = await loadImage(file);
  const canvas = doc.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas on this browser');
  context.drawImage(image, 0, 0, size.width, size.height);

  const { padding, fontSize, lineHeight } = WATERMARK_STYLE;
  const bandHeight = padding * 2 + lineHeight * lines.length;
  context.fillStyle = WATERMARK_STYLE.band;
  context.fillRect(0, size.height - bandHeight, size.width, bandHeight);
  context.fillStyle = WATERMARK_STYLE.text;
  context.font = `700 ${fontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  context.textBaseline = 'top';
  context.direction = 'ltr';
  context.textAlign = 'left';
  lines.forEach((line, index) => {
    const y = size.height - bandHeight + padding + index * lineHeight + (lineHeight - fontSize) / 2;
    context.fillText(line, padding, y, size.width - padding * 2);
  });

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error('The photo could not be saved'))),
      'image/jpeg',
      quality,
    ),
  );
  return new Uint8Array(await blob.arrayBuffer());
}

/** Natural size of a picture, after the browser's EXIF rotation. */
export async function imageSize(file: Blob): Promise<{ width: number; height: number }> {
  const image = await loadImage(file);
  return { width: image.naturalWidth, height: image.naturalHeight };
}
