import { useState } from 'react';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Polyline } from '@ftth/geo';
import type { LinePart } from '@ftth/shared';
import { renderScreen } from '@/test-utils/render';
import { boundsOf, fitBounds, toScreen } from '../model/map-model';
import { routeFeature } from '../model/part-picker-model';
import { PartPicker, type PartPickerProps } from './part-picker';

/** A 100 m route east: the picture is the 640 × 420 map the hook starts with. */
const LINE: Polyline = [
  { x: 500000, y: 3300000 },
  { x: 500100, y: 3300000 },
];
const bounds = boundsOf([routeFeature(LINE)]);
if (!bounds) throw new Error('bounds');
const VIEW = fitBounds(bounds, 640, 420);

/** Where a point of the route is on the picture, as a click would give it. */
const click = (x: number, y = 3300000) => {
  const { sx, sy } = toScreen(VIEW, x, y);
  fireEvent.click(document.querySelector('[data-part-map]') as HTMLElement, {
    clientX: sx,
    clientY: sy,
  });
};

function Harness(props: Partial<PartPickerProps> & { onValue?: (part: LinePart | null) => void }) {
  const [value, setValue] = useState<LinePart | null>(props.value ?? null);
  return (
    <PartPicker
      id="test"
      line={LINE}
      {...props}
      value={value}
      onChange={(part) => {
        setValue(part);
        props.onValue?.(part);
      }}
    />
  );
}

const radio = (name: string) => screen.getByRole('radio', { name });

