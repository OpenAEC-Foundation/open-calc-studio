import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changeLanguage } from '@/i18n/config';
import { ResourcePicker } from '@/components/library/ResourcePicker';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { setActiveLibraries } from '@/services/pricing/choosePriceCountry';
import { loadOwnLibraries, memoryBackend, setOwnLibraryBackend, type OwnLibrary } from '@/services/pricing/ownLibraries';
import { getOwnPrice, listOwnPrices, loadOwnPrices, setOwnPriceBackend, type OwnRecord } from '@/services/pricing/ownPrices';
import { useAppStore } from '@/state/appStore';

// Own prices and own articles, typed in the window "Price library".

const resources = [
  { id: 'brick', code: 'B1', description: 'Brick', unit: 'st', resourceType: 'materiaal', category: 'Walls', defaultUnitPrice: 0.45 },
  { id: 'sand', code: 'S1', description: 'Sand', unit: 'm³', resourceType: 'materiaal', category: 'Ground', defaultUnitPrice: null },
];
const library: OwnLibrary = {
  id: 'list', name: 'List', version: '1', currency: 'EUR', origin: 'json', count: 2, fileName: 'list.json', importedAt: '2026-12-01T00:00:00Z',
  library: { id: 'list', name: 'List', version: '1', currency: 'EUR', resources },
};

let container: HTMLDivElement, root: Root, prices: ReturnType<typeof memoryBackend<OwnRecord>>;
async function open(language = 'nl', currency = 'EUR') {
  await changeLanguage(language);
  const schedule = { ...createDefaultSchedule(), currency };
  useAppStore.setState({
    schedule, items: [], undoStack: [], redoStack: [], resourceLibrary: [],
    documents: [{ id: 'doc', fileName: 'a.ifcCalc', filePath: null, isModified: false, items: [], schedule } as never], activeDocumentId: 'doc',
    resourcePickerOpen: true, resourcePickerParentId: null, resourcePickerNotice: null,
  });
  setActiveLibraries(['own:list']);
  await act(async () => root.render(<ResourcePicker />));
  // The window puts the focus in the search field a moment after it opens.
  await act(async () => { await new Promise(done => setTimeout(done, 60)); });
}
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView = vi.fn();
  setOwnLibraryBackend(memoryBackend([library]));
  prices = memoryBackend<OwnRecord>();
  setOwnPriceBackend(prices);
  await loadOwnLibraries();
  await loadOwnPrices();
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove(); setOwnLibraryBackend(memoryBackend()); setOwnPriceBackend(memoryBackend<OwnRecord>()); vi.restoreAllMocks();
});

const row = (text: string) => [...document.body.querySelectorAll<HTMLElement>('.resource-picker-row')].find(r => r.textContent!.includes(text))!;
const cell = (text: string) => row(text).querySelector<HTMLElement>('.rp-col-price')!;
const field = () => document.body.querySelector<HTMLInputElement>('.rp-price-input');
const search = () => document.body.querySelector<HTMLInputElement>('.resource-picker-search input')!;
/** Wait for the store on "disk" too. */
const settle = () => act(async () => { await new Promise(done => setTimeout(done, 5)); });
const click = async (el: HTMLElement) => { await act(async () => el.click()); await settle(); };
const fill = (el: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const press = async (el: HTMLElement, key: string) => { await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); }); await settle(); };
const doubleClick = async (el: HTMLElement) => { await act(async () => { el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); }); await settle(); };
const setPrice = async (text: string, value: string) => { await click(cell(text)); await fill(field()!, value); await press(field()!, 'Enter'); };
const stored = async () => (await prices.loadAll() as { libraries: OwnRecord[] }).libraries;
const lines = () => useAppStore.getState().items.filter(i => i.rowType === 'regel');
const isOpen = () => useAppStore.getState().resourcePickerOpen;

