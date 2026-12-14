import { describe, expect, it } from 'vitest';
import { getColumnsForView, hiddenByQuantityToggle, isCellEditable, isHoursColumn } from '@/components/grid/gridConstants';
import { getGridCellDisplayValue } from '@/services/clipboard/excelClipboard';
import { getPostHours } from '@/services/grid/postHours';
import { getGridCellNumber } from '@/services/grid/cellValue';
import { formatNumber } from '@/utils/formatting';
import type { CostItem } from '@/types/costModel';

// De kolom Uren in UI-2 had de sleutel 'hoeveelheid'; de knop Hoeveelheid liet
// daardoor de uren verdwijnen. Uren heeft nu een eigen sleutel met dezelfde inhoud.
describe('knop Hoeveelheid', () => {
  it('verbergt in UI-1 de kolom Hoeveelheid', () => {
    expect(hiddenByQuantityToggle('hoeveelheid', 'st', false)).toBe(true);
    expect(hiddenByQuantityToggle('hoeveelheid', 'st', true)).toBe(false);
  });

  it('kent in UI-2 geen kolom Hoeveelheid, wel Uren met een eigen sleutel', () => {
    const keys = getColumnsForView('wpcalc').map(c => c.key);
    expect(keys).not.toContain('hoeveelheid');
    expect(keys).toContain('uren');
    expect(hiddenByQuantityToggle('uren', 'wpcalc', false)).toBe(false);
  });

  it('raakt andere kolommen niet', () => {
    expect(hiddenByQuantityToggle('quantity', 'st', false)).toBe(false);
  });
});

describe('kolom Uren', () => {
  const regel = { id: 'r', rowType: 'regel', quantity: 2, normQuantity: 3, normFactor: 1.5, resourceType: 'arbeid' } as unknown as CostItem;

  it('toont dezelfde berekening als Hoeveelheid (aantal × norm / capaciteit)', () => {
    expect(isHoursColumn('uren')).toBe(true);
    expect(isHoursColumn('hoeveelheid')).toBe(true);
    expect(isHoursColumn('quantity')).toBe(false);
    expect(getGridCellDisplayValue(regel, 'uren')).toBe(getGridCellDisplayValue(regel, 'hoeveelheid'));
    expect(getGridCellDisplayValue(regel, 'uren')).not.toBe('');
  });

  it('is bewerkbaar op de urenoptelling (tekstregel), niet op een post of regel', () => {
    expect(isCellEditable('uren', 'tekstregel', 'wpcalc')).toBe(true);
    for (const rowType of ['regel', 'begrotingspost', 'bewakingspost', 'hoofdstuk']) {
      expect(isCellEditable('uren', rowType, 'wpcalc')).toBe(false);
    }
    // UI-1 Hoeveelheid blijft op een post het aantal, en dus invulbaar.
    expect(isCellEditable('hoeveelheid', 'begrotingspost', 'st')).toBe(true);
  });
});

// #165: de post "Wanden schilderen" (28 m², alleen materiaal) toonde 28,00
// onder Uren, alsof het uren waren. Een post toont nu de som van de uren eronder.
describe('kolom Uren op een post', () => {
  const items = [
    { id: 'p', rowType: 'begrotingspost', quantity: 28 },
    { id: 'mat', parentId: 'p', rowType: 'regel', quantity: 28, normQuantity: 0 },
    { id: 'arb', parentId: 'p', rowType: 'regel', quantity: 28, normQuantity: 0.25, normFactor: 1, resourceType: 'arbeid' },
    { id: 'sub', parentId: 'p', rowType: 'begrotingspost', quantity: 1 },
    { id: 'arb2', parentId: 'sub', rowType: 'regel', quantity: 2, normQuantity: 3, normFactor: 1.5, tariefGroep: 'A' },
    { id: 'leeg', rowType: 'begrotingspost', quantity: 28 },
  ] as unknown as CostItem[];
  const byId = (id: string) => items.find(i => i.id === id)!;

  it('telt de uren van alle regels eronder op, ook onder een subpost', () => {
    const hours = getPostHours(items);
    expect(hours.get('p')).toBeCloseTo(7 + 4);
    expect(hours.get('sub')).toBeCloseTo(4);
    expect(hours.get('leeg')).toBeUndefined();
    expect(getPostHours(items)).toBe(hours);
  });

  it('toont geen aantal meer onder Uren; UI-1 Hoeveelheid wel', () => {
    const hours = getPostHours(items);
    expect(getGridCellDisplayValue(byId('leeg'), 'uren', hours)).toBe('');
    expect(getGridCellDisplayValue(byId('leeg'), 'hoeveelheid', hours)).not.toBe('');
    expect(getGridCellDisplayValue(byId('p'), 'uren', hours)).toBe(formatNumber(11));
    expect(getGridCellNumber(byId('p'), 'uren', undefined, hours)).toBeCloseTo(11);
    expect(getGridCellNumber(byId('leeg'), 'uren', undefined, hours)).toBeNull();
    expect(getGridCellNumber(byId('leeg'), 'hoeveelheid', undefined, hours)).toBe(28);
  });
});