describe('the picker of the executed part (ADR-097)', () => {
  it('offers the whole route, a part of it and one place', async () => {
    const onValue = vi.fn();
    const user = userEvent.setup();
    renderScreen(<Harness onValue={onValue} />);
    expect(screen.getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual([
      'Whole route',
      'A part of it',
      'One place',
    ]);
    await user.click(radio('Whole route'));
    expect(onValue).toHaveBeenLastCalledWith({ kind: 'whole' });
    expect(screen.getByText(/100 m on the drawing/)).toBeInTheDocument();
  });

  it('puts «one place» first for works that sit at one place', () => {
    renderScreen(<Harness onePlaceFirst />);
    expect(screen.getAllByRole('radio')[0]).toBe(radio('One place'));
  });

  it('a part: the first click is the first point, the second the last, both are numbered handles', async () => {
    const onValue = vi.fn();
    const user = userEvent.setup();
    renderScreen(<Harness onValue={onValue} />);
    await user.click(radio('A part of it'));
    expect(screen.getByText('Tap the first point on the route')).toBeInTheDocument();
    click(500020);
    expect(screen.getByText('Tap the last point on the route')).toBeInTheDocument();
    expect(onValue).toHaveBeenLastCalledWith(null);
    click(500070);
    expect(onValue).toHaveBeenLastCalledWith({
      kind: 'between',
      from: [500020, 3300000],
      to: [500070, 3300000],
    });
    expect(screen.getByRole('slider', { name: 'First point' })).toHaveTextContent('1');
    expect(screen.getByRole('slider', { name: 'Last point' })).toHaveTextContent('2');
    expect(screen.getByText(/50 m on the drawing/)).toBeInTheDocument();
    expect(document.querySelector('[data-marked-part]')).not.toBeNull();
  });

  it('refuses a click away from the route and the same point twice, and says why', async () => {
    const onValue = vi.fn();
    const user = userEvent.setup();
    renderScreen(<Harness onValue={onValue} />);
    await user.click(radio('A part of it'));
    click(500020, 3300000 + 40 * VIEW.metresPerPixel);
    expect(screen.getByRole('alert')).toHaveTextContent('That point is off the route');
    click(500020);
    expect(screen.queryByRole('alert')).toBeNull();
    click(500020);
    expect(screen.getByRole('alert')).toHaveTextContent('Choose two different points.');
    expect(onValue).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'between' }));
  });

  it('the third click starts again', async () => {
    const onValue = vi.fn();
    const user = userEvent.setup();
    renderScreen(<Harness onValue={onValue} />);
    await user.click(radio('A part of it'));
    click(500020);
    click(500070);
    click(500090);
    expect(onValue).toHaveBeenLastCalledWith(null);
    expect(screen.getByText('Tap the last point on the route')).toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Last point' })).toBeNull();
  });

  it('one place: a click marks it', async () => {
    const onValue = vi.fn();
    const user = userEvent.setup();
    renderScreen(<Harness onValue={onValue} />);
    await user.click(radio('One place'));
    click(500030);
    expect(onValue).toHaveBeenLastCalledWith({ kind: 'point', at: [500030, 3300000] });
    expect(screen.getByRole('slider', { name: 'One place' })).toBeInTheDocument();
  });

  it('moves an end along the route with the arrow keys: 1 m, Shift 10 m, never onto the other end', async () => {
    const onValue = vi.fn();
    const user = userEvent.setup();
    renderScreen(
      <Harness
        value={{ kind: 'between', from: [500020, 3300000], to: [500022, 3300000] }}
        onValue={onValue}
      />,
    );
    const first = screen.getByRole('slider', { name: 'First point' });
    await user.click(first);
    await user.keyboard('{ArrowLeft}');
    expect(onValue).toHaveBeenLastCalledWith({
      kind: 'between',
      from: [500019, 3300000],
      to: [500022, 3300000],
    });
    await user.keyboard('{Shift>}{ArrowLeft}{/Shift}');
    expect(onValue).toHaveBeenLastCalledWith({
      kind: 'between',
      from: [500009, 3300000],
      to: [500022, 3300000],
    });
    const last = screen.getByRole('slider', { name: 'Last point' });
    await user.click(last);
    await user.keyboard('{Shift>}{ArrowRight}{/Shift}');
    expect(onValue).toHaveBeenLastCalledWith({
      kind: 'between',
      from: [500009, 3300000],
      to: [500032, 3300000],
    });
    expect(last).toHaveAttribute('aria-valuenow', '32');
  });

  it('needs no mouse: Enter marks the start, then the end, and the arrows adjust', async () => {
    const onValue = vi.fn();
    const user = userEvent.setup();
    renderScreen(<Harness onValue={onValue} />);
    await user.click(radio('A part of it'));
    screen.getByRole('group', { name: /The route/ }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('slider', { name: 'First point' })).toBeInTheDocument();
    screen.getByRole('group', { name: /The route/ }).focus();
    await user.keyboard('{Enter}');
    expect(onValue).toHaveBeenLastCalledWith({
      kind: 'between',
      from: [500000, 3300000],
      to: [500100, 3300000],
    });
    await user.click(screen.getByRole('slider', { name: 'Last point' }));
    await user.keyboard('{ArrowLeft}');
    expect(onValue).toHaveBeenLastCalledWith({
      kind: 'between',
      from: [500000, 3300000],
      to: [500099, 3300000],
    });
  });

  it('draws the stretches already executed, thinner, with their word', () => {
    renderScreen(
      <Harness
        executed={[
          [
            [500000, 3300000],
            [500030, 3300000],
          ],
        ]}
      />,
    );
    const svg = screen.getByTestId('part-picker-svg');
    expect(within(svg as unknown as HTMLElement).getByText('Already executed')).toBeInTheDocument();
    expect(svg.querySelector('[data-executed] path')?.getAttribute('stroke-width')).toBe('2');
  });

  it('marking again clears the marks', async () => {
    const onValue = vi.fn();
    const user = userEvent.setup();
    renderScreen(<Harness onValue={onValue} />);
    await user.click(radio('A part of it'));
    click(500020);
    click(500070);
    await user.click(screen.getByRole('button', { name: 'Mark again' }));
    expect(onValue).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole('slider')).toBeNull();
  });
});
