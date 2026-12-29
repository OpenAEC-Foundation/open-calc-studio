import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PdfViewer } from '@/components/viewers/PdfViewer';
import { countMarkRadius } from '@/components/viewers/countMarks';
import { createDefaultItems } from '@/data/defaultBudget';
import { useQuantityLinkSync } from '@/hooks/useQuantityLinkSync';
import i18next from '@/i18n/config';
import { deserializeProject } from '@/services/file/fileService';
import { calcSchemas } from '@/services/ifcx/calcSchema';
import { fileContentFor } from '@/services/ifcx/ifcxFile';
import { createPdfQuantityResolver, measurePoints } from '@/services/pdf/pdfWorkspace';
import { getQuantityOrigin } from '@/services/quantity/quantityOrigin';
import { applyQuantityLink } from '@/services/quantity/quantitySourceActions';
import { useAppStore } from '@/state/appStore';
import type { ProjectFile } from '@/types/costModel';
import type { SavedPdfMeasurement } from '@/types/pdfWorkspace';
import { refused, run } from './commandsHelper';
import { fullProject } from './helpers/fullProject';
import { SHARED_SCHEMAS, validateIfcx } from './helpers/ifcxValidator';

// Counting items on a PDF drawing (#293): the third measuring tool, next to Length and Area.
vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: { workerSrc: '' }, getDocument: () => ({ promise: Promise.resolve({ numPages: 2, getPage: async () => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }), render: () => ({ promise: Promise.resolve(), cancel: () => {} }) }) }), destroy: async () => {} }) }));

const initial = useAppStore.getState();
let root: Root, node: HTMLDivElement, row: string;
/** What was written on the drawing since the last redraw, and how the paper was turned back for it. */
let numbers: string[], turns: number[];
const store = () => useAppStore.getState();
const tr = (key: string) => i18next.t('workspace.' + key, { defaultValue: i18next.t(key) });
const source = () => store().schedule.pdfWorkspace!.sources[0];
const only = () => source().measurements[0];
const item = () => store().items.find(entry => entry.id === row)!;
const hint = () => node.querySelector('.pdf-ws-hint')?.textContent ?? '';
const editor = () => node.querySelector<SVGSVGElement>('.pdf-ws-polygon-editor')!;
const button = (key: string) => {
  const label = tr(key), found = [...node.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent === label || b.getAttribute('aria-label') === label);
  expect(found, label).toBeTruthy();
  return found!;
};
const click = (key: string) => act(async () => button(key).click());
// Zoom is 1.5, so 15 screen pixels are 10 points on the page.
const mouse = (type: string, x: number, y: number, target: Element) => act(async () => { target.dispatchEvent(new MouseEvent(type, { clientX: x * 1.5, clientY: y * 1.5, bubbles: true })); });
const point = (x: number, y: number) => mouse('click', x, y, node.querySelectorAll('canvas')[1]);
const key = (name: string, more: KeyboardEventInit = {}) => act(async () => { node.querySelector('.pdf-ws-scroll')!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more })); });
const command = (id: string, params: unknown = {}) => act(async () => run(id, params));

