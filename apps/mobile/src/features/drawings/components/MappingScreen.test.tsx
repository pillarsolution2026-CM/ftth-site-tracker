import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { strToU8 } from 'fflate';
import type { CadMappingInput, DrawingKind } from '@ftth/shared';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ApiError } from '../../auth/api/api-client';
import type { MappingApi } from '../api/mapping-api';
import {
  F1,
  P1,
  fakeMappingApi,
  mappingView,
  placementDrawing,
  savedMapping,
} from '../model/drawings-fixtures';
import { MappingScreen } from './MappingScreen';
import type { PlacementDevice } from './PlacementSection';

const KML = `<kml><Document>
  <Placemark><name>CAB 1-7</name><Point><coordinates>31.2357,30.0444</coordinates></Point></Placemark>
  <Placemark><name>B2</name><Point><coordinates>31.2367375,30.0444</coordinates></Point></Placemark>
</Document></kml>`;

const PICKED = { name: 'site.kml', size: 10, mimeType: 'application/xml', uri: 'file:///site.kml' };

function device(over: Partial<PlacementDevice> = {}): PlacementDevice {
  return {
    pick: jest.fn(async () => ({ file: PICKED })),
    readBytes: jest.fn(async () => strToU8(KML)),
    locate: jest.fn(async () => ({ lat: 30.0444, lon: 31.2357 })),
    ...over,
  };
}

function api(over: Partial<MappingApi> = {}): MappingApi {
  return fakeMappingApi({
    getMapping: jest.fn(async () => mappingView({ mapping: savedMapping() })),
    placementDrawing: jest.fn(async () => placementDrawing()),
    ...over,
  });
}

async function setup(
  mappingApi: MappingApi,
  phone: PlacementDevice,
  kind: DrawingKind = 'general',
) {
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <MappingScreen
        projectId={P1}
        cadFileId={F1}
        fileName="a.dxf"
        kind={kind}
        superseded={false}
        draftRevisionId={null}
        canWrite
        api={mappingApi}
        device={phone}
        onBack={jest.fn()}
        onBuilt={jest.fn()}
      />
    </I18nProvider>,
  );
}

const savedInput = (save: jest.Mock): CadMappingInput =>
  (save.mock.calls[0] as unknown[])[2] as CadMappingInput;

jest.setTimeout(30_000);

