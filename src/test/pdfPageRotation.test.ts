import { describe, expect, it } from 'vitest';
import { nextRotation, pointFromRotatedPage, pointOnRotatedPage, rotatedPageSize } from '@/components/viewers/pdfPageRotation';
import type { PdfPageRotation } from '@/types/pdfWorkspace';

// #161: a turned page shows the drawing rotated, but measurement points stay in the unrotated page.
const size = { width: 600, height: 800 };
const rotations: PdfPageRotation[] = [0, 90, 180, 270];

describe('pdfPageRotation', () => {
  it('turns a quarter clockwise each time and comes back to 0', () => {
    expect([0, 90, 180, 270].map(r => nextRotation(r as PdfPageRotation))).toEqual([90, 180, 270, 0]);
  });

  it('swaps width and height on a quarter turn only', () => {
    expect(rotatedPageSize(size, 0)).toEqual(size);
    expect(rotatedPageSize(size, 180)).toEqual(size);
    expect(rotatedPageSize(size, 90)).toEqual({ width: 800, height: 600 });
    expect(rotatedPageSize(size, 270)).toEqual({ width: 800, height: 600 });
  });

  it('puts the top-left corner of the page where a clockwise turn puts it', () => {
    const corner = { x: 0, y: 0 };
    expect(pointOnRotatedPage(corner, size, 0)).toEqual({ x: 0, y: 0 });
    expect(pointOnRotatedPage(corner, size, 90)).toEqual({ x: 800, y: 0 }); // now top right
    expect(pointOnRotatedPage(corner, size, 180)).toEqual({ x: 600, y: 800 }); // bottom right
    expect(pointOnRotatedPage(corner, size, 270)).toEqual({ x: 0, y: 600 }); // bottom left
  });

  it.each(rotations)('a click on a page turned %i° finds the page point that is shown there', rotation => {
    const shown = rotatedPageSize(size, rotation);
    const zoom = 1.5;
    const box = { left: 40, top: 25, width: shown.width * zoom, height: shown.height * zoom };
    for (const point of [{ x: 0, y: 0 }, { x: 120, y: 700 }, { x: 600, y: 800 }, { x: 333, y: 1 }]) {
      const onScreen = pointOnRotatedPage(point, size, rotation);
      const back = pointFromRotatedPage(box.left + onScreen.x * zoom, box.top + onScreen.y * zoom, box, size, rotation);
      expect(back.x).toBeCloseTo(point.x);
      expect(back.y).toBeCloseTo(point.y);
    }
  });

  it('matches the CSS turn of the paper (rotate around top left, then move back into the frame)', () => {
    // rotate(90deg) translateY(-100%): page (x, y) -> (height - y, x) on screen.
    expect(pointOnRotatedPage({ x: 10, y: 20 }, size, 90)).toEqual({ x: 780, y: 10 });
    // rotate(270deg) translateX(-100%): page (x, y) -> (y, width - x).
    expect(pointOnRotatedPage({ x: 10, y: 20 }, size, 270)).toEqual({ x: 20, y: 590 });
  });
});
