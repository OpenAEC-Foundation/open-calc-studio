import { beforeEach, describe, expect, it } from 'vitest';
import { freshEstimate, modified, refused, run, store } from './commandsHelper';

/** Chapter with an item of 10 m²: labour (norm 0.5, group A) and material of 20 per m². Returns the chapter and the resources. */
function wall() {
  const chapterId = store().addChapter(null), itemId = store().addItem(chapterId);
  store().updateItem(itemId, 'quantity', 10);
  const labourId = store().addRegel(itemId), materialId = store().addRegel(itemId);
  store().updateItems([
    { id: labourId, field: 'quantity', value: 10 }, { id: labourId, field: 'normQuantity', value: 0.5 },
    { id: labourId, field: 'tariefGroep', value: 'A' }, { id: labourId, field: 'resourceType', value: 'arbeid' },
    { id: materialId, field: 'quantity', value: 10 }, { id: materialId, field: 'normUnitPrice', value: 20 }, { id: materialId, field: 'resourceType', value: 'materiaal' },
  ]);
  store().updateDocument(store().activeDocumentId!, { isModified: false });
  return { chapterId, itemId, labourId, materialId };
}
const steps = () => store().undoStack.length;
async function undo() { await run('edit.undo'); }
const find = async (kind: string) => (await run('markup.list')).markups.find((markup: { kind: string }) => markup.kind === kind);

beforeEach(() => { freshEstimate(); });