function Workspace() { useQuantityLinkSync(); return <PdfViewer />; }
async function mount() {
  await act(async () => root.render(<Workspace />));
  await vi.waitFor(async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); }); expect(button('pdf.next')).not.toBeDisabled(); });
}
async function count(...marks: [number, number][]) {
  await click('pdf.marks.tool');
  for (const [x, y] of marks) await point(x, y);
  await key('Enter');
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  store().addDocument({ id: crypto.randomUUID(), items: createDefaultItems() });
  row = store().addItem(store().addChapter(null));
  store().setSchedule({ pdfWorkspace: { version: 1, activeSourceId: 'pdf', sources: [{ id: 'pdf', fileName: 'Plan.pdf', dataBase64: 'JVBERi0=', pageScales: {}, measurements: [] }] } });
  useAppStore.setState({ undoStack: [], redoStack: [] });
  numbers = []; turns = [];
  const context = new Proxy({}, { set: () => true, get: (_, name) => (...args: unknown[]) => {
    if (name === 'clearRect') { numbers = []; turns = []; }
    if (name === 'fillText') numbers.push(String(args[0]));
    if (name === 'rotate') turns.push(Number(args[0]));
  } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => {
    const turned = ['90', '270'].includes(node.querySelector('.pdf-ws-paper')?.getAttribute('data-rotation') ?? '');
    const width = turned ? 1200 : 900, height = turned ? 900 : 1200;
    return { left: 0, top: 0, right: width, bottom: height, width, height, x: 0, y: 0, toJSON: () => ({}) };
  });
  vi.spyOn(window, 'prompt').mockReturnValue('5');
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

describe('placing marks', () => {
  it('counts the clicks on a page without a scale, and shows the number in the list', async () => {
    await mount();
    expect(button('pdf.length')).toBeDisabled();
    await click('pdf.marks.tool');
    expect(hint()).toContain(tr('pdf.marks.hint'));
    await point(10, 10); await point(50, 10); await point(90, 10);
    expect(numbers).toEqual(['1', '2', '3']);
    expect(hint()).toContain('Counted: 3');
    await key('Enter');
    expect(source().measurements).toEqual([{ id: only().id, label: 'Count 1', type: 'count', page: 1, value: 3, mmPerPoint: null, origin: 'open-calc-studio', points: [{ x: 10, y: 10 }, { x: 50, y: 10 }, { x: 90, y: 10 }] }]);
    expect(node.querySelector('.pdf-ws-row-value')?.textContent).toBe('3 pcs');
  });

  it('a double click on the last item counts it once and finishes', async () => {
    await mount();
    await click('pdf.marks.tool');
    await point(10, 10); await point(50, 10); await point(51, 10);
    await mouse('dblclick', 51, 10, node.querySelectorAll('canvas')[1]);
    expect(only()).toMatchObject({ value: 2 });
    expect(only().points).toHaveLength(2);
  });

  it('dragging moves the drawing and places nothing, while a click still does', async () => {
    await mount();
    const paper = node.querySelectorAll('canvas')[1], scroll = node.querySelector('.pdf-ws-scroll')!;
    const press = (type: string, x: number, y: number) => act(async () => { paper.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, buttons: 1, bubbles: true })); });
    await click('pdf.marks.tool');
    scroll.scrollLeft = 100; scroll.scrollTop = 100;
    await press('pointerdown', 200, 200); await press('pointermove', 160, 170); await press('click', 160, 170);
    expect([scroll.scrollLeft, scroll.scrollTop]).toEqual([140, 130]);
    expect(numbers).toEqual([]);
    await press('pointerdown', 200, 200); await press('pointermove', 202, 201); await press('click', 202, 201);
    expect(numbers).toEqual(['1']);
  });

  it('two items close together stay two, also with snapping on', async () => {
    await mount();
    await count([10, 10], [14, 10]);
    expect(only().points).toEqual([{ x: 10, y: 10 }, { x: 14, y: 10 }]);
  });

  it('Escape cancels; Ctrl+Z takes the last mark back and leaves the estimate alone', async () => {
    await mount();
    store().pushHistory(store().items, 'an earlier step');
    await click('pdf.marks.tool');
    await point(10, 10); await point(50, 10);
    await key('z', { ctrlKey: true });
    expect(numbers).toEqual(['1']);
    expect(store().undoStack).toHaveLength(1);
    await key('Escape');
    expect(source().measurements).toEqual([]);
    expect(numbers).toEqual([]);
  });

  it('a mark has room for its number', () => {
    expect([1, 10, 100, 1000].map(countMarkRadius)).toEqual([8, 10, 13, 16]);
  });
});

describe('scale and page', () => {
  it('calibrating, and calibrating again, changes a length but not a count', async () => {
    await mount();
    await count([10, 10], [50, 10], [90, 10]);
    const before = only();
    await click('pdf.calibrate'); await point(0, 0); await point(100, 0); await key('Enter');
    expect(source().pageScales['1']).toBe(50);
    await click('pdf.length'); await point(0, 200); await point(100, 200); await key('Enter');
    expect(source().measurements[1].value).toBeCloseTo(5);
    vi.mocked(window.prompt).mockReturnValue('10');
    await click('pdf.calibrate'); await point(0, 0); await point(100, 0); await key('Enter');
    expect(source().measurements[1].value).toBeCloseTo(10);
    expect(only()).toEqual(before);
  });

  it('on a turned page the marks stay in place and the numbers upright', async () => {
    await mount();
    await count([10, 10], [50, 10]);
    const before = only();
    await click('pdf.shape.rotate');
    expect(only()).toEqual(before);
    expect(numbers).toEqual(['1', '2']);
    expect(turns).toHaveLength(2);
    for (const turn of turns) expect(turn).toBeCloseTo(-Math.PI / 2);
    await click('pdf.shape.editPoints');
    expect(editor().querySelector('text')?.getAttribute('transform')).toBe('rotate(-90 10 10)');
    // Counting on the turned page: 100 from its right edge and 20 down is 20 across and 100 down on the paper.
    await key('Escape');
    await count([700, 20]);
    expect(source().measurements[1].points).toEqual([{ x: 20, y: 100 }]);
  });
});

