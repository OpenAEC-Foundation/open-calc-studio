// #139 in het grid: een reeks kiezen door te slepen of met shift-klik, en een
// half getypte formule die blijft staan als de post uit beeld scrolt.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CostGrid } from '@/components/grid/CostGrid';
import { useAppStore } from '@/state/appStore';
import { newMeasurementLine } from '@/services/measurement/measurementLines';
import { getEditingMeasurementPost } from '@/components/grid/measurementEditing';
import type { CostItem } from '@/types/costModel';
import i18next from '@/i18n/config';

function mkItem(partial: Partial<CostItem> & { id: string }): CostItem {
  return {
    parentId: null, sortOrder: 0, code: '', description: '', unit: 'm', quantity: null,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0,
    notes: '', ifcGuid: '', rowType: 'begrotingspost', staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
    ...partial,
  } as CostItem;
}

let node: HTMLDivElement, root: Root;
const s = () => useAppStore.getState();
const post = () => s().items.find((i) => i.id === 'p')!;
const block = () => node.querySelector<HTMLElement>('[data-measurement-for="p"]');
const cell = (line: string, field: string) => node.querySelector<HTMLInputElement>(`[data-ml="p:${line}:${field}"]`)!;
const mouse = (type: string, init: MouseEventInit = {}) => new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init });
/** Twee frames: zo lang wacht het tabelletje voordat het de focus loslaat. */
const frames = () => act(async () => { await new Promise((r) => setTimeout(r, 50)); });

/** Een vak bewerken met een tekst en de cursor aan het eind, zonder vast te leggen. */
async function draft(el: HTMLInputElement, text: string) {
  await act(async () => { el.focus(); });
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(el, text); el.setSelectionRange(text.length, text.length); el.dispatchEvent(new Event('input', { bubbles: true })); });
}
/** Verder typen achter wat er staat. */
async function typeMore(el: HTMLInputElement, text: string) {
  await draft(el, el.value + text);
}

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  // Een plint die drie wanden optelt, en daaronder veel andere posten (om weg te scrollen).
  const others = Array.from({ length: 200 }, (_, n) => mkItem({
    id: `o${n}`, parentId: 'h1', depth: 1, description: `Post ${n}`, nr: `01.${String(n + 2).padStart(3, '0')}`, quantity: n + 1, sortOrder: n + 1,
  }));
  useAppStore.setState({
    gridView: 'st',
    viewportHeight: 800,
    scrollTop: 0,
    showHoeveelheid: true,
    hiddenColumns: {},
    isEditing: false,
    schedule: { ...s().schedule, branchesEnabled: false },
    items: [
      mkItem({ id: 'h1', rowType: 'chapter', description: 'Afbouw', sortOrder: 0 }),
      mkItem({ id: 'p', parentId: 'h1', depth: 1, description: 'Plint', nr: '01.001', quantity: 15, sortOrder: 0 }),
      ...others,
    ],
  } as never);
  await act(async () => {
    s().setMeasurementLines('p', [
      newMeasurementLine({ id: 'l1', description: 'Noord', count: 1, length: 4 }),
      newMeasurementLine({ id: 'l2', description: 'Oost', count: 1, length: 5 }),
      newMeasurementLine({ id: 'l3', description: 'Zuid', count: 1, length: 6 }),
      newMeasurementLine({ id: 'l4', description: 'Totaal', count: 1 }),
    ]);
  });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  await act(async () => root.render(<CostGrid />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('een reeks kiezen met de muis (#139)', () => {
  it('slepen van R1.L naar R3.L zet de reeks in de formule en omlijnt alle drie de vakken', async () => {
    const el = cell('l4', 'length');
    await draft(el, '=SUM(');
    const down = mouse('mousedown');
    await act(async () => { cell('l1', 'length').dispatchEvent(down); });
    expect(down.defaultPrevented).toBe(true);
    expect(el.value).toBe('=SUM([R1.L]');
    const move = mouse('mousemove', { buttons: 1 });
    await act(async () => { cell('l2', 'length').dispatchEvent(move); });
    expect(move.defaultPrevented).toBe(true);
    await act(async () => { cell('l3', 'length').dispatchEvent(mouse('mousemove', { buttons: 1 })); });
    expect(el.value).toBe('=SUM([R1.L]:[R3.L]');
    for (const line of ['l1', 'l2', 'l3']) expect(cell(line, 'length').classList.contains('measurement-pointed')).toBe(true);
    await act(async () => { cell('l3', 'length').dispatchEvent(mouse('mouseup')); });
    // Na loslaten groeit de reeks niet meer mee.
    await act(async () => { cell('l1', 'count').dispatchEvent(mouse('mousemove', { buttons: 0 })); });
    expect(el.value).toBe('=SUM([R1.L]:[R3.L]');
    expect(document.activeElement).toBe(el);
    await typeMore(el, ')');
    await act(async () => { el.blur(); });
    expect(post().measurementLines![3].formulas).toEqual({ length: '=SUM({r:l1:length}:{r:l3:length})' });
    expect(post().measurementLines![3].length).toBe(15);
    expect(post().quantity).toBe(30);
  });

  it('shift-klik na een klik maakt er een reeks van; Ctrl+Z draait de laatste klik terug', async () => {
    const el = cell('l4', 'length');
    await draft(el, '=MAX(');
    await act(async () => { cell('l1', 'length').dispatchEvent(mouse('mousedown')); });
    await act(async () => { cell('l1', 'length').dispatchEvent(mouse('mouseup')); });
    await act(async () => { cell('l3', 'length').dispatchEvent(mouse('mousedown', { shiftKey: true })); });
    expect(el.value).toBe('=MAX([R1.L]:[R3.L]');
    // Nog een shift-klik: het begin blijft R1.L.
    await act(async () => { cell('l2', 'length').dispatchEvent(mouse('mousedown', { shiftKey: true })); });
    expect(el.value).toBe('=MAX([R1.L]:[R2.L]');
    await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); });
    expect(el.value).toBe('=MAX([R1.L]:[R3.L]');
  });

  it('na een getypte dubbele punt maakt een klik de reeks af', async () => {
    const el = cell('l4', 'length');
    await draft(el, '=SUM([R1.L]:');
    await act(async () => { cell('l2', 'length').dispatchEvent(mouse('mousedown')); });
    expect(el.value).toBe('=SUM([R1.L]:[R2.L]');
  });

  it('de reeks staat in woorden in de tooltip', async () => {
    await act(async () => {
      s().setMeasurementLines('p', post().measurementLines!.map((l) => (l.id === 'l4' ? { ...l, formulas: { length: '=SUM({r:l1:length}:{r:l3:length})' } } : l)));
    });
    expect(cell('l4', 'length').title).toContain('[R1.L]:[R3.L]: lines 1 to 3');
  });
});

