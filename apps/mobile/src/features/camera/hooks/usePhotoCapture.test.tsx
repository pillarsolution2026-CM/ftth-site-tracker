import { act, renderHook } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { usePhotoCapture } from './usePhotoCapture';

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: () => ({
      resize: () => ({
        renderAsync: async () => ({
          saveAsync: async () => ({ uri: 'file:///resized.jpg' }),
        }),
      }),
    }),
  },
}));
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digest: jest.fn(async () => new Uint8Array([1, 2, 3]).buffer),
  randomUUID: () => '00000000-0000-4000-8000-000000000001',
}));
jest.mock('expo-file-system', () => ({
  File: class {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    async bytes() {
      return new Uint8Array([9, 9, 9, 9]);
    }
    delete() {}
    create() {}
    async write() {}
  },
}));
jest.mock('react-native-view-shot', () => ({
  captureRef: jest.fn(async () => 'file:///shot.jpg'),
}));
jest.mock('../../../shared/crypto/device-key', () => ({
  deviceVault: () => ({ sealBytes: async (b: Uint8Array) => b }),
}));
jest.mock('../../../shared/device/files', () => ({
  deleteFile: jest.fn(),
  photoFile: (id: string) => ({
    uri: `file:///photos/${id}`,
    create() {},
    async write() {},
  }),
}));

const pickerResult = {
  canceled: false,
  assets: [{ uri: 'file:///picked.jpg', width: 3000, height: 2000 }],
};
const request = {
  requirementKey: 'general',
  gps: null,
  watermark: { featureCode: 'C-1', featureType: 'cabinet', author: 'مشرف' },
};

async function runCapture(source?: 'camera' | 'library') {
  const { result } = await renderHook(() => usePhotoCapture());
  let promise!: Promise<unknown>;
  await act(async () => {
    promise = result.current.capture({ ...request, source });
  });
  // The watermark composer must be rendered; its image load lets the capture continue.
  // Call the composed image's load callback, as the screen's rendered composer would.
  const children = (
    result.current.composer?.props as
      { children?: Array<{ props: { onLoad?: () => void } }> } | undefined
  )?.children;
  await act(async () => {
    children?.[0]?.props.onLoad?.();
  });
  return promise;
}

describe('usePhotoCapture sources', () => {
  beforeEach(() => jest.clearAllMocks());

  it('takes the photo with the camera by default', async () => {
    (ImagePicker.launchCameraAsync as jest.Mock).mockResolvedValue(pickerResult);
    const photo = await runCapture();
    expect(ImagePicker.launchCameraAsync).toHaveBeenCalledTimes(1);
    expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
    expect(photo).toMatchObject({ requirementKey: 'general', sizeBytes: 4 });
  });

  it('picks an existing photo from the library with the same pipeline and no camera permission', async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue(pickerResult);
    const photo = await runCapture('library');
    expect(ImagePicker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        mediaTypes: ['images'],
        allowsMultipleSelection: false,
        allowsEditing: false,
      }),
    );
    expect(photo).toMatchObject({
      requirementKey: 'general',
      sizeBytes: 4,
      sha256: '010203',
      gps: null,
    });
  });

  it('answers null when the library picker is cancelled', async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
      canceled: true,
      assets: null,
    });
    expect(await runCapture('library')).toBeNull();
  });
});
