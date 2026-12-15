// #161: Letter en Tabloid naast A4 en A3 (Mexico drukt op Letter).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { makeCostItem } from '@/services/importers/core';
import { generatePrintHtml } from '@/services/print/printService';
import { PAPER_SIZES, cssPageSize, paperMm } from '@/services/print/paperSizes';
import type { PageSize } from '@/state/slices/uiSlice';

const read = (...p: string[]) => readFileSync(join(process.cwd(), ...p), 'utf-8');

describe('papierformaten', () => {
  it('kent Letter en Tabloid in mm, en draait ze bij liggend', () => {
    expect(paperMm('Letter', 'portrait')).toEqual({ width: 215.9, height: 279.4 });
    expect(paperMm('Letter', 'landscape')).toEqual({ width: 279.4, height: 215.9 });
    expect(paperMm('Tabloid', 'portrait')).toEqual({ width: 279.4, height: 431.8 });
    expect(cssPageSize('A4', 'landscape')).toBe('297mm 210mm');
  });

  it('valt bij een onbekend formaat terug op A4', () => {
    expect(paperMm('B5' as PageSize, 'portrait')).toEqual({ width: 210, height: 297 });
  });

  it('de browser-print zet het gekozen vel in @page', async () => {
    const schedule = { ...useAppStore.getState().schedule, name: 'Proyecto', projectName: 'Proyecto' };
    const items = [makeCostItem({ id: 'p1', code: '10', description: 'Post', rowType: 'begrotingspost', depth: 0, parentId: null, quantity: 1 })];
    const html = await generatePrintHtml(schedule, items, 'hoofdaanneming', true, undefined, undefined, 'landscape', 'Letter');
    expect(html).toContain('size: 279.4mm 215.9mm;');
  });

  it('de PDF-motor in Rust en de Typst-sjablonen kennen dezelfde maten', () => {
    // De Rust-kant wordt in de PR-check niet gebouwd; deze test bewaakt dat de maten gelijk blijven.
    const rust = read('src-tauri', 'src', 'reports', 'generator.rs');
    for (const [name, { width, height }] of Object.entries(PAPER_SIZES)) {
      if (name === 'A4') continue; // de terugvaltak `_ => (210.0, 297.0)`
      const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);
      expect(rust).toContain(`"${name.toLowerCase()}" => (${f(width)}, ${f(height)})`);
    }
    expect(rust).toContain('_ => (210.0, 297.0)');
    for (const template of ['begroting.typ', 'ibis.typ']) {
      const typ = read('tenants', 'bouw1', 'templates', template);
      expect(typ).toContain('letter: "us-letter"');
      expect(typ).toContain('tabloid: "us-tabloid"');
    }
  });
});