describe('MappingScreen placement (ADR-074 part 5-C2)', () => {
  it('adds a point from a drawing item and the phone GPS, then saves it with the mapping', async () => {
    const saveMapping = jest.fn(async () => savedMapping({ version: 4 }));
    const phone = device();
    await setup(api({ saveMapping }), phone);
    expect(await screen.findByTestId('placement')).toBeTruthy();
    // Nothing changed yet: save stays off.
    expect(screen.getByTestId('mapping-save').props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(await screen.findByTestId('placement-item-A1'));
    await fireEvent.press(screen.getByTestId('placement-locate'));
    await waitFor(() => expect(screen.getByTestId('placement-lat').props.value).toBe('30.0444000'));
    await fireEvent.press(screen.getByTestId('placement-add-point'));
    expect(await screen.findByTestId('point-P1')).toBeTruthy();
    expect(screen.getByTestId('placement-summary')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('mapping-save'));
    await waitFor(() => expect(saveMapping).toHaveBeenCalled());
    const placement = savedInput(saveMapping).placement;
    expect(placement?.points).toEqual([
      expect.objectContaining({
        id: 'P1',
        handle: 'A1',
        drawing: { x: 0, y: 0 },
        lat: 30.0444,
        lon: 31.2357,
        source: 'typed',
      }),
    ]);
  });

  it('refuses a bad Lat/Lon typed by hand, and takes Arabic digits', async () => {
    await setup(api(), device({ locate: jest.fn(async () => null) }));
    await fireEvent.press(await screen.findByTestId('placement-manual'));
    await fireEvent.changeText(screen.getByTestId('placement-x'), '١٠٠');
    await fireEvent.changeText(screen.getByTestId('placement-y'), '0');
    await fireEvent.changeText(screen.getByTestId('placement-lat'), '95');
    await fireEvent.changeText(screen.getByTestId('placement-lon'), '31');
    await fireEvent.press(screen.getByTestId('placement-add-point'));
    expect(screen.getByTestId('placement-add-error')).toBeTruthy();
    expect(screen.queryByTestId('point-P1')).toBeNull();
    await fireEvent.press(screen.getByTestId('placement-locate'));
    await waitFor(() => expect(screen.getByTestId('placement-add-error')).toBeTruthy());
    await fireEvent.changeText(screen.getByTestId('placement-lat'), '٣٠٫٠٤');
    await fireEvent.press(screen.getByTestId('placement-add-point'));
    expect(await screen.findByTestId('point-P1')).toBeTruthy();
    expect(screen.queryByTestId('placement-add-error')).toBeNull();
  });

  it('reads a KML, matches its names to items and adds them as KML points', async () => {
    const saveMapping = jest.fn(async () => savedMapping({ version: 4 }));
    const phone = device();
    await setup(api({ saveMapping }), phone);
    await fireEvent.press(await screen.findByTestId('placement-kml-pick'));
    expect(await screen.findByTestId('placemark-p0')).toBeTruthy();
    expect(phone.pick).toHaveBeenCalledWith(['kml', 'kmz']);
    await fireEvent.press(screen.getByTestId('placement-kml-add'));
    expect(await screen.findByTestId('point-P2')).toBeTruthy();
    expect(screen.getByTestId('placement-preview')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('mapping-save'));
    await waitFor(() => expect(saveMapping).toHaveBeenCalled());
    const points = savedInput(saveMapping).placement?.points ?? [];
    expect(points.map((p) => [p.handle, p.source])).toEqual([
      ['A1', 'kml'],
      ['A2', 'kml'],
    ]);
  });

  it('says when the file is not KML', async () => {
    await setup(api(), device({ readBytes: jest.fn(async () => strToU8('not a kml')) }));
    await fireEvent.press(await screen.findByTestId('placement-kml-pick'));
    expect(await screen.findByTestId('placement-kml-error')).toBeTruthy();
  });

  it("brings the General's cabinets into a Secondary, and shows a refusal", async () => {
    const cabinet = {
      id: 'G1',
      drawing: { x: 0, y: 0 },
      handle: 'A1',
      label: '1-7',
      lat: 30.0444,
      lon: 31.2357,
      source: 'general_cabinet' as const,
      excluded: false,
    };
    const generalCabinets = jest
      .fn()
      .mockRejectedValueOnce(new ApiError('CONFLICT', 409, 'no', { reason: 'GENERAL_NOT_PLACED' }))
      .mockResolvedValueOnce({ points: [cabinet], matchedCount: 1, truncated: false });
    await setup(api({ generalCabinets }), device(), 'secondary');
    await fireEvent.press(await screen.findByTestId('placement-cabinets-fetch'));
    expect(await screen.findByTestId('placement-cabinets-message')).toBeTruthy();
    expect(screen.queryByTestId('point-G1')).toBeNull();
    await fireEvent.press(screen.getByTestId('placement-cabinets-fetch'));
    expect(await screen.findByTestId('point-G1')).toBeTruthy();
  });

  it('a General has no cabinets button; an unsaved mapping asks to save the rules first', async () => {
    await setup(
      api({
        getMapping: jest.fn(async () => mappingView()),
        placementDrawing: jest.fn(async () => placementDrawing()),
      }),
      device(),
    );
    expect(await screen.findByTestId('placement-add')).toBeTruthy();
    expect(screen.queryByTestId('placement-cabinets')).toBeNull();
    expect(screen.getByTestId('placement-x')).toBeTruthy();
  });
});
