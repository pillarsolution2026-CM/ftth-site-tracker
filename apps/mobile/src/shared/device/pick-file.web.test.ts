import { acceptFor, pickFile } from './pick-file.web';

describe('the iPhone file chooser filter (ADR-072)', () => {
  it('filters by the types the iPhone knows', () => {
    expect(acceptFor(['xlsx'])).toBe('.xlsx');
    expect(acceptFor(['docx'])).toBe('.docx');
    expect(acceptFor(['pdf'])).toBe('.pdf');
  });

  it('shows every file for drawings and KML / KMZ, which the iPhone may grey out', () => {
    expect(acceptFor(['dwg', 'dxf'])).toBe('');
    expect(acceptFor(['kml', 'kmz'])).toBe('');
    expect(acceptFor(['xlsx', 'dwg'])).toBe('');
  });
});

/** A stand-in for the page: the hidden input, the window's focus and its timers. */
function fakePage() {
  const inputListeners = new Map<string, () => void>();
  const windowListeners = new Map<string, () => void>();
  const timers: (() => void)[] = [];
  const input = {
    type: '',
    accept: '',
    style: {} as Record<string, string>,
    files: null as { name: string; size: number; type: string }[] | null,
    clicked: false,
    removed: false,
    addEventListener(name: string, listener: () => void) {
      inputListeners.set(name, listener);
    },
    click() {
      this.clicked = true;
    },
    remove() {
      this.removed = true;
    },
  };
  const appended: unknown[] = [];
  const doc = {
    createElement: () => input,
    body: { appendChild: (node: unknown) => appended.push(node) },
  } as unknown as Document;
  const win = {
    addEventListener: (name: string, listener: () => void) => windowListeners.set(name, listener),
    removeEventListener: (name: string) => windowListeners.delete(name),
    setTimeout: (callback: () => void) => {
      timers.push(callback);
      return 0;
    },
  } as unknown as Window;
  return {
    input,
    doc,
    win,
    appended,
    fire: (name: string) => inputListeners.get(name)?.(),
    focusBack: () => windowListeners.get('focus')?.(),
    runTimers: () => timers.splice(0).forEach((callback) => callback()),
  };
}

describe('pickFile on the iPhone web app (ADR-072)', () => {
  it('opens the chooser on a hidden input placed in the page', () => {
    const page = fakePage();
    void pickFile(['xlsx'], page.doc, page.win);
    expect(page.input.type).toBe('file');
    expect(page.input.accept).toBe('.xlsx');
    expect(page.appended).toEqual([page.input]);
    expect(page.input.clicked).toBe(true);
  });

  it('answers the picked file', async () => {
    const page = fakePage();
    const picked = pickFile(['xlsx'], page.doc, page.win);
    page.input.files = [{ name: 'boq.xlsx', size: 120, type: '' }];
    page.fire('change');
    await expect(picked).resolves.toEqual({
      file: {
        name: 'boq.xlsx',
        size: 120,
        mimeType: 'application/octet-stream',
        uri: '',
        file: page.input.files[0],
      },
    });
    expect(page.input.removed).toBe(true);
  });

  it('answers a file of the wrong type by its name', async () => {
    const page = fakePage();
    const picked = pickFile(['xlsx'], page.doc, page.win);
    page.input.files = [{ name: 'photo.png', size: 5, type: 'image/png' }];
    page.fire('change');
    await expect(picked).resolves.toEqual({ wrongType: 'photo.png' });
  });

  it('answers nothing when the chooser is closed with no file (the cancel event)', async () => {
    const page = fakePage();
    const picked = pickFile(['docx'], page.doc, page.win);
    page.fire('cancel');
    await expect(picked).resolves.toBeNull();
    expect(page.input.removed).toBe(true);
  });

  it('answers nothing when the page gets focus back and no file came (no cancel event)', async () => {
    const page = fakePage();
    const picked = pickFile(['docx'], page.doc, page.win);
    page.focusBack();
    page.runTimers();
    await expect(picked).resolves.toBeNull();
  });

  it('keeps the file when it arrives after the focus, inside the grace time', async () => {
    const page = fakePage();
    const picked = pickFile(['docx'], page.doc, page.win);
    page.focusBack();
    page.input.files = [{ name: 'letter.docx', size: 9, type: '' }];
    page.fire('change');
    page.runTimers();
    await expect(picked).resolves.toMatchObject({ file: { name: 'letter.docx' } });
  });
});
