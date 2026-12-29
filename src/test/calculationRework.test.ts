// De herberekening vergelijkt alleen de velden die zij schrijft, en opdrachten
// met veel rijen rekenen één keer. De uitkomst moet precies die van voorheen
// zijn: alles vergelijken, en rij voor rij wijzigen. Willekeurige begrotingen
// met een vaste reeks, dus elke run is gelijk.
import { beforeEach, describe, expect, it } from 'vitest';
import { execute } from '@/commands/execute';
import { CALCULATED_FIELDS, calculateRows, effectiveTarieven, recalculateItems } from '@/services/calculation/calculator';
import { useAppStore } from '@/state/appStore';
import type { CostItem, MeasurementLine } from '@/types/costModel';

let seed = 1;
const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const pick = <T,>(...from: T[]): T => from[Math.floor(random() * from.length)];
const number = () => pick<number | null>(null, 0, 1, 2.5, 7, 12.345, 100);

const BRANCHES = [{ id: 'main', name: 'main', parentId: null }, { id: 'a', name: 'a', parentId: 'main' }, { id: 'b', name: 'b', parentId: 'main' }];

function estimate(percentages: boolean): CostItem[] {
  const items: CostItem[] = [], posts: string[] = [];
  const add = (rowType: CostItem['rowType'], parentId: string | null, values: Partial<CostItem> = {}) => {
    const id = `r${items.length}`;
    items.push({
      id, parentId, rowType, sortOrder: pick(0, 3, items.length), code: pick('', '21'), description: id, unit: pick('st', 'm²', 'uur'), quantity: number(),
      materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: pick(0, 2), notes: '', ifcGuid: `g${id}`,
      staartPercentage: null, nr: '', normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null, resourceType: null,
      resourceLibraryId: null, verrekenbaar: null, tariefGroep: null, branchId: pick(undefined, undefined, undefined, 'main', 'a', 'b'), btwTarief: pick(undefined, undefined, 'laag', 'hoog'), ...values,
    } as CostItem);
    return id;
  };
  const lines = (parentId: string) => {
    for (let n = Math.floor(random() * 5); n > 0; n--) {
      if (random() < 0.15) { add(pick('tekstregel', 'witregel'), parentId); continue; }
      const share = percentages && random() < 0.3;
      add('regel', parentId, {
        normQuantity: share ? 0.05 : number(), normFactor: pick(null, 2), normUnitPrice: number(), laborPrice: pick(null, null, 38), labourRate: pick(undefined, undefined, 51),
        tariefGroep: pick(null, 'A', 'B'), resourceType: pick('arbeid', 'materiaal', 'onderaannemer', 'materieel', 'overig', null), ...(share ? { percentageBase: pick('running', 'labour', 'subtotal') } : {}),
        // Volgt het aantal van zijn post (#233): inspringen moet die verhouding loslaten.
        ...(!share && random() < 0.2 ? { quantityPerParent: 0.6 } : {}),
      });
    }
  };
  const post = (parentId: string) => {
    const measured = random() < 0.4, source = posts.length ? pick(...posts) : null;
    const line = (n: number, values: Partial<MeasurementLine> = {}): MeasurementLine => ({ id: `m${items.length}-${n}`, description: '', count: 2, length: 3.5, width: null, height: null, ...values });
    const id = add('begrotingspost', parentId, { materialPrice: pick(null, null, 9.99), normUnitPrice: pick(null, 5), ...(measured ? {
      quantity: 14, measurementLines: [line(0), line(1, { formulas: { length: source && random() < 0.5 ? `={p:${source}}/3` : `={r:m${items.length}-0:length}*2` } }), line(2, { surcharge: 5 })],
    } : {}) });
    posts.push(id);
    lines(id);
    for (let n = Math.floor(random() * 2); n > 0; n--) lines(add('bewakingspost', id));
  };
  for (let c = 0; c < 4; c++) {
    const chapter = add('chapter', null, random() < 0.1 ? { parentId: undefined as never } : {});
    for (let p = 0; p < 3; p++) post(random() < 0.4 ? add('chapter', chapter) : chapter);
  }
  for (const rowType of ['staart_ak_oa', 'staart_abk', 'staart_ukk', 'staart_ak', 'staart_wr', 'staart_risico', 'staart_winst', 'staart_afronding', 'staart_btw_laag', 'staart_btw'] as const) {
    if (random() < 0.7) add(rowType, null, { staartPercentage: number(), staartBasis: pick(undefined, 'kostprijs'), branchId: undefined, staartAfrondingStap: pick(undefined, 10), staartBtwBasis: pick(undefined, 50) });
  }
  // Ook in de verkeerde volgorde, zoals een import of een extensie ze aanlevert.
  return random() < 0.3 ? items.sort(() => random() - 0.5) : items;
}

