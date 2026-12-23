import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useAppStore } from '@/state/appStore';
import { freshEstimate } from './commandsHelper';
import { SubSheetEditor } from '@/components/grid/SubSheetEditor';
import SpreadsheetTab from '@/components/ribbon/SpreadsheetTab';
import TitleBar from '@/components/layout/TitleBar';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import i18n from '@/i18n/config';

// Gebruiksgemak van het rekenblad en zijn lint-tabblad: klikken tijdens het
// typen, de formulebalk, lopen met de pijltjes, kolombreedtes, opmaak in één
// stap, en het lint dat de opmaak van de cel laat zien.
const initial = useAppStore.getState();
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
let sheetId = '';
let node: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useAppStore.setState(initial, true);
  freshEstimate();
  sheetId = useAppStore.getState().addSubSheet('Blad');
  useAppStore.getState().setActiveContentTab('spreadsheet');
  useAppStore.getState().clearSpreadsheetHistory();
  node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
});

afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
  // Een test die het klembord vervangt, laat dat niet achter voor de volgende.
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
  else delete (navigator as { clipboard?: unknown }).clipboard;
});

const sheet = () => useAppStore.getState().subSheets.find((s) => s.id === sheetId)!;
const undoSteps = () => useAppStore.getState().spreadsheetUndo.filter((e) => e.sheetId === sheetId).length;
const container = () => node.querySelector<HTMLElement>('.subsheet-container')!;
const cellEl = (ref: string) => node.querySelector<HTMLElement>(`td[data-ref="${ref}"]`)!;
const nameBox = () => node.querySelector('.subsheet-cell-ref')!.textContent;
const mouse = async (el: Element, type: string, init: MouseEventInit = {}) => {
  await act(async () => { el.dispatchEvent(new MouseEvent(type, { button: 0, bubbles: true, cancelable: true, ...init })); });
};
const select = (ref: string, init: MouseEventInit = {}) => mouse(cellEl(ref), 'mousedown', init);
const key = async (k: string, init: KeyboardEventInit = {}, target: Element = container()) => {
  await act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })); });
};
const type = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const renderEditor = () => act(async () => root.render(<SubSheetEditor sheetId={sheetId} />));
const renderWithRibbon = () => act(async () => root.render(<><SpreadsheetTab /><SubSheetEditor sheetId={sheetId} /></>));
const ribbonButton = (helpId: string) => node.querySelector<HTMLButtonElement>(`button[data-help-id="${helpId}"]`)!;
const ribbonSelect = (helpId: string) => node.querySelector<HTMLSelectElement>(`select[data-help-id="${helpId}"]`)!;

