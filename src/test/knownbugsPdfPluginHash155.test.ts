import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPdfSource, importOpenPdfMeasurements } from '@/services/pdf/pdfWorkspace';

// De meegeleverde plugin is gewone JavaScript buiten src/; vitest draait vanuit de projectwortel.
const pluginUrl = pathToFileURL(path.resolve(process.cwd(), 'integrations', 'open-pdf-studio', 'index.js')).href;
type Plugin = {
  pdfSha256: (file: Blob) => Promise<string>;
  measurementExport: (annotations: unknown[], fileName: string, sourceHash?: string) => Record<string, unknown>;
  activate: (api: unknown) => void;
  deactivate: () => void;
};
const loadPlugin = async (): Promise<Plugin> => await import(/* @vite-ignore */ pluginUrl) as Plugin;

const pdfFile = (text: string, name = 'begane-grond.pdf') => new File([`%PDF-1.7\n${text}\n%%EOF`], name, { type: 'application/pdf' });
const annotations = [
  { id: 'a1', type: 'measureDistance', page: 1, measureValue: 2500, measureUnit: 'mm' },
  { id: 'tekst', type: 'text', page: 1 },
];

afterEach(() => { vi.restoreAllMocks(); });

describe('knownbug 155: de meegeleverde PDF-plugin geeft de hash van de PDF mee', () => {
  it('berekent dezelfde SHA-256 als de PDF-bron in de begroting', async () => {
    const plugin = await loadPlugin();
    const file = pdfFile('tekening revisie B');
    const source = await createPdfSource(file);
    expect(await plugin.pdfSha256(file)).toBe(source.id);
    expect(await plugin.pdfSha256(pdfFile('tekening revisie C'))).not.toBe(source.id);
  });

  it('een export met hash wordt zonder extra bevestiging als geverifieerd geïmporteerd', async () => {
    const plugin = await loadPlugin();
    const file = pdfFile('tekening revisie B');
    const source = await createPdfSource(file);
    const exported = plugin.measurementExport(annotations, file.name, await plugin.pdfSha256(file));
    expect(exported.sourceHash).toBe(source.id);
    const imported = importOpenPdfMeasurements(JSON.parse(JSON.stringify(exported)), source, 1);
    expect(imported).toHaveLength(1);
    expect(imported[0].sourceVerified).toBe(true);
  });

  it('een export van een andere revisie wordt geweigerd', async () => {
    const plugin = await loadPlugin();
    const source = await createPdfSource(pdfFile('tekening revisie B'));
    const other = pdfFile('tekening revisie C');
    const exported = plugin.measurementExport(annotations, other.name, await plugin.pdfSha256(other));
    expect(() => importOpenPdfMeasurements(exported, source, 1)).toThrow();
  });

  it('weigert een hash die geen SHA-256 is', async () => {
    const plugin = await loadPlugin();
    expect(() => plugin.measurementExport(annotations, 'begane-grond.pdf', 'abc')).toThrow();
  });

  it('het paneel vraagt om de opgeslagen PDF en zet de hash in het exportbestand', async () => {
    const plugin = await loadPlugin();
    const blobs: Blob[] = [];
    const urlApi = URL as unknown as { createObjectURL?: (b: Blob) => string; revokeObjectURL?: (u: string) => void };
    const oldCreate = urlApi.createObjectURL, oldRevoke = urlApi.revokeObjectURL;
    urlApi.createObjectURL = (blob: Blob) => { blobs.push(blob); return 'blob:test'; };
    urlApi.revokeObjectURL = () => {};
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      plugin.activate({ getAnnotations: () => annotations, getPageCount: () => 1 });
      const panel = document.body.lastElementChild as HTMLElement;
      const fileInput = panel.querySelector('input[type="file"]') as HTMLInputElement;
      expect(fileInput).toBeTruthy();
      const file = pdfFile('tekening revisie B');
      Object.defineProperty(fileInput, 'files', { value: [file], configurable: true });
      (panel.querySelector('input[type="checkbox"]') as HTMLInputElement).checked = true;
      (panel.querySelector('button') as HTMLButtonElement).click();
      await vi.waitFor(() => expect(blobs).toHaveLength(1));
      const exported = JSON.parse(await blobs[0].text());
      expect(exported.fileName).toBe('begane-grond.pdf');
      expect(exported.sourceHash).toBe((await createPdfSource(file)).id);
      expect(exported.annotations).toHaveLength(1);
    } finally {
      plugin.deactivate();
      urlApi.createObjectURL = oldCreate; urlApi.revokeObjectURL = oldRevoke;
    }
  });
});