const roundings = [null, { line: 2, unitPrice: 2, total: 2 }, { line: 3, unitPrice: 2, total: 0 }];
const initial = useAppStore.getState();
const store = () => useAppStore.getState();
function open(items: CostItem[], variant: string | undefined, rounding: typeof roundings[number]) {
  useAppStore.setState(initial, true);
  store().addDocument({ fileName: 'test', items, schedule: { ...initial.schedule, branchesEnabled: variant !== undefined, branches: BRANCHES, activeBranchId: variant, priceRounding: rounding ?? undefined, tarieven: { A: 64.5, B: 43, C: 82 } } });
}

beforeEach(() => { seed = 20261222; });

describe('de velden die de herberekening schrijft', () => {
  it('staan allemaal in CALCULATED_FIELDS, en een hergebruikte rij heeft dezelfde uitkomst', () => {
    const written = new Set<string>();
    let reused = 0;
    for (let round = 0; round < 300; round++) {
      const rates = pick(undefined, { A: 64, B: 43, C: 82 }), rounding = pick(...roundings), decimals = pick(undefined, 2);
      let items = estimate(true);
      // Eerst de ruwe begroting, dan een al doorgerekende met een paar wijzigingen.
      for (let step = 0; step < 3; step++) {
        const { sources, rows } = calculateRows(items, rates, rounding, decimals);
        rows.forEach((row, i) => {
          const before = sources[i] as unknown as Record<string, unknown>, after = row as unknown as Record<string, unknown>;
          expect(before.id).toBe(after.id);
          for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) if (!Object.is(before[key], after[key])) written.add(key);
        });
        const result = recalculateItems(items, rates, rounding, decimals);
        expect(result).toStrictEqual(rows);
        const known = new Set(items);
        reused += result.filter(item => known.has(item)).length;
        items = result.map(item => random() < 0.1 ? { ...item, quantity: number(), normQuantity: number(), staartPercentage: item.staartPercentage === null ? null : number() } : item);
      }
    }
    expect([...written].filter(key => !(CALCULATED_FIELDS as readonly string[]).includes(key))).toEqual([]);
    // Elk veld in de lijst is ook echt geraakt: anders bewijst deze test voor dat veld niets.
    expect([...written].sort()).toEqual([...CALCULATED_FIELDS].sort());
    expect(reused).toBeGreaterThan(1000);
  });

  it('twee rijen met hetzelfde id worden niet verwisseld', () => {
    const [chapter] = estimate(false).filter(item => item.rowType === 'chapter');
    const text = { ...chapter, id: 'x', parentId: chapter.id, rowType: 'tekstregel' as const, depth: 1, sortOrder: 0 };
    const items = [{ ...chapter, branchId: undefined }, { ...text, description: 'een' }, { ...text, description: 'twee' }];
    expect(recalculateItems(items).find(item => item.id === 'x')!.description).toBe('een');
  });
});