describe('typen in een cel', () => {
  it('een klik op een andere cel legt de invoer vast en zet de cursor daar', async () => {
    await renderEditor();
    await select('B2');
    await key('a');
    await type(node.querySelector<HTMLInputElement>('.subsheet-cell-input')!, 'abc');
    await select('D4');
    expect(sheet().cells.B2.value).toBe('abc');
    expect(nameBox()).toBe('D4');
    expect(node.querySelector('.subsheet-cell-input')).toBeNull();
  });

  it('één keer typen is één stap in Ongedaan maken, ook als het invoerveld daarna de cursor verliest', async () => {
    vi.useFakeTimers();
    await renderEditor();
    await select('A1');
    await key('1');
    const input = node.querySelector<HTMLInputElement>('.subsheet-cell-input')!;
    // Het veld verliest de cursor (vertraagd vastleggen staat klaar), en Enter legt meteen vast.
    await act(async () => { input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
    await key('Enter', {}, input);
    // Meteen doortypen in de volgende cel: het wachtende vastleggen van A1 mag
    // die nieuwe invoer niet afsluiten.
    await key('2');
    await act(async () => { vi.advanceTimersByTime(500); });
    expect(sheet().cells.A1.value).toBe('1');
    expect(undoSteps()).toBe(1);
    expect(nameBox()).toBe('A2');
    expect(node.querySelector<HTMLInputElement>('.subsheet-cell-input')?.value).toBe('2');
    expect(document.activeElement).toBe(node.querySelector('.subsheet-cell-input'));
  });

  it('wisselen van blad tijdens het typen legt de tekst in het eerste blad vast', async () => {
    const other = useAppStore.getState().addSubSheet('Tweede');
    useAppStore.setState((s) => ({ subSheets: s.subSheets.map((ss) => (ss.id === other ? { ...ss, rows: 3, columns: 2 } : ss)) }));
    await renderEditor();
    await select('D10');
    await key('a');
    await type(node.querySelector<HTMLInputElement>('.subsheet-cell-input')!, 'abc');
    await act(async () => root.render(<SubSheetEditor sheetId={other} />));
    expect(sheet().cells.D10.value).toBe('abc');
    expect(useAppStore.getState().subSheets.find((s) => s.id === other)!.cells).toEqual({});
    // De cursor staat binnen het kleinere blad.
    expect(nameBox()).toBe('B3');
  });

  it('typen in de formulebalk blijft in de formulebalk en komt in de cel', async () => {
    await renderEditor();
    await select('A1');
    // De klik zet de toetsenbordfocus een beeldje later op het blad; eerst laten gebeuren.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });
    const bar = node.querySelector<HTMLInputElement>('.subsheet-formula-input')!;
    await act(async () => bar.focus());
    expect(document.activeElement).toBe(bar);
    // Geen tweede invoerveld in de cel dat de cursor wegtrekt; de cel toont de tekst mee.
    expect(node.querySelector('.subsheet-cell-input')).toBeNull();
    await type(bar, '=2*3');
    expect(document.activeElement).toBe(bar);
    expect(cellEl('A1').textContent).toBe('=2*3');
    await key('Enter', {}, bar);
    expect(sheet().cells.A1.computed).toBe(6);
    expect(nameBox()).toBe('A2');
    // Na Enter staat de cursor weer op het blad: doortypen komt in A2, niet in de balk.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });
    expect(document.activeElement).toBe(container());
  });

  it('alleen in de formulebalk klikken en weer weg is geen bewerking', async () => {
    useAppStore.getState().setSubSheetCell(sheetId, 'A1', 'tekst');
    useAppStore.getState().clearSpreadsheetHistory();
    await renderEditor();
    await select('A1');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });
    const bar = node.querySelector<HTMLInputElement>('.subsheet-formula-input')!;
    await act(async () => bar.focus());
    await act(async () => container().focus());
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 200)); });
    expect(sheet().cells.A1.value).toBe('tekst');
    expect(undoSteps()).toBe(0);
  });

  it('Ctrl+V tijdens het typen plakt niet over de cellen heen', async () => {
    const readText = vi.fn(async () => 'x');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText, writeText: async () => {} } });
    await renderEditor();
    await select('A1');
    await key('a');
    const event = new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true, cancelable: true });
    await act(async () => { node.querySelector('.subsheet-cell-input')!.dispatchEvent(event); });
    expect(readText).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});

describe('lopen door het blad', () => {
  it('de cursor blijft binnen het blad', async () => {
    await renderEditor();
    // Vlak boven de onderrand beginnen: elke toets tekent het hele blad opnieuw,
    // en het hele blad aflopen duurde op een drukke machine te lang.
    await select(`B${sheet().rows - 2}`);
    for (let i = 0; i < 6; i++) await key('ArrowDown');
    expect(nameBox()).toBe(`B${sheet().rows}`);
    await key('Enter');
    expect(nameBox()).toBe(`B${sheet().rows}`);
    for (let i = 0; i < 5; i++) await key('ArrowDown', { shiftKey: true });
    expect(node.querySelectorAll('.subsheet-cell.selected')).toHaveLength(0);
  });

  it('een klik op een kolomkop of rijkop selecteert de hele kolom of rij', async () => {
    await renderEditor();
    await mouse(node.querySelectorAll('.subsheet-col-header')[2], 'mousedown');
    expect(nameBox()).toBe('C1');
    expect(node.querySelectorAll('.subsheet-cell.selected, .subsheet-cell.active')).toHaveLength(sheet().rows);
    await mouse(node.querySelectorAll('.subsheet-row-header')[3], 'mousedown');
    expect(nameBox()).toBe('A4');
    expect(node.querySelectorAll('.subsheet-cell.selected, .subsheet-cell.active')).toHaveLength(sheet().columns);
  });
});

