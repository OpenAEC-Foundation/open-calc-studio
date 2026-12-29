/** Measuring on a DXF drawing works like on a PDF (#161): the same tools, list, links and undo, stored with the estimate. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PdfViewer } from '@/components/viewers/PdfViewer';
import { createDefaultItems } from '@/data/defaultBudget';
import { useQuantityLinkSync } from '@/hooks/useQuantityLinkSync';
import i18next from '@/i18n/config';
import { deserializeProject, serializeProject } from '@/services/file/fileService';
import { calcSchemas } from '@/services/ifcx/calcSchema';
import { fileContentFor } from '@/services/ifcx/ifcxFile';
import { dxfPageSize, pointsPerUnit } from '@/services/measurement/dxfPage';
import { createDxfSource } from '@/services/pdf/dxfSource';
import { pdfQuantities } from '@/services/pdf/pdfWorkspace';
import { getQuantityOrigin } from '@/services/quantity/quantityOrigin';
import { applyQuantityLink, openQuantitySource } from '@/services/quantity/quantitySourceActions';
import { useAppStore } from '@/state/appStore';
import { run } from './commandsHelper';
import { dxf, entities, header, sample } from './helpers/dxfSample';
import { SHARED_SCHEMAS, validateIfcx } from './helpers/ifcxValidator';

const getDocument = vi.hoisted(() => vi.fn(() => { throw Error('a DXF needs no pdf.js'); }));
vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: { workerSrc: '' }, getDocument }));

const initial = useAppStore.getState();
let root: Root, node: HTMLDivElement, row: string;
const store = () => useAppStore.getState();
const tr = (key: string) => i18next.t('workspace.' + key, { defaultValue: i18next.t(key) });
const source = () => store().schedule.pdfWorkspace!.sources[0];
const measured = () => source().measurements;
const item = () => store().items.find(entry => entry.id === row)!;
const sheet = () => node.querySelector<SVGSVGElement>('.dxf-sheet')!;
const hint = () => node.querySelector('.pdf-ws-hint')?.textContent ?? '';
const named = (label: string) => {
  const found = [...node.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent === label || b.getAttribute('aria-label') === label);
  expect(found, label).toBeTruthy(); return found!;
};
const click = (label: string, more: MouseEventInit = {}) => act(async () => { named(label).dispatchEvent(new MouseEvent('click', { bubbles: true, ...more })); });
const save = (kind: string) => act(async () => [...node.querySelectorAll<HTMLButtonElement>('.pdf-ws-hint--selection button')].find(b => b.textContent!.startsWith(kind))!.click());
const key = (name: string) => act(async () => { node.querySelector('.pdf-ws-scroll')!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })); });
/** Where a point of the drawing is on screen: the page is shown at its own size. */
const at = (x: number, y: number) => { const frame = source().dxf!, k = pointsPerUnit(frame); return { clientX: (x - frame.left) * k, clientY: (frame.top - y) * k }; };
const mouse = (type: string, x: number, y: number, more: MouseEventInit = {}) => act(async () => { sheet().dispatchEvent(new MouseEvent(type, { ...at(x, y), bubbles: true, ...more })); });
const point = (x: number, y: number, more: MouseEventInit = {}) => mouse('click', x, y, more);
const unit = (meters: number) => act(async () => {
  const select = node.querySelector<HTMLSelectElement>(`select[aria-label="${tr('dxf.unit')}"]`)!; select.value = String(meters); select.dispatchEvent(new Event('change', { bubbles: true }));
});

function Workspace({ format }: { format: 'pdf' | 'dxf' }) { useQuantityLinkSync(); return <PdfViewer key={format} format={format} />; }
const show = (format: 'pdf' | 'dxf') => act(async () => root.render(<Workspace format={format} />));
async function open(text = sample) {
  await show('dxf');
  const input = node.querySelector<HTMLInputElement>('input[type=file]')!;
  expect(input.accept).toBe('.dxf');
  Object.defineProperty(input, 'files', { value: [new File([text], 'floor.dxf')], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await vi.waitFor(async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); }); expect(sheet()).toBeTruthy(); }, { timeout: 5000 });
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  store().addDocument({ id: crypto.randomUUID(), items: createDefaultItems() });
  row = store().addItem(store().addChapter(null));
  useAppStore.setState({ undoStack: [], redoStack: [] });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => {
    const frame = store().schedule.pdfWorkspace?.sources[0]?.dxf, { width, height } = frame ? dxfPageSize(frame) : { width: 0, height: 0 };
    return { left: 0, top: 0, right: width, bottom: height, width, height, x: 0, y: 0, toJSON: () => ({}) };
  });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

