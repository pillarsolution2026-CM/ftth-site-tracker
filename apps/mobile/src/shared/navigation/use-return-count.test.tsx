import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { useReturnCount } from './use-return-count';

let focus: (() => void) | null = null;
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => {
    focus = effect;
  },
}));

function Probe() {
  return <Text testID="returns">{String(useReturnCount())}</Text>;
}

describe('useReturnCount', () => {
  it('counts each return to the screen, not its first showing', async () => {
    await render(<Probe />);
    await act(async () => focus?.());
    expect(screen.getByTestId('returns')).toHaveTextContent('0');
    await act(async () => focus?.());
    expect(screen.getByTestId('returns')).toHaveTextContent('1');
    await act(async () => focus?.());
    expect(screen.getByTestId('returns')).toHaveTextContent('2');
  });
});
