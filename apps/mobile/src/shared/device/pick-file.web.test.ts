import { acceptFor } from './pick-file.web';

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
