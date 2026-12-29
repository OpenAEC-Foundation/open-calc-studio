/** Meetregels kopiëren en plakken tussen posten, en de bron per regel (#161). */
import { describe, expect, it } from 'vitest';
import { copyMeasurementLines, isMeasurementClipText, measurementClip, pasteMeasurementLines } from '@/services/measurement/measurementClipboard';
import { canLinkLine, defaultLinkField, linkBadge, linkLine, syncLinkedLines, unlinkLine } from '@/services/measurement/measurementLineLinks';
import { newMeasurementLine } from '@/services/measurement/measurementLines';
import type { MeasurementLine, QuantityLink } from '@/types/costModel';

const line = (id: string, partial: Partial<MeasurementLine> = {}): MeasurementLine => ({ ...newMeasurementLine(partial), id });
let counter = 0;
const ids = () => `new-${++counter}`;

describe('copyMeasurementLines', () => {
  it('keeps the chosen lines in the order of the item and puts a table on the system clipboard', () => {
    const item = { id: 'p1', measurementLines: [line('a', { description: 'Wall', count: 2, length: 3 }), line('b', { description: 'Floor', length: 4 })] };
    const text = copyMeasurementLines(item, ['b', 'a']);
    expect(measurementClip()?.lines.map((l) => l.id)).toEqual(['a', 'b']);
    expect(text?.split('\n')[0].split('\t')).toEqual(['Wall', '2', '3', '', '', '6']);
    expect(isMeasurementClipText(`${text}\r\n`.replace(/\n/g, '\r\n'))).toBe(true);
    expect(isMeasurementClipText('Wall\t2')).toBe(false);
  });

  it('copies nothing for unknown lines', () => {
    expect(copyMeasurementLines({ id: 'p1', measurementLines: [line('a')] }, ['x'])).toBeNull();
  });
});

describe('pasteMeasurementLines', () => {
  it('gives pasted lines new ids and keeps references between them', () => {
    const source = { lines: [line('a', { length: 2 }), line('b', { length: 4, formulas: { length: '={r:a:length}*2' } })], columns: [] };
    const result = pasteMeasurementLines(source, { id: 'p2', lines: [line('x', { count: 1 })], columns: [] }, undefined, ids);
    expect(result.lines.map((l) => l.id)).toEqual(['x', ...result.pastedIds]);
    const [a, b] = result.pastedIds;
    expect(result.lines[2].formulas?.length).toBe(`={r:${a}:length}*2`);
    expect(a).not.toBe('a');
    expect(b).not.toBe('b');
    expect(result.frozen).toBe(false);
  });

  it('turns a reference to a line that was not copied into its number', () => {
    const source = { lines: [line('b', { length: 8, formulas: { length: '={r:gone:length}*2' } })], columns: [] };
    const result = pasteMeasurementLines(source, { id: 'p2', lines: [], columns: [] }, undefined, ids);
    expect(result.frozen).toBe(true);
    expect(result.lines[0].formulas).toBeUndefined();
    expect(result.lines[0].length).toBe(8);
  });

  it('drops a reference to the item it is pasted into, and keeps one to another item', () => {
    const source = { lines: [line('a', { count: 3, formulas: { count: '={p:p2}' } }), line('b', { count: 5, formulas: { count: '={p:p9}' } })], columns: [] };
    const result = pasteMeasurementLines(source, { id: 'p2', lines: [], columns: [] }, undefined, ids);
    expect(result.lines[0].formulas).toBeUndefined();
    expect(result.lines[1].formulas?.count).toBe('={p:p9}');
  });

  it('pastes below the given line', () => {
    const result = pasteMeasurementLines({ lines: [line('a')], columns: [] }, { id: 'p2', lines: [line('x'), line('y')], columns: [] }, 'x', ids);
    expect(result.lines.map((l) => l.id)).toEqual(['x', result.pastedIds[0], 'y']);
  });

  it('matches own columns by name and adds a missing one', () => {
    const source = {
      lines: [line('a', { length: 2, extra: { e: 3, f: 4 }, expression: 'b*e*f' })],
      columns: [{ key: 'e' as const, name: 'Factor' }, { key: 'f' as const, name: 'Loss' }],
    };
    const target = { id: 'p2', lines: [], columns: [{ key: 'e' as const, name: 'Loss' }] };
    const result = pasteMeasurementLines(source, target, undefined, ids);
    expect(result.columns).toEqual([{ key: 'e', name: 'Loss' }, { key: 'f', name: 'Factor' }]);
    expect(result.lines[0].extra).toEqual({ f: 3, e: 4 });
    expect(result.lines[0].expression).toBe('b*f*e');
    expect(result.droppedColumns).toBe(false);
  });

  it('keeps the link of a line to its drawing', () => {
    const link: QuantityLink = { source: 'pdf', measurementId: 'm1', kind: 'area' };
    const source = { lines: [linkLine(line('a'), link, 12.5)], columns: [] };
    const result = pasteMeasurementLines(source, { id: 'p2', lines: [], columns: [] }, undefined, ids);
    expect(result.lines[0].link).toEqual({ ...link, field: 'length' });
    expect(result.lines[0].length).toBe(12.5);
  });
});

describe('measurement line links', () => {
  const pdf: QuantityLink = { source: 'pdf', measurementId: 'm1', kind: 'length' };

  it('puts the value in the linked field and drops a formula there', () => {
    const linked = linkLine(line('a', { count: 2, length: 1, formulas: { length: '=1', count: '=1+1' } }), pdf, 7.25);
    expect(linked.length).toBe(7.25);
    expect(linked.count).toBe(2);
    expect(linked.formulas).toEqual({ count: '=1+1' });
    expect(linked.link).toEqual({ ...pdf, field: 'length' });
  });

  it('chooses the count for an IFC count and the length otherwise', () => {
    expect(defaultLinkField({ source: 'ifc', fragmentId: 'f', quantity: 'count' })).toBe('count');
    expect(defaultLinkField({ source: 'ifc', fragmentId: 'f', quantity: 'volume' })).toBe('length');
    expect(defaultLinkField({ source: 'pdf', measurementId: 'm', kind: 'count' })).toBe('count');
    expect(defaultLinkField({ source: 'pdf', measurementId: 'm', kind: 'area' })).toBe('length');
    expect(defaultLinkField({ source: 'spreadsheet', sheetId: 's', cellRef: 'b4' })).toBe('length');
    expect(linkBadge({ source: 'spreadsheet', cellRef: 'b4' })).toBe('B4');
  });

  it('follows the source, and keeps the last value when the source is gone', () => {
    const lines = [linkLine(line('a'), pdf, 5), line('b', { length: 1 })];
    expect(syncLinkedLines(lines, () => 5)).toBe(lines);
    expect(syncLinkedLines(lines, () => null)).toBe(lines);
    const next = syncLinkedLines(lines, () => 6);
    expect(next[0].length).toBe(6);
    expect(next[1]).toBe(lines[1]);
  });

  it('removing the link keeps the number', () => {
    const unlinked = unlinkLine(linkLine(line('a'), pdf, 5));
    expect(unlinked.link).toBeUndefined();
    expect(unlinked.length).toBe(5);
  });

  it('does not link a subtotal or a surcharge line', () => {
    expect(canLinkLine(line('a', { subtotal: 'partial' }))).toBe(false);
    expect(canLinkLine(line('a', { surcharge: 0.1 }))).toBe(false);
    expect(canLinkLine(line('a'))).toBe(true);
  });
});
