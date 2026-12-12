import { Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import {
  isDarkFor,
  isThemeChoice,
  type ThemeChoice,
  type ThemeChoiceStorage,
} from './theme-choice';
import { ThemeProvider, useThemeChoice } from './ThemeProvider';
import { useTheme } from './theme';

describe('theme choice (settings)', () => {
  it('follows the phone only when asked to', () => {
    expect(isDarkFor('system', 'dark')).toBe(true);
    expect(isDarkFor('system', 'light')).toBe(false);
    expect(isDarkFor('dark', 'light')).toBe(true);
    expect(isDarkFor('light', 'dark')).toBe(false);
    expect(isThemeChoice('dark')).toBe(true);
    expect(isThemeChoice('blue')).toBe(false);
  });

  it('keeps the choice and switches the colours at once', async () => {
    let stored: ThemeChoice | null = null;
    const storage: ThemeChoiceStorage = {
      read: async () => stored,
      write: async (choice) => {
        stored = choice;
      },
    };
    function Probe() {
      const theme = useTheme();
      const { setChoice } = useThemeChoice();
      return (
        <Text testID="probe" onPress={() => setChoice('dark')}>
          {theme.dark ? 'dark' : 'light'}
        </Text>
      );
    }
    await render(
      <ThemeProvider storage={storage}>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('light');
    await fireEvent.press(screen.getByTestId('probe'));
    expect(screen.getByTestId('probe')).toHaveTextContent('dark');
    expect(stored).toBe('dark');
  });
});
