// Issue #45: de afmetingenstaat als rapport. Per post met meetregels de
// regels met hun uitkomst, onder de hoofdstukken erboven; de app rekent de
// uitkomsten uit en stuurt ze mee naar de PDF (Rust) en de HTML-print.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { handleApiExport } from '@/services/mcp/apiExports';
import { buildMeasurementSheet, type MeasurementSheetEntry } from '@/services/measurement/measurementSheet';
import { newMeasurementLine } from '@/services/measurement/measurementLines';
import { generatePrintHtml } from '@/services/print/printService';
import { makeCostItem } from '@/services/importers/core';
import type { CostItem, MeasurementLine } from '@/types/costModel';

const invoke = vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined);
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock('@tauri-apps/api/path', () => ({ tempDir: async () => 'C:/tmp', join: async (...p: string[]) => p.join('/') }));

const s = () => useAppStore.getState();
const initial = useAppStore.getState();

const line = (partial: Partial<MeasurementLine>) => newMeasurementLine(partial);

function sampleItems(): CostItem[] {
  const chapter = makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null });
  const sub = makeCostItem({ id: 'h2', code: '21.1', description: 'Wanden', rowType: 'chapter', depth: 1, parentId: 'h1' });
  const wall = makeCostItem({
    id: 'p1', code: '21.10', description: 'Wand beton', rowType: 'begrotingspost', depth: 2, parentId: 'h2', unit: 'm³', quantity: 13.5,
    measurementLines: [
      line({ description: 'as A', count: 2, length: 10, width: 0.25, height: 3 }),
      line({ description: 'sparing', count: -1, length: 2, width: 0.25, height: 2.5 }),
      line({ description: '', subtotal: 'partial' }),
      line({ description: 'driehoek', count: 1, length: 2, width: 1.25, expression: 'a*b*c/2' }),
    ],
  });
  const noLines = makeCostItem({ id: 'p2', code: '21.20', description: 'Zonder meetregels', rowType: 'begrotingspost', depth: 2, parentId: 'h2', quantity: 4 });
  const other = makeCostItem({ id: 'h3', code: '22', description: 'METSELWERK', rowType: 'chapter', depth: 0, parentId: null });
  const otherPost = makeCostItem({ id: 'p3', code: '22.10', description: 'Zonder', rowType: 'begrotingspost', depth: 1, parentId: 'h3', quantity: 1 });
  return [chapter, sub, wall, noLines, other, otherPost];
}

describe('buildMeasurementSheet', () => {
  it('neemt alleen posten met meetregels, met de hoofdstukken erboven', () => {
    const sheet = buildMeasurementSheet(sampleItems());
    expect(sheet.map((e) => `${e.kind}:${e.code}`)).toEqual(['chapter:21', 'chapter:21.1', 'post:21.10']);
  });

  it('rekent de regels zoals het grid: aftrekpost, tussentotaal en regelformule', () => {
    const post = buildMeasurementSheet(sampleItems())[2] as Extract<MeasurementSheetEntry, { kind: 'post' }>;
    expect(post.lines.map((l) => l.value)).toEqual([15, -1.25, 13.75, 1.25]);
    expect(post.lines[2].subtotal).toBe('partial');
    expect(post.lines[3].expression).toBe('a*b*c/2');
    expect(post.sum).toBe(15);
    // 13,5 in de begroting tegenover 15 uit de regels
    expect(post.quantityMatches).toBe(false);
  });

  it('meldt geen afwijking als de hoeveelheid de som is', () => {
    const items = sampleItems();
    items[2] = { ...items[2], quantity: 15 };
    const post = buildMeasurementSheet(items)[2] as Extract<MeasurementSheetEntry, { kind: 'post' }>;
    expect(post.quantityMatches).toBe(true);
  });

  it('tussentotalen: deel sinds het vorige tussentotaal, cumulatief vanaf het begin', () => {
    const post = makeCostItem({
      id: 'p9', code: '1', description: 'Post', rowType: 'begrotingspost', depth: 0, parentId: null, quantity: 9,
      measurementLines: [
        line({ count: 2 }), line({ count: 3 }), line({ subtotal: 'partial' }),
        line({ count: 4 }), line({ subtotal: 'partial' }), line({ subtotal: 'cumulative' }),
      ],
    });
    const entry = buildMeasurementSheet([post])[0] as Extract<MeasurementSheetEntry, { kind: 'post' }>;
    expect(entry.lines.map((l) => l.value)).toEqual([2, 3, 5, 4, 4, 9]);
    expect(entry.sum).toBe(9);
  });

  it('herhaalt de kop als een post na een subhoofdstuk weer direct onder het hoofdstuk valt', () => {
    const items = sampleItems();
    const direct = makeCostItem({
      id: 'p4', code: '21.90', description: 'Direct onder 21', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm³', quantity: 1,
      measurementLines: [line({ count: 1 })],
    });
    items.splice(4, 0, direct);
    expect(buildMeasurementSheet(items).map((e) => `${e.kind}:${e.code}`))
      .toEqual(['chapter:21', 'chapter:21.1', 'post:21.10', 'chapter:21', 'post:21.90']);
  });

  it('twee posten in hetzelfde hoofdstuk delen één kop', () => {
    const items = sampleItems();
    items[3] = { ...items[3], measurementLines: [line({ count: 4 })] };
    expect(buildMeasurementSheet(items).map((e) => `${e.kind}:${e.code}`))
      .toEqual(['chapter:21', 'chapter:21.1', 'post:21.10', 'post:21.20']);
  });

  it('is leeg zonder meetregels', () => {
    expect(buildMeasurementSheet(sampleItems().filter((i) => i.id !== 'p1'))).toEqual([]);
  });
});

