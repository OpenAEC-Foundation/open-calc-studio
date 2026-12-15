import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useAppStore } from '@/state/appStore';
import { changeLanguage } from '@/i18n/config';
import { UrenStaartView } from '@/components/grid/WpCalcBottomPanel';
import { setNumberLocale } from '@/utils/formatting';

// Issue #66 points 6 and 8 (knownbugs 15 and 9): the "Uren & Staart" hours
// overview must not rescale norms when an hours field is only focused and
// left, and must show the same labour amount as the calculator.

const initial = useAppStore.getState();
let rule: string;
let root: Root | undefined;
let node: HTMLDivElement;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
  // Engelse teksten, maar deze tests rekenen met Nederlandse getallen ("1.234,50").
  // Sinds #65 volgt de getalnotatie de app-taal; zet die hier dus terug op NL.
  setNumberLocale('nl-NL');
  useAppStore.setState(initial, true);
  const state = useAppStore.getState();
  state.addDocument({ id: 'hours-doc', items: [] });
  const chapter = state.addChapter(null);
  const post = state.addItem(chapter);
  rule = state.addRegel(post);
  state.updateTarieven({ A: 64, B: 43, C: 82 });
  state.updateItem(rule, 'tariefGroep', 'A');
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  node?.remove();
});

async function renderView() {
  node = document.createElement('div');
  document.body.appendChild(node);
  root = createRoot(node);
  await act(async () => root!.render(<UrenStaartView />));
}

const hoursInput = () => node.querySelector<HTMLInputElement>('input.uren-input:not(.uren-input-total)')!;
const totalHoursInput = () => node.querySelector<HTMLInputElement>('input.uren-input-total')!;
const rateInput = () => node.querySelector<HTMLInputElement>('input.tarief-input')!;
const rule1 = () => useAppStore.getState().items.find(i => i.id === rule)!;

async function focusAndLeave(input: HTMLInputElement) {
  await act(async () => { input.focus(); input.blur(); });
}

describe('hours overview: leaving a field without editing changes nothing', () => {
  it('keeps 1.234,50 hours and the labour cost when the group hours field is blurred', async () => {
    const state = useAppStore.getState();
    state.updateItem(rule, 'quantity', 1234.5);
    state.updateItem(rule, 'normQuantity', 1);
    await renderView();
    expect(hoursInput().value).toBe('1.234,50');
    const before = rule1().total;
    expect(before).toBeCloseTo(79008, 2);

    await focusAndLeave(hoursInput());
    expect(rule1().normQuantity).toBe(1);
    expect(rule1().total).toBeCloseTo(79008, 2);

    await focusAndLeave(totalHoursInput());
    expect(rule1().normQuantity).toBe(1);
    expect(useAppStore.getState().undoStack).toHaveLength(0);
  });

  it('does not drift when the shown value is rounded (12,345 h shown as 12,35)', async () => {
    const state = useAppStore.getState();
    state.updateItem(rule, 'quantity', 12.345);
    state.updateItem(rule, 'normQuantity', 1);
    await renderView();
    expect(hoursInput().value).toBe('12,35');
    await focusAndLeave(hoursInput());
    expect(rule1().normQuantity).toBe(1);
  });

  it('reads a typed Dutch number with a thousands separator correctly', async () => {
    const state = useAppStore.getState();
    state.updateItem(rule, 'quantity', 1000);
    state.updateItem(rule, 'normQuantity', 1);
    await renderView();
    const input = hoursInput();
    await act(async () => {
      input.focus();
      input.value = '2.000,00';
      input.blur();
    });
    expect(rule1().normQuantity).toBeCloseTo(2, 6);
  });

  it('reads a typed rate with a decimal comma and ignores an unchanged rate field', async () => {
    useAppStore.getState().updateItem(rule, 'quantity', 1);
    useAppStore.getState().updateItem(rule, 'normQuantity', 1);
    await renderView();
    const tarieven = useAppStore.getState().schedule.tarieven;
    await focusAndLeave(rateInput());
    expect(useAppStore.getState().schedule.tarieven).toBe(tarieven);
    const input = rateInput();
    await act(async () => {
      input.focus();
      input.value = '1.250,50';
      input.blur();
    });
    expect(useAppStore.getState().schedule.tarieven?.A).toBe(1250.5);
  });
});


