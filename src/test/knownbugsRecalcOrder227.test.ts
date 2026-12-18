import { describe, expect, it } from 'vitest';
import { isCanonicalItemOrder, normalizeItemOrder, recalculateItems } from '@/services/calculation/calculator';
import type { CostItem } from '@/types/costModel';

function mkItem(partial: Partial<CostItem> & { id: string }): CostItem {
  return {
    parentId: null, sortOrder: 0, code: '', description: '', unit: 'st', quantity: 1,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0,
    notes: '', ifcGuid: '', rowType: 'regel', staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: 2,
    resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
    ...partial,
  } as CostItem;
}

const copy = (items: CostItem[]): CostItem[] => items.map(item => ({ ...item }));

/** De oude weg: altijd normaliseren. Verandert dat niets, dan stond de lijst al goed. */
function unchangedByNormalize(items: CostItem[]): boolean {
  const before = copy(items);
  const after = normalizeItemOrder(copy(items));
  return after.length === before.length && after.every((item, i) => JSON.stringify(item) === JSON.stringify(before[i])
    && item.parentId === before[i].parentId);
}

/** Een goede boom: 2 hoofdstukken, posten, regels en een staartregel achteraan. */
function tree(): CostItem[] {
  return [
    mkItem({ id: 'h1', rowType: 'chapter', sortOrder: 0 }),
    mkItem({ id: 'p1', rowType: 'begrotingspost', parentId: 'h1', depth: 1, sortOrder: 0 }),
    mkItem({ id: 'r1', parentId: 'p1', depth: 2, sortOrder: 0 }),
    mkItem({ id: 'r2', parentId: 'p1', depth: 2, sortOrder: 1 }),
    mkItem({ id: 'p2', rowType: 'begrotingspost', parentId: 'h1', depth: 1, sortOrder: 1 }),
    mkItem({ id: 'h2', rowType: 'chapter', sortOrder: 1 }),
    mkItem({ id: 'p3', rowType: 'begrotingspost', parentId: 'h2', depth: 1, sortOrder: 0 }),
    mkItem({ id: 'r3', parentId: 'p3', depth: 2, sortOrder: 0 }),
    mkItem({ id: 's1', rowType: 'staart_ak', sortOrder: 7, depth: 0, staartPercentage: 5 }),
  ];
}

const move = (items: CostItem[], from: number, to: number): CostItem[] => {
  const next = copy(items);
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};
const patch = (items: CostItem[], id: string, change: Partial<CostItem>): CostItem[] =>
  copy(items).map(item => (item.id === id ? { ...item, ...change } : item));

const cases: Array<[string, CostItem[], boolean]> = [
  ['een lege lijst', [], true],
  ['een goede boom', tree(), true],
  ['een kind dat niet onder zijn ouder staat', move(tree(), 2, 6), false],
  ['een kind vóór zijn ouder', move(tree(), 1, 0), false],
  ['een post die na een ander hoofdstuk terugkomt', move(tree(), 4, 7), false],
  ['een staartregel midden in de lijst', move(tree(), 8, 3), false],
  ['een verkeerde diepte', patch(tree(), 'r2', { depth: 1 }), false],
  ['een verkeerde volgorde-index', patch(tree(), 'p2', { sortOrder: 5 }), false],
  ['een ouder die niet bestaat (wees)', patch(tree(), 'r3', { parentId: 'weg' }), false],
  ['een ontbrekende parentId', patch(tree(), 'h2', { parentId: undefined as unknown as null }), false],
  ['een ontbrekende parentId op een staartregel', patch(tree(), 's1', { parentId: undefined as unknown as null }), false],
  ['een kring', patch(patch(tree(), 'h2', { parentId: 'p3' }), 'p3', { parentId: 'h2' }), false],
  ['een dubbele id', [...tree().slice(0, 4), mkItem({ id: 'r1', parentId: 'p1', depth: 2, sortOrder: 2 }), ...tree().slice(5)], false],
  ['een staartregel met een ouder', patch(tree(), 's1', { parentId: 'h1', depth: 3, sortOrder: 9 }), true],
];