describe('afmetingenstaat als rapport', () => {
  beforeAll(() => {
    const { settings, setSettings } = useAppStore.getState();
    setSettings({ ...settings, reportLocale: 'nl' });
  });

  beforeEach(() => {
    useAppStore.setState(initial, true);
    const { settings, setSettings } = useAppStore.getState();
    setSettings({ ...settings, reportLocale: 'nl' });
    s().addDocument({ id: 'issue-45', items: sampleItems() });
  });

  it('stuurt de uitgerekende afmetingenstaat mee in de PDF-request', async () => {
    invoke.mockClear();
    await handleApiExport('export_pdf_request', { reportView: 'afmetingenstaat', outputPath: 'C:/uit/a.pdf' });
    const call = invoke.mock.calls.find((c) => c[0] === 'generate_pdf_report');
    const request = (call![1] as { request: { reportView: string; measurementSheet: MeasurementSheetEntry[]; labels: Record<string, string> } }).request;
    expect(request.reportView).toBe('afmetingenstaat');
    expect(request.measurementSheet.map((e) => e.kind)).toEqual(['chapter', 'chapter', 'post']);
    expect(request.labels['views.afmetingenstaat']).toBe('Afmetingenstaat');
    expect(request.labels['measurements.result']).toBe('Uitkomst');
  });

  it('andere rapporten krijgen geen afmetingenstaat mee', async () => {
    invoke.mockClear();
    await handleApiExport('export_pdf_request', { reportView: 'hoofdaanneming', outputPath: 'C:/uit/h.pdf' });
    const call = invoke.mock.calls.find((c) => c[0] === 'generate_pdf_report');
    expect((call![1] as { request: { measurementSheet: unknown } }).request.measurementSheet).toBeNull();
  });

  it('de HTML-print toont de meetregels, de som en de afwijking', async () => {
    const html = await generatePrintHtml(s().schedule, s().items, 'afmetingenstaat');
    expect(html).toContain('Afmetingenstaat');
    expect(html).toContain('as A');
    // a*b*c/2 is de standaardvorm driehoek (#132): de naam, niet de formule.
    expect(html).toContain('driehoek <span class="measure-formula">(Driehoek)</span>');
    expect(html).toContain('-1,25');
    expect(html).toContain('13,75');
    expect(html).toContain('15,00');
    expect(html).toContain('Hoeveelheid in de begroting: 13,50');
    expect(html).not.toContain('Zonder meetregels');
  });

  it('laat een post uit een andere variant weg, in de PDF-request en in de print', async () => {
    s().setSchedule({ branchesEnabled: true, activeBranchId: 'main',
      branches: [{ id: 'main', parentId: null, name: 'Main' }, { id: 'alt', parentId: 'main', name: 'Alternative' }] });
    s().updateItem('p1', 'branchId', 'alt');
    invoke.mockClear();
    await handleApiExport('export_pdf_request', { reportView: 'afmetingenstaat', outputPath: 'C:/uit/a.pdf' });
    const call = invoke.mock.calls.find((c) => c[0] === 'generate_pdf_report');
    expect((call![1] as { request: { measurementSheet: MeasurementSheetEntry[] } }).request.measurementSheet).toEqual([]);
    const html = await generatePrintHtml(s().schedule, s().items, 'afmetingenstaat');
    expect(html).not.toContain('Wand beton');
    expect(html).toContain('Deze begroting heeft geen meetregels.');
  });

  it('ontsnapt tekst uit omschrijving en formule in de HTML', async () => {
    const items = sampleItems();
    items[2] = { ...items[2], measurementLines: [line({ description: '<b>x</b> & y', count: 2, expression: 'a<b' })] };
    const html = await generatePrintHtml(s().schedule, items, 'afmetingenstaat');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt; &amp; y');
    expect(html).toContain('[= a&lt;b]');
    expect(html).not.toContain('<b>x</b>');
  });

  it('een standaardvorm (#132) toont zijn naam, een eigen formule de formule', async () => {
    const items = sampleItems();
    items[2] = { ...items[2], measurementLines: [
      line({ description: 'Ronde kolom', count: 2, length: 0.4, height: 3, expression: 'a*p*b*b/4*d' }),
      line({ description: '', count: 1, length: 0.4, height: 3, expression: 'a*p*b*b/4*d' }),
      line({ description: 'Eigen', count: 1, length: 2, expression: 'a*b^2' }),
    ] };
    const post = buildMeasurementSheet(items)[2] as Extract<MeasurementSheetEntry, { kind: 'post' }>;
    expect(post.lines.map((l) => l.shape)).toEqual(['cylinder', 'cylinder', null]);
    const html = await generatePrintHtml(s().schedule, items, 'afmetingenstaat');
    expect(html).toContain('Ronde kolom <span class="measure-formula">(Cilinder)</span>');
    expect(html).not.toContain('[= a*p*b*b/4*d]');
    expect(html).toContain('[= a*b^2]');
  });

  it('"alleen hoofdstuktotalen" laat de posten in de afmetingenstaat staan', async () => {
    s().setSchedule({ reportChapterTotalsOnly: true });
    const html = await generatePrintHtml(s().schedule, s().items, 'afmetingenstaat');
    expect(html).toContain('Wand beton');
  });

  it('zonder meetregels een korte melding', async () => {
    const html = await generatePrintHtml(s().schedule, sampleItems().filter((i) => i.id !== 'p1'), 'afmetingenstaat');
    expect(html).toContain('Deze begroting heeft geen meetregels.');
  });
});
