import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { useAppStore } from '@/state/appStore';
import { deserializeProject, serializeProject } from '@/services/file/fileService';
import { getStaartBreakdown } from '@/services/calculation/calculator';
import { variantCalculatedItems, withVariantTotals } from '@/services/grid/variantTotals';
import { openProjectJson } from '@/services/file/openProject';
import { syncLinkedQuantities } from '@/services/quantity/syncLinkedQuantities';
import { serializeIfcx } from '@/services/ifcx/writeProject';
import { makeCostItem } from '@/services/importers/core';
// The functions behind POST /v1/tools/{name} and POST /mcp.
// @ts-expect-error plain JavaScript without types
import { executeTool } from '../../server/tools.mjs';

// #273: one calculation path. What the app shows after opening and editing an estimate is what the
// service returns for the file the app saves.
const initial = useAppStore.getState();
const state = () => useAppStore.getState();
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const savedFile = () => JSON.parse(serializeProject(state().schedule, state().items));
const totalsInApp = () => plain(getStaartBreakdown(variantCalculatedItems(state().items, state().schedule)));

beforeEach(() => useAppStore.setState(initial, true));

function expectSameResult() {
  const file = savedFile();
  const { project, totals } = executeTool('calculate_project', { project: file });
  expect(plain(totals)).toEqual(totalsInApp());
  expect(plain(executeTool('get_project_totals', { project: file }).totals)).toEqual(totalsInApp());
  // The rows of the file, with the amounts the grid shows.
  const shown = new Map(withVariantTotals(state().items, state().items, state().schedule).map(item => [item.id, item]));
  expect(plain(project.items)).toEqual(plain(state().items.map(item => ({ ...item, total: shown.get(item.id)!.total, unitPrice: shown.get(item.id)!.unitPrice }))));
  return totals;
}