it('opens a drawing into the estimate, with the unit of the file as its scale', async () => {
  await open();
  expect(source()).toMatchObject({ fileName: 'floor.dxf', dxf: { width: expect.any(Number) } });
  expect(node.querySelector<HTMLSelectElement>(`select[aria-label="${tr('dxf.unit')}"]`)!.value).toBe('0.001');
  expect(node.querySelector('.pdf-ws-segmented')?.textContent).toBe(['dxf.select', 'pdf.marks.tool', 'pdf.length', 'pdf.area'].map(tr).join(''));
  expect([...node.querySelectorAll('.dxf-layers tbody tr')].find(tr => tr.textContent!.includes('WALLS'))!.textContent).toBe('WALLS27.00');
  expect([...node.querySelectorAll<HTMLOptionElement>('.dxf-unit option')].map(option => option.text)).toEqual(['millimeter', 'centimeter', 'meter', 'inch', 'foot', 'Calibrate…']);
  expect(node.querySelector('.pdf-ws-hint')).toBeNull(); // nothing to do yet, so no bar
  expect(node.querySelector('.dxf-size')!.textContent).toBe('3.10 × 4.10 m');
  expect([...node.querySelectorAll('button')].some(b => b.getAttribute('aria-label') === tr('pdf.calibrate'))).toBe(false);
  // What was left out is said once, and can be closed.
  expect(node.querySelector('.dxf-notice')!.textContent).toContain('were left out');
  await act(async () => node.querySelector<HTMLButtonElement>('.dxf-notice button')!.click());
  expect(node.textContent).not.toContain('were left out');
  expect(getDocument).not.toHaveBeenCalled();
});

it('measures by hand like on a PDF, exactly on the points of the drawing', async () => {
  await open();
  await click(tr('pdf.length'));
  await point(3, 4); // a little off: it snaps to the corner
  expect(sheet().querySelectorAll('.dxf-sheet-measured circle')).toHaveLength(1);
  await point(2997, 5);
  await key('Enter');
  expect(measured()).toHaveLength(1);
  expect(measured()[0]).toMatchObject({ label: 'Length 1', type: 'length', page: 1 });
  expect(measured()[0].value).toBeCloseTo(3);
  // A line, without a dot on each point.
  expect(sheet().querySelectorAll('.dxf-sheet-measured polyline')).toHaveLength(1);
  expect(sheet().querySelectorAll('.dxf-sheet-measured circle')).toHaveLength(0);
  await act(async () => store().undo());
  expect(measured()).toHaveLength(0);
});

it('counts with numbered marks, also without a unit', async () => {
  await open(dxf(...header(0), ...entities, '0', 'EOF'));
  expect(named(tr('pdf.length'))).toBeDisabled();
  expect(hint()).toContain(tr('dxf.unitNeeded'));
  await click(tr('pdf.marks.tool'));
  await point(500, 3000); await point(900, 3000); await mouse('dblclick', 900, 3000);
  expect(measured()[0]).toMatchObject({ label: 'Count 1', type: 'count', value: 2, mmPerPoint: null });
  expect([...sheet().querySelectorAll('.dxf-sheet-mark text')].map(text => text.textContent)).toEqual(['1', '2']);
});

it('keeps chosen shapes as a length that follows the unit, up to the linked row', async () => {
  await open();
  await point(2500, 0); expect(hint()).toContain('1 pcs');
  await point(0, 3500, { ctrlKey: true }); expect(hint()).toContain('2 pcs');
  await save(tr('pdf.length'));
  expect(measured()[0]).toMatchObject({ label: 'WALLS · Length 1', type: 'length', points: [] });
  expect(measured()[0].shapeIds).toHaveLength(2);
  expect(measured()[0].value).toBeCloseTo(7);
  expect(sheet().querySelector('.dxf-sheet-whole')?.getAttribute('d')).toMatch(/^M.*M/);
  await act(async () => applyQuantityLink(row, { source: 'pdf', measurementId: measured()[0].id, kind: 'length' }, measured()[0].value, 'link'));
  await unit(.01);
  expect(measured()[0].value).toBeCloseTo(70);
  expect(item().quantity).toBeCloseTo(70);
  expect(getQuantityOrigin(item(), store()).formula).toContain('DXF shapes');
});