describe('the price of a row', () => {
  it('click, type, Enter: the own price shows, with the library price in the hover text', async () => {
    await open();
    expect(cell('Brick').title).toBe('Klik om je eigen prijs in te vullen. Maak je het vak leeg, dan komt de prijs uit de bibliotheek terug.');
    await click(cell('Brick'));
    expect(row('Brick').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(field());
    expect(field()!.value).toBe('0,45');
    expect([field()!.selectionStart, field()!.selectionEnd]).toEqual([0, 4]);
    expect(field()!.getAttribute('aria-label')).toBe('Prijs van Brick');
    await fill(field()!, '0,525');
    await press(field()!, 'Enter');
    expect(getOwnPrice('list:brick', 'EUR')?.price).toBe(0.525);
    // On to the price below; after the last one back to the search field.
    expect(field()!.getAttribute('aria-label')).toBe('Prijs van Sand');
    expect(document.activeElement).toBe(field());
    expect(row('Sand').getAttribute('aria-selected')).toBe('true');
    for (let left = document.body.querySelectorAll('.resource-picker-row').length; field() && left > 0; left--) await press(field()!, 'Enter');
    expect(field()).toBeNull();
    expect(document.activeElement).toBe(search());
    expect(listOwnPrices()).toHaveLength(1);
    expect(cell('Brick').classList.contains('own')).toBe(true);
    expect(cell('Brick').textContent).toMatch(/^0,5\d*$/);
    expect(cell('Brick').title.replace(/\s/g, ' ')).toBe('Eigen prijs. Prijs in de bibliotheek: € 0,45');
    expect(isOpen()).toBe(true);
    expect(lines()).toHaveLength(0);
  });

  it.each([['nl', '1.234,56', 1234.56], ['nl', '1234.56', 1234.56], ['en', '1,234.56', 1234.56], ['en', '12.5', 12.5], ['nl', '0', 0]])('%s: reads %s', async (language, text, price) => {
    await open(language);
    await setPrice('Brick', text);
    expect(getOwnPrice('list:brick', 'EUR')?.price).toBe(price);
    expect(cell('Brick').textContent).toMatch(/^\d/);
  });

  it('leaving the field saves too', async () => {
    await open();
    await click(cell('Sand'));
    expect(field()!.value).toBe('');
    await fill(field()!, '30');
    await act(async () => search().focus());
    await settle();
    expect(getOwnPrice('list:sand', 'EUR')?.price).toBe(30);
    expect(cell('Sand').title).toBe('Eigen prijs. De bibliotheek heeft geen prijs voor dit middel.');
  });

  it('Escape closes only the field and saves nothing; the next Escape closes the window', async () => {
    await open();
    await click(cell('Brick'));
    await fill(field()!, '9');
    await press(field()!, 'Escape');
    expect(field()).toBeNull();
    expect(isOpen()).toBe(true);
    expect(listOwnPrices()).toEqual([]);
    await press(search(), 'Escape');
    expect(isOpen()).toBe(false);
  });

  it('an empty field brings the library price back, or "Enter price"', async () => {
    await open();
    await setPrice('Brick', '9'); await setPrice('Sand', '30');
    expect(listOwnPrices()).toHaveLength(2);
    await setPrice('Brick', ''); await setPrice('Sand', ' ');
    expect(listOwnPrices()).toEqual([]);
    expect(cell('Brick').textContent).toBe('0,45');
    expect(cell('Sand').textContent).toBe('Invullen');
  });

  it('saves nothing when nothing changed', async () => {
    await open();
    const put = vi.spyOn(prices, 'put'), remove = vi.spyOn(prices, 'remove');
    await click(cell('Brick')); await press(field()!, 'Enter');
    await setPrice('Brick', '0,450');
    await setPrice('Brick', '');
    await click(cell('Sand')); await act(async () => search().focus()); await settle();
    expect(field()).toBeNull();
    expect(put).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it.each(['-1', 'abc', '1,2,3'])('keeps the field open for "%s"', async text => {
    await open();
    await setPrice('Brick', text);
    expect(field()!.getAttribute('aria-invalid')).toBe('true');
    expect(document.body.querySelector('.rp-price-error')!.textContent).toBe('Vul een getal van 0 of hoger in.');
    expect(listOwnPrices()).toEqual([]);
    await click(document.body.querySelector<HTMLElement>('.resource-picker-add-btn')!);
    expect(lines()).toHaveLength(0);
    expect(document.activeElement).toBe(field());
    await fill(field()!, '2'); await press(field()!, 'Enter');
    expect(getOwnPrice('list:brick', 'EUR')?.price).toBe(2);
  });

  it('an open field with a wrong price ends when a search hides its row', async () => {
    await open();
    await setPrice('Brick', 'abc');
    await fill(search(), 'sand');
    await fill(search(), '');
    expect(row('Brick')).toBeTruthy();
    expect(field()).toBeNull();
    expect(listOwnPrices()).toEqual([]);
  });

  it('F2 opens the field; the arrows stay in it', async () => {
    await open();
    await press(search(), 'ArrowDown');
    await press(search(), 'F2');
    expect(field()!.getAttribute('aria-label')).toBe('Prijs van Sand');
    await press(field()!, 'ArrowDown');
    expect(row('Sand').getAttribute('aria-selected')).toBe('true');
    expect(field()).not.toBeNull();
  });

  it('a double click on the price adds nothing, one on the rest of the row does', async () => {
    await open();
    await doubleClick(cell('Brick'));
    expect(lines()).toHaveLength(0);
    await doubleClick(row('Brick').querySelector<HTMLElement>('.rp-col-desc')!);
    expect(lines()).toHaveLength(1);
  });

  it('a source unit that needs conversion has no price field', async () => {
    await open();
    const state = useAppStore.getState();
    await act(async () => state.setResourceLibrary([...state.resourceLibrary, { id: 'odd', code: 'O1', description: 'Odd unit', unit: 'st', unitSupported: false, resourceType: 'materiaal', category: 'Ground', defaultUnitPrice: 5 }]));
    await click(cell('Odd unit'));
    await press(search(), 'F2');
    expect(field()).toBeNull();
  });

  it('adds the resource with the own price, also when it is added while the price is being stored', async () => {
    await open();
    await click(cell('Brick'));
    await fill(field()!, '7,5');
    await act(async () => {
      field()!.blur();
      document.body.querySelector<HTMLElement>('.resource-picker-add-btn')!.click();
    });
    await settle();
    expect(lines()).toMatchObject([{ description: 'Brick', normUnitPrice: 7.5, priceOrigin: { price: 7.5, currency: 'EUR' } }]);
    expect(isOpen()).toBe(false);
  });

  it('says so when the price cannot be stored', async () => {
    await open();
    vi.spyOn(prices, 'put').mockRejectedValue(Error('disk full'));
    await setPrice('Brick', '9');
    expect(document.body.querySelector('.rp-banner.error')!.textContent).toContain('De prijs kon niet op deze computer worden bewaard: disk full');
    expect(cell('Brick').textContent).toBe('0,45');
  });

  it('in another currency than the library: starts empty and keeps the library price in its own currency', async () => {
    await open('en', 'USD');
    await click(cell('Brick'));
    expect(field()!.value).toBe('');
    expect(field()!.placeholder).toBe('€0.45');
    await fill(field()!, '0.45'); await press(field()!, 'Enter');
    expect(getOwnPrice('list:brick', 'USD')?.price).toBe(0.45);
    expect(getOwnPrice('list:brick', 'EUR')).toBeUndefined();
    expect(cell('Brick').title).toBe('Own price. Library price: €0.45');
  });
});

describe('the type and unit of a row', () => {
  const at = (text: string, column: 'type' | 'unit') => row(text).querySelector<HTMLElement>(`.rp-col-${column}`)!;
  const input = () => document.body.querySelector<HTMLInputElement & HTMLSelectElement>('.rp-cell-input');
  const choose = async (type: string) => {
    await act(async () => { input()!.value = type; input()!.dispatchEvent(new Event('change', { bubbles: true })); });
    await settle();
  };

  it('changes both, and the resource goes into the estimate that way', async () => {
    await open();
    await click(at('Brick', 'type'));
    expect(document.activeElement).toBe(input());
    await choose('materieel');
    expect(input()).toBeNull();
    expect(at('Brick', 'type').textContent).toBe('Materieel');
    expect(at('Brick', 'type').title).toBe('In de bibliotheek: Materiaal');
    await click(at('Brick', 'unit'));
    await fill(input()!, 'rol');
    await press(input()!, 'Enter');
    // On to the unit below, as with the prices.
    expect(input()!.getAttribute('aria-label')).toBe('Eenheid: Sand');
    await press(input()!, 'Escape');
    expect(isOpen()).toBe(true);
    expect(at('Brick', 'unit').textContent).toBe('rol');
    expect(at('Brick', 'unit').classList.contains('own')).toBe(true);
    expect(at('Sand', 'unit').classList.contains('own')).toBe(false);
    expect(cell('Brick').textContent).toBe('0,45');
    await doubleClick(row('Brick').querySelector<HTMLElement>('.rp-col-desc')!);
    expect(lines()).toMatchObject([{ description: 'Brick', unit: 'rol', resourceType: 'materieel', normUnitPrice: 0.45, priceOrigin: { unit: 'rol' } }]);
  });

  it('back to the library: choose its type, empty the unit', async () => {
    await open();
    await click(at('Brick', 'type')); await choose('arbeid');
    await click(at('Brick', 'unit')); await fill(input()!, 'm2x'); await act(async () => search().focus()); await settle();
    expect(await stored()).toMatchObject([{ id: 'article|list:brick', resourceType: 'arbeid', unit: 'm2x' }]);
    expect(listOwnPrices()).toEqual([]);
    await click(at('Brick', 'type')); await choose('materiaal');
    await click(at('Brick', 'unit')); await fill(input()!, ''); await act(async () => search().focus()); await settle();
    expect(await stored()).toEqual([]);
    expect(at('Brick', 'unit').classList.contains('own')).toBe(false);
  });

  it('Tab goes from the price back to the unit and the type, and keeps what was typed', async () => {
    await open();
    const tab = async (shiftKey: boolean) => { await act(async () => { input()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true })); }); await settle(); };
    await click(cell('Brick'));
    await fill(field()!, '7');
    await tab(true);
    expect(getOwnPrice('list:brick', 'EUR')?.price).toBe(7);
    expect(input()!.getAttribute('aria-label')).toBe('Eenheid: Brick');
    await tab(true);
    expect(input()!.tagName).toBe('SELECT');
    await tab(false); await tab(false);
    expect(field()!.value).toBe('7');
    expect(await stored()).toHaveLength(1);
  });

  it('opening and leaving the fields stores nothing, and a double click adds nothing', async () => {
    await open();
    const put = vi.spyOn(prices, 'put'), remove = vi.spyOn(prices, 'remove');
    for (const column of ['type', 'unit'] as const) {
      await click(at('Sand', column));
      await doubleClick(at('Sand', column));
      await act(async () => search().focus()); await settle();
      expect(input()).toBeNull();
    }
    expect(put).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(lines()).toHaveLength(0);
  });
});

