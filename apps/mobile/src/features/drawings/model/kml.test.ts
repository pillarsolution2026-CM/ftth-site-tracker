import { strToU8, zipSync } from 'fflate';
import { parseKml, readKmlBytes } from './kml';

const KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Site</name>
  <Placemark><name>CAB 1-7</name><ExtendedData><Data name="x"><name>no</name></Data></ExtendedData>
    <Point><coordinates>31.2357,30.0444,0</coordinates></Point></Placemark>
  <Placemark><name><![CDATA[B&amp;2]]></name><LineString><coordinates>31,30 32,31</coordinates></LineString></Placemark>
  <Placemark><name>Box &amp; 2</name><Point><coordinates> 31.2367,30.0444 </coordinates></Point></Placemark>
</Document></kml>`;

describe('KML / KMZ on the phone (ADR-074 part 5-C2)', () => {
  it('reads the Point placemarks with their own names, skipping lines', () => {
    expect(parseKml(KML)).toEqual({
      ok: true,
      placemarks: [
        { id: 'p0', name: 'CAB 1-7', lat: 30.0444, lon: 31.2357 },
        { id: 'p2', name: 'Box & 2', lat: 30.0444, lon: 31.2367 },
      ],
    });
  });

  it('tells a file that is not KML from a KML without points', () => {
    expect(parseKml('hello')).toEqual({ ok: false, error: 'unreadable' });
    expect(parseKml('<kml><Document/></kml>')).toEqual({ ok: false, error: 'noPoints' });
  });

  it('unzips a KMZ (doc.kml first) and reads plain KML bytes', () => {
    const kmz = zipSync({ 'files/other.kml': strToU8('<kml></kml>'), 'doc.kml': strToU8(KML) });
    const fromKmz = readKmlBytes(kmz);
    expect(fromKmz.ok && fromKmz.placemarks.length).toBe(2);
    const plain = readKmlBytes(strToU8(KML));
    expect(plain.ok && plain.placemarks[0]?.name).toBe('CAB 1-7');
    expect(readKmlBytes(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2]))).toEqual({
      ok: false,
      error: 'unreadable',
    });
  });
});
