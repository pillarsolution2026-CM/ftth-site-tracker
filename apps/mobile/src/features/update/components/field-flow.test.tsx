import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import LokiJSAdapter from '@nozbe/watermelondb/adapters/lokijs';
import { createProjectCrs } from '@ftth/geo';
import { ltr, translate } from '@ftth/i18n';
import {
  BOX_MAIN_GROUP,
  LINE_MATERIAL_PROBLEMS,
  type ExecutionUpdate,
  type OfflineBundle,
  type OpRejectionCode,
  type SyncPushRequest,
} from '@ftth/shared';
import { testRandom } from '../../../shared/crypto/test-random';
import { createVault } from '../../../shared/crypto/vault';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { CadScreen } from '../../cad/components/CadScreen';
import { PendingScreen } from '../../sync/components/PendingScreen';
import { createLocalDatabase } from '../../sync/db/database';
import { localSchema } from '../../sync/db/schema';
import { FieldProvider, type FieldDeps } from '../../sync/hooks/FieldProvider';
import type { CapturedPhoto, UpdateTarget } from '../model/update-wizard';
import { UpdateWizardScreen, type UpdateWizardDeps } from './UpdateWizardScreen';
import { pickDate, shownDate } from '../../../shared/ui/date-field-testing';
import { unitText } from '../../../shared/model/unit-text';

/**
 * The supervisor's flow on the real components and the real local database (LokiJS adapter of
 * WatermelonDB), against a fake API: download the drawing, tap the box to pick it, go
 * through the 5 steps, save offline, then sync when the network returns.
 */

const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate('ar', key, params);

const PROJECT = '00000000-0000-4000-8000-0000000000a1';
const USER = '00000000-0000-4000-8000-0000000000e1';
const REVISION = '00000000-0000-4000-8000-0000000000a2';
const BOX = '00000000-0000-4000-8000-0000000000a3';
const ITEM = '00000000-0000-4000-8000-0000000000a4';
const DRAWING_1 = '00000000-0000-4000-8000-0000000000b1';
const DRAWING_2 = '00000000-0000-4000-8000-0000000000b2';
const CONTRACTOR_A = '00000000-0000-4000-8000-0000000000e2';
const CONTRACTOR_B = '00000000-0000-4000-8000-0000000000e3';
const SITE = '00000000-0000-4000-8000-0000000000b3';
const E = 330_000;
const N = 3_340_000;

const bundle: OfflineBundle = {
  serverTime: '2026-10-30T08:00:00.000Z',
  project: { id: PROJECT, name: 'قليوب', crsEpsg: 32636 },
  scope: { kind: 'sites', siteIds: ['00000000-0000-4000-8000-0000000000a5'] },
  drawings: [],
  // (the drawings tests below build their own bundles with `withDrawings`)
  revision: {
    id: REVISION,
    revNo: 1,
    publishedAt: '2026-10-29T08:00:00.000Z',
    tilesAvailable: true,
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
  catalog: [
    {
      id: ITEM,
      workOrderId: '00000000-0000-4000-8000-0000000000a6',
      workOrderNumber: 'WO-1',
      lineNo: 1,
      code: 'C-01',
      description: 'تركيب صندوق',
      unit: 'عدد',
      quantity: '10',
      workType: 'civil',
      recordedQuantity: '0',
      // ADR-066: the contract's materials are offered under a works line by its main group.
      group: { main: BOX_MAIN_GROUP, sub: null },
      needsDimensions: false,
      // ADR-083: contractor A does the «حفر» part, so the own crew is offered on that part.
      contractors: [
        {
          contractorLineId: CONTRACTOR_A,
          contractorId: '00000000-0000-4000-8000-0000000000d2',
          contractorName: 'شركة الأمل',
          scope: 'حفر',
          quantity: '20',
          recordedQuantity: '15',
          // ADR-057: offered on work dates from 25 Oct on.
          registeredOn: '2026-10-25',
        },
        {
          contractorLineId: CONTRACTOR_B,
          contractorId: '00000000-0000-4000-8000-0000000000d3',
          contractorName: 'شركة النور',
          scope: null,
          quantity: '50',
          recordedQuantity: '0',
          registeredOn: null,
        },
      ],
    },
  ],
  settings: {
    gpsWarningDistanceM: 50,
    suggestedQuantity: 'unavailable',
    photoRequirements: {
      status: 'unavailable',
      byWorkType: {},
      fallback: [{ key: 'general', minCount: 1 }],
    },
  },
  materials: [
    {
      name: 'بوكس 8',
      unit: 'عدد',
      state: { kind: 'box', specs: {}, main: BOX_MAIN_GROUP, place: null, source: 'rule' },
    },
  ],
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

class FakeApi {
  online = true;
  pushes: SyncPushRequest[] = [];
  uploaded = new Map<string, number>();
  /** The drawingId of each bootstrap request (null: none asked). */
  bootstraps: (string | null)[] = [];
  failDrawings = new Set<string>();
  /** Refuse every pushed op with this code (null: apply them). */
  rejectWith: OpRejectionCode | null = null;
  rejectDetails: Record<string, string> | null = null;
  /** Drawings the server lists; empty keeps the single-drawing bundle of the older tests. */
  drawings: OfflineBundle['drawings'] = [];
  /** Scope the server reports (ADR-054); null keeps the bundle's own. */
  scope: OfflineBundle['scope'] | null = null;
  /** Updates the pull returns (ADR-071: with their line reviews). */
  changes: ExecutionUpdate[] = [];

  bundleFor(asked: string | null): OfflineBundle {
    if (this.scope) return { ...bundle, scope: this.scope, drawings: this.drawings };
    if (this.drawings.length === 0) return bundle;
    const held = asked ?? DRAWING_1;
    const entry = this.drawings.find((d) => d.drawingId === held);
    return {
      ...bundle,
      drawings: this.drawings,
      revision: entry ? { ...entry.revision, drawingId: held } : null,
    };
  }

  fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (!this.online) throw new TypeError('Network request failed');
    const url = String(input);
    if (url.includes('/sync/bootstrap')) {
      const asked = /drawingId=([^&]+)/.exec(url)?.[1] ?? null;
      this.bootstraps.push(asked);
      if (asked !== null && this.failDrawings.has(asked)) return json(500, { code: 'X' });
      return json(200, this.bundleFor(asked));
    }
    if (url.endsWith('/sync/push')) {
      const request = JSON.parse(String(init?.body)) as SyncPushRequest;
      this.pushes.push(request);
      return json(200, {
        serverTime: '2026-10-30T09:00:00.000Z',
        results: request.ops.map((op, i) =>
          this.rejectWith
            ? {
                clientOpId: op.clientOpId,
                outcome: 'rejected',
                code: this.rejectWith,
                ...(this.rejectDetails ? { details: this.rejectDetails } : {}),
              }
            : {
                clientOpId: op.clientOpId,
                outcome: 'applied',
                updateId: `00000000-0000-4000-8000-00000000${String(i).padStart(4, '0')}`,
              },
        ),
      });
    }
    if (url.includes('/sync/changes')) {
      return json(200, {
        serverTime: '2026-10-30T09:00:00.000Z',
        cursor: '1',
        hasMore: false,
        updates: this.changes,
        asBuiltEdits: [],
      });
    }
    const photo = /\/sync\/photos\/([^/]+)(\/content)?$/.exec(url);
    if (photo?.[1]) {
      const id = photo[1];
      if (photo[2]) this.uploaded.set(id, (init?.body as Uint8Array).length);
      const received = this.uploaded.get(id) ?? 0;
      return json(200, {
        photoId: id,
        sizeBytes: 4,
        receivedBytes: received,
        state: received === 4 ? 'stored' : 'receiving',
      });
    }
    return json(404, { code: 'NOT_FOUND', message: url });
  });
}

