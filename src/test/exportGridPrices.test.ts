import { beforeEach, describe, expect, it } from 'vitest';
import '@/i18n/config';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { recalculateItems } from '@/services/calculation/calculator';
import { exportXmlBudget, importXmlBudget } from '@/services/exchange/xmlBudget';
import { generateIfcCostFile } from '@/services/ifc/ifcCostGenerator';
import { makeCostItem } from '@/services/importers/core';
import { freshEstimate, run, store } from './commandsHelper';

/** A price typed in the grid is `normUnitPrice`; an imported one can be `materialPrice`. An export has to hold both. */

const chapter = () => makeCostItem({ id: 'h', rowType: 'chapter', description: 'Werk' });

/** The amounts in the IfcCostValue entities of the file. */
const costValues = (ifc: string) => [...ifc.matchAll(/IFCCOSTVALUE\([^\n]*?IFCMONETARYMEASURE\(([^)]*)\)/g)].map(m => Number(m[1]));

describe('IFC export', () => {
  it('writes a cost value for a price typed in the grid', () => {
    const items = recalculateItems([
      chapter(),
      makeCostItem({ id: 'p', parentId: 'h', rowType: 'begrotingspost', description: 'Deur', quantity: 10, normUnitPrice: 50 }),
    ]);
    expect(items.find(i => i.id === 'p')!.total).toBe(500);
    expect(costValues(generateIfcCostFile(createDefaultSchedule(), items))).toContain(50);
  });

  it('writes the current price of a line, not the one it was imported with', () => {
    // The .calc import sets materialPrice and normUnitPrice; a price edit in the grid changes only normUnitPrice.
    const items = recalculateItems([
      chapter(),
      makeCostItem({ id: 'p', parentId: 'h', rowType: 'begrotingspost', quantity: 10 }),
      makeCostItem({ id: 'r', parentId: 'p', rowType: 'regel', quantity: 10, materialPrice: 12, normUnitPrice: 50 }),
    ]);
    expect(items.find(i => i.id === 'r')!.total).toBe(500);
    const values = costValues(generateIfcCostFile(createDefaultSchedule(), items));
    expect(values).toContain(50);
    expect(values).not.toContain(12);
  });
});

describe('back to XPWE', () => {
  beforeEach(() => { freshEstimate(); });

  it('writes a new price of an imported item back to the source file', async () => {
    const source = '<PweDocumento><PweDatiGenerali><PweDGProgetto><PweDGDatiGenerali><Oggetto>House</Oggetto></PweDGDatiGenerali></PweDGProgetto></PweDatiGenerali><PweMisurazioni><PweElencoPrezzi><EPItem ID="1"><Tariffa>A</Tariffa><DesEstesa>Wall</DesEstesa><UnMisura>mq</UnMisura><Prezzo1>12.50</Prezzo1></EPItem></PweElencoPrezzi><PweVociComputo><VCItem ID="1"><IDEP>1</IDEP><Quantita>2</Quantita></VCItem></PweVociComputo></PweMisurazioni></PweDocumento>';
    const imported = importXmlBudget(source);
    store().setSchedule(imported.schedule);
    store().setItems(imported.items);
    expect(exportXmlBudget(store().schedule, store().items, 'xpwe').text).toBe(source);
    // Same store fields as typing in the Price cell of the grid: normUnitPrice, and materialPrice emptied.
    await run('row.set', { id: imported.items[0].id, values: { price: 20 } });
    expect(store().items[0].total).toBe(40);
    const back = importXmlBudget(exportXmlBudget(store().schedule, store().items, 'xpwe').text);
    expect(back.items[0].total).toBe(40);
  });

  it('keeps an unpriced item empty and still refuses a wage', async () => {
    const source = '<PweDocumento><PweDatiGenerali><PweDGProgetto><PweDGDatiGenerali><Oggetto>House</Oggetto></PweDGDatiGenerali></PweDGProgetto></PweDatiGenerali><PweMisurazioni><PweElencoPrezzi><EPItem ID="1"><Tariffa>A</Tariffa><DesEstesa>Wall</DesEstesa><UnMisura>mq</UnMisura><Prezzo1></Prezzo1></EPItem></PweElencoPrezzi><PweVociComputo><VCItem ID="1"><IDEP>1</IDEP><Quantita>2</Quantita></VCItem></PweVociComputo></PweMisurazioni></PweDocumento>';
    const imported = importXmlBudget(source);
    const schedule = { ...createDefaultSchedule(), ...imported.schedule };
    const renamed = imported.items.map(i => ({ ...i, description: 'Wall 2' }));
    const back = importXmlBudget(exportXmlBudget(schedule, renamed, 'xpwe').text);
    expect(back.items[0]).toMatchObject({ description: 'Wall 2', materialPrice: null });
    expect(() => exportXmlBudget(schedule, imported.items.map(i => ({ ...i, laborPrice: 5 })), 'xpwe')).toThrow(/Resource\/norm/);
  });
});