describe('markups', () => {
  it('lists them in the order of calculation, and changes a percentage in one undo step', async () => {
    wall();
    const { markups } = await run('markup.list');
    expect(markups.map((m: { kind: string }) => m.kind)).toEqual(['markupSubcontractOverheads', 'markupGeneralOverheads', 'markupGuarantees',
      'markupPreparationAndManagement', 'markupRisk', 'markupProfit', 'markupInsurance', 'vatLow', 'vat', 'rounding']);
    expect(markups[0]).toMatchObject({ base: 'directCosts', inCostPrice: true });
    expect(markups[5]).toMatchObject({ base: 'runningTotal', inCostPrice: false, percentage: 5 });

    const before = steps();
    const set = await run('markup.set', { id: markups[5].id, values: { percentage: 8, base: 'directCosts', description: 'Our profit' } });
    expect(set).toMatchObject({ percentage: 8, base: 'directCosts', description: 'Our profit' });
    expect(set.baseAmount).toBeCloseTo((await run('project.summary')).directCosts);
    expect(steps()).toBe(before + 1);
    expect(modified()).toBe(true);
    const row = store().items.find(item => item.id === set.id)!;
    expect([row.quantity, row.staartPercentage, row.description]).toEqual([8, 8, 'Our profit:']);
    await undo();
    expect(await find('markupProfit')).toMatchObject({ percentage: 5, base: 'runningTotal' });
  });

  it('leaves no undo step when nothing changes', async () => {
    wall();
    const profit = await find('markupProfit'), before = steps();
    await run('markup.set', { id: profit.id, values: { percentage: profit.percentage, base: profit.base } });
    expect(steps()).toBe(before);
    expect(modified()).toBe(false);
  });

  it('adds, moves and removes a markup', async () => {
    wall();
    const added = await run('markup.add', { description: 'Site costs', percentage: 4, inCostPrice: true });
    expect(added).toMatchObject({ kind: 'markupSiteCosts', percentage: 4, base: 'directCosts', inCostPrice: true });
    expect(steps()).toBe(1);
    const own = await run('markup.add', { description: 'Extra', percentage: 1 });
    expect(own).toMatchObject({ kind: 'markupProfitAndRisk', inCostPrice: false });
    const profit = await find('markupProfit');
    const { markups } = await run('markup.move', { id: own.id, targetId: profit.id, position: 'before' });
    const ids = markups.map((m: { id: string }) => m.id);
    expect(ids.indexOf(own.id)).toBe(ids.indexOf(profit.id) - 1);
    expect(await refused('markup.move', { id: own.id, targetId: added.id, position: 'before' })).toContain('cost price');
    expect((await run('markup.remove', { id: own.id })).removedIds).toEqual([own.id]);
    expect((await run('markup.list')).markups.some((m: { id: string }) => m.id === own.id)).toBe(false);
  });

  it('refuses what a row cannot have', async () => {
    const { chapterId } = wall();
    const vat = await find('vat'), low = await find('vatLow'), rounding = await find('rounding'), profit = await find('markupProfit');
    expect(await refused('markup.set', { id: vat.id, values: { base: 'directCosts' } })).toContain('markups');
    expect(await refused('markup.set', { id: profit.id, values: { vatBase: 5 } })).toContain('low VAT');
    expect(await refused('markup.set', { id: rounding.id, values: { percentage: 5 } })).toContain('markup.setRounding');
    expect(await refused('markup.remove', { id: vat.id })).toContain('no markup');
    expect(await refused('markup.set', { id: chapterId, values: { percentage: 5 } })).toContain('markup.list');
    expect((await run('markup.set', { id: low.id, values: { vatBase: 100 } })).amount).toBeCloseTo(9);
    expect(await find('vatLow')).toMatchObject({ vatBase: 100, baseAmount: 100 });
    store().updateItem(chapterId, 'btwTarief', 'laag');
    expect(await refused('markup.set', { id: low.id, values: { vatBase: 50 } })).toContain('vatRate low');
  });

  it('rounds to a step, by an amount or to a target, one of the three', async () => {
    wall();
    expect((await run('markup.setRounding', { targetAmount: 1000 })).totalWithoutVat).toBeCloseTo(1000);
    const byAmount = await run('markup.setRounding', { fixedAmount: -5 });
    expect(byAmount).toMatchObject({ fixedAmount: -5, amount: -5 });
    expect(byAmount.targetAmount).toBeUndefined();
    const stepped = await run('markup.setRounding', { step: 10 });
    expect(stepped).toMatchObject({ step: 10 });
    expect(stepped.fixedAmount).toBeUndefined();
    expect(stepped.totalWithoutVat / 10).toBeCloseTo(Math.round(stepped.totalWithoutVat / 10));
    expect(await refused('markup.setRounding', { step: 10, fixedAmount: 5 })).toContain('one of');
    expect(await refused('markup.setRounding')).toContain('one of');
  });

  it('gives every item indirect costs, and takes them away', async () => {
    expect((await run('markup.list')).indirectCosts).toBeUndefined();
    expect(await refused('markup.setIndirectCosts', { percentage: 5 })).toContain('no item with costs');
    const { itemId } = wall();
    const before = (await run('project.summary')).directCosts;
    const { indirectCosts } = await run('markup.setIndirectCosts', { percentage: 5 });
    expect(indirectCosts.percentage).toBe(5);
    expect(indirectCosts.amount).toBeCloseTo(before * 0.05);
    expect(steps()).toBe(1);
    const summary = await run('project.summary');
    expect(summary).toMatchObject({ indirectCosts });
    expect(summary.directCosts).toBeCloseTo(before * 1.05);
    expect(store().items.filter(item => item.parentId === itemId)).toHaveLength(3);
    expect((await run('markup.setIndirectCosts', { percentage: 0 })).indirectCosts).toEqual({ percentage: 0, amount: 0 });
    expect((await run('project.summary')).directCosts).toBeCloseTo(before);
  });
});

