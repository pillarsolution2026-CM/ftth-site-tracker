import { pickImageFile } from './web-photo';

interface FakeInput {
  type: string;
  accept: string;
  attrs: Record<string, string>;
  style: Record<string, string>;
  files: File[] | null;
  listeners: Record<string, () => void>;
  setAttribute(name: string, value: string): void;
  addEventListener(name: string, fn: () => void): void;
  click(): void;
  remove(): void;
}

function fakeDocument() {
  const input: FakeInput = {
    type: '',
    accept: '',
    attrs: {},
    style: {},
    files: null,
    listeners: {},
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
    addEventListener(name, fn) {
      this.listeners[name] = fn;
    },
    click: jest.fn(),
    remove: jest.fn(),
  };
  const doc = {
    createElement: () => input,
    body: { appendChild: jest.fn() },
  } as unknown as Document;
  const win = {
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    setTimeout: (fn: () => void) => setTimeout(fn, 0),
  } as unknown as Window;
  return { input, doc, win };
}

describe('pickImageFile', () => {
  it('opens the camera by default (capture attribute set)', async () => {
    const { input, doc, win } = fakeDocument();
    const result = pickImageFile('camera', doc, win);
    expect(input.attrs.capture).toBe('environment');
    expect(input.accept).toBe('image/*');
    expect(input.click).toHaveBeenCalled();
    input.listeners.cancel?.();
    await expect(result).resolves.toBeNull();
  });

  it('opens the photo library without the capture attribute', async () => {
    const { input, doc, win } = fakeDocument();
    const result = pickImageFile('library', doc, win);
    expect(input.attrs.capture).toBeUndefined();
    expect(input.accept).toBe('image/*');
    const file = new File([new Uint8Array([1])], 'a.jpg', { type: 'image/jpeg' });
    input.files = [file];
    input.listeners.change?.();
    await expect(result).resolves.toBe(file);
    expect(input.remove).toHaveBeenCalled();
  });

  it('answers null when the library picker is closed (cancel event)', async () => {
    const { input, doc, win } = fakeDocument();
    const result = pickImageFile('library', doc, win);
    input.listeners.cancel?.();
    await expect(result).resolves.toBeNull();
  });
});
