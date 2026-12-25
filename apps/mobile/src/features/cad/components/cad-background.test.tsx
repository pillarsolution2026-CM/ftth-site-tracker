import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import LokiJSAdapter from '@nozbe/watermelondb/adapters/lokijs';
import { translate } from '@ftth/i18n';
import type { DrawingView, OfflineBundle, SyncDrawingBackground } from '@ftth/shared';
import { testRandom } from '../../../shared/crypto/test-random';
import { createVault } from '../../../shared/crypto/vault';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { createLocalDatabase } from '../../sync/db/database';
import { localSchema } from '../../sync/db/schema';
import { FieldProvider, type FieldDeps } from '../../sync/hooks/FieldProvider';
import { StyleSheet } from 'react-native';
import { CadScreen } from './CadScreen';
import { ToolTile } from './SiteMapChrome';

/**
 * «خريطة الموقع» draws the drawing itself under the features, like the web CAD screen (owner
 * 2026-12-20), keeps it on the phone for offline use, and opens full screen with a close button.
 */

const t = (key: Parameters<typeof translate>[1]) => translate('ar', key);

const PROJECT = '00000000-0000-4000-8000-0000000000a1';
const USER = '00000000-0000-4000-8000-0000000000e1';
const DRAWING = '00000000-0000-4000-8000-0000000000b1';
const REVISION = '00000000-0000-4000-8000-0000000000a2';
const BOX = '00000000-0000-4000-8000-0000000000a3';
const E = 330_000;
const N = 3_340_000;

const bundle: OfflineBundle = {
  serverTime: '2026-12-20T08:00:00.000Z',
  project: { id: PROJECT, name: 'الفتح', crsEpsg: 32636 },
  scope: { kind: 'project' },
  drawings: [],
  revision: {
    id: REVISION,
    drawingId: DRAWING,
    revNo: 1,
    publishedAt: '2026-12-19T08:00:00.000Z',
    tilesAvailable: false,
  },
  features: [
    {
      id: BOX,
      type: 'box',
      code: '1-1',
      layer: 'sub',
      geometry: { type: 'Point', coordinates: [E, N] },
      lengthM: null,
    },
  ],
  asBuilt: [],
  elementGroups: [],
  catalog: [],
  settings: {
    gpsWarningDistanceM: 50,
    suggestedQuantity: 'unavailable',
    photoRequirements: { status: 'unavailable', byWorkType: {}, fallback: [] },
  },
};

/** A building and a road around the box, drawn in metres at the project's coordinates. */
const view: DrawingView = {
  version: 1,
  cadFileId: '00000000-0000-4000-8000-0000000000f1',
  extents: { minX: E - 50, minY: N - 50, maxX: E + 50, maxY: N + 50 },
  layers: [
    { name: 'BUILDINGS', color: '#ff0000', visible: true },
    { name: 'ROADS', color: '#ffff00', visible: true },
  ],
  entities: [
    {
      handle: 'B1',
      layer: 0,
      color: null,
      kind: 'LWPOLYLINE',
      paths: [[E - 20, N - 20, E + 20, N - 20, E + 20, N + 20, E - 20, N + 20, E - 20, N - 20]],
      texts: [{ x: E - 10, y: N, height: 4, rotation: 0, text: 'مبنى 7' }],
    },
    {
      handle: 'R1',
      layer: 1,
      color: null,
      kind: 'LINE',
      paths: [[E - 50, N, E + 50, N]],
      texts: [],
    },
  ],
  truncated: false,
};

