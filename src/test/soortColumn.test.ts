import { describe, expect, it } from 'vitest';
import { getColumnsForView, hiddenByQuantityToggle, isCellEditable } from '@/components/grid/gridConstants';
import { getGridCellDisplayValue } from '@/services/clipboard/excelClipboard';
import { computeResourceTotals } from '@/services/grid/resourceTotals';
import { useAppStore } from '@/state/appStore';
import type { CostItem } from '@/types/costModel';

// Kolom Soort (12-14): laat zien of een regel arbeid, materiaal, ... is, en
// laat je dat kiezen. Aan/uit met de lintknop Soort, net als Hoeveelheid.
describe('kolom Soort', () => {
  it('bestaat in UI-1, UI-2 en Simple, en staat standaard uit', () => {
    expect(getColumnsForView('st').some((c) => c.key === 'resourceType')).toBe(true);
    expect(getColumnsForView('wpcalc').some((c) => c.key === 'resourceType')).toBe(true);
    // Simple ook: zonder Soort viel alles wat je daar typt onder Materiaal.
    expect(getColumnsForView('simple').some((c) => c.key === 'resourceType')).toBe(true);
    expect(hiddenByQuantityToggle('resourceType', 'simple', true, false)).toBe(true);
    expect(useAppStore.getState().showSoort).toBe(false);
    expect(hiddenByQuantityToggle('resourceType', 'wpcalc', true, false)).toBe(true);
    expect(hiddenByQuantityToggle('resourceType', 'wpcalc', true, true)).toBe(false);
    // De knop Hoeveelheid raakt Soort niet, en andersom.
    expect(hiddenByQuantityToggle('hoeveelheid', 'st', true, false)).toBe(false);
    expect(hiddenByQuantityToggle('hoeveelheid', 'st', false, true)).toBe(true);
  });

  it('de lintknop zet de kolom aan en uit', () => {
    const before = useAppStore.getState().showSoort;
    useAppStore.getState().toggleSoort();
    expect(useAppStore.getState().showSoort).toBe(!before);
    useAppStore.getState().toggleSoort();
  });

  it('is alleen op een rekenregel te kiezen', () => {
    expect(isCellEditable('resourceType', 'regel', 'wpcalc')).toBe(true);
    for (const rt of ['begrotingspost', 'bewakingspost', 'chapter', 'tekstregel', 'staart_ak']) {
      expect(isCellEditable('resourceType', rt, 'wpcalc')).toBe(false);
    }
  });

  it('toont de naam van de soort; overig heet Stelpost', () => {
    const r = (resourceType: string | null) => ({ id: 'r', rowType: 'regel', resourceType }) as unknown as CostItem;
    expect(getGridCellDisplayValue(r('arbeid'), 'resourceType')).not.toBe('');
    expect(getGridCellDisplayValue(r(null), 'resourceType')).toBe('');
    expect(getGridCellDisplayValue({ id: 'p', rowType: 'begrotingspost', resourceType: 'arbeid' } as unknown as CostItem, 'resourceType')).toBe('');
  });
});

describe('UI-2 kolom Loon', () => {
  it('een arbeidsregel met een prijs (BC3: uurloon in de prijs) staat onder Loon, niet onder Materiaal', () => {
    const items = [
      { id: 'p', rowType: 'begrotingspost', parentId: null, quantity: 10, total: 250 },
      { id: 'a', rowType: 'regel', parentId: 'p', quantity: 10, normQuantity: 0.5, normFactor: 1, normUnitPrice: 50, laborPrice: null, resourceType: 'arbeid', total: 250 },
    ] as unknown as CostItem[];
    const t = computeResourceTotals(items).get('a')!;
    expect(t.arbeidTotal).toBeCloseTo(250);
    expect(t.materiaalTotal).toBe(0);
  });
});
