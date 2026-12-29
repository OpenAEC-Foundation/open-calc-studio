// Toegankelijkheid van lint, dialogen en velden (knownbugs 201-204, 285).
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import i18next from '@/i18n/config';
import { useAppStore } from '@/state/appStore';
import HomeTab from '@/components/ribbon/HomeTab';
import RibbonTab from '@/components/ribbon/RibbonTab';
import FindReplaceDialog from '@/components/grid/FindReplaceDialog';
import { ChatPanel } from '@/components/chat/ChatPanel';
import { ProjectInfoEditor } from '@/components/offerte/ProjectInfoEditor';
import SettingsDialog from '@/components/settings/SettingsDialog';
import CostItemPicker from '@/components/common/CostItemPicker';
import ExcelCellPicker from '@/components/common/ExcelCellPicker';
import { CurrencyPicker } from '@/components/report/CurrencyPicker';
import { currencyOptions } from '@/utils/currencies';
import type { ProjectInfo } from '@/types/costModel';
import { loadWorkbookReader } from '@/services/importers/loadWorkbookReader';

const files = vi.hoisted(() => new Map<string, Uint8Array>());
vi.mock('@tauri-apps/plugin-fs', () => ({
  readFile: async (path: string) => {
    const bytes = files.get(path);
    if (!bytes) throw Error(`missing ${path}`);
    return bytes;
  },
}));

// De Excel-bibliotheek wordt pas bij gebruik geladen; de tests hangen niet af van hoe lang dat duurt.
beforeAll(() => loadWorkbookReader(), 60_000);

const initial = useAppStore.getState();
let node: HTMLDivElement, root: Root;
const s = () => useAppStore.getState();

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const mount = (ui: React.ReactNode) => act(async () => root.render(ui));
const press = (el: Element, key: string, init: KeyboardEventInit = {}) =>
  act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })); });
const click = (el: Element) => act(async () => {
  el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  (el as HTMLElement).click();
});
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

/** Elk veld heeft een naam: een gekoppeld of omsluitend label, aria-label of aria-labelledby. */
function unnamedFields(scope: ParentNode): string[] {
  return [...scope.querySelectorAll<HTMLElement>('input:not([type="hidden"]):not([type="file"]), select, textarea')]
    .filter((el) => {
      if (el.getAttribute('aria-label') || el.closest('label')) return false;
      const by = el.getAttribute('aria-labelledby');
      if (by && document.getElementById(by)?.textContent?.trim()) return false;
      return !(el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent?.trim());
    })
    .map((el) => el.outerHTML.slice(0, 80));
}

describe('knownbug 202: lint', () => {
  it('een tabblad meldt of het gekozen is; Bestand is geen tabblad', async () => {
    await mount(<><RibbonTab label="Home" isActive onClick={() => {}} /><RibbonTab label="Report" onClick={() => {}} /><RibbonTab label="File" isFileTab onClick={() => {}} /></>);
    const [home, report, file] = [...node.querySelectorAll('button')];
    expect(home.getAttribute('role')).toBe('tab');
    expect(home.getAttribute('aria-selected')).toBe('true');
    expect(report.getAttribute('aria-selected')).toBe('false');
    expect(file.hasAttribute('role')).toBe(false);
    expect(file.hasAttribute('aria-selected')).toBe(false);
  });

  it('de lijst naast Ongedaan maken heeft een naam, opent met de focus erin en sluit met Escape', async () => {
    s().addDocument({ id: 'kb202', items: [] });
    s().pushHistory(s().items, 'stap');
    s().addChapter(null);
    await mount(<HomeTab />);
    const toggle = node.querySelector<HTMLButtonElement>('.ribbon-undo-dropdown-toggle')!;
    expect(toggle.getAttribute('aria-label')).toBe(i18next.t('home.undoMultipleTitle', { ns: 'ribbon' }));
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.focus();
    await click(toggle);
    const menu = document.querySelector<HTMLElement>('.ribbon-undo-dropdown')!;
    expect(menu.getAttribute('role')).toBe('menu');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const items = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.length).toBeGreaterThan(0);
    expect(document.activeElement).toBe(items[0]);
    await press(items[0], 'Escape');
    expect(document.querySelector('.ribbon-undo-dropdown')).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });

  it('de lijst van Inklappen is een menu waar de pijltjes doorheen lopen', async () => {
    s().addDocument({ id: 'kb202b', items: [] });
    await mount(<HomeTab />);
    const collapse = [...node.querySelectorAll('button')].find((b) => b.textContent?.trim() === i18next.t('home.collapse', { ns: 'ribbon' }))!;
    expect(collapse.getAttribute('aria-haspopup')).toBe('menu');
    await click(collapse);
    const items = [...document.querySelectorAll<HTMLElement>('.ribbon-undo-dropdown [role="menuitem"]')];
    expect(document.activeElement).toBe(items[0]);
    await press(items[0], 'ArrowDown');
    expect(document.activeElement).toBe(items[1]);
    await press(items[1], 'ArrowUp');
    await press(items[0], 'ArrowUp');
    expect(document.activeElement).toBe(items[items.length - 1]);
  });
});

