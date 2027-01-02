import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { changeLanguage } from '@/i18n/config';
import { ResourcePicker } from '@/components/library/ResourcePicker';
import { useAppStore } from '@/state/appStore';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { deserializeProject, serializeProject } from '@/services/file/fileService';
import { setActiveLibraries } from '@/services/pricing/choosePriceCountry';
import { parseLibraryJson } from '@/services/pricing/libraryJson';
import { loadOwnLibraries, memoryBackend, setOwnLibraryBackend } from '@/services/pricing/ownLibraries';
import { prepareOwnLibrary } from '@/services/pricing/ownLibraryImport';
import { previewPriceUpdates } from '@/services/pricing/priceUpdates';

// Issue #339: articles of a supplier list with units such as MTR were grey and could not be added.

const article = (code: string, description: string, unit: string, price: string) =>
  `<Artikel><Nummer>${code}</Nummer><Tekst>${description}</Tekst><Eenheid>${unit}</Eenheid><Netto>${price}</Netto></Artikel>`;
const xml = `<?xml version="1.0"?><Lijst>${article('T1', 'vuren lat 22x50', 'MTR', '4.72')}${article('T2', 'folie', 'ROL', '31.50')}${article('T3', 'schroef', 'STK', '0.10')}</Lijst>`;
const prepare = () => prepareOwnLibrary('leverancier.xml', xml, { columnMapping: ['code', 'description', 'unit', 'unitPrice'] });

const unitsOf = (...units: string[]) => parseLibraryJson({ name: 'x', resources: units.map((unit, i) => ({ code: String(i), unit })) }).map(i => i.unit);

describe('units of a price library', () => {
  it('reads trade codes and other spellings as units of the app', () => {
    expect(unitsOf('MTR', 'mtk', 'MTQ', 'KGM', 'C62', 'STK', 'Stuks', 'HUR', 'M2', 'kg.', ''))
      .toEqual(['m', 'm²', 'm³', 'kg', 'st', 'st', 'st', 'uur', 'm²', 'kg', 'st']);
  });
  it('keeps any other unit as written, never as pieces or hours', () => {
    expect(unitsOf('ROL', '100 ST', ' PAK ', 'l', 'u')).toEqual(['ROL', '100 ST', 'PAK', 'l', 'u']);
  });
});

describe('library dialog', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(async () => {
    await changeLanguage('en');
    Element.prototype.scrollIntoView = vi.fn();
    // As 2026.52.0 stored it: the units are in the store as the supplier wrote them.
    setOwnLibraryBackend(memoryBackend([prepare().library]));
    await loadOwnLibraries();
    const schedule = { ...createDefaultSchedule(), currency: 'EUR' };
    useAppStore.setState({
      schedule, items: [], undoStack: [], redoStack: [], resourceLibrary: [],
      documents: [{ id: 'doc', fileName: 'a.ifcCalc', filePath: null, isModified: false, items: [], schedule } as never], activeDocumentId: 'doc',
      resourcePickerOpen: true, resourcePickerParentId: null,
    });
    setActiveLibraries(['own:leverancier']);
    container = document.createElement('div'); document.body.append(container); root = createRoot(container);
    await act(async () => { root.render(<ResourcePicker />); });
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); setOwnLibraryBackend(memoryBackend()); vi.restoreAllMocks(); });

  const row = (text: string) => [...document.body.querySelectorAll<HTMLElement>('.resource-picker-row')].find(r => r.textContent!.includes(text))!;

  it.each([['vuren lat', 'T1', 'm', 4.72], ['folie', 'T2', 'ROL', 31.5]])('adds "%s" from a library that was imported before', async (text, code, unit, price) => {
    expect(row(text).className).not.toContain('blocked');
    await act(async () => { row(text).click(); });
    const add = document.body.querySelector<HTMLButtonElement>('.resource-picker-add-btn')!;
    expect(add.disabled).toBe(false);
    await act(async () => { add.click(); });
    const { items, schedule, resourceLibrary } = useAppStore.getState();
    const line = items.find(i => i.rowType === 'regel')!;
    expect(line).toMatchObject({ code, unit, normUnitPrice: price, resourceLibraryId: `leverancier:${code}` });
    // The unit survives saving, and the price link does not report another unit.
    expect(deserializeProject(serializeProject(schedule, items)).items.find(i => i.id === line.id)?.unit).toBe(unit);
    expect(previewPriceUpdates(items, schedule, resourceLibrary).rows[0].status).not.toBe('unit');
  });

  it('makes the description column wider by dragging its edge, and keeps that width', async () => {
    const list = () => document.body.querySelector<HTMLElement>('.resource-picker-main')!;
    const width = () => list().style.getPropertyValue('--rp-desc-width');
    expect(width()).toBe('');
    const handle = document.body.querySelector<HTMLElement>('.rp-col-resize')!;
    Object.defineProperty(handle.parentElement!, 'offsetWidth', { value: 300 });
    const pointer = (type: string, clientX: number) => act(async () => { handle.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX })); });
    await pointer('pointerdown', 500);
    await pointer('pointermove', 750);
    expect(width()).toBe('550px');
    await pointer('pointerup', 750);
    await pointer('pointermove', 900);
    expect(width()).toBe('550px');
    await act(async () => { useAppStore.getState().closeResourcePicker(); });
    await act(async () => { useAppStore.getState().openResourcePicker(null); });
    expect(width()).toBe('550px');
  });
});
