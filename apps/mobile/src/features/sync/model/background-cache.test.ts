import type { DrawingView, SyncDrawingBackground } from '@ftth/shared';
import { testRandom } from '../../../shared/crypto/test-random';
import { createVault } from '../../../shared/crypto/vault';
import { BACKGROUND_MAX_GZIP_BYTES } from '../../cad/model/background';
import {
  backgroundFileName,
  loadCachedBackground,
  obtainBackground,
  type BackgroundSource,
} from './background-cache';
import type { TextFiles } from './bundle-cache';

const USER = '00000000-0000-4000-8000-0000000000e1';
const PROJECT = '00000000-0000-4000-8000-0000000000a1';
const DRAWING = '00000000-0000-4000-8000-0000000000b1';
const REV_1 = '00000000-0000-4000-8000-0000000000c1';
const REV_2 = '00000000-0000-4000-8000-0000000000c2';

const vault = createVault(async () => new Uint8Array(32).fill(5), testRandom);

const VIEW: DrawingView = {
  version: 1,
  cadFileId: '00000000-0000-4000-8000-0000000000f1',
  extents: { minX: 0, minY: 0, maxX: 2000, maxY: 1000 },
  layers: [{ name: 'ROADS', color: '#ffff00', visible: true }],
  entities: [
    {
      handle: 'R1',
      layer: 0,
      color: null,
      kind: 'LINE',
      paths: [[0, 0, 2000, 1000]],
      texts: [{ x: 10, y: 10, height: 100, rotation: 0, text: 'شارع النصر' }],
    },
  ],
  truncated: false,
};

function meta(revisionId: string, over: Partial<SyncDrawingBackground> = {}) {
  return {
    drawingId: DRAWING,
    revisionId,
    cadFileId: VIEW.cadFileId,
    status: 'ready' as const,
    sizeBytes: 1000,
    crsEpsg: 32636,
    metresPerUnit: '0.001',
    placement: null,
    ...over,
  };
}

function setup(server: SyncDrawingBackground) {
  const files = new Map<string, string>();
  const store: TextFiles = {
    readText: async (name) => files.get(name) ?? null,
    writeText: async (name, text) => void files.set(name, text),
  };
  const source = {
    meta: jest.fn(async () => server),
    view: jest.fn(async () => VIEW),
  } satisfies BackgroundSource;
  const obtain = (revisionId: string) =>
    obtainBackground({
      files: store,
      vault,
      userId: USER,
      projectId: PROJECT,
      drawingId: DRAWING,
      revisionId,
      source,
    });
  return { files, store, source, obtain };
}

describe('the drawing under the features on the phone', () => {
  it('downloads, places and keeps it sealed, then opens it offline without the server', async () => {
    const { files, store, source, obtain } = setup(meta(REV_1));
    const first = await obtain(REV_1);
    expect(first.state).toBe('ready');
    expect(first.background?.view.entities[0]?.paths).toEqual([[0, 0, 2, 1]]);
    const sealed = files.get(backgroundFileName(USER, PROJECT, DRAWING)) ?? '';
    // Sealed (ADR-025): no street names in clear on the phone.
    expect(sealed.startsWith('v1:')).toBe(true);
    expect(sealed).not.toContain('النصر');

    source.meta.mockRejectedValue(new TypeError('offline'));
    const again = await obtain(REV_1);
    expect(again.state).toBe('ready');
    expect(again.background?.view).toEqual(first.background?.view);
    expect(source.view).toHaveBeenCalledTimes(1);
    expect(await loadCachedBackground(store, vault, USER, PROJECT, DRAWING, REV_1)).not.toBeNull();
  });

  it('downloads it again for a newer published revision', async () => {
    const { source, obtain } = setup(meta(REV_1));
    await obtain(REV_1);
    source.meta.mockResolvedValue(meta(REV_2));
    expect((await obtain(REV_2)).state).toBe('ready');
    expect(source.view).toHaveBeenCalledTimes(2);
  });

  it('does not keep the server latest for an older bundle revision', async () => {
    const { source, obtain } = setup(meta(REV_2));
    expect(await obtain(REV_1)).toEqual({ state: 'unavailable', background: null });
    expect(source.view).not.toHaveBeenCalled();
  });

  it('says when the server has not prepared it, and downloads nothing', async () => {
    const { source, obtain } = setup(meta(REV_1, { status: 'none', sizeBytes: null }));
    expect((await obtain(REV_1)).state).toBe('notReady');
    expect(source.view).not.toHaveBeenCalled();
  });

  it('leaves a drawing too large to keep on the server', async () => {
    const { source, obtain } = setup(meta(REV_1, { sizeBytes: BACKGROUND_MAX_GZIP_BYTES + 1 }));
    expect((await obtain(REV_1)).state).toBe('tooLarge');
    expect(source.view).not.toHaveBeenCalled();
  });

  it('reads a damaged file as nothing kept', async () => {
    const { files, store } = setup(meta(REV_1));
    files.set(backgroundFileName(USER, PROJECT, DRAWING), 'v1:broken');
    expect(await loadCachedBackground(store, vault, USER, PROJECT, DRAWING, REV_1)).toBeNull();
  });
});
