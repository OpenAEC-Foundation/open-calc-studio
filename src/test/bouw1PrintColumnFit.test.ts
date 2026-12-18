import { describe, it, expect, beforeAll } from 'vitest';
import { buildBouw1Html } from '@/services/print/bouw1PrintService';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import { useAppStore } from '@/state/appStore';
import type { CostItem } from '@/types/costModel';

// Bouw 1 browserafdruk (#161): bij grote bedragen (pesos) worden getal-
// kolommen breder in plaats van het bedrag met "…" af te kappen.

beforeAll(() => {
  const { settings, setSettings } = useAppStore.getState();
  setSettings({ ...settings, reportLocale: 'nl' });
});

const schedule = () => ({ ...createDefaultSchedule(), name: 'Test', projectName: 'Test' });

/** Eén hoofdstuk met één post en één materiaalregel van `qty` × `price`. */
function budget(qty: number, price: number): CostItem[] {
  const chapter = makeCostItem({ rowType: 'chapter', code: '01', description: 'Hoofdstuk' });
  const post = makeCostItem({
    rowType: 'begrotingspost', parentId: chapter.id, code: 'P1', description: 'Post', unit: 'm²', quantity: qty,
  });
  const regel = makeCostItem({
    rowType: 'regel', parentId: post.id, code: 'R1', description: 'Regel', unit: 'm²',
    quantity: qty, normFactor: 1, normUnitPrice: price, resourceType: 'materiaal',
  });
  return recalculateItems([chapter, post, regel]);
}

const widthOf = (html: string, col: string) => {
  const m = html.match(new RegExp(`\\.col-${col} \\{ width: ([\\d.]+)px;`));
  if (!m) throw new Error(`geen breedte voor .col-${col}`);
  return Number(m[1]);
};

describe('Bouw 1 afdruk: kolombreedte volgt het langste bedrag (#161)', () => {
  it('houdt de standaardbreedtes bij gewone bedragen', () => {
    const html = buildBouw1Html(schedule(), budget(10, 25), false);
    expect(widthOf(html, 'tot')).toBe(58);
    expect(widthOf(html, 'mat')).toBe(58);
    expect(html).not.toMatch(/td\.num \{ font-size/);
  });

  it('maakt getalkolommen breder bij bedragen in de miljarden', () => {
    // 1.000.000 × 12.345,67 = 12.345.670.000,00
    const html = buildBouw1Html(schedule(), budget(1_000_000, 12_345.67), false);
    expect(widthOf(html, 'mat')).toBeGreaterThan(58);
    expect(widthOf(html, 'tot')).toBeGreaterThan(58);
    // Kolommen zonder bedragen blijven op hun standaardbreedte.
    expect(widthOf(html, 'stel')).toBe(58);
  });

  it('verkleint de getallen pas als de omschrijving te smal zou worden', () => {
    // Biljoenen in vrijwel alle kolommen: de getallen worden kleiner dan 7 pt.
    const html = buildBouw1Html(schedule(), budget(1e9, 987_654.32), false, undefined, undefined, undefined, 'Letter');
    const m = html.match(/\.bouw1-grid td\.num \{ font-size: ([\d.]+)pt; \}/);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeLessThan(7);
  });
});
