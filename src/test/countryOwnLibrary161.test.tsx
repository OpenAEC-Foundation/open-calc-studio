import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { changeLanguage } from '@/i18n/config';
import { ResourcePicker } from '@/components/library/ResourcePicker';
import { useAppStore } from '@/state/appStore';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { countryOwnLibraryId, getOwnLibrary, loadOwnLibraries, memoryBackend, saveOwnLibrary, setOwnLibraryBackend, setOwnLibraryCountry } from '@/services/pricing/ownLibraries';
import { prepareOwnLibrary } from '@/services/pricing/ownLibraryImport';
import { assignedCountryLibrary, builtInLibraryItems, ENGLISH_CATALOGUE_ID, withActiveLibraries } from '@/services/pricing/priceLibraries';

// Issue #161 (idea by Juan): an own library as the country library of a
// country without a built-in library, instead of the English one without prices.

const rates = (id: string) => JSON.stringify({
  id, name: id, version: 1, currency: 'EUR',
  resources: [{ id: 'M1', code: `${id}-M1`, description: `${id} brick`, unit: 'st', resourceType: 'materiaal', category: 'Masonry', defaultUnitPrice: 0.8 }],
});
const install = async (id: string) => saveOwnLibrary(prepareOwnLibrary(`${id}.json`, rates(id)).library);
const codes = (schedule: { priceCountry?: string; priceLibraries?: string[] }) =>
  withActiveLibraries([], { ...createDefaultSchedule(), ...schedule }).map(i => i.code);

beforeEach(async () => {
  await changeLanguage('en');
  setOwnLibraryBackend(memoryBackend());
  await loadOwnLibraries();
});
afterEach(() => setOwnLibraryBackend(memoryBackend()));

describe('own library as country library', () => {
  it('replaces the English library for that country only', async () => {
    await install('es-base');
    expect(codes({ priceCountry: 'ES' })).toHaveLength(builtInLibraryItems('INT').length);
    await setOwnLibraryCountry('es-base', 'es');
    expect(countryOwnLibraryId('ES')).toBe('es-base');
    expect(assignedCountryLibrary('ES')).toBe('es-base');
    expect(codes({ priceCountry: 'ES' })).toEqual(['es-base-M1']);
    // Another country without a library still gets the English one.
    expect(withActiveLibraries([], { priceCountry: 'PT' }).every(i => i.catalogueId === ENGLISH_CATALOGUE_ID)).toBe(true);
  });

  it('never replaces a built-in country library', async () => {
    await install('nl-own');
    await setOwnLibraryCountry('nl-own', 'NL');
    expect(assignedCountryLibrary('NL')).toBeNull();
    expect(codes({ priceCountry: 'NL' })).toHaveLength(builtInLibraryItems('NL').length);
  });

  it('gives the library once when it is also switched on as own library', async () => {
    await install('es-base');
    await setOwnLibraryCountry('es-base', 'ES');
    expect(codes({ priceCountry: 'ES', priceLibraries: ['country', 'own:es-base'] })).toEqual(['es-base-M1']);
  });

  it('keeps one library per country, and can be stopped', async () => {
    await install('a');
    await install('b');
    await setOwnLibraryCountry('a', 'ES');
    await setOwnLibraryCountry('b', 'ES');
    expect(countryOwnLibraryId('ES')).toBe('b');
    expect(getOwnLibrary('a')?.countryLibraryFor).toBeUndefined();
    await setOwnLibraryCountry('b', null);
    expect(countryOwnLibraryId('ES')).toBeNull();
    expect(getOwnLibrary('b')?.countryLibraryFor).toBeUndefined();
  });

  it('stays the country library after a new version of the file', async () => {
    await install('es-base');
    await setOwnLibraryCountry('es-base', 'ES');
    await saveOwnLibrary(prepareOwnLibrary('es-base.json', rates('es-base'), { updateId: 'es-base' }).library);
    expect(countryOwnLibraryId('ES')).toBe('es-base');
  });
});

describe('library dialog', () => {
  let node: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    // jsdom has no scrollIntoView; the list scrolls the selected row into view.
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
    useAppStore.setState({
      schedule: { ...createDefaultSchedule(), priceCountry: 'ES' }, items: [], undoStack: [], redoStack: [],
      documents: [{ id: 'doc', fileName: 'a.ifcx', filePath: null, isModified: false, items: [], schedule: createDefaultSchedule() } as never], activeDocumentId: 'doc',
      resourcePickerOpen: true, resourcePickerParentId: null, resourcePickerNotice: null,
    });
    node = document.createElement('div');
    document.body.appendChild(node);
    root = createRoot(node);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
    useAppStore.setState({ resourcePickerOpen: false });
  });

  it('offers "Use as country library" and then lists only that library', async () => {
    await install('es-base');
    await act(async () => root.render(<ResourcePicker />));
    expect(document.body.querySelector('.resource-picker-no-library')).not.toBeNull();
    const button = [...document.body.querySelectorAll<HTMLButtonElement>('.rp-country-assign')].find(b => b.textContent?.includes('Use as country library'));
    expect(button).toBeDefined();
    await act(async () => { button!.click(); });
    for (let i = 0; i < 10 && countryOwnLibraryId('ES') === null; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(countryOwnLibraryId('ES')).toBe('es-base');
    expect(useAppStore.getState().resourceLibrary.map(i => i.code)).toContain('es-base-M1');
    expect(useAppStore.getState().resourceLibrary.some(i => i.catalogueId === ENGLISH_CATALOGUE_ID)).toBe(false);
    expect(document.body.querySelector('.resource-picker-no-library')).toBeNull();
    expect(document.body.textContent).toContain('Stop using as country library');
  });

  it('has a divider for the width of the left column', async () => {
    await act(async () => root.render(<ResourcePicker />));
    const divider = document.body.querySelector<HTMLElement>('.resource-picker-splitter');
    expect(divider?.getAttribute('role')).toBe('separator');
    await act(async () => { divider!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); });
    expect(document.body.querySelector<HTMLElement>('.resource-picker-side')?.style.width).toBe('280px');
  });
});