describe('own articles', () => {
  const dialog = () => document.querySelector<HTMLElement>('.own-article-dialog');
  const labelled = (label: string) => {
    const el = [...dialog()!.querySelectorAll('label')].find(l => l.textContent!.startsWith(label))!;
    return document.getElementById(el.htmlFor) as HTMLInputElement;
  };
  const submit = () => click(dialog()!.querySelector<HTMLElement>('.modal-btn-primary')!);
  const add = async (description: string, price: string) => {
    await click(document.body.querySelector<HTMLElement>('.rp-own-article-add')!);
    await fill(labelled('Omschrijving'), description);
    await fill(labelled('Prijs'), price);
    await submit();
  };

  it('adds one, selects it although a search hid it, and removes it again', async () => {
    await open();
    await fill(search(), 'brick');
    await add('Hoekprofiel', '12,75');
    expect(dialog()).toBeNull();
    expect(search().value).toBe('');
    expect(useAppStore.getState().schedule.priceLibraries).toEqual(['own:list', 'own:own-articles']);
    expect(row('Hoekprofiel').getAttribute('aria-selected')).toBe('true');
    expect(cell('Hoekprofiel').textContent).toBe('12,75');
    expect(document.body.querySelector('[data-library="own-articles"] [title="Nieuwe versie…"]')).toBeNull();

    const remove = () => document.body.querySelector<HTMLElement>('.rp-own-article-remove');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await click(remove()!);
    expect(row('Hoekprofiel')).toBeTruthy();
    confirm.mockReturnValue(true);
    await click(remove()!);
    expect(confirm.mock.lastCall![0]).toContain('Hoekprofiel');
    expect(row('Hoekprofiel')).toBeUndefined();
    expect(remove()).toBeNull();
  });

  it('asks for a description and a real price, and Escape closes only the form', async () => {
    await open();
    await add('', '1');
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toBe('Vul een omschrijving in.');
    await fill(labelled('Omschrijving'), 'Hoekprofiel');
    await fill(labelled('Prijs'), 'x');
    await submit();
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toBe('Vul een getal van 0 of hoger in.');
    await press(labelled('Prijs'), 'Enter');
    expect(lines()).toHaveLength(0);
    await press(labelled('Prijs'), 'Escape');
    expect(dialog()).toBeNull();
    expect(isOpen()).toBe(true);
  });

  it.each([['h', 'uur'], ['Roll', 'Roll'], ['', 'st']])('unit "%s" is stored as %s', async (typed, unit) => {
    await open('en');
    await click(document.body.querySelector<HTMLElement>('.rp-own-article-add')!);
    await fill(labelled('Description'), 'Corner bead');
    await fill(labelled('Unit'), typed);
    await submit();
    expect(useAppStore.getState().resourceLibrary.find(i => i.description === 'Corner bead')).toMatchObject({ unit, resourceType: 'materiaal', defaultUnitPrice: null });
  });

  it('without a price it can get one in the list', async () => {
    await open();
    await add('Hoekprofiel', '');
    expect(cell('Hoekprofiel').textContent).toBe('Invullen');
    await setPrice('Hoekprofiel', '3,10');
    expect(cell('Hoekprofiel').textContent).toBe('3,10');
  });
});