it('counts all blocks of one kind, with a mark on each that can be edited', async () => {
  await open();
  expect(node.querySelector('.dxf-layer-block')).toBeNull(); // only doors on the layer: one row is enough
  await click('DOORS');
  await save(tr('pdf.marks.tool'));
  expect(measured()[0]).toMatchObject({ label: 'DOOR · Count 1', value: 2 });
  expect(measured()[0].points).toHaveLength(2);
  expect(node.querySelector('.pdf-ws-row-edit')).toBeTruthy();
  // On to the row it is for, without looking for the link button first.
  expect(document.body.textContent).toContain(tr('pdf.linkTitle'));
});

it('a hidden layer cannot be chosen, Escape lets go and a drag chooses nothing', async () => {
  await open();
  await click('WALLS'); expect(hint()).toContain('2 pcs');
  await key('Escape'); expect(node.querySelector('.pdf-ws-hint--selection')).toBeNull();
  await click('WALLS');
  await act(async () => node.querySelector<HTMLInputElement>('input[aria-label="Show layer WALLS"]')!.click());
  expect(node.querySelector('.pdf-ws-hint--selection')).toBeNull();
  await point(2500, 0); expect(node.querySelector('.pdf-ws-hint--selection')).toBeNull();
  await act(async () => node.querySelector<HTMLInputElement>('input[aria-label="Show layer WALLS"]')!.click());
  await mouse('pointerdown', 2500, 0, { buttons: 1 }); await mouse('pointermove', 2000, 0, { buttons: 1 }); await point(2000, 0);
  expect(node.querySelector('.pdf-ws-hint--selection')).toBeNull();
  await mouse('pointerdown', 2500, 0, { buttons: 1 }); await point(2500, 0); expect(hint()).toContain('1 pcs');
});

it('keeps PDF and DXF drawings apart, and a link opens the right one', async () => {
  await open();
  await click('WALLS'); await save(tr('pdf.marks.tool'));
  await show('pdf');
  expect([...node.querySelectorAll('select')[0].options].map(option => option.text)).not.toContain('floor.dxf');
  expect(sheet()).toBeNull();
  await act(async () => applyQuantityLink(row, { source: 'pdf', measurementId: measured()[0].id, kind: 'count' }, 2, 'link'));
  await act(async () => { await openQuantitySource(row); });
  expect(store().activeContentTab).toBe('cad');
  expect(pdfQuantities(store().schedule.pdfWorkspace)[0].label).toBe('floor.dxf — WALLS · Count 1');
});

it('is still there after saving, in every kind of file', async () => {
  await open();
  await click('WALLS'); await save(tr('pdf.length'));
  const project = serializeProject(store().schedule, store().items);
  for (const name of ['a.ifcx', 'a.ifcCalc', 'a.ocs']) expect(deserializeProject(fileContentFor(name, project)).schedule.pdfWorkspace!.sources[0], name).toEqual(source());
  expect(validateIfcx(JSON.parse(fileContentFor('a.ifcx', project)).data, { ...SHARED_SCHEMAS, ...calcSchemas() })).toEqual([]);
});

it('takes commands without pdf.js, and refuses what is not a DXF', async () => {
  await show('dxf');
  let id = '';
  await act(async () => { ({ id } = await run('drawing.add', { fileName: 'floor.dxf', dataBase64: btoa(sample) })); });
  const frame = source().dxf!, k = pointsPerUnit(frame), on = (x: number, y: number) => ({ x: (x - frame.left) * k, y: (frame.top - y) * k });
  await act(async () => { await run('drawing.measure', { id, page: 1, kind: 'length', points: [on(0, 0), on(3000, 0)] }); });
  expect(measured()[0].value).toBeCloseTo(3);
  await act(async () => { await run('drawing.show', { id }); });
  expect(store().activeContentTab).toBe('cad');
  expect(getDocument).not.toHaveBeenCalled();
  await expect(createDxfSource(new File(['x'], 'plan.dwg'))).rejects.toThrow('DWG');
  await expect(createDxfSource(new File(['no drawing'], 'x.dxf'))).rejects.toThrow(tr('dxf.unreadable'));
});
