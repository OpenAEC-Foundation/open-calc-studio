// knownbug 226: een andere cel kiezen mag de rijenlijst niet opnieuw opbouwen en
// de app niet opnieuw tekenen. Geteld, niet getimed. De lijst komt uit een cache;
// die mag nooit rijen van een andere stand geven. Zonder cache: 51 keer opbouwen bij deze 25 stappen.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changeLanguage } from '@/i18n/config';

const m = vi.hoisted(() => ({ builds: 0, appRenders: 0 }));
vi.mock('@/services/grid/gridRows', async (original) => {
  const real = await original<typeof import('@/services/grid/gridRows')>();
  return { ...real, buildGridRows: (...args: Parameters<typeof real.buildGridRows>) => { m.builds++; return real.buildGridRows(...args); } };
});
// De titelbalk is een gewoon kind van App: hij tekent precies zo vaak als App.
vi.mock('@/components/layout/TitleBar', () => ({ default: () => { m.appRenders++; return null; } }));
vi.mock('@/services/mcp/mcpBridge', () => ({ initMcpBridge: async () => () => {} }));
vi.mock('@/extensions', () => ({ loadAllExtensions: async () => {} }));
vi.mock('@/services/system/osUser', () => ({ initOsUsername: () => {}, getCachedOsUsername: () => 'test' }));
vi.mock('@/services/file/sampleBudget', () => ({ loadSampleBudgetText: async () => { throw new Error('no sample in test'); } }));

import App from '@/App';
import { useAppStore } from '@/state/appStore';
import { runCommand } from '@/commands/buttons';
import { buildGridRows } from '@/services/grid/gridRows';
import { withVariantTotals } from '@/services/grid/variantTotals';
import type { CostItem } from '@/types/costModel';

const row = (p: Partial<CostItem> & { id: string }): CostItem => ({
  parentId: null, sortOrder: 0, code: '', description: p.id, unit: 'st', quantity: null, materialPrice: null,
  laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0, notes: '', ifcGuid: '', rowType: 'regel',
  staartPercentage: null, nr: '', normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
  resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null, ...p,
} as CostItem);
const estimate = (name: string, chapters: number): CostItem[] => Array.from({ length: chapters }, (_, i) => `${name}${i}`).flatMap((c, i) => [
  row({ id: c, rowType: 'chapter', sortOrder: i }),
  row({ id: `${c}p`, rowType: 'begrotingspost', parentId: c, depth: 1, quantity: 1 }),
  row({ id: `${c}r1`, parentId: `${c}p`, depth: 2, sortOrder: 0, quantity: 2, normUnitPrice: 10 }),
  row({ id: `${c}r2`, parentId: `${c}p`, depth: 2, sortOrder: 1, quantity: 3, normUnitPrice: 10 }),
]);

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
const ids = () => s().getGridRows().map((r) => r.id);
/** De lijst zoals hij zonder enige cache zou zijn: gebouwd uit kopieën, die geen cache kent. */
const fresh = (): CostItem[] => {
  const { items, schedule, gridView } = s();
  const copy = items.map((item) => ({ ...item }));
  const visible = copy.filter((item) => {
    for (let up = copy.find((i) => i.id === item.parentId); up; up = copy.find((i) => i.id === up!.parentId)) if (up.isCollapsed) return false;
    return true;
  });
  return buildGridRows(withVariantTotals(visible, copy, schedule), gridView, schedule);
};
const expectCurrent = () => expect(s().getGridRows()).toEqual(fresh());

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
  useAppStore.setState(initial, true);
  s().addDocument({ id: 'one', fileName: 'one', items: estimate('a', 3), isModified: false });
  s().setGridView('wpcalc');
});