describe('the project', () => {
  it('reads and fills in the project data', async () => {
    const { chapterId } = wall();
    const set = await run('project.set', { values: { estimateName: 'House', status: 'final', kind: 'tender', client: 'A', reportDate: '2026-12-22' } });
    expect(store().schedule).toMatchObject({ name: 'House', status: 'FINAL', predefinedType: 'TENDER' });
    const summary = await run('project.summary');
    expect(set).toMatchObject({ estimateName: 'House', reportDate: '2026-12-22', currency: 'EUR' });
    expect(summary).toMatchObject({ estimateName: 'House', status: 'final', kind: 'tender', client: 'A', hours: 5 });
    expect(summary.chapters[0].id).toBe(chapterId);
    expect(summary.directCosts).toBeCloseTo(200 + 5 * summary.labourRates.A);
    expect(summary.totalWithVat).toBeCloseTo(summary.totalWithoutVat + summary.vat);
    expect(modified()).toBe(true);
    expect(steps()).toBe(0);
    expect(await refused('project.set', { values: { reportDate: '2026-02-31' } })).toContain('not a date');
    expect(await refused('project.set', { values: { currency: 'QQQ' } })).toContain('not a currency');
    await run('project.set', { values: { reportDate: null } });
    expect(store().schedule.reportDate).toBeUndefined();
  });

  it('takes a change of currency back with undo', async () => {
    wall();
    await run('project.set', { values: { currency: 'USD' } });
    expect(store().schedule.currency).toBe('USD');
    await undo();
    expect(store().schedule.currency).toBe('EUR');
  });

  it('keeps the other contract fields', async () => {
    await run('project.setContract', { values: { contractor: 'B', retentionPercentage: 5, contractDate: '2026-12-22' } });
    expect(await run('project.setContract', { values: { contractSum: 1000 } })).toMatchObject({ contractor: 'B', retentionPercentage: 5, contractSum: 1000, contractDate: '2026-12-22' });
    expect((await run('project.setContract', { values: { contractDate: null } })).contractDate).toBeUndefined();
    expect((await run('project.summary')).contract).toMatchObject({ contractor: 'B', retentionPercentage: 5 });
  });

  it('chooses a country, each choice with its own undo step', async () => {
    wall();
    expect(await run('project.setCountry', { country: 'es' })).toMatchObject({ country: 'ES', currency: 'EUR' });
    expect(await run('project.setCountry', { country: 'GB' })).toMatchObject({ country: 'GB', currency: 'GBP' });
    expect(steps()).toBe(2);
    await undo();
    expect(store().schedule).toMatchObject({ country: 'ES', currency: 'EUR' });
    expect(await refused('project.setCountry', { country: 'ZZ' })).toContain('ISO');
  });

  it('sets rates and scales prices, and undo takes both back', async () => {
    wall();
    const first = await run('project.summary');
    const { labourRates } = await run('project.setLabourRates', { labourRates: { A: 100 } });
    expect(labourRates).toMatchObject({ A: 100, B: first.labourRates.B });
    expect((await run('project.summary')).directCosts).toBeCloseTo(700);
    await run('project.scalePrices', { factor: 2 });
    expect((await run('project.summary')).directCosts).toBeCloseTo(1400);
    await undo(); await undo();
    expect((await run('project.summary')).directCosts).toBeCloseTo(first.directCosts);
    await run('project.recalculate');
    expect(steps()).toBe(0);
  });
});

describe('hours', () => {
  it('scales the norms to a total', async () => {
    const { chapterId } = wall();
    expect(await run('hours.setTotal', { hours: 8 })).toMatchObject({ hours: 8 });
    expect(await run('hours.setGroupTotal', { labourRateGroup: 'A', hours: 6 })).toMatchObject({ hours: 6 });
    expect(await run('hours.setChapterTotal', { chapterId, hours: 4 })).toMatchObject({ hours: 4 });
    expect(steps()).toBe(3);
  });

  it('says why a total cannot be reached', async () => {
    const { itemId, labourId } = wall();
    expect(await refused('hours.setGroupTotal', { labourRateGroup: 'B', hours: 5 })).toContain('no labour');
    expect(await refused('hours.setChapterTotal', { chapterId: itemId, hours: 5 })).toContain('not a chapter');
    const fixed = store().addRegel(itemId);
    store().updateItems([{ id: fixed, field: 'quantity', value: 20 }, { id: fixed, field: 'normUnitPrice', value: 50 }, { id: fixed, field: 'unit', value: 'uur' }, { id: fixed, field: 'resourceType', value: 'arbeid' }]);
    expect(await refused('hours.setTotal', { hours: 10 })).toContain('25 hours');
    // Labour without a norm: the store would share the hours out and make up a norm.
    store().updateItem(labourId, 'normQuantity', 0);
    expect(await refused('hours.setTotal', { hours: 30 })).toContain('no labour');
  });
});