describe('kolombreedte', () => {
  const colWidths = () => [...node.querySelectorAll<HTMLElement>('.subsheet-grid col')].map((c) => c.style.width);

  it('gebruikt de breedte die in het blad is opgeslagen', async () => {
    useAppStore.getState().setSubSheetColumnWidth(sheetId, 'B', 200);
    await renderEditor();
    expect(colWidths().slice(0, 3)).toEqual(['40px', '90px', '200px']);
  });

  it('slepen aan de rand van de kolomkop past de breedte aan in één stap', async () => {
    await renderEditor();
    const handle = node.querySelectorAll('.subsheet-col-resize')[0];
    await mouse(handle, 'mousedown', { clientX: 100 });
    await act(async () => { window.dispatchEvent(new MouseEvent('mousemove', { clientX: 130 })); });
    expect(colWidths()[1]).toBe('120px');
    expect(undoSteps()).toBe(0);
    await act(async () => { window.dispatchEvent(new MouseEvent('mousemove', { clientX: 160 })); });
    await act(async () => { window.dispatchEvent(new MouseEvent('mouseup', { clientX: 160 })); });
    expect(sheet().columnWidths).toEqual({ A: 150 });
    expect(undoSteps()).toBe(1);
    // Slepen aan de rand selecteert de kolom niet.
    expect(nameBox()).toBe('');
  });
});

describe('opmaak en wissen op een selectie', () => {
  const selectA1toB2 = async () => { await select('A1'); await select('B2', { shiftKey: true }); };

  it('werkt ook in kolommen voorbij Z', async () => {
    useAppStore.setState((s) => ({ subSheets: s.subSheets.map((ss) => (ss.id === sheetId ? { ...ss, columns: 30 } : ss)) }));
    useAppStore.getState().setSubSheetCellValues(sheetId, { A5: 'blijft', AA5: 'weg' });
    await renderEditor();
    await select('AA5');
    expect(nameBox()).toBe('AA5');
    await key('Delete');
    expect(sheet().cells.A5.value).toBe('blijft');
    expect(sheet().cells.AA5.value).toBe('');
    await key('ArrowRight');
    expect(nameBox()).toBe('AB5');
  });

  it('vet op meerdere cellen is één stap; gemengd wordt alles vet', async () => {
    useAppStore.getState().toggleSubSheetCellBold(sheetId, 'A1');
    useAppStore.getState().clearSpreadsheetHistory();
    await renderEditor();
    await selectA1toB2();
    await key('b', { ctrlKey: true });
    expect(['A1', 'A2', 'B1', 'B2'].map((ref) => sheet().cells[ref].bold)).toEqual([true, true, true, true]);
    expect(undoSteps()).toBe(1);
    await key('b', { ctrlKey: true });
    expect(['A1', 'A2', 'B1', 'B2'].map((ref) => sheet().cells[ref].bold)).toEqual([false, false, false, false]);
  });

  it('Delete op meerdere cellen is één stap en laat lege cellen met rust', async () => {
    useAppStore.getState().setSubSheetCellValues(sheetId, { A1: '1', B2: '2' });
    useAppStore.getState().clearSpreadsheetHistory();
    await renderEditor();
    await selectA1toB2();
    await key('Delete');
    expect(sheet().cells.A1.value).toBe('');
    expect(sheet().cells.B2.value).toBe('');
    expect(sheet().cells.A2).toBeUndefined();
    expect(undoSteps()).toBe(1);
    await select('E5');
    await key('Delete');
    expect(undoSteps()).toBe(1);
    // Ook een cel die al leeg is (maar nog wel opmaak heeft) is geen bewerking.
    await select('A1');
    await key('Delete');
    expect(undoSteps()).toBe(1);
  });
});