describe('= en slepen telt op; Enter sluit de haakjes (#139, na Berends test)', () => {
  it('= en slepen: de reeks komt in SUM(...), ook tijdens het slepen; terug op het begin is het weer één vak', async () => {
    const el = cell('l4', 'length');
    await draft(el, '=');
    await act(async () => { cell('l1', 'length').dispatchEvent(mouse('mousedown')); });
    expect(el.value).toBe('=[R1.L]');
    await act(async () => { cell('l2', 'length').dispatchEvent(mouse('mousemove', { buttons: 1 })); });
    expect(el.value).toBe('=SUM([R1.L]:[R2.L])');
    await act(async () => { cell('l3', 'length').dispatchEvent(mouse('mousemove', { buttons: 1 })); });
    expect(el.value).toBe('=SUM([R1.L]:[R3.L])');
    // De cursor staat achter het sluithaakje: verder typen kan meteen.
    expect(el.selectionStart).toBe(el.value.length);
    await act(async () => { cell('l1', 'length').dispatchEvent(mouse('mousemove', { buttons: 1 })); });
    expect(el.value).toBe('=[R1.L]');
    await act(async () => { cell('l3', 'length').dispatchEvent(mouse('mousemove', { buttons: 1 })); });
    await act(async () => { cell('l3', 'length').dispatchEvent(mouse('mouseup')); });
    await act(async () => { el.blur(); });
    expect(post().measurementLines![3].formulas).toEqual({ length: '=SUM({r:l1:length}:{r:l3:length})' });
    expect(post().measurementLines![3].length).toBe(15);
  });

  it('na een rekenteken ook: =2*SUM(...)', async () => {
    const el = cell('l4', 'length');
    await draft(el, '=2*');
    await act(async () => { cell('l1', 'length').dispatchEvent(mouse('mousedown')); });
    await act(async () => { cell('l3', 'length').dispatchEvent(mouse('mousemove', { buttons: 1 })); });
    expect(el.value).toBe('=2*SUM([R1.L]:[R3.L])');
  });

  it('al binnen SUM, MIN of MAX: geen tweede SUM eromheen', async () => {
    const el = cell('l4', 'length');
    await draft(el, '=MIN([R1.L];');
    await act(async () => { cell('l2', 'length').dispatchEvent(mouse('mousedown')); });
    await act(async () => { cell('l3', 'length').dispatchEvent(mouse('mousemove', { buttons: 1 })); });
    expect(el.value).toBe('=MIN([R1.L];[R2.L]:[R3.L]');
  });

  it('shift-klik maakt van een klik een SUM; nog een shift-klik vervangt de reeks', async () => {
    const el = cell('l4', 'length');
    await draft(el, '=');
    await act(async () => { cell('l1', 'length').dispatchEvent(mouse('mousedown')); });
    await act(async () => { cell('l1', 'length').dispatchEvent(mouse('mouseup')); });
    await act(async () => { cell('l3', 'length').dispatchEvent(mouse('mousedown', { shiftKey: true })); });
    expect(el.value).toBe('=SUM([R1.L]:[R3.L])');
    await act(async () => { cell('l2', 'length').dispatchEvent(mouse('mousedown', { shiftKey: true })); });
    expect(el.value).toBe('=SUM([R1.L]:[R2.L])');
  });

  it('Ctrl+Z na = en slepen haalt de hele SUM(...) in één keer weg', async () => {
    const el = cell('l4', 'length');
    await draft(el, '=');
    await act(async () => { cell('l1', 'length').dispatchEvent(mouse('mousedown')); });
    await act(async () => { cell('l3', 'length').dispatchEvent(mouse('mousemove', { buttons: 1 })); });
    await act(async () => { cell('l3', 'length').dispatchEvent(mouse('mouseup')); });
    expect(el.value).toBe('=SUM([R1.L]:[R3.L])');
    await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); });
    expect(el.value).toBe('=');
  });

  it('Enter vult ontbrekende sluithaakjes aan', async () => {
    const el = cell('l4', 'length');
    await draft(el, '=SUM(');
    await act(async () => { cell('l1', 'length').dispatchEvent(mouse('mousedown')); });
    await act(async () => { cell('l3', 'length').dispatchEvent(mouse('mousemove', { buttons: 1 })); });
    await act(async () => { cell('l3', 'length').dispatchEvent(mouse('mouseup')); });
    expect(el.value).toBe('=SUM([R1.L]:[R3.L]');
    await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
    expect(post().measurementLines![3].formulas).toEqual({ length: '=SUM({r:l1:length}:{r:l3:length})' });
    expect(post().measurementLines![3].length).toBe(15);
    expect(block()!.querySelector('.measurement-notice')).toBeNull();
  });

  it('verlaten (Tab, klik ergens anders) vult ze ook aan, ook in een formule zonder verwijzing', async () => {
    const el = cell('l4', 'length');
    await draft(el, '=2*(MAX([R1.L];[R3.L]');
    await act(async () => { el.blur(); });
    expect(post().measurementLines![3].formulas).toEqual({ length: '=2*(MAX({r:l1:length};{r:l3:length}))' });
    expect(post().measurementLines![3].length).toBe(12);
    const count = cell('l4', 'count');
    await draft(count, '=(2+3');
    await act(async () => { count.blur(); });
    expect(post().measurementLines![3].count).toBe(5);
  });
});

