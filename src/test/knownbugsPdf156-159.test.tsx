import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PdfViewer } from '@/components/viewers/PdfViewer';
import { measurePoints, remeasure } from '@/services/pdf/pdfWorkspace';
import { useAppStore } from '@/state/appStore';
import i18next from '@/i18n/config';
import type { SavedPdfMeasurement } from '@/types/pdfWorkspace';

vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: { workerSrc: '' }, getDocument: () => ({ promise: Promise.resolve({ numPages: 3, getPage: async () => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }), render: () => ({ promise: Promise.resolve(), cancel: () => {} }) }) }), destroy: async () => {} }) }));

const initial = useAppStore.getState();
let root: Root, node: HTMLDivElement;
const tr = (key: string) => i18next.t('workspace.' + key, { defaultValue: i18next.t(key) });
const named = (label: string) => [...node.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent === label || b.getAttribute('aria-label') === label);
const workspace = () => useAppStore.getState().schedule.pdfWorkspace!;
async function settle() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); }); }
async function click(key: string) { const b = named(tr(key)); expect(b, key).toBeTruthy(); await act(async () => b!.click()); }
async function mount() {
  await act(async () => root.render(<PdfViewer />));
  await vi.waitFor(async () => { await settle(); expect(named(tr('pdf.next'))).not.toBeDisabled(); });
}
async function point(x: number, y: number) { const overlay = node.querySelectorAll('canvas')[1]; await act(async () => overlay.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true }))); }

function setup(measurements: SavedPdfMeasurement[] = []) {
  const s = useAppStore.getState();
  s.addDocument({ id: 'pdf-kb', items: [] });
  s.setSchedule({ pdfWorkspace: { version: 1, activeSourceId: 'pdf', sources: [{ id: 'pdf', fileName: 'Synthetic.pdf', dataBase64: 'JVBERi0=', pageScales: { '1': 1000, '3': 500 }, measurements }] } });
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  const context = { setTransform: () => {}, clearRect: () => {}, beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, closePath: () => {}, fill: () => {}, stroke: () => {}, arc: () => {} };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLCanvasElement) { return { left: 0, top: 0, right: this.width, bottom: this.height, width: this.width, height: this.height, x: 0, y: 0, toJSON: () => ({}) }; });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

describe('knownbug 156: meetlabels herhalen zich niet na een verwijdering', () => {
  it('na het verwijderen van Length 1 heet de volgende meting Length 3, niet nog eens Length 2', async () => {
    const length2: SavedPdfMeasurement = { id: 'pdf:calc:2', label: `${tr('pdf.length')} 2`, type: 'length', page: 1, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], mmPerPoint: 1000, value: 1, origin: 'open-calc-studio' };
    setup([length2]);
    await mount();
    await click('pdf.length'); await point(0, 0); await point(150, 0); await click('pdf.finish');
    const labels = workspace().sources[0].measurements.map(m => m.label);
    expect(labels).toEqual([`${tr('pdf.length')} 2`, `${tr('pdf.length')} 3`]);
  });
});

describe('knownbug 158: onafgemaakte punten gaan niet mee naar een andere pagina', () => {
  it('een paginawissel via de store (Open source) wist de geplaatste punten', async () => {
    setup();
    await mount();
    await click('pdf.length'); await point(0, 0); await point(150, 0);
    expect(named(tr('pdf.finish'))).toBeTruthy();
    await act(async () => useAppStore.setState({ pdfPage: 3 })); await settle();
    // Geen afrondknop meer: de punten van pagina 1 zijn weg en kunnen niet als meting op pagina 3 landen.
    expect(named(tr('pdf.finish'))).toBeUndefined();
    expect(workspace().sources[0].measurements).toHaveLength(0);
  });
});