it('fills in the company of this estimate', async () => {
  expect(await run('company.set', { values: { name: 'Builders' } })).toMatchObject({ name: 'Builders', postalCode: '' });
  expect(await run('company.get')).toMatchObject({ name: 'Builders' });
  expect(modified()).toBe(true);
});

describe('variants and changes', () => {
  it('adds a choice with its options in one undo step', async () => {
    const steps = store().undoStack.length;
    const { id, optionIds } = await run('variant.addOptionSet', { name: 'Roof', options: ['Tiles', 'Slate'] });
    const { enabled, variants } = await run('variant.list');
    expect(enabled).toBe(true);
    expect(variants.slice(1)).toEqual([{ id, name: 'Roof', parentId: 'main' }, { id: optionIds[0], name: 'Tiles', parentId: id }, { id: optionIds[1], name: 'Slate', parentId: id }]);
    expect(store().undoStack).toHaveLength(steps + 1);
    await run('edit.undo');
    expect((await run('variant.list')).enabled).toBe(false);
  });

  it('gives an option set a number behind its name when a variant already has that name (#325)', async () => {
    const names = [];
    for (const name of ['Roof', ' roof ', 'Roof', 'Roof 2027', 'main']) names.push((await run('variant.addOptionSet', { name, options: ['Tiles'] })).name);
    expect(names).toEqual(['Roof', 'roof (2)', 'Roof (3)', 'Roof 2027', 'main (2)']);
    expect((await run('variant.list')).variants.filter((v: { parentId: string }) => v.parentId === 'main').map((v: { name: string }) => v.name)).toEqual(names);
  });

  it('adds, chooses and removes variants', async () => {
    const { chapterId } = wall();
    expect(await refused('variant.add', { name: 'Cheap' })).toContain('variant.setEnabled');
    await run('variant.setEnabled', { on: true });
    const { id } = await run('variant.add', { name: 'Cheap' });
    await run('variant.assignRows', { variantId: id, rowIds: [chapterId] });
    await run('variant.activate', { id: 'main' });
    expect((await run('project.summary')).directCosts).toBe(0);
    await run('variant.activate', { id });
    expect((await run('project.summary')).directCosts).toBeGreaterThan(0);
    expect(await run('variant.rename', { id, name: 'Cheaper' })).toEqual({ id, name: 'Cheaper', parentId: 'main' });
    expect((await run('variant.list')).variants).toContainEqual({ id, name: 'Cheaper', parentId: 'main' });
    expect(await refused('variant.remove', { id: 'main' })).toContain('main');
    expect((await run('variant.remove', { id })).removedIds).toEqual([id]);
    expect(await run('variant.list')).toMatchObject({ enabled: true, activeId: null });
    expect(store().items.find(item => item.id === chapterId)!.branchId).toBe('main');
    await undo();
    expect((await run('variant.list')).variants).toHaveLength(2);
    expect(store().items.find(item => item.id === chapterId)!.branchId).toBe(id);
  });

  it('adds an option to the estimate and drops the other options of its set, in one undo step (#161)', async () => {
    const { chapterId } = wall();
    const other = store().addChapter(null);
    const { id: set, optionIds: [tiles, slate] } = await run('variant.addOptionSet', { name: 'Roof', options: ['Tiles', 'Slate'] });
    await run('variant.assignRows', { variantId: tiles, rowIds: [chapterId] });
    await run('variant.assignRows', { variantId: slate, rowIds: [other] });
    await run('variant.activate', { id: tiles });
    expect(await refused('variant.incorporate', { id: set })).toContain('options');
    expect(await refused('variant.incorporate', { id: 'main' })).toContain('main');
    const before = steps(), rows = store().items.length;
    const result = await run('variant.incorporate', { id: tiles });
    expect(result.removedIds.sort()).toEqual([set, tiles, slate].sort());
    expect(result.deletedRowIds).toEqual([other]);
    expect(store().items.find(item => item.id === chapterId)!.branchId).toBe('main');
    expect(store().items.some(item => item.id === other)).toBe(false);
    expect(await run('variant.list')).toMatchObject({ activeId: 'main', variants: [{ id: 'main' }] });
    expect(result.totalWithoutVat).toBeGreaterThan(0);
    expect(steps()).toBe(before + 1);
    expect(modified()).toBe(true);
    await undo();
    expect(store().items).toHaveLength(rows);
    expect(store().items.find(item => item.id === chapterId)!.branchId).toBe(tiles);
    expect(await run('variant.list')).toMatchObject({ activeId: tiles });
    expect((await run('variant.list')).variants).toHaveLength(4);
  });

  it('refuses markups in a variant', async () => {
    await run('variant.setEnabled', { on: true });
    const [first] = (await run('markup.list')).markups; // whichever the country has
    expect(await refused('variant.assignRows', { variantId: 'main', rowIds: [first.id] })).toContain('markup');
  });

  it('marks changes', async () => {
    expect(await refused('changes.clear')).toContain('changes.setTracking');
    expect((await run('changes.setTracking', { on: true })).since).toBeTruthy();
    const { since } = await run('changes.setTracking', { on: true });
    expect(since).toBe(store().schedule.changeTrackingSince);
    await run('changes.clear');
    await run('changes.setDisplay', { mode: 'cell' });
    await run('changes.setInReport', { on: true });
    expect(store().schedule).toMatchObject({ changeDisplayMode: 'cell', reportShowChanges: true });
    expect(await run('changes.setTracking', { on: false })).toEqual({ on: false, since: null });
  });
});