const meta: SyncDrawingBackground = {
  drawingId: DRAWING,
  revisionId: REVISION,
  cadFileId: view.cadFileId,
  status: 'ready',
  sizeBytes: 500,
  crsEpsg: 32636,
  metresPerUnit: '1',
  placement: null,
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const vault = createVault(async () => new Uint8Array(32).fill(3), testRandom);

function setup(server: SyncDrawingBackground = meta) {
  const calls: string[] = [];
  let online = true;
  const files = new Map<string, string>();
  const fetchFn = jest.fn(async (input: RequestInfo | URL): Promise<Response> => {
    if (!online) throw new TypeError('Network request failed');
    const url = String(input);
    calls.push(url);
    if (url.includes('/sync/bootstrap')) return json(200, bundle);
    if (url.endsWith(`/sync/drawings/${DRAWING}/background`)) return json(200, server);
    if (url.endsWith(`/sync/revisions/${REVISION}/view`)) return json(200, view);
    if (url.endsWith('/sync/push'))
      return json(200, { serverTime: bundle.serverTime, results: [] });
    if (url.includes('/sync/changes')) {
      return json(200, {
        serverTime: bundle.serverTime,
        cursor: '0',
        hasMore: false,
        updates: [],
        asBuiltEdits: [],
      });
    }
    return json(404, { code: 'NOT_FOUND', message: url });
  });
  const deps: FieldDeps = {
    db: createLocalDatabase(
      new LokiJSAdapter({
        schema: localSchema,
        useWebWorker: false,
        useIncrementalIndexedDB: false,
        dbName: `background-${Math.random()}`,
      }),
    ),
    baseUrl: 'http://api.test',
    files: {
      readText: async (name) => files.get(name) ?? null,
      writeText: async (name, text) => void files.set(name, text),
    },
    readFileBytes: async () => new Uint8Array(),
    vault,
    accessToken: async () => 'token',
    refreshSession: async () => true,
    deviceId: async () => '00000000-0000-4000-8000-0000000000d1',
    onOnline: () => () => undefined,
    onForeground: () => () => undefined,
    fetchFn: fetchFn as unknown as typeof fetch,
  };
  return {
    deps,
    files,
    calls,
    goOffline: () => {
      online = false;
    },
  };
}

async function openScreen(deps: FieldDeps) {
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <FieldProvider projectId={PROJECT} userId={USER} deps={deps}>
        <CadScreen onUpdate={() => undefined} onOpenPending={() => undefined} />
      </FieldProvider>
    </I18nProvider>,
  );
}

async function layOut() {
  const area = await screen.findByTestId('cad-area');
  await fireEvent(area, 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 600 } },
  });
}

jest.setTimeout(30_000);

/**
 * A one-finger touch on the page at (pageX, pageY). `locationX/Y` is where the touch falls in the
 * element under the finger (a path, the moved picture), as Safari reports it, not in the drawing.
 */
function touchAt(pageX: number, pageY: number, timestamp: number) {
  const touch = { pageX, pageY, locationX: 5, locationY: 5, identifier: 0, timestamp };
  return {
    nativeEvent: { touches: [touch], changedTouches: [touch], pageX, pageY, timestamp },
    touchHistory: {
      numberActiveTouches: 1,
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: timestamp,
      touchBank: [
        {
          touchActive: true,
          startPageX: pageX,
          startPageY: pageY,
          startTimeStamp: 0,
          currentPageX: pageX,
          currentPageY: pageY,
          currentTimeStamp: timestamp,
          previousPageX: pageX,
          previousPageY: pageY,
          previousTimeStamp: timestamp,
        },
      ],
    },
  };
}

