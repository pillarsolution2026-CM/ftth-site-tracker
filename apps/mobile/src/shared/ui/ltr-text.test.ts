import type { TextStyle } from 'react-native';

/** The style as built on a platform (the module reads `Platform.OS` once, when loaded). */
function ltrTextOn(os: string): TextStyle {
  let style: TextStyle = {};
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({ Platform: { OS: os } }));
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    style = (require('./ltr-text') as { ltrText: TextStyle }).ltrText;
  });
  return style;
}

describe('ltrText (owner trial 2026-12-07)', () => {
  afterEach(() => jest.dontMock('react-native'));

  it('isolates on the iPhone web app: Safari ignores the direction alone on part of a line', () => {
    expect(ltrTextOn('web')).toEqual({ writingDirection: 'ltr', unicodeBidi: 'isolate' });
  });

  it('keeps the plain direction in the phone apps', () => {
    expect(ltrTextOn('android')).toEqual({ writingDirection: 'ltr' });
  });
});
