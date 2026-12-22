import { readFileSync, readdirSync, statSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { deserializeProject } from '@/services/file/fileService';
import { openProjectJson } from '@/services/file/openProject';
import { serializeDocument } from '@/services/file/documentSnapshot';
import { openHostedFile, saveHostedFile } from '@/services/file/hostFileActions';
import { toIfcxPath } from '@/services/file/ownFormat';
import { fileToWrite, withIfcxSource } from '@/services/ifcx/ifcxFile';
import { lostFields } from '@/services/ifcx/lostFields';
import { getGrandTotal } from '@/services/calculation/calculator';
import { convertToIfcx } from '@/lib/converters';
import type { ProjectFile } from '@/types/costModel';
import { fullProject } from './helpers/fullProject';

/** #244: `.ifcx` is het enige eigen formaat. Oudere begrotingen gaan open en komen compleet in een nieuw bestand. */

const LEGACY = 'test/fixtures/legacy/voorbeeld.ifcCalc';
const store = () => useAppStore.getState();
const active = () => store().documents.find((doc) => doc.id === store().activeDocumentId)!;
const save = (path: string) => fileToWrite(path, withIfcxSource(serializeDocument(store(), active()), active().ifcxSource)).content;
beforeEach(() => useAppStore.setState({ documents: [], activeDocumentId: '', items: [], subSheets: [], snapshots: [] }));

describe('een oudere begroting', () => {
  const files = [LEGACY, 'test/fixtures/legacy/sample-en.ifcCalc', 'test/fixtures/legacy/sample-pt.ifcCalc',
    ...readdirSync('test/fixtures/import-formats').filter((name) => name.endsWith('.ifcCalc')).map((name) => `test/fixtures/import-formats/${name}`)];

  it.each(files)('%s: openen, opslaan als .ifcx en opnieuw openen houdt alles', (file) => {
    const before = readFileSync(file);
    openProjectJson(before.toString('utf8'), 'a', `C:/w/a.ifcCalc`);
    // Het pad is alleen nog het voorstel voor de map en de naam.
    expect(toIfcxPath(active().filePath, active().fileName)).toBe('C:/w/a.ifcx');
    const opened = JSON.parse(serializeDocument(store(), active())) as ProjectFile;
    const total = getGrandTotal(opened.items);
    const text = save('C:/w/a.ifcx');
    expect(Array.isArray(JSON.parse(text).data)).toBe(true);
    const { ifcxSource: _source, ...back } = deserializeProject(text);
    expect(lostFields(opened, back)).toEqual([]);
    openProjectJson(text, 'a', 'C:/w/a.ifcx');
    expect(getGrandTotal(store().items)).toBe(total);
    // Daarna is het een gewoon .ifcx-bestand: zonder wijziging dezelfde bytes.
    expect(save('C:/w/a.ifcx')).toBe(text);
    expect(readFileSync(file).equals(before)).toBe(true);
  });

  it.each(['a.ifcCalc', 'a.IFCCALC', 'a.ocs', 'a.OCS', 'a.json', 'a.ifcx.ocs', 'a'])('schrijft nooit naar %s', (path) => {
    expect(() => fileToWrite(path, readFileSync(LEGACY, 'utf8'))).toThrow('.ifcx');
  });

  it('de omzetter maakt van een ouder bestand een compleet .ifcx-bestand', () => {
    const old = JSON.stringify(fullProject());
    const { data, fileName } = convertToIfcx(old, 'Raming.OCS');
    expect(fileName).toBe('Raming.ifcx');
    expect(lostFields(deserializeProject(old), deserializeProject(new TextDecoder().decode(data)))).toEqual([]);
  });

  it('een ouder bestand dat .ifcx heet, wordt niet op zijn plek vervangen', () => {
    openProjectJson(readFileSync(LEGACY, 'utf8'), 'a', 'C:/w/a.ifcx');
    expect(active().filePath).toBeNull();
  });

  it('onbekende IFCX-gegevens die in een ouder bestand meegingen, komen terug', () => {
    openProjectJson(readFileSync('src/test/fixtures/shared.ifcx', 'utf8'), 'a', 'C:/w/a.ifcx');
    const former = withIfcxSource(serializeDocument(store(), active()), active().ifcxSource);
    openProjectJson(former, 'a', 'C:/w/a.ocs');
    const paths = (text: string) => (JSON.parse(text).data as { path: string }[]).map((node) => node.path);
    expect(paths(save('C:/w/a.ifcx'))).toEqual(expect.arrayContaining(paths(readFileSync('src/test/fixtures/shared.ifcx', 'utf8'))));
  });
});

describe('dreigend verlies houdt opslaan tegen', () => {
  const change = (edit: (project: any) => void) => { const project = fullProject() as any; edit(project); return JSON.stringify(project); };

  it('een volledige begroting gaat door', () => {
    expect(() => fileToWrite('a.ifcx', JSON.stringify(fullProject()))).not.toThrow();
  });
  it.each([
    ['een onbekend veld op een regel', (p: any) => { p.items[0].eigenVeld = 'x'; }, 'items.eigenVeld'],
    ['een onbekend veld op de begroting', (p: any) => { p.schedule.eigenVeld = 1; }, 'schedule.eigenVeld'],
    ['een getal met tekst erin', (p: any) => { p.items.find((i: any) => i.rowType === 'begrotingspost').quantity = '12 st'; }, 'items.quantity'],
    ['een onbekende keuze', (p: any) => { p.items.find((i: any) => i.rowType === 'regel').resourceType = 'robot'; }, 'items.resourceType'],
    ['een onbekend veld in een versie', (p: any) => { p.snapshots[0].items[0].eigenVeld = 'x'; }, 'snapshots.items.eigenVeld'],
  ])('%s', (_name, edit, field) => {
    expect(() => fileToWrite('a.ifcx', change(edit))).toThrow(field);
    // Ook als er al een .ifcx-bestand is.
    const { ifcxSource } = fileToWrite('a.ifcx', JSON.stringify(fullProject()));
    expect(() => fileToWrite('a.ifcx', withIfcxSource(change(edit), ifcxSource))).toThrow(field);
  });
  it('de melding noemt de regel', () => {
    const post = fullProject().items.find((item) => item.rowType === 'begrotingspost')!;
    expect(() => fileToWrite('a.ifcx', change((p) => { p.items.find((i: any) => i.id === post.id).eigenVeld = 1; })))
      .toThrow(`items.eigenVeld (${`${post.code} ${post.description}`.trim().slice(0, 60)})`);
  });
  it('dezelfde waarde in een ander type is geen verlies en wordt goed gezet', () => {
    const text = fileToWrite('a.ifcx', change((p) => {
      const post = p.items.find((i: any) => i.rowType === 'begrotingspost'), rule = p.items.find((i: any) => i.rowType === 'regel');
      Object.assign(post, { quantity: '12', code: 12 });
      rule.resourceType = 'material';
      rule.history = [{ field: 'resourceType', oldValue: 'material', newValue: 'materiaal', timestamp: '2026-12-22T10:00:00Z', user: 'x' }];
      p.schedule.projectNumber = 2026;
    })).content;
    const back = deserializeProject(text);
    expect(back.items.find((i) => i.rowType === 'begrotingspost')).toMatchObject({ quantity: 12, code: '12' });
    expect(back.items.find((i) => i.rowType === 'regel')!.resourceType).toBe('materiaal');
    expect(back.schedule.projectNumber).toBe('2026');
  });
  it('de bedrijfsgegevens die alleen via MCP bestaan, blijven', () => {
    const extra = { kvk: '12345678', btw: 'NL001', iban: 'NL02' };
    const text = fileToWrite('a.ifcx', change((p) => Object.assign(p.companyInfo, extra))).content;
    expect(deserializeProject(text).companyInfo).toMatchObject(extra);
  });
  it('een ouder bestand houdt wat Calc niet toont, of meldt dat het er niet in past', () => {
    const article = { id: 'los', code: 'L1', description: 'Los artikel', unit: 'st', resourceType: 'materiaal', defaultUnitPrice: 3, category: '' };
    const sheet = { id: 'oud-blad', name: 'Oud', columns: 2, rows: 2, cells: { A1: { value: '1' } } };
    openProjectJson(change((p) => { p.resourceLibrary.push(article); p.subSheets = [sheet]; }), 'a', 'C:/w/a.ifcCalc');
    const back = deserializeProject(save('C:/w/a.ifcx'));
    expect(back.resourceLibrary).toContainEqual(expect.objectContaining({ id: 'los', defaultUnitPrice: 3 }));
    expect(back.spreadsheets!.sheets.map(({ id }) => id)).toEqual([...fullProject().spreadsheets!.sheets.map(({ id }) => id), 'oud-blad']);
    openProjectJson(change((p) => { p.eigenVeld = 'x'; }), 'b', 'C:/w/b.ifcCalc');
    expect(() => save('C:/w/b.ifcx')).toThrow('eigenVeld');
  });
});

describe('bestanden bij de host', () => {
  const host = (name: string, text: string) => {
    const save = vi.fn(async (_bytes: Uint8Array, options: { name?: string }) => ({ id: 'nieuw', name: options.name!, version: 1 }));
    window.openaecHost = { list: async () => [], versions: async () => [], save, open: async () => ({ id: 'oud', name, version: 7, readOnly: false, bytes: new TextEncoder().encode(text) }) };
    return save;
  };
  it('een oudere begroting krijgt een nieuw bestand; daarna wordt dat bijgewerkt', async () => {
    const saved = host('Raming.ifcCalc', readFileSync(LEGACY, 'utf8'));
    await openHostedFile('oud');
    expect(active().hostFile).toBeUndefined();
    await saveHostedFile(active().id);
    expect(saved.mock.calls[0][1]).toEqual({ name: 'Raming.ifcx' });
    await saveHostedFile(active().id);
    expect(saved.mock.calls[1][1]).toEqual({ name: 'Raming.ifcx', id: 'nieuw', expectedVersion: 1 });
    delete window.openaecHost;
  });
  it('verwijderde versies komen niet terug', async () => {
    const saved = host('Raming.ifcCalc', JSON.stringify(fullProject()));
    await openHostedFile('oud');
    store().setSnapshots([]);
    await saveHostedFile(active().id);
    expect(deserializeProject(new TextDecoder().decode(saved.mock.calls[0][0])).snapshots ?? []).toEqual([]);
    delete window.openaecHost;
  });
  it('een .ifcx gaat zonder wijziging met dezelfde bytes terug', async () => {
    const text = `\uFEFF${readFileSync('public/data/voorbeeld.ifcx', 'utf8')}`;
    const saved = host('Raming.ifcx', text);
    await openHostedFile('oud');
    await saveHostedFile(active().id);
    expect(saved.mock.calls[0][1]).toEqual({ name: 'Raming.ifcx', id: 'oud', expectedVersion: 7 });
    expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(saved.mock.calls[0][0])).toBe(text);
    delete window.openaecHost;
  });
});