describe('knownbug 203: labels horen bij hun veld', () => {
  it('Projectgegevens van de offerte', async () => {
    const info = { projectType: '', architect: '', locatie: '', bouwmethode: '', tekeningSoort: '', aanhefType: 'dhr', aanhefNaam: '', renderImages: [], projectFotos: [] } as unknown as ProjectInfo;
    await mount(<ProjectInfoEditor projectInfo={info} onChange={() => {}} />);
    const labels = [...node.querySelectorAll<HTMLLabelElement>('.offerte-form-grid > label')];
    expect(labels.length).toBe(6);
    for (const label of labels) expect(label.control, label.textContent ?? '').not.toBeNull();
    expect(unnamedFields(node.querySelector('.offerte-form-grid')!)).toEqual([]);
  });

  it('Voorkeuren: taal, rapporttaal, getalnotatie en thema', async () => {
    await mount(<SettingsDialog open onClose={() => {}} theme="light" onThemeChange={() => {}} />);
    await settle();
    const dialog = document.querySelector<HTMLElement>('.settings-dialog')!;
    expect(dialog.querySelectorAll('select').length).toBe(3);
    expect(unnamedFields(dialog)).toEqual([]);
    const appearance = [...dialog.querySelectorAll<HTMLButtonElement>('.settings-tab')][1];
    await click(appearance);
    expect(dialog.querySelectorAll('select').length).toBe(1);
    expect(unnamedFields(dialog)).toEqual([]);
  });
});

describe('knownbug 204: symboolknoppen', () => {
  it('Zoeken en vervangen: knoppen hebben een naam en het aantal treffers is een statusregel', async () => {
    await mount(<FindReplaceDialog open onClose={() => {}} />);
    expect(node.querySelector('.find-replace-count')!.getAttribute('role')).toBe('status');
    const symbols = [...node.querySelectorAll<HTMLButtonElement>('.find-replace-btn')].filter((b) => (b.textContent ?? '').trim().length === 1);
    expect(symbols.length).toBe(3);
    for (const b of symbols) expect(b.getAttribute('aria-label')).toBeTruthy();
    expect(unnamedFields(node)).toEqual([]);
  });

  it('de assistent: sluiten en versturen hebben een naam', async () => {
    s().addDocument({ id: 'kb204', items: [] });
    await mount(<ChatPanel />);
    const close = node.querySelector<HTMLButtonElement>('.chat-close:not(.chat-clear)')!;
    expect(close.getAttribute('aria-label')).toBe(i18next.t('close'));
    expect(node.querySelector('.chat-send')!.getAttribute('aria-label')).toBe(i18next.t('offerte.send', { ns: 'ribbon' }));
    expect(unnamedFields(node)).toEqual([]);
  });
});

describe('knownbug 201: kiezers als dialoog', () => {
  it('de kostenregelkiezer is een dialoog; Escape annuleert', async () => {
    const onCancel = vi.fn();
    await mount(<CostItemPicker open offerteOnderdeel="" offerteOmschrijving="" linkedChapterId={null} currentLinkedId={null} onSelect={() => {}} onUnlink={() => {}} onCancel={onCancel} />);
    const dialog = node.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)!.textContent).toBe(i18next.t('costItemPicker.title', { ns: 'dialogs' }));
    expect(dialog.querySelector('.modal-close')!.getAttribute('aria-label')).toBe(i18next.t('close'));
    expect(dialog.contains(document.activeElement)).toBe(true);
    await press(document.activeElement!, 'Escape');
    expect(onCancel).toHaveBeenCalled();
  });

  it('de Excel-celkiezer: cellen zijn met Tab en pijltjes te bereiken en te kiezen', async () => {
    const ws: XLSX.WorkSheet = { '!ref': 'A1:B2', A1: { t: 's', v: 'Item' }, B1: { t: 'n', v: 5 }, A2: { t: 's', v: 'More' }, B2: { t: 'n', v: 42 } };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Blad1');
    files.set('C:/a11y.xlsx', new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer));
    const onSelect = vi.fn(), onCancel = vi.fn();
    await mount(<ExcelCellPicker open initialLink={{ filePath: 'C:/a11y.xlsx', sheet: 'Blad1', cell: 'A1' }} onSelect={onSelect} onCancel={onCancel} />);
    await vi.waitFor(async () => { await act(async () => {}); expect(node.querySelector('.excel-picker-loading')).toBeNull(); });
    const dialog = node.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
    const cells = [...node.querySelectorAll<HTMLTableCellElement>('td.excel-picker-cell')];
    expect(cells.length).toBe(4);
    expect(cells.filter((td) => td.tabIndex === 0).map((td) => td.textContent)).toEqual(['Item']);
    cells[0].focus();
    await press(cells[0], 'ArrowRight');
    await press(document.activeElement!, 'ArrowDown');
    expect(document.activeElement!.textContent).toBe('42');
    expect(document.activeElement!.getAttribute('aria-selected')).toBe('true');
    await act(async () => { node.querySelector<HTMLButtonElement>('.modal-btn-primary')!.click(); });
    expect(onSelect).toHaveBeenCalledWith({ filePath: 'C:/a11y.xlsx', sheet: 'Blad1', cell: 'B2' }, 42);
    await press(document.activeElement!, 'Escape');
    expect(onCancel).toHaveBeenCalled();
  });
});

describe('knownbug 285: valutalijst', () => {
  it('de lijst in de portal hoort via aria-owns bij het veld in de dialoog', async () => {
    function Harness() {
      const [value, setValue] = useState('EUR');
      return <CurrencyPicker id="cur" value={value} options={currencyOptions('EUR', 'en')} onChange={setValue} />;
    }
    await mount(<Harness />);
    const field = node.querySelector<HTMLInputElement>('#cur')!;
    const owner = node.querySelector<HTMLElement>('.currency-picker')!;
    expect(owner.hasAttribute('aria-owns')).toBe(false);
    await press(field, 'ArrowDown');
    const list = document.querySelector<HTMLElement>('[role="listbox"]')!;
    expect(node.contains(list)).toBe(false);
    expect(owner.getAttribute('aria-owns')).toBe(list.id);
  });
});
