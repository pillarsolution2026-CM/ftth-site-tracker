import { fireEvent, screen } from '@testing-library/react-native';

/** Test helper: picks a day in a DateField (native version) year, month, then day. */
export async function pickDate(testID: string, iso: string): Promise<void> {
  const [year, month, day] = iso.split('-').map(Number) as [number, number, number];
  for (const [part, choice] of [
    ['year', year],
    ['month', month],
    ['day', day],
  ] as const) {
    await fireEvent.press(screen.getByTestId(`${testID}-${part}`));
    await fireEvent.press(screen.getByTestId(`${testID}-${part}-${choice}`));
  }
}

/** Test helper: the day a DateField shows (`YYYY-MM-DD`). */
export function shownDate(testID: string): string | undefined {
  return (screen.getByTestId(testID).props as { accessibilityValue?: { text?: string } })
    .accessibilityValue?.text;
}
