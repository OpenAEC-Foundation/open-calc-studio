import { describe, it, expect } from 'vitest';
import { generateIfcCostFile } from '@/services/ifc/ifcCostGenerator';
import { parseIfcCostFile } from '@/services/ifc/ifcCostParser';
import { encodeStepString, decodeStepString } from '@/services/ifc/ifcHelpers';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import type { CostItem, CostSchedule } from '@/types/costModel';

/**
 * Een IFC-export die IfcOpenShell opent en valideert (schema + EXPRESS-regels):
 * officiële schemanaam, geldige eigenaarsgegevens, tellingen als geheel getal,
 * emoji als \X4\. En een lezer die entiteiten over meerdere regels aankan.
 */

function budget(): { schedule: CostSchedule; items: CostItem[] } {
  const schedule: CostSchedule = { ...createDefaultSchedule(), name: 'Geldig', projectName: 'Project' };
  const chapter = makeCostItem({ parentId: null, sortOrder: 0, depth: 0, rowType: 'chapter', code: '01', description: 'Ruwbouw' });
  const whole = makeCostItem({ parentId: chapter.id, sortOrder: 1, depth: 1, rowType: 'begrotingspost', code: '01.01', description: 'Kozijnen', unit: 'st', quantity: 6, materialPrice: 400 });
  const half = makeCostItem({ parentId: chapter.id, sortOrder: 2, depth: 1, rowType: 'begrotingspost', code: '01.02', description: 'Deuren 😀', unit: 'st', quantity: 2.5, materialPrice: 300 });
  return { schedule, items: recalculateItems([chapter, whole, half, ...createDefaultItems().map((s, i) => ({ ...s, sortOrder: 10 + i }))]) };
}

const byCode = (items: CostItem[], code: string) => items.find((i) => i.code === code)!;

describe('IFC-export volgens IFC4X3_ADD2', () => {
  it('schrijft de officiële schemanaam', () => {
    const { schedule, items } = budget();
    const ifc = generateIfcCostFile(schedule, items);
    expect(ifc).toContain("FILE_SCHEMA(('IFC4X3_ADD2'));");
    expect(ifc).not.toContain("FILE_SCHEMA(('IFC4X3'));");
  });

  it('eigenaarsgegevens met .ADDED. hebben een wijzigingsdatum', () => {
    const { schedule, items } = budget();
    const owner = generateIfcCostFile(schedule, items).split('\n').find((l) => l.includes('=IFCOWNERHISTORY('))!;
    expect(owner).toMatch(/IFCOWNERHISTORY\(#\d+,#\d+,\$,\.ADDED\.,(\d+),\$,\$,\1\)/);
  });

  it('een telling is een geheel getal; een kommagetal gaat als IfcQuantityNumber en komt terug', () => {
    const { schedule, items } = budget();
    const ifc = generateIfcCostFile(schedule, items);
    expect(ifc).toMatch(/IFCQUANTITYCOUNT\('Kozijnen',\$,\$,6,\$\)/);
    expect(ifc).toMatch(/IFCQUANTITYNUMBER\('Deuren \\X4\\0001F600\\X0\\',\$,\$,2\.5,\$\)/);
    // Geen IfcQuantityCount met een punt (bv. staartpercentages '9.' of '0.5').
    expect(ifc).not.toMatch(/IFCQUANTITYCOUNT\([^)]*,\$,\$,-?[\d]+\.[\dE+-]*,\$\)/);
    const back = parseIfcCostFile(ifc).items;
    expect(byCode(back, '01.01')).toMatchObject({ quantity: 6, unit: 'st' });
    expect(byCode(back, '01.02')).toMatchObject({ quantity: 2.5, unit: 'st', description: 'Deuren 😀' });
    // Staartregels houden hun percentage.
    for (const original of items.filter((i) => i.rowType.startsWith('staart_'))) {
      const read = back.find((i) => i.description === original.description && i.rowType === original.rowType);
      expect(read?.staartPercentage).toBe(original.staartPercentage);
    }
  });
});

describe('STEP-tekst', () => {
  it('emoji gaan als \\X4\\ en komen terug; oude \\X2\\-helften blijven leesbaar', () => {
    expect(encodeStepString('a😀b')).toBe('a\\X4\\0001F600\\X0\\b');
    expect(encodeStepString('Ø é')).toBe('\\X\\D8 \\X\\E9');
    expect(encodeStepString('€')).toBe('\\X2\\20AC\\X0\\');
    expect(decodeStepString(encodeStepString("wand 😀 'x' \\ € 🧱"))).toBe("wand 😀 'x' \\ € 🧱");
    expect(decodeStepString('\\X2\\D83DDE00\\X0\\')).toBe('😀');
    expect(decodeStepString('\\X4\\0001F6000001F9F1\\X0\\')).toBe('😀🧱');
  });
});

describe('IFC-lezer', () => {
  it('leest entiteiten die over meerdere regels lopen, met commentaar ertussen', () => {
    const { schedule, items } = budget();
    const ifc = generateIfcCostFile(schedule, items);
    // Zoals andere programma's lange regels afbreken: na elke komma een regeleinde (CRLF),
    // ook midden in een tekst, plus commentaar tussen entiteiten.
    const wrapped = ifc
      .replace(/,/g, ',\r\n')
      .replace(/\nDATA;\n/, '\nDATA;\n/* gemaakt door een ander programma; met puntkomma */\n');
    const a = parseIfcCostFile(ifc);
    const b = parseIfcCostFile(wrapped);
    expect(b.items.length).toBe(a.items.length);
    expect(b.items.map((i) => [i.code, i.description, i.quantity, i.unit, i.rowType, i.total]))
      .toEqual(a.items.map((i) => [i.code, i.description, i.quantity, i.unit, i.rowType, i.total]));
    expect(b.schedule.name).toBe(a.schedule.name);
  });

  it('een puntkomma in een tekst breekt een entiteit niet af', () => {
    const { schedule, items } = budget();
    const post = byCode(items, '01.01');
    post.description = 'Kozijnen; hardhout';
    const back = parseIfcCostFile(generateIfcCostFile(schedule, items));
    expect(byCode(back.items, '01.01').description).toBe('Kozijnen; hardhout');
  });
});