describe('knownbug 226: de cursor verplaatsen', () => {
  let root: Root, node: HTMLDivElement;
  beforeEach(async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    useAppStore.setState({ showPropertiesPanel: true, showSchedulePanel: true });
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
    await act(async () => root.render(<App />));
    // De app laadt instellingen na het openen en tekent dan nog eens: wachten tot dat klaar is.
    for (let seen = -1, tries = 0; seen !== m.appRenders && tries < 40; tries++) {
      seen = m.appRenders;
      await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    }
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.unstubAllGlobals(); });

  it('bouwt de rijenlijst niet opnieuw op en tekent de app niet opnieuw', async () => {
    expect(node.querySelector('.cost-grid-wrapper')).not.toBeNull();
    expect(node.querySelector('.ribbon-content')).not.toBeNull();
    const last = ids().length - 1;
    m.builds = 0; m.appRenders = 0;
    for (let i = 1; i <= 20; i++) await act(async () => s().setActiveCell(i % last, 1 + (i % 3)));
    for (let i = 1; i <= 5; i++) await act(async () => s().setActiveCellExtend(i, 1));
    expect(m.builds).toBe(0);
    expect(m.appRenders).toBe(0);
    expect(s().activeItemId).toBe(ids()[5]);

    // De teller werkt: een echte bewerking bouwt de lijst één keer op, voor alle onderdelen samen.
    await act(async () => s().updateItem('a0r1', 'quantity', 7));
    expect(m.builds).toBe(1);
  });
});

describe('knownbug 226: de cache geeft nooit oude rijen', () => {
  it('andere begroting, en terug', () => {
    const one = ids();
    s().addDocument({ id: 'two', fileName: 'two', items: estimate('b', 1), isModified: false });
    expect(ids()).toContain('b0p'); expect(ids()).not.toContain('a0p'); expectCurrent();
    s().updateItem('b0r1', 'quantity', 9); expectCurrent();
    s().setActiveDocument('one');
    expect(ids()).toEqual(one); expectCurrent();
    s().setActiveDocument('two');
    expect(s().getGridRows().find((r) => r.id === 'b0r1')!.quantity).toBe(9); expectCurrent();
  });

  it('bewerken, ongedaan maken en opnieuw', async () => {
    const quantity = () => s().getGridRows().find((r) => r.id === 'a1r1')!.quantity;
    expect(quantity()).toBe(2);
    s().pushHistory(s().items, 'aantal');
    s().updateItem('a1r1', 'quantity', 8);
    expect(quantity()).toBe(8); expectCurrent();
    await runCommand('edit.undo');
    expect(quantity()).toBe(2); expectCurrent();
    await runCommand('edit.redo');
    expect(quantity()).toBe(8); expectCurrent();
  });

  it('rij erbij en rij weg', () => {
    const id = s().addItem('a0');
    expect(ids()).toContain(id); expectCurrent();
    s().deleteItem(id);
    expect(ids()).not.toContain(id); expectCurrent();
  });

  it('in- en uitklappen', () => {
    const all = ids();
    s().toggleCollapse('a1');
    expect(ids()).toContain('a1'); expect(ids()).not.toContain('a1p'); expectCurrent();
    s().toggleCollapse('a1');
    expect(ids()).toEqual(all); expectCurrent();
    s().collapseToLevel('hoofdstuk');
    expect(ids()).not.toContain('a0p'); expectCurrent();
    s().collapseToLevel('alles');
    expect(ids()).toEqual(all); expectCurrent();
  });

  it('filteren op een variant, met de bedragen van die variant', () => {
    const all = ids();
    const setSchedule = (values: object) => useAppStore.setState((state) => ({ schedule: { ...state.schedule, ...values } }));
    const total = () => s().getGridRows().find((r) => r.id === 'a0p')!.total;
    setSchedule({ branchesEnabled: true, branches: [{ id: 'x', name: 'x', parentId: null }, { id: 'y', name: 'y', parentId: null }] });
    s().assignItemsToBranch(['a0r1'], 'x');
    expect(total()).toBe(50);
    setSchedule({ activeBranchId: 'y' });
    expect(ids()).not.toContain('a0r1'); expect(total()).toBe(30); expectCurrent();
    setSchedule({ activeBranchId: 'x' });
    expect(ids()).toContain('a0r1'); expect(total()).toBe(50); expectCurrent();
    setSchedule({ activeBranchId: undefined, branchesEnabled: false });
    expect(ids()).toEqual(all); expectCurrent();
  });

  it('andere weergave en andere taal', async () => {
    s().setGridView('st');
    expect(ids().some((id) => id.startsWith('footer:'))).toBe(false); expectCurrent();
    s().setGridView('wpcalc');
    expect(ids().some((id) => id.startsWith('footer:'))).toBe(true); expectCurrent();
    for (const language of ['nl', 'ar', 'en']) { await changeLanguage(language); expectCurrent(); }
  });
});
