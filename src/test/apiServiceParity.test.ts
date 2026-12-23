import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { useAppStore } from '@/state/appStore';
import { deserializeProject, serializeProject } from '@/services/file/fileService';
import { getStaartBreakdown } from '@/services/calculation/calculator';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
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
  expect(plain(project.items)).toEqual(plain(state().items));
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
});
