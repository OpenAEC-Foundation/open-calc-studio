import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useAppStore } from '@/state/appStore';
import { SubSheetEditor } from '@/components/grid/SubSheetEditor';
import { closeFormulaParentheses } from '@/services/spreadsheet/formulaRefs';
import { changeLanguage } from '@/i18n/config';

// #161 (idee en eerste versie: Juan): formules invoeren zoals in Excel en
// LibreOffice — open haakjes worden gesloten, een bereik kies je door over
// de cellen te slepen — en een nieuw blad krijgt een naam in de taal van de app.
const initial = useAppStore.getState();
let sheetId = '';

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('nl');
  useAppStore.setState(initial, true);
  sheetId = useAppStore.getState().addSubSheet('Formules');
});

const cell = (ref: string) => useAppStore.getState().subSheets.find((s) => s.id === sheetId)!.cells[ref];

describe('open haakjes sluiten', () => {
  it('sluit ontbrekende haakjes bij het vastleggen', () => {
    const s = useAppStore.getState();
    s.setSubSheetCell(sheetId, 'A1', '2');
    s.setSubSheetCell(sheetId, 'A2', '3');
    s.setSubSheetCell(sheetId, 'B1', '=SUM(A1:A2');
    s.setSubSheetCell(sheetId, 'B2', '=(A1+A2)*(2');
    expect(cell('B1')).toMatchObject({ value: '=SUM(A1:A2)', computed: 5 });
    expect(cell('B2')).toMatchObject({ value: '=(A1+A2)*(2)', computed: 10 });
  });

  it('laat tekst, haakjes in tekst en te veel sluithaakjes staan', () => {
    expect(closeFormulaParentheses('(abc')).toBe('(abc');
    expect(closeFormulaParentheses('="("')).toBe('="("');
    expect(closeFormulaParentheses('=SUM(A1))')).toBe('=SUM(A1))');
    expect(closeFormulaParentheses('="(')).toBe('="(');
    expect(closeFormulaParentheses('=SUM(A1 ')).toBe('=SUM(A1)');
  });
});

describe('naam van een nieuw blad', () => {
  it('volgt de taal van de app en neemt een vrij nummer', async () => {
    useAppStore.setState({ subSheets: [] });
    const first = useAppStore.getState().addSubSheet();
    expect(useAppStore.getState().subSheets.find((s) => s.id === first)!.name).toBe('Blad 1');
    await changeLanguage('es');
    const second = useAppStore.getState().addSubSheet();
    expect(useAppStore.getState().subSheets.find((s) => s.id === second)!.name).toBe('Hoja 2');
    await changeLanguage('en');
    // "Sheet 3" bestaat al: het volgende vrije nummer.
    useAppStore.getState().renameSubSheet(second, 'Sheet 3');
    const third = useAppStore.getState().addSubSheet();
    expect(useAppStore.getState().subSheets.find((s) => s.id === third)!.name).toBe('Sheet 4');
  });
});

describe('verwijzingen kiezen met de muis', () => {
  let node: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    node = document.createElement('div');
    document.body.append(node);
    root = createRoot(node);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
  });

  const cellEl = (ref: string) => node.querySelector<HTMLElement>(`td[data-ref="${ref}"]`)!;
  const mouse = async (el: Element, type: string, buttons = 1) => {
    await act(async () => { el.dispatchEvent(new MouseEvent(type, { button: 0, buttons, bubbles: true, cancelable: true })); });
  };
  const key = async (k: string, target: Element) => {
    await act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); });
  };
  const type = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const renderEditor = () => act(async () => root.render(<SubSheetEditor sheetId={sheetId} />));

  it('slepen over cellen zet een bereik in de formule, ook van rechts naar links', async () => {
    const s = useAppStore.getState();
    s.setSubSheetCell(sheetId, 'A1', '2');
    s.setSubSheetCell(sheetId, 'B1', '3');
    s.setSubSheetCell(sheetId, 'C1', '4');
    await renderEditor();
    await mouse(cellEl('D1'), 'mousedown');
    await key('=', node.querySelector('.subsheet-container')!);
    const input = node.querySelector<HTMLInputElement>('.subsheet-cell-input')!;
    await type(input, '=SUM(');
    await mouse(cellEl('C1'), 'mousedown');
    await mouse(cellEl('B1'), 'mouseover');
    await mouse(cellEl('A1'), 'mouseover');
    await mouse(cellEl('A1'), 'mouseup', 0);
    expect(input.value).toBe('=SUM(A1:C1');
    // B1 ligt binnen het bereik en is gemarkeerd.
    expect(cellEl('B1').classList.contains('formula-ref')).toBe(true);
    await key('Enter', input);
    expect(cell('D1')).toMatchObject({ value: '=SUM(A1:C1)', computed: 9 });
  });

  it('een klik zet de verwijzing op de plek van de cursor in de formulebalk', async () => {
    useAppStore.getState().setSubSheetCell(sheetId, 'A1', '5');
    await renderEditor();
    await mouse(cellEl('B1'), 'mousedown');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });
    const bar = node.querySelector<HTMLInputElement>('.subsheet-formula-input')!;
    await act(async () => bar.focus());
    await type(bar, '=(1+)*2');
    bar.setSelectionRange(4, 4);
    await mouse(cellEl('A1'), 'mousedown');
    await mouse(cellEl('A1'), 'mouseup', 0);
    expect(bar.value).toBe('=(1+A1)*2');
    await key('Enter', bar);
    expect(cell('B1').computed).toBe(12);
  });

  it('cellen los aanklikken in SUM geeft een getal', async () => {
    const s = useAppStore.getState();
    s.setSubSheetCell(sheetId, 'A1', '2');
    s.setSubSheetCell(sheetId, 'A2', '3');
    await renderEditor();
    await mouse(cellEl('A3'), 'mousedown');
    await key('=', node.querySelector('.subsheet-container')!);
    const input = node.querySelector<HTMLInputElement>('.subsheet-cell-input')!;
    await type(input, '=SUM(');
    for (const ref of ['A1', 'A2']) {
      await mouse(cellEl(ref), 'mousedown');
      await mouse(cellEl(ref), 'mouseup', 0);
      input.setSelectionRange(input.value.length, input.value.length);
    }
    expect(input.value).toBe('=SUM(A1+A2');
    await key('Enter', input);
    expect(cell('A3')).toMatchObject({ value: '=SUM(A1+A2)', computed: 5 });
    expect(cellEl('A3').textContent).toBe('5,00');
  });

  it('na een getal of verwijzing wordt de cel opgeteld', async () => {
    await renderEditor();
    await mouse(cellEl('C3'), 'mousedown');
    await key('=', node.querySelector('.subsheet-container')!);
    const input = node.querySelector<HTMLInputElement>('.subsheet-cell-input')!;
    await type(input, '=A1');
    await mouse(cellEl('B2'), 'mousedown');
    await mouse(cellEl('B2'), 'mouseup', 0);
    expect(input.value).toBe('=A1+B2');
  });
});