function setup() {
  const api = new FakeApi();
  const files = new Map<string, string>();
  const listeners: { online: (() => void)[] } = { online: [] };
  const deps: FieldDeps = {
    db: createLocalDatabase(
      new LokiJSAdapter({
        schema: localSchema,
        useWebWorker: false,
        useIncrementalIndexedDB: false,
        dbName: `flow-${Math.random()}`,
      }),
    ),
    baseUrl: 'http://api.test',
    files: {
      readText: async (name) => files.get(name) ?? null,
      writeText: async (name, text) => void files.set(name, text),
    },
    readFileBytes: async () => vault.sealBytes(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])),
    vault,
    accessToken: async () => 'token',
    refreshSession: async () => true,
    deviceId: async () => '00000000-0000-4000-8000-0000000000d1',
    onOnline: (callback) => {
      listeners.online.push(callback);
      return () => undefined;
    },
    onForeground: () => () => undefined,
    fetchFn: api.fetch as unknown as typeof fetch,
  };
  return { api, deps, files, goOnline: () => listeners.online.forEach((cb) => cb()) };
}

const vault = createVault(async () => new Uint8Array(32).fill(3), testRandom);

const crs = createProjectCrs(32636);
const photo: CapturedPhoto = {
  photoId: '00000000-0000-4000-8000-0000000000f1',
  requirementKey: 'general',
  fileUri: 'file:///photos/f1.jpg',
  sha256: 'b'.repeat(64),
  sizeBytes: 4,
  takenAt: '2026-10-30T08:30:00.000Z',
  gps: null,
};

function wizardDeps(): UpdateWizardDeps {
  // 120 m from the box: farther than the 50 m warning distance.
  const { lon, lat } = crs.toWgs84({ x: E + 120, y: N });
  return {
    capturePhoto: jest.fn(async () => photo),
    locate: jest.fn(async () => ({ lon, lat, accuracyM: 6, at: '2026-10-30T08:30:00.000Z' })),
    newId: () => '00000000-0000-4000-8000-0000000000c1',
    now: () => new Date('2026-10-30T08:31:00.000Z'),
    author: 'مشرف',
  };
}

// Full screen flows (render, LokiJS, encryption, sync) take well under a second alone but share a
// small CI runner with every other package's tests; one hit Jest's 5 s default there (PR #22 CI).
jest.setTimeout(30_000);