describe('«خريطة الموقع» like the CAD screen', () => {
  it('draws the drawing in its colours under the features, and keeps it for offline', async () => {
    const { deps, files } = setup();
    await openScreen(deps);
    await fireEvent.press(await screen.findByTestId('download-bundle'));
    await layOut();
    expect(await screen.findByTestId('cad-background')).toBeTruthy();
    expect(await screen.findByTestId('background-stroke-#ff0000')).toBeTruthy();
    expect(screen.getByTestId('background-stroke-#ffff00')).toBeTruthy();
    expect(screen.getByTestId('background-text-0')).toBeTruthy();
    // The features stay on top, selectable as before.
    expect(screen.getByTestId(`feature-${BOX}`)).toBeTruthy();
    expect(screen.queryByTestId('drawing-state')).toBeNull();
    const sealed = files.get(`background-${USER}-${PROJECT}-${DRAWING}.json`) ?? '';
    expect(sealed.startsWith('v1:')).toBe(true);
  });

  it('opens offline with the drawing kept on the phone', async () => {
    const first = setup();
    await openScreen(first.deps);
    await fireEvent.press(await screen.findByTestId('download-bundle'));
    await screen.findByTestId('cad-area');
    await waitFor(() =>
      expect(first.files.has(`background-${USER}-${PROJECT}-${DRAWING}.json`)).toBe(true),
    );
    await cleanup();

    const second = setup();
    for (const [name, text] of first.files) second.files.set(name, text);
    second.goOffline();
    await openScreen(second.deps);
    await layOut();
    expect(await screen.findByTestId('background-stroke-#ff0000')).toBeTruthy();
  });

  it('switches the drawing off and on from the layers panel', async () => {
    const { deps } = setup();
    await openScreen(deps);
    await fireEvent.press(await screen.findByTestId('download-bundle'));
    await layOut();
    await screen.findByTestId('cad-background');
    await fireEvent.press(screen.getByTestId('layers-toggle'));
    await fireEvent.press(screen.getByTestId('layer-drawing'));
    expect(screen.queryByTestId('cad-background')).toBeNull();
    await fireEvent.press(screen.getByTestId('layer-drawing'));
    expect(await screen.findByTestId('cad-background')).toBeTruthy();
  });

  it('says so, and still shows the features, when the server has no view yet', async () => {
    const { deps, calls } = setup({ ...meta, status: 'none', sizeBytes: null });
    await openScreen(deps);
    await fireEvent.press(await screen.findByTestId('download-bundle'));
    await layOut();
    expect(await screen.findByText(t('field.cadView.notReady'))).toBeTruthy();
    expect(screen.queryByTestId('cad-background')).toBeNull();
    expect(screen.getByTestId(`feature-${BOX}`)).toBeTruthy();
    expect(calls.some((url) => url.endsWith('/view'))).toBe(false);
  });

  it('fills the screen with the drawing: one top bar, a side rail and the card, no full-screen button', async () => {
    const { deps } = setup();
    const onBack = jest.fn();
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <FieldProvider projectId={PROJECT} userId={USER} deps={deps}>
          <CadScreen
            onUpdate={() => undefined}
            onOpenPending={() => undefined}
            onBack={onBack}
            projectName="مشروع تجربة"
          />
        </FieldProvider>
      </I18nProvider>,
    );
    await fireEvent.press(await screen.findByTestId('download-bundle'));
    await layOut();
    expect(screen.getByTestId('site-map-top-bar')).toBeTruthy();
    expect(screen.getByText(`${t('mobileUx.project.map')} · مشروع تجربة`)).toBeTruthy();
    expect(screen.getByTestId('site-map-rail')).toBeTruthy();
    expect(screen.getByTestId('element-card')).toBeTruthy();
    // Item 13: the native full-screen window hid the pages opened from it.
    expect(screen.queryByTestId('full-screen-open')).toBeNull();
    expect(screen.queryByTestId('cad-full-screen')).toBeNull();
    // The sync state is one button; its sheet has the details and «زامن الآن».
    expect(screen.queryByTestId('sync-status')).toBeNull();
    await fireEvent.press(screen.getByTestId('sync-sheet-toggle'));
    expect(await screen.findByTestId('sync-status')).toBeTruthy();
    expect(screen.getByTestId('sync-now')).toBeTruthy();
    expect(screen.getByTestId('refresh-data')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('sync-sheet-close'));
    expect(screen.queryByTestId('sync-status')).toBeNull();
    await fireEvent.press(screen.getByTestId('screen-back'));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('renames «تحديث» to «سجّل شغل», and the card folds to one row', async () => {
    const { deps } = setup();
    await openScreen(deps);
    await fireEvent.press(await screen.findByTestId('download-bundle'));
    await layOut();
    expect(t('field.cad.update')).toBe('سجّل شغل');
    expect(screen.getByText('سجّل شغل')).toBeTruthy();
    expect(screen.getByText(t('field.cad.tapToSelect'))).toBeTruthy();
    await fireEvent.press(screen.getByTestId('card-handle'));
    expect(screen.getByTestId('update-button')).toBeTruthy();
    expect(screen.getByText(t('field.cad.tapToSelect'))).toBeTruthy();
    await fireEvent.press(screen.getByTestId('card-handle'));
    expect(screen.getByTestId('update-button')).toBeTruthy();
  });

  it('finds an element by its code and selects it', async () => {
    const { deps } = setup();
    await openScreen(deps);
    await fireEvent.press(await screen.findByTestId('download-bundle'));
    await layOut();
    await fireEvent.press(screen.getByTestId('search-toggle'));
    await fireEvent.changeText(screen.getByTestId('feature-search-input'), 'zz');
    expect(screen.getByText(t('recording.element.noMatch'))).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('feature-search-input'), '١-١');
    await fireEvent.press(screen.getByTestId(`feature-search-${BOX}`));
    expect(screen.queryByTestId('search-sheet')).toBeNull();
    expect(await screen.findByTestId('feature-card')).toBeTruthy();
    expect(screen.getByTestId('coordinates')).toBeTruthy();
    expect(screen.getByTestId('update-button').props.accessibilityState).toMatchObject({
      disabled: false,
    });
  });

  it('opens the search empty, not with the last code (user test item 24)', async () => {
    const { deps } = setup();
    await openScreen(deps);
    await fireEvent.press(await screen.findByTestId('download-bundle'));
    await layOut();
    await fireEvent.press(screen.getByTestId('search-toggle'));
    await fireEvent.changeText(screen.getByTestId('feature-search-input'), '١-١');
    await fireEvent.press(screen.getByTestId(`feature-search-${BOX}`));
    await fireEvent.press(screen.getByTestId('search-toggle'));
    expect(screen.getByTestId('feature-search-input').props.value).toBe('');
  });

  it('clips the drawing in its own area, so the screen never scrolls sideways (user test item 23)', async () => {
    const { deps } = setup();
    await openScreen(deps);
    await fireEvent.press(await screen.findByTestId('download-bundle'));
    await layOut();
    expect(StyleSheet.flatten(screen.getByTestId('cad-area').props.style)).toMatchObject({
      overflow: 'hidden',
    });
  });

  it('keeps a hyphenated tool name whole: «As‑Built», never «As-» / «Built» (user test item 30)', async () => {
    await render(
      <ToolTile icon="pencil" label="وضع As-Built" onPress={() => undefined} testID="tile" />,
    );
    expect(screen.getByText('وضع As\u2011Built')).toBeTruthy();
  });

  it('selects what is under the finger on the page, not where the touched shape says (note 4)', async () => {
    const { deps } = setup();
    await openScreen(deps);
    await fireEvent.press(await screen.findByTestId('download-bundle'));
    await layOut();
    const area = screen.getByTestId('cad-area');
    // The single box is fitted to the middle of the 400 × 600 area.
    await act(async () => {
      area.props.onResponderGrant(touchAt(200, 300, 1));
      area.props.onResponderRelease(touchAt(200, 300, 2));
    });
    expect(await screen.findByTestId('feature-card')).toBeTruthy();
    // A tap far from it on the page clears the choice, whatever `locationX/Y` says.
    await act(async () => {
      area.props.onResponderGrant(touchAt(30, 40, 3));
      area.props.onResponderRelease(touchAt(30, 40, 4));
    });
    expect(screen.queryByTestId('feature-card')).toBeNull();
  });
});
