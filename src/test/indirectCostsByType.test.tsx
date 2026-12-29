// Indirect costs in Hours & markups: "Direct costs by type" shows the same direct
// costs as the markups table, with the indirect costs in a row of their own.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useAppStore } from '@/state/appStore';
import { changeLanguage } from '@/i18n/config';
import { UrenStaartView } from '@/components/grid/WpCalcBottomPanel';
import { importBudget } from '@/lib/importers';
import { openImportResult } from '@/services/file/openProject';
import { applyIndirectCosts } from '@/services/calculation/indirectCosts';
import { setCountryDetector } from '@/services/project/newEstimateCountry';

const initial = useAppStore.getState();
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
  useAppStore.setState(initial, true);
  setCountryDetector(() => 'ES');
  const name = 'planner-rijwoningen-de-akkers.ifc';
  const file = readFileSync(`src/test/fixtures/imports/${name}`);
  openImportResult(await importBudget(new Uint8Array(file).buffer, name), name);
});
afterEach(() => setCountryDetector(() => null));

/** The rows of the table as [label, amount]. */
async function rows(): Promise<Map<string, string>> {
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => root.render(<UrenStaartView />));
  const cells = [...host.querySelectorAll('.hm-direct-table tbody tr')].map(tr => [...tr.children].map(td => td.textContent ?? ''));
  await act(async () => root.unmount());
  return new Map(cells.map(c => [c[0], c[2]]));
}

it('keeps the indirect costs out of the provisional sums and the direct costs', async () => {
  const before = await rows();
  expect(before.has('Indirect costs')).toBe(false);

  const { items, setItems } = useAppStore.getState();
  setItems(applyIndirectCosts(items, 60));
  const after = await rows();
  for (const [label, amount] of before) expect(after.get(label), label).toBe(amount);

  const value = (label: string) => Number(after.get(label)!.replace(/[^\d.]/g, ''));
  expect(value('Direct costs')).toBeCloseTo(123168);
  expect(value('Indirect costs')).toBeCloseTo(123168 * 0.6, 1);
  expect(value('Direct and indirect costs')).toBeCloseTo(123168 * 1.6, 1);
});
