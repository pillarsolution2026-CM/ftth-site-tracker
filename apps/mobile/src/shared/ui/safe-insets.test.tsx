import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { I18nProvider } from '../i18n/I18nProvider';
import { BottomBar } from './BottomBar';
import { ScreenHeader } from './ScreenHeader';

const metrics = {
  frame: { x: 0, y: 0, width: 400, height: 800 },
  insets: { top: 40, right: 0, bottom: 24, left: 0 },
};

function style(testID: string) {
  return StyleSheet.flatten(screen.getByTestId(testID).props.style) as {
    paddingTop?: number;
    paddingBottom?: number;
  };
}

// Found on the emulator (2026-12-12): the header sat under the clock and battery.
describe('the header and the bottom bar step clear of the phone bars', () => {
  it('pads the header by the status bar and the bottom bar by the gesture bar', async () => {
    await render(
      <SafeAreaProvider initialMetrics={metrics}>
        <I18nProvider initialLocale="ar">
          <ScreenHeader title="الرسومات" />
          <BottomBar
            current="home"
            items={[
              {
                key: 'home',
                label: 'المشاريع',
                icon: 'home',
                onPress: () => {},
                testID: 'tab-home',
              },
            ]}
          />
        </I18nProvider>
      </SafeAreaProvider>,
    );
    expect(style('screen-header').paddingTop).toBeGreaterThanOrEqual(40 + 8);
    expect(style('bottom-bar').paddingBottom).toBeGreaterThanOrEqual(24);
  });
});