it('keeps versions and compares them with the estimate', async () => {
  const { materialId, chapterId } = wall();
  const first = await run('version.add', { name: 'First', kind: 'sent', note: 'by mail' });
  expect(first).toMatchObject({ name: 'First', kind: 'sent', note: 'by mail' });
  store().updateItem(materialId, 'normUnitPrice', 30);
  const extra = store().addChapter(null);
  const compared = await run('version.compare', { fromId: first.id });
  expect(compared.added.map((row: { id: string }) => row.id)).toEqual([extra]);
  expect(compared.changed.find((row: { id: string }) => row.id === materialId).changes).toMatchObject({ price: { before: 20, after: 30 }, total: { before: 200, after: 300 } });
  expect(compared.changed.some((row: { id: string }) => row.id === chapterId)).toBe(true);
  expect(compared.totalWithoutVat.after).toBeGreaterThan(compared.totalWithoutVat.before);
  const second = await run('version.add', { name: 'Second' });
  expect((await run('version.compare', { fromId: second.id, toId: second.id })).counts).toEqual({ added: 0, removed: 0, changed: 0 });
  expect((await run('version.list')).versions.map((v: { kind: string }) => v.kind)).toEqual(['sent', 'draft']);
  expect(await run('version.remove', { id: first.id })).toEqual({ removedIds: [first.id] });
  expect((await run('version.list')).versions).toHaveLength(1);
  expect(await refused('version.remove', { id: first.id })).toContain('version.list');
});

it('compares a version over the variant on the screen, on both sides', async () => {
  const { chapterId, itemId } = wall();
  const kept = await run('version.add', { name: 'All' });
  await run('variant.setEnabled', { on: true });
  const { id } = await run('variant.add', { name: 'Cheap' });
  await run('variant.assignRows', { variantId: id, rowIds: [chapterId] });
  await run('variant.activate', { id });
  const { totalWithoutVat, changed } = await run('version.compare', { fromId: kept.id });
  expect(totalWithoutVat.after).toBeCloseTo(totalWithoutVat.before);
  expect(changed.find((row: { id: string }) => row.id === itemId).changes.variantId.after).toBe(id);
  const later = await run('version.add', { name: 'Cheap' });
  await run('variant.activate', { id: 'main' });
  const main = await run('version.compare', { fromId: later.id });
  expect(main.counts).toEqual({ added: 0, removed: 0, changed: 0 });
  expect(main.totalWithoutVat.before).toBeCloseTo(main.totalWithoutVat.after);
});
