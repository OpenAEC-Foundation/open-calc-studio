/**
 * The numbered marks of a count on a PDF drawing (#293): a thin outline with its number, always
 * the same size on screen and upright on a turned page.
 */
import type { PdfPageRotation, PdfPoint } from '@/types/pdfWorkspace';
import { snapToVertex } from '@/services/measurement/polygonGeometry';

/** A click this close (screen pixels) to a mark of the same count is the same item, such as the second click of a double click. */
const SAME_SPOT_PIXELS = 5;
export const COUNT_MARK_FONT_PIXELS = 11;

/** Radius in screen pixels; it grows with the digits so that the number stays inside. */
export function countMarkRadius(number: number): number {
  return Math.max(8, 4 + String(number).length * 3);
}
export function isOnCountMark(point: PdfPoint, marks: readonly PdfPoint[], zoom: number): boolean {
  return snapToVertex(point, marks, SAME_SPOT_PIXELS / zoom) !== null;
}
/** The marks without mark `index`, or null for the last one: then the whole count can be removed. */
export function removeCountMark(marks: readonly PdfPoint[], index: number): PdfPoint[] | null {
  return marks.length > 1 && index >= 0 && index < marks.length ? marks.filter((_, i) => i !== index) : null;
}
/** Draw in CSS pixels on the canvas over the unrotated page; `rotation` is how the page is turned on screen. */
export function drawCountMarks(ctx: CanvasRenderingContext2D, marks: readonly PdfPoint[], zoom: number, rotation: PdfPageRotation, color: string) {
  marks.forEach((mark, index) => {
    ctx.save();
    ctx.translate(mark.x * zoom, mark.y * zoom);
    ctx.rotate(-rotation * Math.PI / 180);
    ctx.beginPath(); ctx.arc(0, 0, countMarkRadius(index + 1), 0, Math.PI * 2);
    ctx.fillStyle = '#ffffffd9'; ctx.fill(); // the number stays readable over the lines of the drawing
    ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = color; ctx.font = `600 ${COUNT_MARK_FONT_PIXELS}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(index + 1), 0, 0);
    ctx.restore();
  });
}
