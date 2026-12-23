import { beforeEach, describe, expect, it } from 'vitest';
import { lockTerm, readExecution } from '@/services/execution/executionStatement';
import { paymentTermsOf } from '@/services/execution/paymentTerms';
import { countedRows } from '@/commands/handlers/markups';
import { freshEstimate, modified, refused, run, store } from './commandsHelper';

/** The commands for billing during construction (#46, #236). */
let wall: string, floor: string;
const steps = () => store().undoStack.length;

beforeEach(async () => {
  freshEstimate();
  const { rows: [chapter] } = await run('row.add', { rows: [{ kind: 'chapter', values: { description: 'Shell' }, children: [
    { kind: 'item', values: { description: 'Wall', quantity: 100, unit: 'm²', unitPrice: 50 } },
    { kind: 'item', values: { description: 'Floor', quantity: 80, unit: 'm²', unitPrice: 65 } },
  ] }] });
  [wall, floor] = chapter.children.map((child: { id: string }) => child.id);
});

describe('the terms of an estimate', () => {
  it('adds a term, fills it in and says what is to pay', async () => {
    expect(await run('term.list')).toEqual({ terms: [] });
    const before = steps();
    const added = await run('term.add', { description: 'October', periodStart: '2026-10-01', periodEnd: '2026-10-31' });
    expect(added).toMatchObject({ number: 1, description: 'October', periodStart: '2026-10-01', periodEnd: '2026-10-31', locked: false, thisTerm: 0 });
    expect(steps()).toBe(before + 1);
    expect(modified()).toBe(true);
    const filled = await run('term.fill', { id: added.id, quantities: [{ itemId: wall, quantity: 100 }, { itemId: floor, quantity: 80 }] });
    expect(filled.items).toMatchObject([{ itemId: wall, contractQuantity: 100, thisTerm: 100, toDate: 100, thisTermAmount: 5000 }, { itemId: floor, thisTermAmount: 5200 }]);
    // All the work is done: the term comes to the total of the estimate.
    expect(filled.thisTerm).toBeCloseTo(paymentTermsOf(undefined, countedRows()).contractSum, 2);
    const next = await run('term.add', {});
    expect(next).toMatchObject({ number: 2, periodStart: '2026-11-01', thisTerm: 0 });
    const read = await run('term.get', { id: next.id });
    expect(read.items.entries).toMatchObject([{ itemId: wall, previous: 100, thisTerm: 0, toDate: 100 }, { itemId: floor, previous: 80 }]);
    expect(read.certificate).toMatchObject({ basis: 'work', previousTerms: filled.thisTerm, thisTerm: 0 });
    await run('edit.undo');
    expect((await run('term.list')).terms).toHaveLength(1);
  });

  it('lays the contract down with the first term', async () => {
    const { id } = await run('term.add', {});
    await run('row.set', { id: wall, values: { quantity: 150 } });
    expect((await run('term.get', { id })).items.entries[0]).toMatchObject({ itemId: wall, contractQuantity: 100 });
  });

  it('changes and removes a term', async () => {
    const { id } = await run('term.add', { periodStart: '2026-10-01', periodEnd: '2026-10-31' });
    expect(await run('term.set', { id, values: { description: 'First', periodEnd: null } })).not.toHaveProperty('periodEnd');
    expect((await run('term.list')).terms).toMatchObject([{ id, description: 'First', periodStart: '2026-10-01' }]);
    expect(await run('term.remove', { id })).toEqual({ terms: [] });
  });

  it('refuses what cannot be, and changes nothing', async () => {
    const { id } = await run('term.add', { periodStart: '2026-10-01', periodEnd: '2026-10-31' });
    expect(await refused('term.get', { id: 'x' })).toContain('term.list has the ids');
    expect(await refused('term.set', { id, values: { periodEnd: '2026-09-30' } })).toContain('before it starts');
    expect(await refused('term.set', { id, values: { periodEnd: '2026-02-30' } })).toContain('2026-02-30');
    expect(await refused('term.fill', { id, quantities: [{ itemId: wall, quantity: 5 }, { itemId: 'x', quantity: 1 }] })).toContain('no item that can be billed');
  });

  it('leaves a locked term alone', async () => {
    const { id } = await run('term.add', {});
    const items = countedRows();
    store().setSchedule({ execution: lockTerm(readExecution(store().schedule.execution), id, items, paymentTermsOf(undefined, items), '2026-10-31') });
    for (const [command, params] of [['term.set', { values: { description: 'x' } }], ['term.fill', { quantities: [{ itemId: wall, quantity: 1 }] }], ['term.remove', {}]] as const) {
      expect(await refused(command, { id, ...params })).toContain('locked');
    }
    expect((await run('term.list')).terms[0].locked).toBe(true);
  });
});