describe('lint-tabblad Spreadsheet', () => {
  it('toont de opmaak van de cel waar de cursor staat', async () => {
    const s = useAppStore.getState();
    s.setSubSheetCell(sheetId, 'A1', '12');
    s.toggleSubSheetCellBold(sheetId, 'A1');
    s.setSubSheetCellFormat(sheetId, 'A1', 'percentage');
    s.setSubSheetCellFontSize(sheetId, 'A1', 13);
    s.setSubSheetCellAlign(sheetId, 'A1', 'center');
    await renderWithRibbon();
    await select('A1');
    expect(ribbonButton('sheet.bold')).toHaveAttribute('aria-pressed', 'true');
    expect(ribbonButton('sheet.italic')).toHaveAttribute('aria-pressed', 'false');
    expect(ribbonButton('sheet.alignCenter')).toHaveAttribute('aria-pressed', 'true');
    expect(ribbonSelect('sheet.numberFormat').value).toBe('percentage');
    expect(ribbonSelect('sheet.textSize').value).toBe('13');
    await select('B1');
    expect(ribbonButton('sheet.bold')).toHaveAttribute('aria-pressed', 'false');
    expect(ribbonSelect('sheet.numberFormat').value).toBe('auto');
    expect(ribbonSelect('sheet.textSize').value).toBe('11');
  });

  it('bij een selectie met verschillende opmaak is elke keuze te zetten', async () => {
    useAppStore.getState().setSubSheetCellFontSize(sheetId, 'A2', 14);
    useAppStore.getState().toggleSubSheetCellBold(sheetId, 'A2');
    await renderWithRibbon();
    await select('A1');
    await select('A2', { shiftKey: true });
    // Niet alles is vet, en de tekstgrootte verschilt: niets aan, lijst leeg.
    expect(ribbonButton('sheet.bold')).toHaveAttribute('aria-pressed', 'false');
    expect(ribbonSelect('sheet.textSize').value).toBe('');
    const size = ribbonSelect('sheet.textSize');
    await act(async () => {
      size.value = '11';
      size.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect([sheet().cells.A1.fontSize, sheet().cells.A2.fontSize]).toEqual([11, 11]);
    expect(ribbonSelect('sheet.textSize').value).toBe('11');
  });

  it('gebruikt de lijn-iconen van het lint, geen emoji', async () => {
    await renderWithRibbon();
    for (const button of node.querySelectorAll('.ribbon-btn')) {
      expect(button.querySelector('.ribbon-btn-icon svg')).not.toBeNull();
    }
  });

  it('vraagt eerst voordat het een blad met inhoud verwijdert', async () => {
    useAppStore.getState().setSubSheetCell(sheetId, 'A1', '5');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await renderWithRibbon();
    await mouse(ribbonButton('sheet.delete'), 'click');
    expect(confirm).toHaveBeenCalledOnce();
    expect(useAppStore.getState().subSheets).toHaveLength(1);
    confirm.mockReturnValue(true);
    await mouse(ribbonButton('sheet.delete'), 'click');
    expect(useAppStore.getState().subSheets).toHaveLength(0);
  });
});

describe('Ctrl+Z met de cursor buiten het blad', () => {
  function Shortcuts() {
    useKeyboardShortcuts();
    return null;
  }

  it('gaat over het open rekenblad, net als de knop in de titelbalk', async () => {
    await act(async () => root.render(<><Shortcuts /><button className="elders">lint</button></>));
    await act(async () => { useAppStore.getState().setSubSheetCell(sheetId, 'A1', '5'); });
    await key('z', { ctrlKey: true }, node.querySelector('.elders')!);
    expect(sheet().cells.A1).toBeUndefined();
    await key('y', { ctrlKey: true }, node.querySelector('.elders')!);
    expect(sheet().cells.A1.value).toBe('5');
  });
});

describe('Ongedaan maken in de titelbalk', () => {
  it('werkt op het open rekenblad', async () => {
    await act(async () => root.render(<TitleBar />));
    const undo = () => node.querySelector<HTMLButtonElement>(`button[aria-label="${i18n.t('undo')}"]`)!;
    expect(undo()).toBeDisabled();
    await act(async () => { useAppStore.getState().setSubSheetCell(sheetId, 'A1', '5'); });
    expect(undo()).not.toBeDisabled();
    await mouse(undo(), 'click');
    expect(sheet().cells.A1).toBeUndefined();
    expect(undo()).toBeDisabled();
  });
});