describe('hours overview after a language switch (issue #65)', () => {
  it('redraws the fields in the new notation; leaving them changes nothing', async () => {
    const state = useAppStore.getState();
    state.updateItem(rule, 'quantity', 12.345);
    state.updateItem(rule, 'normQuantity', 1);
    await changeLanguage('nl'); // echt in het Nederlands beginnen
    await renderView();
    expect(hoursInput().value).toBe('12,35');
    expect(rateInput().value).toBe('64,00');

    // Taal wisselen terwijl het paneel open staat: de notatie volgt de app-taal.
    await act(async () => { await changeLanguage('en'); });
    expect(hoursInput().value).toBe('12.35');
    expect(rateInput().value).toBe('64.00');

    await focusAndLeave(hoursInput());
    await focusAndLeave(totalHoursInput());
    await focusAndLeave(rateInput());
    expect(rule1().normQuantity).toBe(1);
    expect(useAppStore.getState().schedule.tarieven?.A).toBe(64);
    expect(useAppStore.getState().undoStack).toHaveLength(0);
  });
});

// Knownbug 286 (review): bij een lege tarieventabel rekent de app met de
// standaardtarieven; het paneel moet die ook tonen en bij het wijzigen van
// één tarief de andere groepen laten staan.
describe('hours overview with an empty rate table', () => {
  it('shows the default rates and keeps the other groups when one rate changes', async () => {
    const state = useAppStore.getState();
    state.updateItem(rule, 'quantity', 1);
    state.updateItem(rule, 'normQuantity', 1);
    const ruleB = state.addRegel(rule1().parentId!);
    state.updateItem(ruleB, 'tariefGroep', 'B');
    state.updateItem(ruleB, 'quantity', 1);
    state.updateItem(ruleB, 'normQuantity', 1);
    state.updateTarieven({});
    const labourB = () => useAppStore.getState().items.find(i => i.id === ruleB)!.laborPrice;
    expect(rule1().laborPrice).toBeCloseTo(64, 6);
    expect(labourB()).toBeCloseTo(43, 6);

    await renderView();
    expect(rateInput().value).toBe('64,00');

    const input = rateInput();
    await act(async () => {
      input.focus();
      input.value = '70';
      input.blur();
    });
    expect(useAppStore.getState().schedule.tarieven).toMatchObject({ A: 70, B: 43, C: 82 });
    expect(rule1().laborPrice).toBeCloseTo(70, 6);
    expect(labourB()).toBeCloseTo(43, 6);
  });
});

describe('hours overview: labour entered directly in hours (sample estimate style)', () => {
  it('counts "14 h, group B, own wage 60" as 14 × 60 = 840 on the B row; the group rate stays editable', async () => {
    const state = useAppStore.getState();
    state.updateItem(rule, 'tariefGroep', 'B');
    state.updateItem(rule, 'unit', 'uur');
    state.updateItem(rule, 'resourceType', 'arbeid');
    state.updateItem(rule, 'quantity', 14);
    state.updateItem(rule, 'normQuantity', null); // a new line starts with norm 1; the sample lines have none
    state.updateItem(rule, 'laborPrice', 60);
    await renderView();
    const cells = (tr: Element) => [...tr.querySelectorAll('td')].map((td) => td.textContent ?? '');
    const table = node.querySelector('table.wpcalc-bottom-table')!;
    const rows = [...table.querySelectorAll('tbody tr')];
    // Groups A, B and C are always listed.
    expect(rows.map((tr) => tr.querySelector('td')!.textContent)).toEqual(['A', 'B', 'C', 'Total']);
    // B keeps its editable group rate (#173) and shows in grey what the lines actually use (60).
    expect(cells(rows[1])).toEqual(['B', '14,00', '(60,00)', '840,00']);
    expect(cells(rows[3])).toEqual(['Total', '14,00', '', '840,00']);
    // No norm to rescale: the hours are not an input; every group rate stays editable.
    expect(node.querySelector('input.uren-input')).toBeNull();
    expect(node.querySelectorAll('input.tarief-input')).toHaveLength(3);
  });

  it('leaves machine hours (equipment) out', async () => {
    const state = useAppStore.getState();
    state.updateItem(rule, 'tariefGroep', null);
    state.updateItem(rule, 'unit', 'uur');
    state.updateItem(rule, 'resourceType', 'materieel');
    state.updateItem(rule, 'quantity', 18);
    state.updateItem(rule, 'normQuantity', null);
    await renderView();
    const table = node.querySelector('table.wpcalc-bottom-table')!;
    expect(table.textContent).not.toContain('18,00');
    expect(node.querySelector('.hm-figure-value')!.textContent).toBe('0,00 h');
  });
});