/** Kleine vaste toevalsgenerator, zodat de steekproef elke run gelijk is. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
}

describe('knownbug 227: volgorde alleen normaliseren als de structuur niet klopt', () => {
  it.each(cases)('%s', (_name, items, canonical) => {
    expect(isCanonicalItemOrder(items)).toBe(canonical);
    // "Staat goed" mag nooit gezegd worden van een lijst die normaliseren nog zou wijzigen.
    if (canonical) expect(unchangedByNormalize(items)).toBe(true);
  });

  it('slaat bij willekeurige verstoringen het normaliseren nooit ten onrechte over', () => {
    const random = rng(227);
    const pick = (n: number) => Math.floor(random() * n);
    const rowTypes = ['chapter', 'begrotingspost', 'regel', 'staart_ak'] as const;
    let canonicalSeen = 0, brokenSeen = 0;
    for (let round = 0; round < 400; round++) {
      let items = recalculateItems(tree(), undefined, null);
      const changes = pick(3);
      for (let k = 0; k < changes; k++) {
        const kind = pick(5);
        const at = pick(items.length);
        if (kind === 0) items = move(items, at, pick(items.length));
        else if (kind === 1) items = patch(items, items[at].id, { parentId: pick(4) === 0 ? null : items[pick(items.length)].id });
        else if (kind === 2) items = patch(items, items[at].id, { depth: pick(3) });
        else if (kind === 3) items = patch(items, items[at].id, { sortOrder: pick(3) });
        else items = patch(items, items[at].id, { rowType: rowTypes[pick(rowTypes.length)] });
      }
      const label = JSON.stringify(items.map(i => [i.id, i.parentId, i.depth, i.sortOrder, i.rowType]));
      const canonical = isCanonicalItemOrder(items);
      if (canonical) canonicalSeen++; else brokenSeen++;
      // Nooit "staat goed" voor een lijst die normaliseren nog zou wijzigen (andersom mag: dan wordt er gewoon genormaliseerd).
      if (canonical) expect(unchangedByNormalize(items), label).toBe(true);
      expect(recalculateItems(copy(items), undefined, null), label).toEqual(recalculateItems(normalizeItemOrder(copy(items)), undefined, null));
    }
    // De steekproef raakt beide uitkomsten.
    expect(canonicalSeen).toBeGreaterThan(20);
    expect(brokenSeen).toBeGreaterThan(20);
  });

  it('herberekenen geeft met en zonder normaliseren hetzelfde resultaat', () => {
    for (const [, items] of cases) {
      const viaRecalc = recalculateItems(copy(items), undefined, null);
      const viaNormalize = recalculateItems(normalizeItemOrder(copy(items)), undefined, null);
      expect(viaRecalc).toEqual(viaNormalize);
      // Het resultaat staat goed: nog eens normaliseren verandert niets.
      expect(unchangedByNormalize(viaRecalc)).toBe(true);
    }
  });

  it('een bewerking zonder structuurwijziging houdt volgorde, diepte en nummering', () => {
    const first = recalculateItems(tree(), undefined, null);
    const edited = recalculateItems(first.map(item => (item.id === 'r2' ? { ...item, normUnitPrice: 9 } : item)), undefined, null);
    expect(edited.map(i => [i.id, i.parentId, i.depth, i.sortOrder, i.nr])).toEqual(first.map(i => [i.id, i.parentId, i.depth, i.sortOrder, i.nr]));
    expect(edited.find(i => i.id === 'p1')!.total).toBe(11);
  });

  it('wijzigt de meegegeven posten niet', () => {
    const input = tree();
    const frozen = input.map(item => Object.freeze(item));
    expect(() => recalculateItems(frozen, undefined, null)).not.toThrow();
    expect(() => recalculateItems(move(tree(), 2, 6).map(item => Object.freeze(item)), undefined, null)).not.toThrow();
  });
});
