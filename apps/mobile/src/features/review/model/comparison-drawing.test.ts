import { bboxOf, fitTransform, lengthDifferenceText, scaleBar } from './comparison-drawing';

describe('comparison drawing math (ADR-074 part 1)', () => {
  it('fits every layer and puts north up', () => {
    const box = bboxOf([
      { type: 'Point', coordinates: [100, 200] },
      null,
      {
        type: 'LineString',
        coordinates: [
          [100, 200],
          [110, 220],
        ],
      },
    ]);
    expect(box).toEqual({ minX: 100, minY: 200, maxX: 110, maxY: 220 });
    if (!box) throw new Error('box');
    const transform = fitTransform(box, 300, 260, 20);
    const [, ySouth] = transform.project([100, 200]);
    const [, yNorth] = transform.project([100, 220]);
    expect(yNorth).toBeLessThan(ySouth);
  });

  it('gives a single point a readable window', () => {
    const box = bboxOf([{ type: 'Point', coordinates: [5, 5] }]);
    if (!box) throw new Error('box');
    expect(fitTransform(box, 300, 260, 20).scale).toBeCloseTo((260 - 40) / 4);
  });

  it('picks a round scale bar', () => {
    expect(scaleBar(10, 160)).toEqual({ metres: 10, px: 100 });
  });

  it('writes the exact signed length difference', () => {
    expect(lengthDifferenceText('120.500', '121.750')).toBe('+1.250');
    expect(lengthDifferenceText('120.500', '120.100')).toBe('−0.400');
    expect(lengthDifferenceText('10', '10.000')).toBe('0.000');
    expect(lengthDifferenceText(null, '10')).toBeNull();
  });
});