/**
 * Bewaking: faalt als code opnieuw een eigen extensie schrijft of aanbiedt.
 * Komt er een schrijfroutine bij, controleer dan wat zij schrijft en zet haar in de lijst.
 */
describe('geen eigen extensies in de broncode', () => {
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const path = `${dir}/${name}`;
    if (statSync(path).isDirectory()) return /^(node_modules|dist|test|locales|samples|target)$/.test(name) ? [] : walk(path);
    return /\.(tsx?|mjs|rs)$/.test(name) && !/\.(test|node-test)\./.test(name) ? [path] : [];
  });
  const sources = new Map(['src', 'mcp-server/src', 'server', 'src-tauri/src', 'scripts', 'packages/embed/example'].flatMap(walk)
    .map((path) => [path, readFileSync(path, 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '')
      // Tests in Rust staan onderaan hetzelfde bestand.
      .replace(/#\[cfg\(test\)\][\s\S]*$/, '')]));

  it('leest genoeg bronbestanden', () => { expect(sources.size).toBeGreaterThan(200); });

  it('de vroegere namen staan alleen waar ze gelezen worden', () => {
    // 'OCS' zonder punt is de afkorting van het programma, bijvoorbeeld in een IFC-kop.
    const names = [/ifccalc/i, /\.ocs(?![-\w])/i, /(?<!format: )['"]ocs['"]/];
    const former = { test: (text: string) => names.some((name) => name.test(text)) };
    const found = [...sources].filter(([, text]) => former.test(text
      .replace(/test\/fixtures\/legacy\/[\w-]+\.ifcCalc/g, '')
      .replace(/convert(To|From)IfcCalc/g, '').replace(/thisFileUsesANewerIfcCalcFormat|newer \.ifcCalc format/g, ''))).map(([path]) => path);
    // generate-test-fixtures maakt de oude bestanden waarmee de import getest wordt.
    expect(found.sort()).toEqual(['scripts/generate-test-fixtures.mjs', 'src/services/file/ownFormat.ts']);
  });

  const WRITER = /\.download ?= |writeTextFile\(|\bwriteFile\(|writeFileSync\(|\bsave\(\{|save_project_atomic|fs::write\(|File::create\(/;
  const writers = () => [...sources].filter(([path, text]) => !path.startsWith('scripts/') && WRITER.test(text));

  it('elke plek die een bestand schrijft, is bekend', () => {
    expect(writers().map(([path]) => path).sort()).toEqual([
      'mcp-server/src/appTools.ts', 'mcp-server/src/index.ts',
      'src-tauri/src/lib.rs', 'src-tauri/src/project_save.rs', 'src-tauri/src/reports/generator.rs', 'src-tauri/src/reports/mod.rs',
      'src-tauri/src/reports/offerte.rs', 'src-tauri/src/wpcalc_export.rs',
      'src/components/backstage/Backstage.tsx', 'src/components/layout/FileTabBar.tsx', 'src/components/recipes/CostRecipeDialog.tsx',
      'src/components/report/IfcPreview.tsx', 'src/components/ribbon/RapportageTab.tsx', 'src/hooks/useFileOperations.ts',
      'src/services/export/bc3Exporter.ts', 'src/services/export/progressReportExporter.ts', 'src/services/export/wpcalcExporter.ts', 'src/services/file/nativeFileService.ts',
      'src/services/importers/dncImporter.ts', 'src/services/mcp/apiExports.ts', 'src/services/mcp/fileCommands.ts',
      'src/services/pricing/ownLibraries.ts', 'src/services/report/reportOutput.ts',
    ]);
  });

  it('een schrijfroutine of dialoog biedt alleen .ifcx en formaten van derden', () => {
    const known = new Set(['ifcx', 'ifc', 'pdf', 'html', 'json', 'csv', 'xls', 'xlsx', 'xml', 'cuf', 'rsx', 'onlv', 'onlb', 'xpwe', 'xc4', 'bc3', 'calc', 'mdb', 'xtb', 'dnc',
      'x81', 'x82', 'x83', 'x84', 'x86', 'x87', 'jpg', 'jpeg', 'png', 'webp']);
    const offered = writers().filter(([path]) => path.startsWith('src/')).flatMap(([path, text]) => [
      ...[...text.matchAll(/extensions: ?\[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((n) => n[1])),
      ...[...text.matchAll(/(?:download ?= |defaultPath:? ?=? )[^;\n]*?\.(\w+)[`'"]/g)].map((m) => m[1]),
    ].filter((ext) => !known.has(ext.toLowerCase())).map((ext) => `${path}: .${ext}`));
    expect(offered).toEqual([]);
  });

  it('de desktopapp koppelt .ifcx, en het vroegere formaat alleen om te openen', () => {
    const { bundle } = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
    const roles = Object.fromEntries(bundle.fileAssociations.flatMap((entry: { ext: string[]; role: string }) => entry.ext.map((ext) => [ext, entry.role])));
    expect(roles).toEqual({ ifcx: 'Editor', ifcCalc: 'Viewer', calc: 'Editor' });
  });
});
