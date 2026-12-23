import { describe, expect, it } from 'vitest';
import { insertVertex, moveVertex, rectanglePoints, removeVertex, snapToVertex } from '@/services/measurement/polygonGeometry';
import { measurePoints } from '@/services/pdf/pdfWorkspace';

// #161: editing the points of a PDF measurement after drawing it, the rectangle area shape and snapping.
const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];

describe('rectanglePoints', () => {
  it('gives the four corners in order from two opposite corners', () => {
    expect(rectanglePoints({ x: 0, y: 0 }, { x: 10, y: 10 })).toEqual(square);
  });
  it('measures the same area whichever pair of opposite corners is clicked', () => {
    const a = measurePoints(rectanglePoints({ x: 0, y: 0 }, { x: 30, y: 20 }), 'area', 1000);
    const b = measurePoints(rectanglePoints({ x: 30, y: 0 }, { x: 0, y: 20 }), 'area', 1000);
    expect(a).toBeCloseTo(600);
    expect(b).toBeCloseTo(600);
  });
});

describe('moveVertex / removeVertex', () => {
  it('moves only the chosen point and leaves the input alone', () => {
    const moved = moveVertex(square, 2, { x: 20, y: 20 });
    expect(moved[2]).toEqual({ x: 20, y: 20 });
    expect(moved.filter((_, i) => i !== 2)).toEqual(square.filter((_, i) => i !== 2));
    expect(square[2]).toEqual({ x: 10, y: 10 });
  });
  it('removes a point but never below three for an area or two for a length', () => {
    expect(removeVertex(square, 1, true)).toEqual([square[0], square[2], square[3]]);
    expect(removeVertex(square.slice(0, 3), 0, true)).toBeNull();
    expect(removeVertex(square.slice(0, 3), 0, false)).toEqual([square[1], square[2]]);
    expect(removeVertex(square.slice(0, 2), 0, false)).toBeNull();
    expect(removeVertex(square, 9, true)).toBeNull();
  });
});

describe('insertVertex', () => {
  it('puts a point on the nearest edge of an area, keeping the order', () => {
    const result = insertVertex(square, { x: 5, y: -1 }, true);
    expect(result.index).toBe(1);
    expect(result.points).toEqual([square[0], { x: 5, y: -1 }, square[1], square[2], square[3]]);
  });
  it('uses the closing edge from the last point back to the first of an area', () => {
    const result = insertVertex(square, { x: -1, y: 5 }, true);
    expect(result.index).toBe(4);
    expect(result.points[4]).toEqual({ x: -1, y: 5 });
  });
  it('a length has no closing edge: a point near the start-to-end gap goes on the nearest real edge', () => {
    const line = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
    expect(insertVertex(line, { x: 5, y: 1 }, false).index).toBe(1);
  });
  it('a point beyond either end of a length extends the line there', () => {
    const line = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    expect(insertVertex(line, { x: -5, y: 0 }, false)).toEqual({ index: 0, points: [{ x: -5, y: 0 }, ...line] });
    expect(insertVertex(line, { x: 15, y: 0 }, false)).toEqual({ index: 2, points: [...line, { x: 15, y: 0 }] });
  });
  it('the edited area still measures correctly', () => {
    const { points } = insertVertex(square, { x: 5, y: -5 }, true);
    expect(measurePoints(points, 'area', 1000)).toBeCloseTo(125);
  });
});

describe('snapToVertex', () => {
  const vertices = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 4, y: 3 }];
  it('returns the nearest point within the tolerance', () => {
    expect(snapToVertex({ x: 5, y: 3 }, vertices, 2)).toEqual({ x: 4, y: 3 });
    expect(snapToVertex({ x: 9, y: 0.5 }, vertices, 2)).toEqual({ x: 10, y: 0 });
  });
  it('returns null when nothing is close enough, or the tolerance is not a positive number', () => {
    expect(snapToVertex({ x: 20, y: 20 }, vertices, 2)).toBeNull();
    expect(snapToVertex({ x: 0, y: 2 }, vertices, 2)).toBeNull(); // exactly at the tolerance does not snap
    expect(snapToVertex({ x: 0, y: 0 }, vertices, 0)).toBeNull();
    expect(snapToVertex({ x: 0, y: 0 }, vertices, Number.NaN)).toBeNull();
    expect(snapToVertex({ x: 0, y: 0 }, [], 5)).toBeNull();
  });
});