describe('editing and undo', () => {
  const link = () => act(async () => applyQuantityLink(row, { source: 'pdf', measurementId: only().id, kind: 'count' }, only().value, 'link'));

  it('marks are moved, added and removed later, and the linked row follows', async () => {
    await mount();
    await count([10, 10], [50, 10], [90, 10]);
    await link();
    expect(item()).toMatchObject({ quantity: 3, unit: 'st' });
    expect(getQuantityOrigin(item(), store())).toMatchObject({ status: 'linked', unit: 'st', unitMismatch: false, formula: 'count(PDF points)' });
    await click('pdf.shape.editPoints');
    expect([...editor().querySelectorAll('text')].map(text => text.textContent)).toEqual(['1', '2', '3']);
    expect(editor().querySelector('polyline, polygon')).toBeNull();
    // Drag the first one, drop the second one, add two; the second click on the same spot does not count.
    await mouse('pointerdown', 10, 10, editor().querySelector('[data-vertex="0"]')!);
    await mouse('pointermove', 20, 300, editor()); await mouse('pointerup', 20, 300, editor());
    await mouse('pointerdown', 50, 10, editor().querySelector('[data-vertex="1"]')!); await mouse('pointerup', 50, 10, editor());
    await key('Delete');
    expect(hint()).toContain('Count 1: 2 pcs');
    await click('pdf.shape.addPoint');
    expect(hint()).toContain(tr('pdf.marks.addHint'));
    await mouse('pointerdown', 200, 200, editor()); await mouse('pointerdown', 201, 200, editor()); await mouse('pointerdown', 250, 200, editor());
    await key('Enter');
    expect(only()).toMatchObject({ value: 4, mmPerPoint: null, points: [{ x: 20, y: 300 }, { x: 90, y: 10 }, { x: 200, y: 200 }, { x: 250, y: 200 }] });
    expect(item().quantity).toBe(4);
  });

  it('undo and redo take the marks and the linked row along', async () => {
    await mount();
    await count([10, 10], [50, 10], [90, 10]);
    const before = only();
    await link();
    await click('pdf.shape.editPoints');
    await mouse('pointerdown', 50, 10, editor().querySelector('[data-vertex="1"]')!); await mouse('pointerup', 50, 10, editor());
    await key('Delete'); await key('Enter');
    expect(item().quantity).toBe(2);
    await command('edit.undo');
    expect(only()).toEqual(before);
    expect(item().quantity).toBe(3);
    await command('edit.redo');
    expect(only().points).toHaveLength(2);
    expect(item().quantity).toBe(2);
    for (let i = 0; i < 3; i++) await command('edit.undo');
    expect(source().measurements).toEqual([]);
    expect(item().quantityLink ?? null).toBeNull();
  });

  it('undoing a removal brings back only that count, at its place', async () => {
    await mount();
    await count([10, 10], [50, 10]);
    await count([10, 90]);
    const [first, second] = source().measurements;
    await click('remove');
    expect(source().measurements).toEqual([second]);
    const drawing = source();
    // A drawing added since then has no undo step of its own and has to stay.
    await act(async () => store().setSchedule({ pdfWorkspace: { version: 1, activeSourceId: 'pdf', sources: [drawing, { ...drawing, id: 'other', measurements: [] }] } }));
    await command('edit.undo');
    expect(source().measurements).toEqual([first, second]);
    expect(store().schedule.pdfWorkspace!.sources.map(entry => entry.id)).toEqual(['pdf', 'other']);
  });

  it('a length that comes back by undo has the scale the page has now', async () => {
    await mount();
    await click('pdf.calibrate'); await point(0, 0); await point(100, 0); await key('Enter');
    await click('pdf.length'); await point(0, 200); await point(100, 200); await key('Enter');
    await click('remove');
    vi.mocked(window.prompt).mockReturnValue('10');
    await click('pdf.calibrate'); await point(0, 0); await point(100, 0); await key('Enter');
    await command('edit.undo');
    expect(only()).toMatchObject({ value: 10, mmPerPoint: 100 });
  });

  it('the last mark cannot be taken out; the whole count can be removed', async () => {
    await mount();
    await count([10, 10]);
    await click('pdf.shape.editPoints');
    await mouse('pointerdown', 10, 10, editor().querySelector('[data-vertex="0"]')!); await mouse('pointerup', 10, 10, editor());
    expect(button('pdf.shape.removePoint')).toBeDisabled();
    await key('Delete');
    expect(editor().querySelectorAll('text')).toHaveLength(1);
  });
});