/** A one-finger touch at (x, y) for PanResponder, with the touch history it reads. */
function tapEvent(pageX: number, pageY: number, timestamp: number) {
  const touch = { pageX, pageY, locationX: pageX, locationY: pageY, identifier: 0, timestamp };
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

describe('supervisor field flow', () => {
  it('downloads the drawing and selects the box the supervisor taps, with its E/N', async () => {
    const { deps, files } = setup();
    const onUpdate = jest.fn();
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <FieldProvider projectId={PROJECT} userId={USER} deps={deps}>
          <CadScreen onUpdate={onUpdate} onOpenPending={() => undefined} />
        </FieldProvider>
      </I18nProvider>,
    );
    await fireEvent.press(await screen.findByTestId('download-bundle'));
    const area = await screen.findByTestId('cad-area');
    // The drawing is cached sealed: no coordinates or names in clear on the phone.
    const cached = files.get(`bundle-${USER}-${PROJECT}.json`) ?? '';
    expect(cached.startsWith('v1:')).toBe(true);
    expect(cached).not.toContain('قليوب');
    // Layout gives the canvas a size; the viewport fits the single box at the centre.
    await fireEvent(area, 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 600 } },
    });
    expect(await screen.findByTestId('cad-canvas')).toBeTruthy();
    // No crosshair: nothing is chosen until the supervisor taps an element.
    expect(screen.queryByTestId('feature-card')).toBeNull();
    expect(screen.getByText(t('field.cad.tapToSelect'))).toBeTruthy();
    expect(screen.getByTestId('update-button').props.accessibilityState.disabled).toBe(true);
    // A tap 10 px beside the box (a fat finger) still selects it.
    await act(async () => {
      area.props.onResponderGrant(tapEvent(210, 300, 1));
      area.props.onResponderRelease(tapEvent(210, 300, 2));
    });
    expect(await screen.findByTestId('feature-card')).toBeTruthy();
    expect(screen.getByTestId('coordinates').props.children).toContain('330000.00');
    await fireEvent.press(screen.getByTestId('update-button'));
    expect(onUpdate).toHaveBeenCalledWith(BOX);
    // Layers: hiding boxes drops the selection.
    await fireEvent.press(screen.getByTestId('layers-toggle'));
    await fireEvent.press(screen.getByTestId('layer-box'));
    expect(await screen.findByText(t('field.cad.tapToSelect'))).toBeTruthy();
    await fireEvent.press(screen.getByTestId('mode-toggle'));
    // Full screen: only the drawing, then everything comes back.
    await fireEvent.press(screen.getByTestId('map-fullscreen'));
    expect(screen.queryByTestId('site-map-rail')).toBeNull();
    expect(screen.queryByTestId('site-map-top-bar')).toBeNull();
    expect(screen.queryByTestId('element-card')).toBeNull();
    expect(screen.getByTestId('cad-area')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('map-full-fit'));
    await fireEvent.press(screen.getByTestId('map-fullscreen-exit'));
    expect(screen.getByTestId('site-map-rail')).toBeTruthy();
    expect(screen.getByTestId('site-map-top-bar')).toBeTruthy();
  });

  it('records an update through the 5 steps offline and syncs it when the network returns', async () => {
    const { api, deps, files, goOnline } = setup();
    files.set(`bundle-${USER}-${PROJECT}.json`, await vault.sealText(JSON.stringify(bundle)));
    api.online = false;
    const onDone = jest.fn();
    const wizard = wizardDeps();
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <FieldProvider projectId={PROJECT} userId={USER} deps={deps}>
          <UpdateWizardScreen
            target={{ kind: 'feature', feature: bundle.features[0] ?? (undefined as never) }}
            deps={wizard}
            onDone={onDone}
            onCancel={() => undefined}
          />
          <PendingScreen onBack={() => undefined} />
        </FieldProvider>
      </I18nProvider>,
    );

    // 1 activity: nothing in red before «التالي» (user test item 26); «التالي» then says why.
    expect(await screen.findByTestId('step-indicator')).toBeTruthy();
    expect(screen.queryByTestId('problem-NO_ACTIVITY')).toBeNull();
    await fireEvent.press(screen.getByTestId('wizard-next'));
    expect(screen.getByTestId('problem-NO_ACTIVITY')).toBeTruthy();
    expect(screen.getByTestId('activity-civil')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('activity-civil'));
    await fireEvent.press(screen.getByTestId('wizard-next'));
    // 2 work items: the buttons, or the quantity typed in the box between them; no developer note
    await fireEvent.press(await screen.findByTestId('work-C-01-self:حفر-+1'));
    await fireEvent.press(screen.getByTestId('work-C-01-self:حفر-+1'));
    expect(screen.getByTestId('work-C-01-self:حفر-qty').props.value).toBe('2');
    expect(screen.queryByText(/المرحلة 2/)).toBeNull();
    await fireEvent.press(screen.getByTestId('wizard-next'));
    // 3 label & location
    expect(await screen.findByTestId('label-input')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('note-input'), 'حفر يدوي');
    await fireEvent.press(screen.getByTestId('wizard-next'));
    // 4 photos: mandatory, said in plain words (no «general», no developer note: items 25, 29)
    expect(screen.getByText(t('field.update.photoGeneral', { count: ltr(1) }))).toBeTruthy();
    expect(screen.queryByText(/general|المرحلة 2/)).toBeNull();
    expect(screen.queryByTestId('problem-PHOTOS_MISSING')).toBeNull();
    await fireEvent.press(screen.getByTestId('wizard-next'));
    expect(screen.getByTestId('problem-PHOTOS_MISSING')).toBeTruthy();
    // both ways are offered; a photo picked from the phone goes through the same capture dependency
    expect(screen.getByTestId('photo-general-camera')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('photo-general-library'));
    expect(wizard.capturePhoto).toHaveBeenLastCalledWith(
      expect.objectContaining({ requirementKey: 'general', source: 'library' }),
    );
    expect(await screen.findByText(`✓ ${t('field.update.photosComplete')}`)).toBeTruthy();
    expect(screen.queryByTestId('problem-PHOTOS_MISSING')).toBeNull();
    await fireEvent.press(screen.getByTestId('wizard-next'));
    // 5 review: GPS is 120 m away → warning that must be acknowledged before saving
    expect(await screen.findByTestId('warning-GPS_FAR')).toBeTruthy();
    // What will be saved, line by line, not counts only (user test item 28).
    expect(screen.getByTestId('review-line-C-01')).toHaveTextContent(
      t('field.update.reviewQuantity', { quantity: ltr('2'), unit: unitText('عدد') }),
      { exact: false },
    );
    expect(screen.getByTestId('review-line-C-01')).toHaveTextContent('نطاق العمل: حفر', {
      exact: false,
    });
    expect(screen.getByTestId('review-note')).toHaveTextContent('حفر يدوي', { exact: false });
    expect(screen.getByTestId('wizard-save').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('acknowledge'));
    await fireEvent.press(screen.getByTestId('wizard-save'));
    await waitFor(() => expect(onDone).toHaveBeenCalled());

    // Saved on the device while offline; the status bar says so.
    expect(await screen.findAllByText(new RegExp(t('field.sync.offline')))).toBeTruthy();
    expect(screen.getAllByText(/لم يُرسل/).length).toBeGreaterThan(0);
    expect(api.pushes).toHaveLength(0);

    // Network back → the outbox drains, the photo is uploaded, the entry shows as on the server.
    api.online = true;
    await act(async () => {
      goOnline();
    });
    await waitFor(() => expect(api.pushes).toHaveLength(1));
    const op = api.pushes[0]?.ops[0];
    expect(op).toMatchObject({
      clientOpId: '00000000-0000-4000-8000-0000000000c1',
      capturedAt: '2026-10-30T08:31:00.000Z',
      payload: {
        featureId: BOX,
        designRevisionId: REVISION,
        workType: 'civil',
        lines: [
          {
            workOrderItemId: ITEM,
            quantity: '2',
            role: 'work',
            performer: { kind: 'self', scope: 'حفر' },
          },
        ],
        note: 'حفر يدوي',
        label: '1-1',
        acknowledgedWarnings: ['GPS_FAR'],
      },
    });
    await waitFor(() => expect(api.uploaded.get(photo.photoId)).toBe(4));
    expect(await screen.findAllByText(/وصل للخادم/)).toBeTruthy();
  });

  describe('drawing gestures on a slow screen (ADR-072)', () => {
    /** A one-finger touch for PanResponder, with the touch history it reads. */
    const touchEvent = (pageX: number, pageY: number, timestamp: number) => {
      const touch = { pageX, pageY, locationX: pageX, locationY: pageY, identifier: 0, timestamp };
      return {
        nativeEvent: { touches: [touch], changedTouches: [touch], pageX, pageY, timestamp },
        touchHistory: {
          numberActiveTouches: 1,
          indexOfSingleActiveTouch: 0,
          mostRecentTimeStamp: timestamp,
          touchBank: [
            {
              touchActive: true,
              startPageX: 100,
              startPageY: 100,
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
    };

    async function openDrawing() {
      const { deps } = setup();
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
      await screen.findByTestId('cad-canvas');
      return area;
    }
    /** The drawing's offset: the box's x on screen moves with every pan. */
    const easting = () => -Number(screen.getByTestId(`feature-${BOX}`).props.cx);

    it('selects on a tap only: a drag never selects, a tap on empty drawing clears', async () => {
      const area = await openDrawing();
      // A drag that starts and ends on the box moves the drawing and selects nothing.
      await act(async () => {
        area.props.onResponderGrant(touchEvent(200, 300, 1));
        area.props.onResponderMove(touchEvent(260, 300, 2));
        area.props.onResponderMove(touchEvent(200, 300, 3));
        area.props.onResponderRelease(touchEvent(200, 300, 4));
      });
      expect(screen.queryByTestId('feature-card')).toBeNull();
      await act(async () => {
        area.props.onResponderGrant(touchEvent(200, 300, 5));
        area.props.onResponderRelease(touchEvent(200, 300, 6));
      });
      expect(await screen.findByTestId('feature-card')).toBeTruthy();
      // Panning keeps the selection; a tap on empty drawing clears it.
      await act(async () => {
        area.props.onResponderGrant(touchEvent(100, 100, 7));
        area.props.onResponderMove(touchEvent(130, 100, 8));
        area.props.onResponderRelease(touchEvent(130, 100, 9));
      });
      expect(screen.getByTestId('feature-card')).toBeTruthy();
      await act(async () => {
        area.props.onResponderGrant(touchEvent(20, 20, 10));
        area.props.onResponderRelease(touchEvent(20, 20, 11));
      });
      expect(screen.queryByTestId('feature-card')).toBeNull();
    });

    it('does not redraw the drawing on every move: once, when the finger lifts', async () => {
      const area = await openDrawing();
      const before = easting();
      await act(async () => {
        area.props.onResponderGrant(touchEvent(100, 100, 1));
        for (let i = 1; i <= 30; i++) area.props.onResponderMove(touchEvent(100 + i, 100, 1 + i));
      });
      // Mid-drag the SVG is untouched (only its native transform moves).
      expect(easting()).toBe(before);
      await act(async () => {
        area.props.onResponderRelease(touchEvent(130, 100, 40));
      });
      expect(before - easting()).toBeCloseTo(30, 0);
    });

    it('keeps every step of a drag when moves come faster than renders', async () => {
      const area = await openDrawing();
      const before = easting();
      await act(async () => {
        area.props.onResponderGrant(touchEvent(100, 100, 1));
        // Two moves before React draws again: the second must build on the first.
        area.props.onResponderMove(touchEvent(120, 100, 2));
        area.props.onResponderMove(touchEvent(140, 100, 3));
      });
      await act(async () => {
        area.props.onResponderMove(touchEvent(160, 100, 4));
        area.props.onResponderRelease(touchEvent(160, 100, 5));
      });
      const movedOnce = before - easting();
      expect(movedOnce).toBeGreaterThan(0);
      // 60 px in 3 steps of 20 px, then one step of 20 px: a third of it.
      await act(async () => {
        area.props.onResponderGrant(touchEvent(100, 100, 6));
        area.props.onResponderMove(touchEvent(120, 100, 7));
        area.props.onResponderRelease(touchEvent(120, 100, 8));
      });
      const oneStep = before - movedOnce - easting();
      expect(movedOnce).toBeCloseTo(oneStep * 3, 1);
    });

    it('keeps the pan when the screen reports the same size again', async () => {
      const area = await openDrawing();
      const before = easting();
      await act(async () => {
        area.props.onResponderGrant(touchEvent(100, 100, 1));
        area.props.onResponderMove(touchEvent(140, 100, 2));
        area.props.onResponderRelease(touchEvent(140, 100, 3));
      });
      const panned = easting();
      expect(panned).not.toBe(before);
      // The web reports a layout after renders even when nothing moved.
      await fireEvent(area, 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 600 } },
      });
      expect(easting()).toBe(panned);
    });

    it('keeps the pan when the drawing area gets shorter', async () => {
      const area = await openDrawing();
      await act(async () => {
        area.props.onResponderGrant(touchEvent(100, 100, 1));
        area.props.onResponderMove(touchEvent(160, 100, 2));
        area.props.onResponderRelease(touchEvent(160, 100, 3));
      });
      const panned = easting();
      // The element card shows under the drawing: the canvas is 80 px shorter.
      await fireEvent(area, 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 520 } },
      });
      expect(easting()).toBe(panned);
    });
  });

  describe('contractor of each work line (ADR-052)', () => {
    const press = (id: string) => fireEvent.press(screen.getByTestId(id));
    const disabled = (id: string) => screen.getByTestId(id).props.accessibilityState.disabled;

    /** One wizard after another: the second opens when the first is saved (same outbox). */
    function Harness({ wizard }: { wizard: UpdateWizardDeps }) {
      const [round, setRound] = useState(1);
      return (
        <UpdateWizardScreen
          key={round}
          target={{ kind: 'feature', feature: bundle.features[0] ?? (undefined as never) }}
          deps={{ ...wizard, newId: () => `00000000-0000-4000-8000-0000000000c${round}` }}
          onDone={() => setRound((r) => r + 1)}
          onCancel={() => undefined}
        />
      );
    }

    async function openWork() {
      const ctx = setup();
      ctx.files.set(`bundle-${USER}-${PROJECT}.json`, await vault.sealText(JSON.stringify(bundle)));
      ctx.api.online = false;
      await render(
        <I18nProvider storage={new InMemoryLocaleStorage()}>
          <FieldProvider projectId={PROJECT} userId={USER} deps={ctx.deps}>
            <Harness wizard={wizardDeps()} />
            <PendingScreen
              onBack={() => undefined}
              correctionDeps={{
                newId: () => '00000000-0000-4000-8000-0000000000c9',
                now: () => new Date('2026-10-30T10:00:00.000Z'),
              }}
            />
          </FieldProvider>
        </I18nProvider>,
      );
      await fireEvent.press(await screen.findByTestId('activity-civil'));
      await press('wizard-next');
      await screen.findByTestId(`work-C-01-${CONTRACTOR_A}`);
      return ctx;
    }

    /** From the work step to the saved update. */
    async function finish() {
      await press('wizard-next'); // location
      await press('wizard-next'); // photos
      await press('photo-general-camera');
      expect(await screen.findByText(`✓ ${t('field.update.photosComplete')}`)).toBeTruthy();
      await press('wizard-next');
      await press('acknowledge');
      await press('wizard-save');
    }

    it('offers each contractor of the line with scope and quantity left, and the company itself', async () => {
      await openWork();
      expect(screen.getByText('شركة الأمل')).toBeTruthy();
      // The contractor's part, and the own crew on the same part (ADR-083).
      expect(screen.getAllByText(new RegExp('نطاق العمل: حفر'))).toHaveLength(2);
      expect(
        within(screen.getByTestId('work-C-01-self:حفر')).getByText('نطاق العمل: حفر'),
      ).toBeTruthy();
      expect(screen.getByText(new RegExp(t('field.update.performerWholeLine')))).toBeTruthy();
      expect(
        screen.getByText(new RegExp(t('field.update.performerLeftQuantity', { left: ltr('5') }))),
      ).toBeTruthy();
      expect(screen.getByText(t('field.update.performerSelf'))).toBeTruthy();
      expect(screen.getByTestId('work-C-01-self:حفر')).toBeTruthy();
    });

    it('splits one line between two contractors and the company, and sends each performer', async () => {
      const { api, goOnline } = await openWork();
      for (let i = 0; i < 3; i++) await press(`work-C-01-${CONTRACTOR_A}-+1`);
      await press(`work-C-01-${CONTRACTOR_B}-+10`);
      await press('work-C-01-self:حفر-+1');
      // ADR-084: شركة النور has the box line whole, so it installs the box: not without its box.
      const B = `work-C-01-${CONTRACTOR_B}`;
      expect(screen.getByTestId(`${B}-materials-problem`)).toHaveTextContent(
        `⚠ ${t('installedMaterials.conflict.BOX_MATERIAL_REQUIRED')}`,
      );
      expect(screen.queryByTestId('work-C-01-self:حفر-materials-problem')).toBeNull();
      expect(disabled('wizard-next')).toBe(true);
      await press(`${B}-add-material`);
      await press(`${B}-offer-0`);
      await fireEvent.changeText(screen.getByTestId(`${B}-material-0-quantity`), '10');
      await fireEvent.changeText(screen.getByTestId(`${B}-material-0-bundleNo`), '1');
      // ADR-095: the colour is picked from the twelve, never typed.
      await fireEvent.press(screen.getByTestId(`${B}-material-0-tubeColour-red`));
      await waitFor(() => expect(disabled('wizard-next')).toBe(false));
      expect(screen.queryByTestId(`${B}-materials-problem`)).toBeNull();
      // ADR-085: the box line given whole takes its ports in the cabinet; the «حفر» part does not.
      expect(screen.queryByTestId(`work-C-01-${CONTRACTOR_A}-odf-ports`)).toBeNull();
      expect(screen.queryByTestId('work-C-01-self:حفر-odf-ports')).toBeNull();
      expect(screen.getByTestId(`${B}-odf-ports`)).toBeTruthy();
      await fireEvent.changeText(screen.getByTestId(`${B}-odf-0-odf`), '2');
      await fireEvent.changeText(screen.getByTestId(`${B}-odf-0-cassette`), '1');
      await fireEvent.changeText(screen.getByTestId(`${B}-odf-0-from`), '٥');
      await waitFor(() => expect(disabled('wizard-next')).toBe(true));
      expect(screen.getByTestId(`${B}-odf-0-problem`)).toHaveTextContent(
        t('odfPorts.problems.ODF_PORTS_INCOMPLETE'),
      );
      await fireEvent.changeText(screen.getByTestId(`${B}-odf-0-to`), '8');
      await waitFor(() => expect(disabled('wizard-next')).toBe(false));
      await finish();
      await waitFor(() => expect(screen.getAllByText(/لم يُرسل/).length).toBeGreaterThan(0));
      api.online = true;
      await act(async () => {
        goOnline();
      });
      await waitFor(() => expect(api.pushes).toHaveLength(1));
      expect(api.pushes[0]?.ops[0]).toMatchObject({
        payload: {
          lines: [
            {
              workOrderItemId: ITEM,
              quantity: '3',
              role: 'work',
              performer: { kind: 'contractor', contractorLineId: CONTRACTOR_A },
            },
            {
              workOrderItemId: ITEM,
              quantity: '10',
              role: 'work',
              performer: { kind: 'contractor', contractorLineId: CONTRACTOR_B },
              materials: [{ name: 'بوكس 8', quantity: '10' }],
              odfPorts: [{ odf: 2, cassette: 1, from: 5, to: 8 }],
            },
            {
              workOrderItemId: ITEM,
              quantity: '1',
              role: 'work',
              performer: { kind: 'self', scope: 'حفر' },
            },
          ],
        },
      });
    });

    it('picks an earlier work date, hides a contractor not yet registered then, and sends the date (ADR-057)', async () => {
      const { api, goOnline } = await openWork();
      // Today in Cairo (the clock says 30 Oct, 10:31 in Cairo); no later day.
      expect(shownDate('work-date-input')).toBe('2026-10-30');
      expect(disabled('work-date-next')).toBe(true);
      // No later day can be picked: the years stop at this one and a later day stays today.
      await act(async () => {
        fireEvent.press(screen.getByTestId('work-date-input-year'));
      });
      expect(screen.queryByTestId('work-date-input-year-2027')).toBeNull();
      await act(async () => {
        fireEvent.press(screen.getByTestId('work-date-input-year-2026'));
      });
      // A contractor line on today, then a day before his registration: the line goes, with a notice.
      await press(`work-C-01-${CONTRACTOR_A}-+1`);
      await pickDate('work-date-input', '2026-10-20');
      expect(shownDate('work-date-input')).toBe('2026-10-20');
      expect(screen.getByText(t('field.update.workDate.dropped'))).toBeTruthy();
      // شركة الأمل is registered from 25 Oct: not offered on the 20th. The other one and the
      // company itself stay.
      expect(screen.queryByTestId(`work-C-01-${CONTRACTOR_A}`)).toBeNull();
      expect(screen.getByTestId(`work-C-01-${CONTRACTOR_B}`)).toBeTruthy();
      await press('work-date-previous');
      expect(shownDate('work-date-input')).toBe('2026-10-19');
      await press('work-C-01-self:حفر-+1');
      await finish();
      await waitFor(() => expect(screen.getAllByText(/لم يُرسل/).length).toBeGreaterThan(0));
      api.online = true;
      await act(async () => {
        goOnline();
      });
      await waitFor(() => expect(api.pushes).toHaveLength(1));
      expect(api.pushes[0]?.ops[0]).toMatchObject({ payload: { workDate: '2026-10-19' } });
    });

    it('types the quantity, Arabic digits too, and refuses a wrong one at the line (user test item 27)', async () => {
      await openWork();
      const box = 'work-C-01-self:حفر-qty';
      await fireEvent.changeText(screen.getByTestId(box), '٧');
      await press('work-C-01-self:حفر-+1');
      expect(screen.getByTestId(box).props.value).toBe('8');
      await fireEvent.changeText(screen.getByTestId(box), '1.23456');
      expect(screen.getByTestId(`${box}-invalid`)).toHaveTextContent(
        t('field.correct.problems.QUANTITY_INVALID'),
      );
      expect(disabled('wizard-next')).toBe(true);
      await fireEvent.changeText(screen.getByTestId(box), '٢٫٥');
      expect(screen.queryByTestId(`${box}-invalid`)).toBeNull();
      expect(disabled('wizard-next')).toBe(false);
      // The typed value goes on to the review as typed.
      await press('wizard-next');
      await press('wizard-next');
      await press('photo-general-camera');
      expect(await screen.findByText(`✓ ${t('field.update.photosComplete')}`)).toBeTruthy();
      await press('wizard-next');
      expect(screen.getByTestId('review-line-C-01')).toHaveTextContent(
        t('field.update.reviewQuantity', { quantity: ltr('2.5'), unit: unitText('عدد') }),
        { exact: false },
      );
    });

    it('says a line is missing only after «التالي», at the step (user test item 26)', async () => {
      await openWork();
      expect(screen.queryByTestId('problem-NO_LINES')).toBeNull();
      expect(disabled('wizard-next')).toBe(false);
      await press('wizard-next');
      expect(screen.getByTestId('problem-NO_LINES')).toBeTruthy();
      expect(screen.getByTestId(`work-C-01-${CONTRACTOR_A}`)).toBeTruthy();
      await press('work-C-01-self:حفر-+1');
      expect(screen.queryByTestId('problem-NO_LINES')).toBeNull();
    });

    it('blocks a quantity above what is left of the contractor; the company itself has no limit', async () => {
      await openWork();
      // Bundle: 20 - 15 = 5 left. 6 is refused, naming the contractor and what is left.
      for (let i = 0; i < 6; i++) await press(`work-C-01-${CONTRACTOR_A}-+1`);
      const message = await screen.findByTestId(`contractor-exceeded-${CONTRACTOR_A}`);
      expect(JSON.stringify(message.props.children)).toContain('شركة الأمل');
      expect(screen.getByTestId('problem-CONTRACTOR_QUANTITY_EXCEEDED')).toBeTruthy();
      expect(disabled('wizard-next')).toBe(true);
      await press(`work-C-01-${CONTRACTOR_A}--1`);
      expect(screen.queryByTestId(`contractor-exceeded-${CONTRACTOR_A}`)).toBeNull();
      expect(disabled('wizard-next')).toBe(false);
      await press('work-C-01-self:حفر-+10');
      expect(disabled('wizard-next')).toBe(false);
    });

    it('shows the contractor message under his own stepper as soon as the quantity goes over (owner trial 2026-12-21)', async () => {
      await openWork();
      for (let i = 0; i < 5; i++) await press(`work-C-01-${CONTRACTOR_A}-+1`);
      expect(screen.queryByTestId(`contractor-exceeded-${CONTRACTOR_A}`)).toBeNull();
      await press(`work-C-01-${CONTRACTOR_A}-+1`);
      // In the contractor's own block, beside the number he is changing, not only at the page end.
      const block = screen.getByTestId(`work-C-01-${CONTRACTOR_A}`);
      expect(within(block).getByTestId(`contractor-exceeded-${CONTRACTOR_A}`)).toBeTruthy();
      expect(
        within(screen.getByTestId('work-C-01-self:حفر')).queryByTestId(/contractor-exceeded/),
      ).toBeNull();
    });

    it('says on the line itself when it goes above the work order quantity (owner trial 2026-12-21)', async () => {
      await openWork();
      await press('work-C-01-self:حفر-+10');
      expect(screen.queryByTestId('item-overrun-C-01')).toBeNull();
      await press('work-C-01-self:حفر-+1');
      expect(screen.getByTestId('item-overrun-C-01').props.children).toBe(
        t('field.warnings.ITEM_OVERRUN'),
      );
    });

    it('asks before «رجوع» drops what was typed: «إلغاء» keeps it, «حذف التعديلات» puts it back to zero (owner trial 2026-12-21)', async () => {
      await openWork();
      await press('work-C-01-self:حفر-+1');
      await press('work-C-01-self:حفر-+1');
      await press('wizard-back');
      // Still on the lines, with the question above the buttons.
      expect(screen.getByTestId('discard')).toBeTruthy();
      expect(screen.getByTestId('work-C-01-self:حفر')).toBeTruthy();
      await press('discard-no');
      expect(screen.queryByTestId('discard')).toBeNull();
      expect(screen.getByTestId('work-C-01-self:حفر-qty').props.value).toBe('2');
      await press('wizard-back');
      await press('discard-yes');
      // Back on the activity step; the same activity again shows nothing of the dropped lines.
      await press('activity-civil');
      await press('wizard-next');
      expect(screen.getByTestId('work-C-01-self:حفر-qty').props.value).toBe('');
    });

    it('goes back at once when nothing was typed (owner trial 2026-12-21)', async () => {
      await openWork();
      await press('wizard-back');
      expect(screen.queryByTestId('discard')).toBeNull();
      expect(screen.getByTestId('activity-civil')).toBeTruthy();
    });

    it('counts the own unsent updates of the phone in what is left', async () => {
      await openWork();
      for (let i = 0; i < 4; i++) await press(`work-C-01-${CONTRACTOR_A}-+1`);
      await finish();
      // Second wizard: 5 - 4 = 1 left.
      await fireEvent.press(await screen.findByTestId('activity-civil'));
      await press('wizard-next');
      await screen.findByTestId(`work-C-01-${CONTRACTOR_A}`);
      expect(
        screen.getByText(new RegExp(t('field.update.performerLeftQuantity', { left: ltr('1') }))),
      ).toBeTruthy();
      await press(`work-C-01-${CONTRACTOR_A}-+1`);
      expect(screen.queryByTestId(`contractor-exceeded-${CONTRACTOR_A}`)).toBeNull();
      await press(`work-C-01-${CONTRACTOR_A}-+1`);
      expect(await screen.findByTestId(`contractor-exceeded-${CONTRACTOR_A}`)).toBeTruthy();
      expect(disabled('wizard-next')).toBe(true);
    });

    it('records the materials under their works line, never as material lines (ADR-066)', async () => {
      const { api, goOnline } = await openWork();
      // No materials before the line has a quantity.
      expect(screen.queryByTestId('work-C-01-self:حفر-add-material')).toBeNull();
      await press('work-C-01-self:حفر-+1');
      await press('work-C-01-self:حفر-add-material');
      await press('work-C-01-self:حفر-offer-0');
      // A box needs its quantity, bundle number and tube colour. Nothing is red while they are
      // still empty (PR 7, the rule of user test item 26): «التالي» says it, at their fields.
      await screen.findByTestId('work-C-01-self:حفر-material-0');
      expect(screen.queryByTestId('work-C-01-self:حفر-material-0-quantity-error')).toBeNull();
      expect(screen.queryByTestId('work-C-01-self:حفر-material-0-bundleNo-error')).toBeNull();
      expect(screen.queryByTestId('problem-MATERIALS_EMPTY')).toBeNull();
      expect(disabled('wizard-next')).toBe(false);
      await press('wizard-next');
      expect(
        await screen.findByTestId('work-C-01-self:حفر-material-0-bundleNo-error'),
      ).toBeTruthy();
      expect(screen.getByTestId('work-C-01-self:حفر-material-0-quantity-error')).toBeTruthy();
      expect(screen.getByTestId('problem-MATERIALS_EMPTY')).toBeTruthy();
      expect(screen.getByTestId('work-C-01-self:حفر-material-0')).toBeTruthy();
      // A wrong value typed is said at once and keeps «التالي» closed.
      await fireEvent.changeText(screen.getByTestId('work-C-01-self:حفر-material-0-bundleNo'), '0');
      expect(screen.getByTestId('problem-MATERIALS')).toBeTruthy();
      expect(disabled('wizard-next')).toBe(true);
      await fireEvent.changeText(screen.getByTestId('work-C-01-self:حفر-material-0-quantity'), '١');
      await fireEvent.changeText(screen.getByTestId('work-C-01-self:حفر-material-0-bundleNo'), '٣');
      await fireEvent.press(screen.getByTestId('work-C-01-self:حفر-material-0-tubeColour-blue'));
      await waitFor(() => expect(disabled('wizard-next')).toBe(false));
      expect(screen.queryByTestId('problem-MATERIALS')).toBeNull();
      expect(screen.queryByTestId('problem-MATERIALS_EMPTY')).toBeNull();
      await finish();
      api.online = true;
      await act(async () => {
        goOnline();
      });
      await waitFor(() => expect(api.pushes).toHaveLength(1));
      expect(api.pushes[0]?.ops[0]).toMatchObject({
        payload: {
          lines: [
            {
              role: 'work',
              performer: { kind: 'self' },
              materials: [
                {
                  name: 'بوكس 8',
                  quantity: '1',
                  details: { bundleNo: 3, tubeColour: 'blue', drumStart: null, address: null },
                },
              ],
            },
          ],
        },
      });
    });

    it("picks the tube colour from the owner's twelve, never typed (ADR-095, user test item 33)", async () => {
      await openWork();
      await press('work-C-01-self:حفر-+1');
      await press('work-C-01-self:حفر-add-material');
      await press('work-C-01-self:حفر-offer-0');
      const colours = within(await screen.findByTestId('work-C-01-self:حفر-material-0-tubeColour'));
      expect(colours.getAllByRole('radio')).toHaveLength(12);
      expect(colours.getByText(t('installedMaterials.tubeColours.slate'))).toBeTruthy();
      await press('work-C-01-self:حفر-material-0-tubeColour-orange');
      expect(
        screen.getByTestId('work-C-01-self:حفر-material-0-tubeColour-orange').props
          .accessibilityState,
      ).toMatchObject({ selected: true });
      expect(screen.queryByTestId('work-C-01-self:حفر-material-0-tubeColour-error')).toBeNull();
    });

    it('removes a material from its line', async () => {
      await openWork();
      await press('work-C-01-self:حفر-+1');
      await press('work-C-01-self:حفر-add-material');
      await press('work-C-01-self:حفر-offer-0');
      expect(await screen.findByTestId('work-C-01-self:حفر-material-0')).toBeTruthy();
      await press('work-C-01-self:حفر-material-0-remove');
      expect(screen.queryByTestId('work-C-01-self:حفر-material-0')).toBeNull();
      expect(disabled('wizard-next')).toBe(false);
    });

    it('shows the translated reason when the server refuses the materials of a line', async () => {
      const { api, goOnline } = await openWork();
      api.rejectWith = 'CABLE_MISMATCH';
      await press('work-C-01-self:حفر-+1');
      await finish();
      api.online = true;
      await act(async () => {
        goOnline();
      });
      expect(await screen.findByText(t('field.pending.rejections.CABLE_MISMATCH'))).toBeTruthy();
    });

    // ADR-086: «في الانتظار» names the box that holds the port, as the web does.
    it('names the box that holds a taken ODF port in the pending screen', async () => {
      const { api, goOnline } = await openWork();
      api.rejectWith = 'ODF_PORTS_TAKEN';
      api.rejectDetails = { line: '0', box: 'Box 1 (1-4/1)', odf: '2', cassette: '1', port: '4' };
      await press('work-C-01-self:حفر-+1');
      await finish();
      api.online = true;
      await act(async () => {
        goOnline();
      });
      expect(
        await screen.findByText(
          t('field.pending.portsTaken', {
            box: ltr('Box 1 (1-4/1)'),
            odf: ltr('2'),
            cassette: ltr('1'),
            port: ltr('4'),
          }),
        ),
      ).toBeTruthy();
    });

    it('shows a returned line and corrects it offline; the correction goes out with the next sync (ADR-071)', async () => {
      const UPDATE_ID = '00000000-0000-4000-8000-0000000000aa';
      const { api, goOnline } = await openWork();
      await press('work-C-01-self:حفر-+1');
      await press('work-C-01-self:حفر-+1');
      await finish();
      // The server returned line 1 for a quantity correction; the pull brings its review.
      api.changes = [
        {
          id: UPDATE_ID,
          // The harness's first update.
          clientOpId: '00000000-0000-4000-8000-0000000000c1',
          featureId: BOX,
          featureType: 'box',
          drawingId: null,
          designRevisionId: REVISION,
          userId: USER,
          deviceId: '00000000-0000-4000-8000-0000000000d1',
          workType: 'civil',
          status: 'pending',
          lines: [
            {
              workOrderItemId: ITEM,
              quantity: '2',
              role: 'work',
              // The part it was recorded on (ADR-083); «حفر» does not install the box (ADR-084).
              performer: { kind: 'self', scope: 'حفر' },
              dimensions: null,
              part: null,
              review: {
                lineNo: 1,
                status: 'returned',
                quantity: '2',
                decisionCount: 1,
                correctionCount: 0,
                reason: 'المنفذ صندوق واحد',
                materials: [],
                odfPorts: [],
                part: null,
              },
            },
          ],
          label: null,
          note: null,
          capturedAt: '2026-10-30T08:31:00.000Z',
          workDate: '2026-10-30',
          receivedAt: '2026-10-30T09:00:00.000Z',
          gpsDistanceM: '120',
          flags: [],
          reviewReason: null,
          photos: [],
        },
      ];
      api.online = true;
      await act(async () => {
        goOnline();
      });
      await waitFor(() => expect(api.pushes).toHaveLength(1));
      const button = await screen.findByTestId(`correct-${UPDATE_ID}-1`);
      expect(screen.getByTestId(`line-${UPDATE_ID}-1`)).toHaveTextContent(
        t('field.pending.lineStatus.returned'),
        { exact: false },
      );
      // The record says its line's state, not «بانتظار المراجعة» over a returned line (item 42).
      expect(screen.getByTestId(`review-states-${UPDATE_ID}`)).toHaveTextContent(
        t('field.pending.lineStatus.returned'),
      );

      // Offline: the correction is kept on the phone.
      api.online = false;
      await fireEvent.press(button);
      expect(await screen.findByTestId('correct-reason')).toBeTruthy();
      await fireEvent.changeText(screen.getByTestId('correct-1-quantity'), '0');
      // Under the quantity box itself (owner trial 2026-12-21), not at the end of the page.
      expect(
        within(screen.getByTestId('correct-1-quantity-field')).getByTestId(
          'correct-problem-QUANTITY_INVALID',
        ),
      ).toBeTruthy();
      expect(disabled('correct-save')).toBe(true);
      // «إلغاء» with something typed asks first (owner trial 2026-12-21); «إلغاء» there stays.
      await press('correct-cancel');
      expect(screen.getByTestId('discard')).toBeTruthy();
      await press('discard-no');
      expect(screen.queryByTestId('discard')).toBeNull();
      await fireEvent.changeText(screen.getByTestId('correct-1-quantity'), '١');
      await waitFor(() => expect(disabled('correct-save')).toBe(false));
      await press('correct-save');
      // Back on the list: saved once, not offered again for the same return.
      expect(await screen.findByTestId('saved-1')).toBeTruthy();
      expect(screen.queryByTestId(`correct-${UPDATE_ID}-1`)).toBeNull();

      api.online = true;
      await act(async () => {
        goOnline();
      });
      await waitFor(() => expect(api.pushes).toHaveLength(2));
      expect(api.pushes[1]?.ops).toEqual([
        {
          kind: 'execution_line.correct',
          clientOpId: '00000000-0000-4000-8000-0000000000c9',
          capturedAt: '2026-10-30T10:00:00.000Z',
          payload: {
            updateId: UPDATE_ID,
            lineNo: 1,
            quantity: '1',
            dimensions: null,
            note: null,
            materials: [],
            // ADR-085: the «حفر» part records no ports, so the ones in force are kept.
            odfPorts: null,
            part: null,
            expectedDecisionCount: 1,
          },
        },
      ]);
    });

    it('shows the translated reason when the server refuses a contractor quantity', async () => {
      const { api, goOnline } = await openWork();
      api.rejectWith = 'CONTRACTOR_QUANTITY_EXCEEDED';
      await press(`work-C-01-${CONTRACTOR_A}-+1`);
      await finish();
      api.online = true;
      await act(async () => {
        goOnline();
      });
      expect(
        await screen.findByText(t('field.pending.rejections.CONTRACTOR_QUANTITY_EXCEEDED')),
      ).toBeTruthy();
    });

    it('translates the contractor, cabinet and materials refusal codes in Arabic, English and French', () => {
      const codes = [
        'CONTRACTOR_LINE_NOT_FOUND',
        'CONTRACTOR_QUANTITY_EXCEEDED',
        'CABINET_RECORDED_IN_OTHER_DRAWING',
        ...LINE_MATERIAL_PROBLEMS,
        'LINE_NOT_FOUND',
        'NOT_OWN_LINE',
        'LINE_NOT_RETURNED',
        'DECISION_CHANGED',
        'QUANTITY_NOT_VOLUME',
        'MATERIAL_NOT_FOUND',
      ] as const;
      for (const locale of ['ar', 'en', 'fr'] as const) {
        for (const code of codes) {
          const key = `field.pending.rejections.${code}` as const;
          expect(translate(locale, key)).not.toBe(key);
        }
      }
    });
  });

  describe('drawings', () => {
    const drawing = (drawingId: string, kind: 'general' | 'secondary', ordinal: number) => ({
      drawingId,
      siteId: SITE,
      siteName: 'Alpha',
      kind,
      ordinal,
      revision: {
        id: drawingId.replace(/b(\d)$/, 'c$1'),
        revNo: 1,
        publishedAt: '2026-10-29T08:00:00.000Z',
        tilesAvailable: false,
      },
    });
    const renderScreen = async (deps: FieldDeps) =>
      render(
        <I18nProvider storage={new InMemoryLocaleStorage()}>
          <FieldProvider projectId={PROJECT} userId={USER} deps={deps}>
            <CadScreen onUpdate={() => undefined} onOpenPending={() => undefined} />
          </FieldProvider>
        </I18nProvider>,
      );

    it('downloads the other drawings in the background and keeps the open one', async () => {
      const { api, deps, files } = setup();
      api.drawings = [drawing(DRAWING_1, 'general', 1), drawing(DRAWING_2, 'secondary', 1)];
      await renderScreen(deps);
      await fireEvent.press(await screen.findByTestId('download-bundle'));
      await waitFor(() => expect(api.bootstraps).toContain(DRAWING_2));
      await waitFor(() =>
        expect(files.has(`bundle-${USER}-${PROJECT}-${DRAWING_2}.json`)).toBe(true),
      );
      await fireEvent.press(await screen.findByTestId('drawing-picker-toggle'));
      await screen.findByTestId('drawing-picker');
      expect(screen.getByTestId(`drawing-${DRAWING_2}`)).toBeTruthy();
      expect(screen.queryByTestId('drawing-unavailable')).toBeNull();
      // Fetched once only.
      expect(api.bootstraps.filter((id) => id === DRAWING_2)).toHaveLength(1);
    });

    it('says so, and keeps the open drawing, when a picked drawing is not on the phone', async () => {
      const { api, deps } = setup();
      api.drawings = [drawing(DRAWING_1, 'general', 1), drawing(DRAWING_2, 'secondary', 1)];
      api.failDrawings.add(DRAWING_2);
      await renderScreen(deps);
      await fireEvent.press(await screen.findByTestId('download-bundle'));
      await fireEvent.press(await screen.findByTestId('drawing-picker-toggle'));
      await fireEvent.press(await screen.findByTestId(`drawing-${DRAWING_2}`));
      expect(await screen.findByText(t('mobileSites.notOnPhoneOffline'))).toBeTruthy();
      expect(t('mobileSites.notOnPhoneOffline')).toBe(
        'هذه الرسمة غير محمّلة على الهاتف، اتصل بالإنترنت لتحميلها',
      );
      // The drawing screen is still there (not replaced by the download screen).
      expect(screen.getByTestId('drawing-picker-toggle')).toBeTruthy();
    });
  });

  describe('supervisor sites (ADR-054)', () => {
    const renderScreen = (deps: FieldDeps) =>
      render(
        <I18nProvider storage={new InMemoryLocaleStorage()}>
          <FieldProvider projectId={PROJECT} userId={USER} deps={deps}>
            <CadScreen onUpdate={() => undefined} onOpenPending={() => undefined} />
          </FieldProvider>
        </I18nProvider>,
      );

    it('says the supervisor has no sites instead of showing an empty map', async () => {
      const { api, deps } = setup();
      api.scope = { kind: 'sites', siteIds: [] };
      await renderScreen(deps);
      await fireEvent.press(await screen.findByTestId('download-bundle'));
      expect(await screen.findByTestId('no-sites-message')).toBeTruthy();
      expect(t('mobileSites.noSites')).toBe(
        'ليس لديك مواقع في هذا المشروع. تواصل مع مدير المشروع.',
      );
      expect(screen.queryByTestId('cad-area')).toBeNull();
    });

    it('treats a bundle cached with the retired zones scope as stale and downloads again', async () => {
      const { api, deps, files } = setup();
      const old = { ...bundle, scope: { kind: 'zones', zoneIds: [BOX] } };
      files.set(`bundle-${USER}-${PROJECT}.json`, await vault.sealText(JSON.stringify(old)));
      await renderScreen(deps);
      await fireEvent.press(await screen.findByTestId('download-bundle'));
      expect(await screen.findByTestId('cad-area')).toBeTruthy();
      expect(api.bootstraps.length).toBeGreaterThan(0);
    });
  });

  describe('groups, dimensions and planning (ADR-056)', () => {
    const DIG = '00000000-0000-4000-8000-0000000000a7';
    const PLAN = '00000000-0000-4000-8000-0000000000a8';
    const line = (
      id: string,
      code: string,
      workType: 'civil' | 'planning',
      group: { main: string; sub: string | null },
      extra: Partial<OfflineBundle['catalog'][number]> = {},
    ): OfflineBundle['catalog'][number] => ({
      id,
      workOrderId: '00000000-0000-4000-8000-0000000000a6',
      workOrderNumber: 'WO-1',
      lineNo: 1,
      code,
      description: `بند ${code}`,
      unit: 'عدد',
      quantity: '100',
      workType,
      recordedQuantity: '0',
      contractors: [],
      group,
      needsDimensions: false,
      ...extra,
    });
    const grouped: OfflineBundle = {
      ...bundle,
      elementGroups: [
        { element: 'box', mains: ['حفر', 'غير موجود'] },
        { element: 'planning', mains: ['As Built'] },
      ],
      catalog: [
        line(
          DIG,
          'D-01',
          'civil',
          { main: 'حفر', sub: 'يدوي' },
          { unit: 'م3', needsDimensions: true },
        ),
        line(ITEM, 'D-02', 'civil', { main: 'حفر', sub: null }),
        line(PLAN, 'P-01', 'planning', { main: 'As Built', sub: null }),
      ],
    };
    const press = (id: string) => fireEvent.press(screen.getByTestId(id));
    const disabled = (id: string) => screen.getByTestId(id).props.accessibilityState.disabled;

    async function open(target: UpdateTarget, sealed: OfflineBundle = grouped) {
      const ctx = setup();
      ctx.files.set(`bundle-${USER}-${PROJECT}.json`, await vault.sealText(JSON.stringify(sealed)));
      ctx.api.online = false;
      const onDone = jest.fn();
      await render(
        <I18nProvider storage={new InMemoryLocaleStorage()}>
          <FieldProvider projectId={PROJECT} userId={USER} deps={ctx.deps}>
            <UpdateWizardScreen
              target={target}
              deps={wizardDeps()}
              onDone={onDone}
              onCancel={() => undefined}
            />
          </FieldProvider>
        </I18nProvider>,
      );
      return { ...ctx, onDone };
    }
    const boxTarget: UpdateTarget = { kind: 'feature', feature: bundle.features[0] as never };

    /** From the work step to the saved update (location stays empty). */
    async function finish() {
      await press('wizard-next'); // location
      await press('wizard-next'); // photos
      await press('photo-general-camera');
      expect(await screen.findByText(`✓ ${t('field.update.photosComplete')}`)).toBeTruthy();
      await press('wizard-next');
    }

    it('walks main group, sub group and line with a breadcrumb and a way back', async () => {
      await open(boxTarget);
      await fireEvent.press(await screen.findByTestId('activity-civil'));
      await press('wizard-next');
      // Only the main groups of a box that have lines; the unused one is not listed.
      await screen.findByTestId('group-main-حفر');
      expect(screen.queryByText('غير موجود')).toBeNull();
      expect(screen.queryByTestId('group-back')).toBeNull();
      await press('group-main-حفر');
      expect(screen.getByTestId('group-breadcrumb').props.children).toContain('حفر');
      // The line without a sub group shows directly beside the sub group.
      expect(screen.getByTestId('work-D-02-self')).toBeTruthy();
      await press('group-sub-يدوي');
      expect(screen.getByTestId('group-breadcrumb').props.children).toContain('يدوي');
      expect(screen.getByTestId('work-D-01-self')).toBeTruthy();
      expect(screen.queryByTestId('work-D-02-self')).toBeNull();
      await press('group-back');
      expect(screen.getByTestId('group-sub-يدوي')).toBeTruthy();
      await press('group-back');
      expect(screen.getByTestId('group-main-حفر')).toBeTruthy();
    });

    it('shows the total of a line already given a quantity, and counts it on the group', async () => {
      await open(boxTarget);
      await fireEvent.press(await screen.findByTestId('activity-civil'));
      await press('wizard-next');
      await press('group-main-حفر');
      await press('work-D-02-self-+10');
      expect(screen.getByTestId('entered-D-02')).toBeTruthy();
      // The unit once on its own line in the item card (owner trial 2026-12-07).
      expect(screen.getByTestId('unit-D-02')).toBeTruthy();
      await press('group-back');
      expect(
        screen.getByText(new RegExp(t('field.update.groups.enteredLines', { count: ltr('1') }))),
      ).toBeTruthy();
    });

    it('marks a group that holds a line with a blocking problem (owner trial 2026-12-21)', async () => {
      const withContractor: OfflineBundle = {
        ...grouped,
        catalog: grouped.catalog.map((entry) =>
          entry.id === ITEM
            ? {
                ...entry,
                contractors: [
                  {
                    contractorLineId: CONTRACTOR_A,
                    contractorId: '00000000-0000-4000-8000-0000000000d2',
                    contractorName: 'شركة الأمل',
                    scope: null,
                    quantity: '5',
                    recordedQuantity: '0',
                    registeredOn: null,
                  },
                ],
              }
            : entry,
        ),
      };
      await open(boxTarget, withContractor);
      await fireEvent.press(await screen.findByTestId('activity-civil'));
      await press('wizard-next');
      await press('group-main-حفر');
      await press(`work-D-02-${CONTRACTOR_A}-+10`);
      await press('group-back');
      expect(screen.getByTestId('group-problem-main-حفر')).toBeTruthy();
      await press('group-main-حفر');
      await press(`work-D-02-${CONTRACTOR_A}--10`);
      await press('group-back');
      expect(screen.queryByTestId('group-problem-main-حفر')).toBeNull();
    });

    it('types length, width and depth on a digging line and sends the dimensions', async () => {
      const { api, goOnline } = await open(boxTarget);
      await fireEvent.press(await screen.findByTestId('activity-civil'));
      await press('wizard-next');
      await press('group-main-حفر');
      await press('group-sub-يدوي');
      // No stepper on a dimensioned line; the quantity is computed.
      expect(screen.queryByTestId('work-D-01-self-+1')).toBeNull();
      await fireEvent.changeText(screen.getByTestId('work-D-01-self-length'), '10');
      await fireEvent.changeText(screen.getByTestId('work-D-01-self-width'), '0.35');
      expect(screen.getByTestId('work-D-01-self-qty').props.children).toContain('0');
      await fireEvent.changeText(screen.getByTestId('work-D-01-self-depth'), '0.9');
      expect(screen.getByTestId('work-D-01-self-qty').props.children).toContain('3.15');
      // A wrong value clears the quantity and says why.
      await fireEvent.changeText(screen.getByTestId('work-D-01-self-depth'), '0');
      expect(screen.getByTestId('work-D-01-self-dimensions-invalid')).toBeTruthy();
      // Editing replaces the set: one line for the performer.
      await fireEvent.changeText(screen.getByTestId('work-D-01-self-depth'), '1');
      expect(screen.getByTestId('work-D-01-self-qty').props.children).toContain('3.5');
      await finish();
      await press('acknowledge');
      await press('wizard-save');
      api.online = true;
      await act(async () => {
        goOnline();
      });
      await waitFor(() => expect(api.pushes).toHaveLength(1));
      expect(api.pushes[0]?.ops[0]).toMatchObject({
        payload: {
          featureId: BOX,
          lines: [
            {
              workOrderItemId: DIG,
              quantity: '3.5',
              role: 'work',
              performer: { kind: 'self' },
              dimensions: { lengthM: '10', widthM: '0.35', depthM: '1' },
            },
          ],
        },
      });
    });

    it('keeps the flat list when the server sends no map', async () => {
      await open(boxTarget, { ...grouped, elementGroups: [] });
      await fireEvent.press(await screen.findByTestId('activity-civil'));
      await press('wizard-next');
      expect(await screen.findByTestId('work-D-02-self')).toBeTruthy();
      expect(screen.queryByTestId('group-back')).toBeNull();
      expect(screen.queryByTestId('group-main-حفر')).toBeNull();
    });

    it('records a planning update on the drawing: no element, no GPS distance warning', async () => {
      const { api, goOnline, onDone } = await open({ kind: 'planning', drawingId: DRAWING_1 });
      // Planning is already the activity: the tool opens at the work step with the planning groups.
      await press('group-main-As Built');
      await press('work-P-01-self-+1');
      await finish();
      // The fix is 120 m from the box, but a planning update has no element to be far from.
      expect(screen.queryByTestId('warning-GPS_FAR')).toBeNull();
      expect(disabled('wizard-save')).toBe(false);
      await press('wizard-save');
      await waitFor(() => expect(onDone).toHaveBeenCalled());
      api.online = true;
      await act(async () => {
        goOnline();
      });
      await waitFor(() => expect(api.pushes).toHaveLength(1));
      const payload = (api.pushes[0]?.ops[0] as { payload: Record<string, unknown> }).payload;
      expect(payload).toMatchObject({
        featureId: null,
        drawingId: DRAWING_1,
        workType: 'planning',
        label: null,
        acknowledgedWarnings: [],
        workDate: '2026-10-30',
      });
    });

    it('lists a planning update in the pending screen without crashing on the empty element', async () => {
      const ctx = setup();
      ctx.files.set(
        `bundle-${USER}-${PROJECT}.json`,
        await vault.sealText(JSON.stringify(grouped)),
      );
      ctx.api.online = false;
      await render(
        <I18nProvider storage={new InMemoryLocaleStorage()}>
          <FieldProvider projectId={PROJECT} userId={USER} deps={ctx.deps}>
            <UpdateWizardScreen
              target={{ kind: 'planning', drawingId: DRAWING_1 }}
              deps={wizardDeps()}
              onDone={() => undefined}
              onCancel={() => undefined}
            />
            <PendingScreen onBack={() => undefined} />
          </FieldProvider>
        </I18nProvider>,
      );
      await press('group-main-As Built');
      await press('work-P-01-self-+1');
      await finish();
      await press('wizard-save');
      expect(await screen.findAllByText(/لم يُرسل/)).toBeTruthy();
      expect(
        screen.getAllByText(new RegExp(t('field.update.groups.planning'))).length,
      ).toBeGreaterThan(0);
    });

    it('offers the planning button of the open drawing on the CAD screen', async () => {
      const { api, deps } = setup();
      api.drawings = [
        {
          drawingId: DRAWING_1,
          siteId: SITE,
          siteName: 'Alpha',
          kind: 'general',
          ordinal: 1,
          revision: {
            id: REVISION,
            revNo: 1,
            publishedAt: '2026-10-29T08:00:00.000Z',
            tilesAvailable: false,
          },
        },
      ];
      const onPlanning = jest.fn();
      await render(
        <I18nProvider storage={new InMemoryLocaleStorage()}>
          <FieldProvider projectId={PROJECT} userId={USER} deps={deps}>
            <CadScreen
              onUpdate={() => undefined}
              onOpenPending={() => undefined}
              onPlanning={onPlanning}
            />
          </FieldProvider>
        </I18nProvider>,
      );
      await fireEvent.press(await screen.findByTestId('download-bundle'));
      await fireEvent(await screen.findByTestId('cad-area'), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 600 } },
      });
      await fireEvent.press(await screen.findByTestId('planning-button'));
      expect(onPlanning).toHaveBeenCalledWith(DRAWING_1);
    });
  });
});