describe('row.indent in één keer', () => {
  it('een regel die zijn post volgt (#233) houdt zijn aantal en bedrag onder een andere post', async () => {
    open([], undefined, null);
    const chapter = store().addChapter(null), post = store().addItem(chapter);
    store().updateItem(post, 'quantity', 10);
    const control = store().addBewakingspost(post);
    store().updateItem(control, 'quantity', 3);
    const id = store().addRegel(post);
    store().updateItem(id, 'normQuantity', 1);
    store().updateItem(id, 'normUnitPrice', 50);
    store().setItems(store().items.map(item => item.id === id ? { ...item, quantityPerParent: 0.6 } : item));
    const line = () => store().items.find(item => item.id === id)!;
    expect(line()).toMatchObject({ parentId: post, quantity: 6, total: 300 });
    await execute('row.indent', { ids: [id] });
    expect(line()).toMatchObject({ parentId: control, quantity: 6, total: 300 });
    expect(line().quantityPerParent).toBeUndefined();
  });

  it('geeft dezelfde begroting als rij voor rij, en ongedaan maken zet alles terug', async () => {
    let moved = 0;
    for (let round = 0; round < 250; round++) {
      const items = estimate(round % 5 === 0), variant = pick(undefined, 'main', 'a'), rounding = pick(...roundings);
      const chosen = items.filter(item => !item.rowType.startsWith('staart_') && random() < 0.4).map(item => item.id).sort(() => random() < 0.3 ? 1 : -1);
      if (!chosen.length) continue;
      open(items, variant, rounding);
      const start = store().items;
      for (const id of chosen) store().indentItem(id);
      const expected = store().items;

      open(items, variant, rounding);
      const { result } = await execute('row.indent', { ids: chosen });
      expect(store().items).toStrictEqual(expected);
      const parentOf = new Map(start.map(item => [item.id, item.parentId]));
      const now = new Map(expected.map(item => [item.id, item.parentId]));
      expect(result).toEqual({ movedIds: chosen.filter(id => parentOf.get(id) !== now.get(id)) });
      if (expected.every(item => parentOf.get(item.id) === item.parentId)) continue;
      moved++;
      expect(store().undoStack).toHaveLength(1);
      await execute('edit.undo');
      expect(store().items).toStrictEqual(start);
    }
    expect(moved).toBeGreaterThan(100);
  }, 60000);
});

describe('velden van een nieuwe rij in één keer', () => {
  const FIELDS = ['description', 'code', 'unit', 'quantity', 'normUnitPrice', 'normQuantity', 'normFactor', 'normDivisor', 'resourceType', 'tariefGroep', 'labourRate'];
  const value = (field: string) => {
    const texts: Record<string, string | null> = { description: 'x', code: 'c', unit: pick('uur', 'm²', 'u.'), resourceType: pick('arbeid', 'materiaal', null), tariefGroep: pick('A', 'C', null) };
    return field in texts ? texts[field] : number();
  };
  const withoutTimes = (items: CostItem[]) => items.map(({ history, ifcGuid: _guid, ...item }) => ({ ...item, history: history?.map(({ timestamp: _time, ...change }) => change) }));

  it('is hetzelfde als veld voor veld (rij toevoegen via de desktop-API)', () => {
    for (let round = 0; round < 400; round++) {
      const items = estimate(round % 3 === 0), rounding = pick(...roundings);
      const parentId = pick(...items.filter(item => item.rowType === 'begrotingspost')).id, kind = pick('addRegel', 'addBewakingspost');
      const patches = FIELDS.filter(() => random() < 0.5).map(field => [field, value(field)]);
      for (const gridView of ['st', 'wpcalc'] as const) {
        const outcome = (fill: (id: string) => void) => {
          open(items, undefined, rounding);
          store().setGridView(gridView);
          const id = store()[kind as 'addRegel'](parentId);
          fill(id);
          return withoutTimes(store().items).map(item => ({ ...item, id: item.id === id ? 'new' : item.id }));
        };
        const expected = outcome(id => { for (const [field, next] of patches) store().updateItem(id, field as string, next as never); });
        expect(outcome(id => store().updateItems(patches.map(([field, next]) => ({ id, field: field as string, value: next as never }))))).toStrictEqual(expected);
      }
    }
  }, 60000);
});

describe('veel rijen met een variant op het scherm', () => {
  it('row.setMany geeft per rij hetzelfde als row.set', async () => {
    const items = estimate(false).filter(item => !item.branchId || item.branchId === 'main');
    const rows = items.filter(item => ['regel', 'begrotingspost'].includes(item.rowType) && !item.measurementLines).map(({ id }) => ({ id, values: { price: 12, quantity: 3 } }));
    open(items, 'main', null);
    const { result } = await execute('row.setMany', { rows });
    // Alles staat er nu al: nog een keer rij voor rij geeft de stand per rij.
    for (const [index, row] of rows.entries()) expect((await execute('row.set', row)).result).toEqual((result as { rows: unknown[] }).rows[index]);
    expect(effectiveTarieven(store().schedule).A).toBe(64.5);
  });
});