describe('knownbug 157: het PDF-tabblad verlaten en terugkomen houdt de pagina', () => {
  it('na opnieuw mounten (tabblad terug) staat de viewer nog op pagina 3', async () => {
    setup();
    await mount();
    await click('pdf.next'); await click('pdf.next');
    expect(useAppStore.getState().pdfPage).toBe(3);
    await act(async () => root.unmount());
    root = createRoot(node);
    await act(async () => root.render(<PdfViewer />));
    // Geladen = de paginateller toont het aantal pagina's (op pagina 3 van 3 is Volgende uit).
    await vi.waitFor(async () => { await settle(); expect(node.querySelector('.pdf-ws-readout:not(.pdf-ws-readout--zoom)')?.textContent).toBe('3 / 3'); });
    expect(useAppStore.getState().pdfPage).toBe(3);
  });

  const leave = async () => { await act(async () => root.unmount()); root = createRoot(node); };
  const back = async () => {
    await act(async () => root.render(<PdfViewer />));
    await vi.waitFor(async () => { await settle(); expect(named(tr('pdf.next'))).not.toBeDisabled(); });
  };

  it('geplaatste punten wachten tot je terugkomt en worden dan gewoon een meting', async () => {
    setup();
    await mount();
    await click('pdf.length'); await point(0, 0); await point(150, 0);
    const saved = JSON.stringify(useAppStore.getState().schedule);
    await leave();
    expect(JSON.stringify(useAppStore.getState().schedule)).toBe(saved); // niet in de begroting
    await back();
    expect(useAppStore.getState().pdfTool).toBe('length');
    await point(150, 300); await click('pdf.finish');
    expect(workspace().sources[0].measurements.map(m => m.points)).toEqual([[{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 200 }]]);
    // Klaar: daarna komt er niets meer terug.
    await leave(); await back();
    expect(named(tr('pdf.finish'))).toBeUndefined();
    expect(useAppStore.getState().pdfTool).toBe('pan');
  });

  it('is er intussen een andere pagina gekozen, dan komen de punten niet terug', async () => {
    setup();
    await mount();
    await click('pdf.length'); await point(0, 0); await point(150, 0);
    await leave();
    await act(async () => useAppStore.setState({ pdfPage: 2 }));
    await back();
    expect(named(tr('pdf.finish'))).toBeUndefined();
  });

  it('teruggekomen en afgemaakte punten komen niet nog eens terug via een andere tekening', async () => {
    setup();
    const open = (id: string) => act(async () => { const s = useAppStore.getState(); const w = s.schedule.pdfWorkspace!; s.setSchedule({ pdfWorkspace: { ...w, activeSourceId: id, sources: w.sources.length > 1 ? w.sources : [...w.sources, { ...w.sources[0], id: 'pdf2', fileName: 'Tweede.pdf', measurements: [] }] } }); });
    await mount();
    await click('pdf.length'); await point(0, 0); await point(150, 0);
    await leave(); await back();
    await click('pdf.finish');
    expect(workspace().sources[0].measurements).toHaveLength(1);
    await open('pdf2'); await settle();
    await leave();
    await open('pdf');
    await back();
    expect(named(tr('pdf.finish'))).toBeUndefined();
    expect(useAppStore.getState().pdfTool).toBe('pan');
  });

  it('een andere tekening begint wel weer op pagina 1', async () => {
    setup();
    await mount();
    await click('pdf.next');
    await act(async () => { const s = useAppStore.getState(); const w = s.schedule.pdfWorkspace!; s.setSchedule({ pdfWorkspace: { ...w, activeSourceId: 'pdf2', sources: [...w.sources, { ...w.sources[0], id: 'pdf2', fileName: 'Tweede.pdf' }] } }); });
    await vi.waitFor(async () => { await settle(); expect(named(tr('pdf.next'))).not.toBeDisabled(); });
    expect(useAppStore.getState().pdfPage).toBe(1);
  });
});

describe('knownbug 159: zichzelf kruisende oppervlaktepolygoon', () => {
  it('een vlinderdas (kruisende randen) wordt geweigerd in plaats van oppervlakte 0', () => {
    expect(() => measurePoints([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }], 'area', 1000)).toThrow();
  });
  it('een gewone (ook concave) polygoon meet nog steeds', () => {
    expect(measurePoints([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], 'area', 1000)).toBeCloseTo(100);
    // L-vorm: 10x10 min 5x5 = 75
    expect(measurePoints([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 10 }, { x: 0, y: 10 }], 'area', 1000)).toBeCloseTo(75);
  });
  it('een oudere opgeslagen kruisende meting blokkeert opnieuw kalibreren niet', () => {
    const bowtie: SavedPdfMeasurement = { id: 'old', label: 'Area 1', type: 'area', page: 1, points: [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }], mmPerPoint: 1000, value: 4, origin: 'open-calc-studio' };
    expect(remeasure(bowtie, 2000)).toBeCloseTo(16);
    expect(remeasure({ ...bowtie, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }] }, 2000)).toBeCloseTo(400);
  });
  it('een dubbelklik op een hoek (twee gelijke punten na elkaar) meet gewoon', () => {
    expect(measurePoints([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], 'area', 1000)).toBeCloseTo(100);
    expect(measurePoints([{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300.4, y: 0.3 }, { x: 300, y: 200 }, { x: 0, y: 200 }], 'area', 1000)).toBeCloseTo(60000, -2);
  });
  it('de vorm sluiten door weer op (of vlak naast) het eerste hoekpunt te klikken meet gewoon', () => {
    expect(measurePoints([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 }], 'area', 1000)).toBeCloseTo(100);
    expect(measurePoints([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 0.3, y: -0.2 }], 'area', 1000)).toBeCloseTo(100);
    expect(measurePoints([{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 200 }, { x: 0, y: 200 }, { x: 1.2, y: -0.8 }], 'area', 1000)).toBeCloseTo(60000, -2);
  });
  it('alleen dubbele punten (minder dan drie echte hoeken) worden geweigerd', () => {
    expect(() => measurePoints([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }], 'area', 1000)).toThrow();
  });
  it('een echte kruising blijft geweigerd, ook met een dubbelklik erin', () => {
    expect(() => measurePoints([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }], 'area', 1000)).toThrow(/crosses itself|kruist/i);
  });
  it('drie punten op één lijn (oppervlakte 0) worden geweigerd', () => {
    expect(() => measurePoints([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }], 'area', 1000)).toThrow();
  });
});
