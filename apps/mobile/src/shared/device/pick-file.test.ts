import { PickerUnavailableError, hasExtension, pickFile } from './pick-file';

const mockGetDocumentAsync = jest.fn();
jest.mock('expo-document-picker', () => ({ getDocumentAsync: mockGetDocumentAsync }), {
  virtual: true,
});

describe('pickFile (ADR-074 part 5)', () => {
  beforeEach(() => mockGetDocumentAsync.mockReset());

  it('answers the picked file, null on cancel, and wrongType for another extension', async () => {
    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ name: 'Site.DWG', size: 12, uri: 'file:///Site.DWG' }],
    });
    expect(await pickFile(['dwg', 'dxf'])).toEqual({
      file: {
        name: 'Site.DWG',
        size: 12,
        mimeType: 'application/octet-stream',
        uri: 'file:///Site.DWG',
      },
    });
    mockGetDocumentAsync.mockResolvedValueOnce({ canceled: true, assets: null });
    expect(await pickFile(['dwg'])).toBeNull();
    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ name: 'photo.jpg', uri: 'file:///photo.jpg' }],
    });
    expect(await pickFile(['dwg'])).toEqual({ wrongType: 'photo.jpg' });
  });

  it('reports an app without the picker', async () => {
    mockGetDocumentAsync.mockRejectedValueOnce(new Error('native module missing'));
    await expect(pickFile(['dwg'])).rejects.toBeInstanceOf(PickerUnavailableError);
  });

  it('checks extensions ignoring case', () => {
    expect(hasExtension('a.DxF', ['dxf'])).toBe(true);
    expect(hasExtension('a.dxf.bak', ['dxf'])).toBe(false);
  });
});
