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

describe('posten aan het kostenschema (knownbug 297)', () => {
  const args = (line: string) => line.slice(line.indexOf('(') + 1, line.lastIndexOf(')')).split(/,(?![^(]*\))/);
  const lines = (ifc: string, type: string) => ifc.split('\n').filter((l) => l.includes(`=${type}(`));
  const shape = (items: CostItem[]) => items.map((i) => ({
    description: i.description, parent: items.find((p) => p.id === i.parentId)?.description ?? null, sortOrder: i.sortOrder, depth: i.depth,
  }));
  /** Zoals exports van vóór deze fix: de hoofdposten met IfcRelNests onder het schema. */
  const oldForm = (ifc: string) => ifc.replace(
    /IFCRELASSIGNSTOCONTROL\(('[^']*'),(#\d+),\$,\$,(\([^)]*\)),\$,(#\d+)\)/, 'IFCRELNESTS($1,$2,$$,$$,$4,$3)');

  it('hangt alleen de hoofdposten met IfcRelAssignsToControl aan de IfcCostSchedule', () => {
    const { schedule, items } = budget();
    const ifc = generateIfcCostFile(schedule, items);
    const scheduleRef = lines(ifc, 'IFCCOSTSCHEDULE')[0].split('=')[0];
    const controls = lines(ifc, 'IFCRELASSIGNSTOCONTROL');
    expect(controls).toHaveLength(1);
    const control = args(controls[0]);
    expect(control).toHaveLength(7);
    expect(control[5]).toBe('$');
    expect(control[6]).toBe(scheduleRef);
    const itemRefs = lines(ifc, 'IFCCOSTITEM').map((l) => l.split('=')[0]);
    const topRefs = itemRefs.filter((_, index) => items[index].parentId === null);
    expect(control[4]).toBe(`(${topRefs.join(',')})`);
    for (const nest of lines(ifc, 'IFCRELNESTS')) expect(itemRefs).toContain(args(nest)[4]);
  });

  it('opent een nieuw en een oud bestand met dezelfde indeling', () => {
    const { schedule, items } = budget();
    const ifc = generateIfcCostFile(schedule, items);
    const old = oldForm(ifc);
    expect(old).not.toContain('IFCRELASSIGNSTOCONTROL');
    const read = shape(parseIfcCostFile(ifc).items);
    expect(read.map(({ description, parent, depth }) => ({ description, parent, depth })))
      .toEqual(shape(items).map(({ description, parent, depth }) => ({ description, parent, depth })));
    const tops = read.filter((i) => i.parent === null);
    expect(tops.map((i) => i.sortOrder)).toEqual(tops.map((_, index) => index));
    expect(shape(parseIfcCostFile(old).items)).toEqual(read);
  });

  it('leest een bestand dat ook geneste posten aan het schema toewijst', () => {
    const { schedule, items } = budget();
    const ifc = generateIfcCostFile(schedule, items);
    const all = lines(ifc, 'IFCCOSTITEM').map((l) => l.split('=')[0]).join(',');
    const everything = ifc.replace(/(IFCRELASSIGNSTOCONTROL\([^(]*)\([^)]*\)/, `$1(${all})`);
    const read = parseIfcCostFile(everything).items;
    expect(byCode(read, '01.02')).toMatchObject({ parentId: byCode(read, '01').id, sortOrder: 1, depth: 1 });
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
