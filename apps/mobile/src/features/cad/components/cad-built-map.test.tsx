import { fireEvent, render, screen } from '@testing-library/react-native';
import LokiJSAdapter from '@nozbe/watermelondb/adapters/lokijs';
import type {
  DrawingStateSource,
  DrawingView,
  OfflineBundle,
  SyncDrawingBackground,
} from '@ftth/shared';
import { testRandom } from '../../../shared/crypto/test-random';
import { createVault } from '../../../shared/crypto/vault';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { createLocalDatabase } from '../../sync/db/database';
import { localSchema } from '../../sync/db/schema';
import { FieldProvider, type FieldDeps } from '../../sync/hooks/FieldProvider';
import { CadScreen } from './CadScreen';

/**
 * The site map draws the drawing as it stands (ADR-097, part 4): the original faded by what the
 * state says of each entity, and the As-Built scene over it. Without the state on the phone the map
 * is drawn as before (`cad-background.test.tsx`).
 */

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

const ROAD = '00000000-0000-4000-8000-0000000000a4';

/** The state of the drawing: the road is an element of the network, not executed yet. */
const stateSource: DrawingStateSource = {
  serverTime: bundle.serverTime,
  drawing: { drawingId: DRAWING, siteId: null, siteName: null, kind: 'general', ordinal: 1 },
  revision: { id: REVISION, revNo: 1 },
  crsEpsg: 32636,
  elements: [
    {
      id: ROAD,
      type: 'route',
      origin: 'design',
      pendingAdd: false,
      removed: false,
      code: null,
      layer: 'ROADS',
      geometry: {
        type: 'LineString',
        coordinates: [
          [E - 50, N],
          [E + 50, N],
        ],
      },
      area: null,
      lengthM: '100',
      status: 'new',
      kind: null,
      cabinet: null,
      ways: 7,
      ductSize: null,
      writtenLengthM: null,
      spares: null,
      cableCores: null,
      cableLengthM: null,
      handles: ['R1'],
      textHandles: [],
    },
  ],
  approved: [],
  pending: [],
  work: [],
  splitItems: [],
  ticks: [],
  numbers: [],
  layers: [],
};

function setup() {
  const files = new Map<string, string>();
  const fetchFn = jest.fn(async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);
    if (url.includes('/sync/bootstrap')) return json(200, bundle);
    if (url.endsWith(`/sync/drawings/${DRAWING}/background`)) return json(200, meta);
    if (url.endsWith(`/sync/revisions/${REVISION}/view`)) return json(200, view);
    if (url.endsWith(`/sync/drawings/${DRAWING}/state`)) return json(200, stateSource);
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
        dbName: `built-map-${Math.random()}`,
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
  return deps;
}

jest.setTimeout(30_000);

describe('the site map draws the drawing as it stands (ADR-097, part 4)', () => {
  it('fades the original by what the state says and draws the scene over it', async () => {
    const deps = setup();
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <FieldProvider projectId={PROJECT} userId={USER} deps={deps}>
          <CadScreen onUpdate={() => undefined} onOpenPending={() => undefined} />
        </FieldProvider>
      </I18nProvider>,
    );
    await fireEvent.press(await screen.findByTestId('download-bundle'));
    const area = await screen.findByTestId('cad-area');
    await fireEvent(area, 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 600 } },
    });
    expect(await screen.findByTestId('built-overlay')).toBeTruthy();
    // The road is a network element, not executed: faint (0.5). The building is the base map (0.22).
    const road = await screen.findByTestId('background-stroke-#ffff00');
    expect(road.props.strokeOpacity).toBe(0.5);
    expect(screen.getByTestId('background-stroke-#ff0000').props.strokeOpacity).toBe(0.22);
    // The network features are no longer drawn a second time: only the picked one is outlined.
    expect(screen.queryByTestId(`feature-${BOX}`)).toBeNull();
  });
});
