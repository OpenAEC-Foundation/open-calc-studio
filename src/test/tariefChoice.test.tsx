/**
 * Tariefgroep op een verbruiksregel (2 kg lijm per m²): het grid vraagt eerst
 * wat je bedoelt, want de norm zou ongemerkt uren worden en het bedrag springt
 * (€ 100 → € 690). Plus: de Norm-cel zegt "u/m²" als de norm uren is.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { useGridEditing } from '@/components/grid/useGridEditing';
import TariefChoiceDialog from '@/components/grid/TariefChoiceDialog';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { needsTariefChoice, tariefChoicePreview } from '@/services/calculation/tariefChoice';
import type { CostItem } from '@/types/costModel';
import i18next from '@/i18n/config';

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
const item = (id: string) => s().items.find((i) => i.id === id)!;
const colOf = (key: string) => getColumnsForView(s().gridView, !!s().schedule.branchesEnabled).findIndex((c) => c.key === key);

let node: HTMLDivElement, root: Root;
let post: string, glue: string;
let commit: (item: CostItem, col: number, value: string) => void = () => {};
function EditHarness() { commit = useGridEditing().commitEdit; return null; }

async function choose(label: string) {
  const btn = [...document.querySelectorAll<HTMLButtonElement>('button')]
    .find((b) => b.querySelector('.tarief-choice-option-title')?.textContent === label || b.textContent?.trim() === label);
  expect(btn, `button ${label}`).toBeTruthy();
  await act(async () => btn!.click());
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  s().addDocument({ id: 'tarief-choice', items: [] });
  useAppStore.setState({ gridView: 'wpcalc' });
  const chapter = s().addChapter(null);
  post = s().addItem(chapter);
  s().updateItem(post, 'description', 'Tile floor');
  glue = s().addRegel(post);
  s().updateItem(glue, 'description', 'Tile glue');
  s().updateItem(glue, 'resourceType', 'materiaal');
  s().updateItem(glue, 'unit', 'm²');
  s().updateItem(glue, 'quantity', 5);
  s().updateItem(glue, 'normUnitPrice', 10);
  s().updateItem(glue, 'normQuantity', 2);
  useAppStore.setState({ undoStack: [], redoStack: [] });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  await act(async () => root.render(<><TariefChoiceDialog /><EditHarness /></>));
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

describe('wanneer vraagt het grid', () => {
  it('alleen bij een eerste groep op een regel met verbruiksnorm', () => {
    const base = { rowType: 'regel' as const, tariefGroep: null, normQuantity: 2, resourceType: 'materiaal' as const, laborPrice: null };
    expect(needsTariefChoice(base, 'A')).toBe(true);
    expect(needsTariefChoice({ ...base, resourceType: null }, 'B')).toBe(true);
    expect(needsTariefChoice(base, null)).toBe(false);
    expect(needsTariefChoice({ ...base, tariefGroep: 'B' }, 'A')).toBe(false);
    expect(needsTariefChoice({ ...base, normQuantity: null }, 'A')).toBe(false);
    expect(needsTariefChoice({ ...base, resourceType: 'arbeid' }, 'A')).toBe(false);
    expect(needsTariefChoice({ ...base, laborPrice: 5 }, 'A')).toBe(false);
  });

  it('de voorbeeldsom: € 100 nu, € 50 + € 640 = € 690 als de norm uren wordt', () => {
    expect(item(glue).total).toBe(100);
    expect(tariefChoicePreview(item(glue), 64)).toEqual({ before: 100, priced: 50, labour: 640, after: 690 });
  });
});

describe('Tar. kiezen op de tegellijm', () => {
  it('Annuleren laat alles staan, zonder undo-stap', async () => {
    await act(async () => commit(item(glue), colOf('tarief'), 'A'));
    expect(document.querySelector('.tarief-choice-dialog')).toBeTruthy();
    await choose('Cancel');
    expect(item(glue).tariefGroep).toBeNull();
    expect(item(glue).total).toBe(100);
    expect(s().undoStack).toHaveLength(0);
  });

  it('aparte arbeidsregel: de lijm blijft € 100, eronder een arbeidsregel met groep A', async () => {
    await act(async () => commit(item(glue), colOf('tarief'), 'A'));
    await choose('Add a separate labour line');
    expect(item(glue).tariefGroep).toBeNull();
    expect(item(glue).total).toBe(100);
    const kids = s().items.filter((i) => i.parentId === post);
    expect(kids.map((k) => k.id)[0]).toBe(glue);
    const labour = kids[1];
    // Een regel in uren: Aantal = uren, Bedrag = uren × groepstarief.
    expect(labour).toMatchObject({ description: 'Tile glue (labour)', resourceType: 'arbeid', tariefGroep: 'A', quantity: null, unit: 'uur', normQuantity: 1 });
    expect(s().activeItemId).toBe(labour.id);
    expect(s().activeCol).toBe(colOf('quantity'));
    expect(s().undoStack).toHaveLength(1);
    // Uren invullen geeft loon op de nieuwe regel, de lijm verandert niet.
    s().updateItem(labour.id, 'quantity', 3);
    expect(item(labour.id).total).toBe(3 * 64);
    expect(item(glue).total).toBe(100);
  });

  it('de norm wordt uren: de regel krijgt groep A en rekent € 690, zoals voorheen', async () => {
    await act(async () => commit(item(glue), colOf('tarief'), 'A'));
    await choose('The norm becomes hours on this line');
    expect(item(glue).tariefGroep).toBe('A');
    expect(item(glue).total).toBe(690);
    expect(s().undoStack).toHaveLength(1);
  });

  it('een getypt eigen uurloon vraagt ook eerst; aparte regel krijgt dat uurloon', async () => {
    await act(async () => commit(item(glue), colOf('tarief'), '70'));
    expect(document.querySelector('.tarief-choice-dialog')?.textContent).toContain('Own hourly wage');
    await choose('Add a separate labour line');
    expect(item(glue).labourRate ?? null).toBeNull();
    expect(item(glue).tariefGroep ?? null).toBeNull();
    expect(item(glue).total).toBe(100);
    const labour = s().items.filter((i) => i.parentId === post)[1];
    expect(labour).toMatchObject({ resourceType: 'arbeid', unit: 'uur', labourRate: 70, tariefGroep: null, normQuantity: 1 });
    s().updateItem(labour.id, 'quantity', 3);
    expect(item(labour.id).total).toBe(210);
  });

  it('een getypt eigen uurloon, "norm wordt uren": rekent zoals voorheen', async () => {
    await act(async () => commit(item(glue), colOf('tarief'), '70'));
    await choose('The norm becomes hours on this line');
    expect(item(glue)).toMatchObject({ labourRate: 70, total: 5 * (10 + 2 * 70) });
  });

  it('een arbeidsregel krijgt de groep zonder vraag', async () => {
    s().updateItem(glue, 'resourceType', 'arbeid');
    await act(async () => commit(item(glue), colOf('tarief'), 'B'));
    expect(document.querySelector('.tarief-choice-dialog')).toBeNull();
    expect(item(glue).tariefGroep).toBe('B');
  });
});