describe('wegscrollen tijdens het typen (#139)', () => {
  const scrollTo = (top: number) => act(async () => { useAppStore.setState({ scrollTop: top } as never); });

  it('het tabelletje blijft staan; de formule, de focus en het vak blijven, en een post verderop is aan te klikken', async () => {
    const el = cell('l4', 'count');
    await draft(el, '=[R1.L]*');
    expect(getEditingMeasurementPost()).toBe('p');
    await scrollTo(3500);
    // De rij van de post is weg, het tabelletje (hetzelfde invoervak) niet.
    expect(node.querySelector('[data-grid-item-id="p"]')).toBeNull();
    expect(block()).not.toBeNull();
    expect(block()!.style.position).toBe('absolute');
    expect(cell('l4', 'count')).toBe(el);
    expect(document.activeElement).toBe(el);
    expect(el.value).toBe('=[R1.L]*');
    // Een post verderop aanklikken zet hem in de formule.
    const far = node.querySelector<HTMLElement>('[data-grid-item-id="o150"] > div[style*="cursor: default"]');
    expect(far).not.toBeNull();
    await act(async () => { far!.dispatchEvent(mouse('mousedown')); });
    expect(el.value).toBe('=[R1.L]*[01.152]');
    await act(async () => { el.blur(); });
    await frames();
    expect(post().measurementLines![3].formulas).toEqual({ count: '={r:l1:length}*{p:o150}' });
    expect(post().measurementLines![3].count).toBe(4 * 151);
    // Klaar: het tabelletje gaat weg, zoals elke rij buiten beeld.
    expect(getEditingMeasurementPost()).toBeNull();
    expect(block()).toBeNull();
  });

  it('terugscrollen: het tabelletje staat weer gewoon onder zijn post, met de formule', async () => {
    const el = cell('l4', 'count');
    await draft(el, '=2*');
    await scrollTo(3500);
    await scrollTo(0);
    expect(node.querySelector('[data-grid-item-id="p"]')).not.toBeNull();
    expect(block()!.style.position).toBe('');
    expect(cell('l4', 'count')).toBe(el);
    expect(el.value).toBe('=2*');
    expect(document.activeElement).toBe(el);
  });

  it('verdwijnt het tabelletje toch (hoofdstuk ingeklapt), dan wordt een kloppende formule vastgelegd', async () => {
    const el = cell('l4', 'count');
    await draft(el, '=[R2.L]*2');
    await act(async () => { s().toggleCollapse('h1'); });
    expect(block()).toBeNull();
    expect(post().measurementLines![3].formulas).toEqual({ count: '={r:l2:length}*2' });
    expect(post().measurementLines![3].count).toBe(10);
    expect(getEditingMeasurementPost()).toBeNull();
  });

  it('Esc vóór het verdwijnen: er wordt niets vastgelegd', async () => {
    const el = cell('l4', 'count');
    await draft(el, '=[R2.L]*2');
    await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    await act(async () => { s().toggleCollapse('h1'); });
    expect(post().measurementLines![3].formulas).toBeUndefined();
  });
});
