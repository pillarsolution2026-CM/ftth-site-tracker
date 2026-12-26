import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { translate } from '@ftth/i18n';
import type { LinePart } from '@ftth/shared';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { fitBounds, toScreen } from '../../cad/model/viewport';
import { shownPartOf } from '../model/part-picker';
import { ExecutedPartPicker } from './ExecutedPartPicker';

const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate('ar', key, params);
const LINE = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
];
const SIZE = { width: 400, height: 280 };
const viewport = fitBounds({ minX: 0, maxX: 100, minY: 0, maxY: 0 }, SIZE.width, SIZE.height, 32);
const tapAt = async (x: number, y: number) => {
  const { sx, sy } = toScreen(viewport, x, y);
  const touch = {
    pageX: sx,
    pageY: sy,
    locationX: sx,
    locationY: sy,
    identifier: 0,
    timestamp: 10,
  };
  const bank = (active: boolean) => [
    {
      touchActive: active,
      startPageX: sx,
      startPageY: sy,
      startTimeStamp: 0,
      currentPageX: sx,
      currentPageY: sy,
      currentTimeStamp: 10,
      previousPageX: sx,
      previousPageY: sy,
      previousTimeStamp: 10,
    },
  ];
  const history = (active: boolean) => ({
    numberActiveTouches: active ? 1 : 0,
    indexOfSingleActiveTouch: 0,
    mostRecentTimeStamp: 10,
    touchBank: bank(active),
  });
  const map = await screen.findByTestId('part-map');
  await fireEvent(map, 'responderGrant', {
    nativeEvent: { touches: [touch], changedTouches: [touch], pageX: sx, pageY: sy, timestamp: 10 },
    touchHistory: history(true),
  });
  await fireEvent(map, 'responderRelease', {
    nativeEvent: { touches: [], changedTouches: [touch], pageX: sx, pageY: sy, timestamp: 20 },
    touchHistory: history(false),
  });
};

function Harness({
  kinds,
  seen,
}: {
  kinds: readonly ('whole' | 'between' | 'point')[];
  seen: (part: LinePart | null) => void;
}) {
  const [part, setPart] = useState<LinePart | null>(null);
  return (
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <ExecutedPartPicker
        line={LINE}
        executed={[
          [
            [0, 0],
            [20, 0],
          ],
        ]}
        kinds={kinds}
        part={part}
        shown={shownPartOf(null, 'r', LINE, part)}
        onChange={(next) => {
          seen(next);
          setPart(next);
        }}
        scene={null}
      />
    </I18nProvider>
  );
}

async function open(kind: 'between' | 'point', kinds: ('whole' | 'between' | 'point')[]) {
  const seen = jest.fn();
  await render(<Harness kinds={kinds} seen={seen} />);
  await fireEvent.press(await screen.findByTestId(`part-kind-${kind}`));
  await fireEvent(await screen.findByTestId('part-map'), 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, ...SIZE } },
  });
  return seen;
}

describe('the executed part picker (ADR-097)', () => {
  it('«المسار كله» is one tap, with no picture', async () => {
    const seen = jest.fn();
    await render(<Harness kinds={['whole', 'between']} seen={seen} />);
    await fireEvent.press(await screen.findByTestId('part-kind-whole'));
    expect(seen).toHaveBeenLastCalledWith({ kind: 'whole' });
    expect(screen.queryByTestId('part-map')).toBeNull();
  });

  it('marks a part with a first and a last tap, snapped to the route, numbered 1 and 2', async () => {
    const seen = await open('between', ['whole', 'between']);
    expect(screen.getByText(t('executedPart.pickFirst'))).toBeTruthy();
    await tapAt(10, 1);
    expect(seen).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'between' }));
    expect(screen.getByText(t('executedPart.pickLast'))).toBeTruthy();
    expect(await screen.findByTestId('part-end-1')).toBeTruthy();
    await tapAt(60, -1);
    const [last] = seen.mock.calls.slice(-1);
    expect(last?.[0]).toMatchObject({ kind: 'between' });
    const part = last?.[0] as Extract<LinePart, { kind: 'between' }>;
    expect(part.from[1]).toBe(0);
    expect(part.from[0]).toBeCloseTo(10, 0);
    expect(part.to[0]).toBeCloseTo(60, 0);
    expect(await screen.findByTestId('part-end-2')).toBeTruthy();
    expect(screen.getByTestId('part-marked')).toBeTruthy();
    // The stretch already executed is shown with its word.
    expect(screen.getByTestId('part-executed-0')).toBeTruthy();
    expect(screen.getByTestId('part-executed-word-0')).toBeTruthy();
    // The length on the drawing is information only.
    expect(screen.getByTestId('part-summary').props.children.join('')).toContain('50.0');
  });

  it('says a tap off the route is too far, and the same point twice is refused', async () => {
    await open('between', ['whole', 'between']);
    await tapAt(50, 60);
    expect(screen.getByText(t('executedPart.tooFar'))).toBeTruthy();
    await tapAt(50, 0);
    await tapAt(50, 0);
    expect(screen.getByText(t('executedPart.samePoint'))).toBeTruthy();
  });

  it('marks one place with one tap and can be marked again', async () => {
    const seen = await open('point', ['point', 'whole', 'between']);
    expect(screen.getByText(t('executedPart.pickPlace'))).toBeTruthy();
    await tapAt(40, 0);
    expect(seen.mock.calls.slice(-1)[0]?.[0]).toMatchObject({ kind: 'point' });
    await fireEvent.press(await screen.findByTestId('part-again'));
    expect(seen.mock.calls.slice(-1)[0]?.[0]).toBeNull();
  });
});