describe('the API service and the app give the same result', () => {
  for (const name of ['voorbeeld', 'sample-en', 'sample-pt']) {
    it(`for ${name}, as opened and after an edit in the app`, () => {
      const text = readFileSync(path.resolve(process.cwd(), `public/data/${name}.ifcCalc`), 'utf8');
      const opened = deserializeProject(text);
      state().setSchedule(opened.schedule);
      state().setItems(opened.items);
      const before = expectSameResult();
      expect(before.aanneemsomAfgerond).toBeGreaterThan(0);
      // The original file, without the app in between: the same total, or a warning that it differs.
      const original = executeTool('get_project_totals', { project: JSON.parse(text) });
      const same = Math.abs(original.totals.aanneemsomAfgerond - totalsInApp().aanneemsomAfgerond) < 0.005;
      expect(original.warnings?.map((warning: { code: string }) => warning.code)).toEqual(same ? undefined : ['OLD_FILE_FORMAT']);

      const line = state().items.find(item => item.rowType === 'regel' && item.total > 0)!;
      state().updateItem(line.id, 'quantity', (line.quantity ?? 0) + 7);
      expect(expectSameResult().aanneemsomAfgerond).toBeGreaterThan(before.aanneemsomAfgerond);
    });
  }

  it('for own hourly rates and a rounding rule', () => {
    state().setSchedule({ tarieven: { A: 71.35 }, priceRounding: { line: 2, unitPrice: 2, total: 2 } });
    state().setItems([
      makeCostItem({ id: 'p', rowType: 'begrotingspost', quantity: 3 }),
      makeCostItem({ id: 'r', rowType: 'regel', parentId: 'p', depth: 1, quantity: 3, normQuantity: 0.333, normFactor: 1, tariefGroep: 'A' }),
    ]);
    expect(expectSameResult().kostprijs).toBeGreaterThan(0);
  });

  it('for a chosen design variant: only the rows of that variant count', () => {
    state().setSchedule({ branchesEnabled: true, activeBranchId: 'main', branches: [
      { id: 'main', name: 'main', parentId: null }, { id: 'alt', name: 'Alt', parentId: 'main' },
    ] });
    state().setItems([
      makeCostItem({ id: 'p1', rowType: 'begrotingspost', quantity: 1, materialPrice: 100 }),
      makeCostItem({ id: 'p2', rowType: 'begrotingspost', quantity: 1, materialPrice: 50, branchId: 'alt' }),
    ]);
    expect(expectSameResult().kostprijs).toBe(100);
    state().setSchedule({ activeBranchId: 'alt' });
    expect(expectSameResult().kostprijs).toBe(150);
  });

  it('for a chosen variant inside an item: the item adds up to the totals, and no row is lost', () => {
    state().setSchedule({ branchesEnabled: true, activeBranchId: 'main', branches: [
      { id: 'main', name: 'main', parentId: null }, { id: 'alt', name: 'Alt', parentId: 'main' },
    ] });
    state().setItems([
      makeCostItem({ id: 'p', rowType: 'begrotingspost', quantity: 1 }),
      makeCostItem({ id: 'a', rowType: 'regel', parentId: 'p', depth: 1, quantity: 1, normUnitPrice: 400 }),
      makeCostItem({ id: 'b', rowType: 'regel', parentId: 'p', depth: 1, quantity: 1, normUnitPrice: 300, branchId: 'alt' }),
    ]);
    expect(expectSameResult().kostprijs).toBe(400);
    const { project } = executeTool('calculate_project', { project: savedFile() });
    expect(project.items.map((item: { id: string; total: number }) => [item.id, item.total])).toEqual([['p', 400], ['a', 400], ['b', 300]]);
    // Saving the answer changes nothing for the other variant.
    openProjectJson(JSON.stringify(project), 'x.ifcCalc');
    state().setSchedule({ activeBranchId: 'alt' });
    expect(totalsInApp().kostprijs).toBe(700);
  });

  describe('for quantities that come from a sheet', () => {
    const linked = () => {
      state().setSchedule({ tarieven: { A: 60 } });
      state().setItems([
        makeCostItem({ id: 'p', rowType: 'begrotingspost', quantity: 10, materialPrice: 100, quantityLink: { source: 'spreadsheet', sheetId: 's', cellRef: 'B1' } }),
        makeCostItem({ id: 'm', rowType: 'begrotingspost', quantity: 10, measurementLines: [{ id: 'l', description: '', count: null, length: 10, width: null, height: null, link: { source: 'spreadsheet', sheetId: 's', cellRef: 'A1', field: 'length' } }] }),
        makeCostItem({ id: 'r', rowType: 'regel', parentId: 'm', depth: 1, quantity: 10, normUnitPrice: 5 }),
      ]);
      const file = savedFile();
      file.spreadsheets = { activeSheetId: 's', sheets: [{ id: 's', name: 'Blad', columns: 10, rows: 50, cells: { A1: { value: '10', computed: 10 }, B1: { value: '=A1', computed: 10 }, C1: { value: '=UNKNOWN(A1)', computed: 7 } } }] };
      return file;
    };
    const openInApp = (file: unknown) => { openProjectJson(JSON.stringify(file), 'x.ifcCalc'); syncLinkedQuantities(); };

    it('an unchanged sheet changes nothing', () => {
      const file = linked();
      openInApp(file);
      const { project, totals } = executeTool('calculate_project', { project: file });
      expect(totals.kostprijs).toBe(1050);
      expect(plain(totals)).toEqual(totalsInApp());
      expect(project.spreadsheets).toEqual(file.spreadsheets);
      expect(project.items[0].history).toBeUndefined();
    });

    it('a changed cell reaches the formula, the item, the measurement line and the resources', () => {
      const file = linked();
      Object.assign(file.spreadsheets.sheets[0].cells.A1, { value: '25', computed: 25 });
      const { project, totals } = executeTool('calculate_project', { project: file });
      expect(project.items.map((item: { quantity: number }) => item.quantity)).toEqual([25, 25, 25]);
      expect(totals.kostprijs).toBe(2625);
      expect(executeTool('get_project_totals', { project: file }).totals).toEqual(totals);
      // The app gives the same for the file that comes back.
      openInApp(project);
      expect(plain(totals)).toEqual(totalsInApp());
      expect(project.spreadsheets.sheets[0].cells.C1.computed).toBe(7);
    });
  });

  it('a file without a version gets a warning, because the app adds markups and VAT', () => {
    const { version: _version, ...file } = JSON.parse(readFileSync(path.resolve(process.cwd(), 'public/data/voorbeeld.ifcCalc'), 'utf8'));
    const { totals, warnings } = executeTool('get_project_totals', { project: file });
    openProjectJson(JSON.stringify(file), 'x.ifcCalc');
    expect(totalsInApp().aanneemsomAfgerond).not.toBeCloseTo(totals.aanneemsomAfgerond, 2);
    expect(warnings.map((warning: { code: string }) => warning.code)).toEqual(['OLD_FILE_FORMAT']);
  });

  describe('for an .ifcx file', () => {
    const totalsOf = (project: unknown) => executeTool('get_project_totals', { project });
    const codeOf = (name: string, project: unknown) => { try { executeTool(name, { project }); return null; } catch (error) { return (error as { code: string }).code; } };

    it('gives the totals the app shows after opening it', () => {
      const fixture = readFileSync(path.resolve(process.cwd(), 'src/test/fixtures/ifcx/full-project-2026.52.0.ifcx'), 'utf8');
      const sample = serializeIfcx(deserializeProject(readFileSync(path.resolve(process.cwd(), 'public/data/sample-en.ifcCalc'), 'utf8')));
      for (const text of [fixture, sample]) {
        openProjectJson(text, 'x.ifcx');
        syncLinkedQuantities();
        const { totals, warnings } = totalsOf(JSON.parse(text));
        expect(totals.aanneemsomAfgerond).toBeGreaterThan(0);
        expect(plain(totals)).toEqual(totalsInApp());
        expect(warnings).toBeUndefined();
      }
    });

    it('says what is wrong when there are no totals to give', () => {
      const text = readFileSync(path.resolve(process.cwd(), 'src/test/fixtures/ifcx/full-project-2026.52.0.ifcx'), 'utf8');
      expect(codeOf('calculate_project', JSON.parse(text))).toBe('IFCX_TOTALS_ONLY');
      expect(codeOf('get_project_totals', { header: {}, data: [] })).toBe('IFCX_WITHOUT_ESTIMATE');
      expect(codeOf('get_project_totals', { header: {}, data: [null, 3, { path: 'x' }] })).toBe('IFCX_WITHOUT_ESTIMATE');
    });
  });

  it('a chapter without amounts is calculated, not refused', () => {
    const items = [{ id: 'c', rowType: 'chapter' }, { id: 'p', parentId: 'c', rowType: 'begrotingspost', quantity: 2, materialPrice: 50 }, { id: 't', parentId: 'c', rowType: 'tekstregel' }];
    expect(executeTool('get_project_totals', { project: { schedule: {}, items } }).totals.kostprijs).toBe(100);
  });
});
