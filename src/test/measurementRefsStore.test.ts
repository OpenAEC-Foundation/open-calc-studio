// #45: verwijzingen in meetregels door de hele app heen: store (ongedaan
// maken, kopiëren en plakken, verwijderen), bestand opslaan en openen, BC3.
import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { newMeasurementLine } from '@/services/measurement/measurementLines';
import { serializeProject, deserializeProject } from '@/services/file/fileService';
import { buildBc3 } from '@/services/export/bc3Exporter';
import { DEFAULT_REFERENCE_CODES, displayToFormula, formulaToDisplay } from '@/services/measurement/measurementRefs';
import type { CostItem } from '@/types/costModel';

const s = () => useAppStore.getState();
const initial = useAppStore.getState();
const byId = (id: string) => s().items.find((i) => i.id === id)!;

function mkItem(partial: Partial<CostItem> & { id: string }): CostItem {
  return {
    parentId: null, sortOrder: 0, code: '', description: '', unit: 'm²', quantity: null,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0,
    notes: '', ifcGuid: '', rowType: 'begrotingspost', staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
    ...partial,
  } as CostItem;
}

/** Stucwerk 20 m², verfwerk met een regel die de m² van stucwerk overneemt, en een middel onder verfwerk. */
function setup() {
  useAppStore.setState(initial, true);
  s().setItems([
    mkItem({ id: 'h', rowType: 'chapter', description: 'Afbouw', code: '21' }),
    mkItem({ id: 'plaster', parentId: 'h', depth: 1, description: 'Stucwerk', quantity: 20, sortOrder: 0 }),
    mkItem({ id: 'paint', parentId: 'h', depth: 1, description: 'Verfwerk', quantity: 1, sortOrder: 1 }),
    mkItem({ id: 'paint-labour', parentId: 'paint', depth: 2, rowType: 'regel', unit: 'm²', quantity: 1, normUnitPrice: 5 }),
  ]);
  s().pushHistory(s().items, 'meetregels');
  s().setMeasurementLines('paint', [
    newMeasurementLine({ id: 'a', description: 'Wanden', count: 1, formulas: { count: '={p:plaster}' } }),
  ]);
}

describe('verwijzingen in de store', () => {
  beforeEach(setup);

  it('de hoeveelheid volgt de bron meteen, met het middel dat de post volgde', () => {
    expect(byId('paint').quantity).toBe(20);
    expect(byId('paint-labour').quantity).toBe(20);
    s().updateItem('plaster', 'quantity', 35);
    expect(byId('paint').measurementLines![0].count).toBe(35);
    expect(byId('paint').quantity).toBe(35);
    expect(byId('paint-labour').quantity).toBe(35);
    expect(byId('paint').total).toBe(35 * 5);
  });

  it('ongedaan maken zet de verwijzing en de waarde in één stap terug', () => {
    const before = s().undo();
    expect(before).not.toBeNull();
    s().setItems(before!);
    expect(byId('paint').measurementLines).toBeUndefined();
    expect(byId('paint').quantity).toBe(1);
  });

  it('bron verwijderd: het vak en de post houden hun laatste waarde', () => {
    s().deleteItem('plaster');
    expect(byId('paint').measurementLines![0].count).toBe(20);
    expect(byId('paint').quantity).toBe(20);
  });

  it('een kopie van de verwijzende post verwijst naar dezelfde bron', () => {
    s().copyItems([byId('paint')]);
    s().setActiveCell(0, 0, 'paint');
    s().pasteItems();
    const copies = s().items.filter((i) => i.description === 'Verfwerk');
    expect(copies).toHaveLength(2);
    s().updateItem('plaster', 'quantity', 12);
    for (const copy of s().items.filter((i) => i.description === 'Verfwerk')) expect(copy.quantity).toBe(12);
  });

  it('stucwerk en verfwerk samen gekopieerd: de kopie van verfwerk volgt de kopie van stucwerk', () => {
    s().copyItems([byId('plaster'), byId('paint')]);
    s().setActiveCell(0, 0, 'paint');
    s().pasteItems();
    const plasters = s().items.filter((i) => i.description === 'Stucwerk');
    const paints = s().items.filter((i) => i.description === 'Verfwerk');
    expect(plasters).toHaveLength(2);
    const plasterCopy = plasters.find((i) => i.id !== 'plaster')!;
    const paintCopy = paints.find((i) => i.id !== 'paint')!;
    expect(paintCopy.measurementLines![0].formulas).toEqual({ count: `={p:${plasterCopy.id}}` });
    s().updateItem(plasterCopy.id, 'quantity', 7);
    expect(byId(paintCopy.id).quantity).toBe(7);
    expect(byId('paint').quantity).toBe(20);
  });

  it('opslaan en weer openen houdt de verwijzing en rekent verder', () => {
    const file = deserializeProject(serializeProject(s().schedule, s().items));
    const paint = file.items.find((i) => i.id === 'paint')!;
    expect(paint.measurementLines![0].formulas).toEqual({ count: '={p:plaster}' });
    s().setItems(file.items);
    s().updateItem('plaster', 'quantity', 8);
    expect(byId('paint').quantity).toBe(8);
  });

  it('BC3 krijgt het getal, geen verwijzing', () => {
    const bc3 = buildBc3(s().schedule, s().items);
    expect(bc3).not.toMatch(/\{[rp]:/);
    expect(bc3).toContain('\\Wanden\\20\\');
  });

  it('een post-nummer in de weergave volgt het hernummeren', () => {
    const ctx = { post: byId('paint'), items: s().items, codes: DEFAULT_REFERENCE_CODES, decimal: '.' as const };
    const shown = formulaToDisplay('={p:plaster}', ctx);
    expect(shown).toBe(`=[${byId('plaster').nr}]`);
    // Stucwerk een plek naar achter: ander nummer, zelfde bron.
    s().moveItems(['plaster'], 'paint', 'after');
    const after = formulaToDisplay('={p:plaster}', { ...ctx, items: s().items });
    expect(after).toBe(`=[${byId('plaster').nr}]`);
    expect(after).not.toBe(shown);
    expect(byId('paint').quantity).toBe(20);
  });
});

describe('getallen in een formule met verwijzing', () => {
  beforeEach(setup);
  const ctx = (decimal: ',' | '.') => ({ post: byId('paint'), items: s().items, codes: DEFAULT_REFERENCE_CODES, decimal });
  const cell = { lineId: 'a', field: 'length' as const };

  it('komma, duizendtal en min in het Nederlands; terug zoals getypt', () => {
    const parsed = displayToFormula('=-[R1.C]*1.000,5+(2,25)', ctx(','), cell);
    expect(parsed).toEqual({ formula: '=-{r:a:count}*1000.5+(2.25)' });
    expect(formulaToDisplay((parsed as { formula: string }).formula, ctx(','))).toBe('=-[R1.C]*1000,5+(2,25)');
  });

  it('punt als decimaalteken in het Engels', () => {
    expect(displayToFormula('=[R1.C]/2.5', ctx('.'), cell)).toEqual({ formula: '={r:a:count}/2.5' });
  });

  it('een deling door 0 via een leeg vak geeft geen getal en laat het vak staan', () => {
    s().setMeasurementLines('paint', [
      newMeasurementLine({ id: 'a', description: 'Wanden', count: 1, length: 4, formulas: { length: '=10/{r:a:width}' } }),
    ]);
    expect(byId('paint').measurementLines![0].length).toBe(4);
  });
});