describe('commands', () => {
  it('drawing.measure counts points on a page without a scale, and a row takes the number over', async () => {
    const measured = await run('drawing.measure', { id: 'pdf', page: 1, kind: 'count', points: [{ x: 1, y: 1 }, { x: 9, y: 1 }] });
    expect(measured).toMatchObject({ name: 'Count 1', kind: 'count', value: 2, unit: 'st' });
    expect(only().mmPerPoint).toBeNull();
    await run('quantity.linkMeasurement', { rowId: row, drawingId: 'pdf', measurementId: measured.id });
    expect(item()).toMatchObject({ quantity: 2, unit: 'st', quantityLink: { kind: 'count' } });
    expect((await run('drawing.calibrate', { id: 'pdf', page: 1, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], meters: 5 })).measurements).toEqual([measured]);
    expect(await refused('drawing.measure', { id: 'pdf', page: 1, kind: 'count', points: [] })).toContain('points');
  });

  it('making and removing a measurement is one undo step each, also when a row follows it', async () => {
    const steps = () => store().undoStack.length;
    const measure = (kind: 'count' | 'length', ...xs: number[]) => run('drawing.measure', { id: 'pdf', page: 1, kind, points: xs.map(x => ({ x, y: 1 })) });
    await measure('count', 1, 9);
    expect(steps()).toBe(1);
    await run('edit.undo');
    expect(source().measurements).toEqual([]);
    // 100 points on the paper are 5 m. A row with the total of all lengths changes together with every length.
    await run('drawing.calibrate', { id: 'pdf', page: 1, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], meters: 5 });
    const first = await measure('length', 0, 40);
    applyQuantityLink(row, { source: 'pdf', measurementId: '', kind: 'sum-length' }, 2, 'link');
    const before = steps();
    const second = await measure('length', 0, 60);
    expect(steps()).toBe(before + 1);
    expect(item().quantity).toBeCloseTo(5);
    await run('edit.undo');
    expect(source().measurements.map(m => m.id)).toEqual([first.id]);
    expect(item().quantity).toBeCloseTo(2);
    await run('edit.redo');
    expect(source().measurements.map(m => m.id)).toEqual([first.id, second.id]);
    expect(item().quantity).toBeCloseTo(5);
    await run('drawing.removeMeasurement', { id: 'pdf', measurementId: first.id });
    expect(steps()).toBe(before + 2);
    expect(item().quantity).toBeCloseTo(3);
    await run('edit.undo');
    expect(source().measurements.map(m => m.id)).toEqual([first.id, second.id]);
    expect(item().quantity).toBeCloseTo(5);
    expect(steps()).toBe(before + 1);
  });
});

describe('saving', () => {
  const count: SavedPdfMeasurement = { id: 'm-count', label: 'Count 1', type: 'count', page: 1, value: 3, mmPerPoint: null, origin: 'open-calc-studio', points: [{ x: 1.5, y: 2 }, { x: 30, y: 2 }, { x: 60, y: 2 }] };
  function project(): ProjectFile {
    const file = fullProject();
    file.schedule.pdfWorkspace!.sources[0].measurements.push(structuredClone(count));
    Object.assign(file.items.find(entry => entry.rowType === 'begrotingspost')!, { quantity: 3, unit: 'st', measurementLines: undefined, quantityLink: { source: 'pdf', measurementId: count.id, kind: 'count' } });
    return file;
  }

  it.each(['plan.ifcCalc', 'plan.ocs', 'plan.ifcx'])('%s: the count, its marks and the link are the same after reopening', name => {
    const back = deserializeProject(fileContentFor(name, JSON.stringify(project())));
    expect(back.schedule.pdfWorkspace!.sources[0].measurements.slice(-1)).toEqual([count]);
    const linked = back.items.find(entry => entry.quantityLink?.source === 'pdf' && entry.quantityLink.measurementId === count.id)!;
    expect(linked).toMatchObject({ quantity: 3, unit: 'st', quantityLink: { source: 'pdf', kind: 'count' } });
    expect(createPdfQuantityResolver(back.schedule.pdfWorkspace).resolve({ source: 'pdf', measurementId: count.id, kind: 'count' })).toBe(3);
  });

  it('the .ifcx matches the schema of Calc', () => {
    expect(validateIfcx(JSON.parse(fileContentFor('plan.ifcx', JSON.stringify(project()))).data, { ...SHARED_SCHEMAS, ...calcSchemas() })).toEqual([]);
  });
});

it('a count needs at least one valid mark', () => {
  expect(measurePoints([{ x: 0, y: 0 }], 'count', 0)).toBe(1);
  expect(() => measurePoints([], 'count', 100)).toThrow();
  expect(() => measurePoints([{ x: NaN, y: 0 }], 'count', 100)).toThrow();
});
