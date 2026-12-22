import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { serializeDocument } from '@/services/file/documentSnapshot';
import { deserializeProject } from '@/services/file/fileService';
import { keepIfcxSource, openProjectInStore, openProjectJson } from '@/services/file/openProject';
import { fileContentFor, fileToWrite, projectDataFor, withIfcxSource } from '@/services/ifcx/ifcxFile';
import { ifcxToProject } from '@/services/ifcx/readProject';
import { generateOpenaecIfcx } from '@/services/ifc/openaecIfcxGenerator';
import { fullProject } from './helpers/fullProject';
import { lost } from './helpers/ifcxLossless';

const shared = readFileSync('src/test/fixtures/shared.ifcx', 'utf8');
const store = () => useAppStore.getState();
const active = () => store().documents.find((d) => d.id === store().activeDocumentId)!;
/** Zoals Opslaan: de tekst voor het bestand, en het document onthoudt wat er nu staat. */
const save = (path = 'C:\\werk\\a.ifcx'): string => {
  const doc = active();
  const { content, ifcxSource } = fileToWrite(path, withIfcxSource(serializeDocument(store(), doc), doc.ifcxSource));
  if (ifcxSource) store().updateDocument(doc.id, { ifcxSource });
  return content;
};
/** Zoals een programma waar Calc in zit het project krijgt. */
const projectData = () => projectDataFor(withIfcxSource(serializeDocument(store(), active()), active().ifcxSource));
const open = (text: string, path = 'C:\\werk\\a.ifcx') => openProjectJson(text, 'a', path);
const ownFile = () => fileContentFor('a.ifcx', JSON.stringify(fullProject()));
/** Een gewone begroting nadat Calc het heeft genummerd en doorgerekend: daarna verandert alleen nog wat de gebruiker doet. */
const settledFile = (): string => {
  openProjectInStore(deserializeProject(readFileSync('test/fixtures/legacy/voorbeeld.ifcCalc', 'utf8')), 'a');
  store().updateItem(post().id, 'description', 'Beton');
  return fileContentFor('a.ifcx', serializeDocument(store(), active()));
};
const post = () => store().items.find((i) => i.rowType === 'begrotingspost')!;

/** Een eigen bestand waar andere software iets in zette, met zijn eigen opmaak en getallen. */
const mixed = (): string => {
  const doc = JSON.parse(settledFile());
  doc.acme = { note: 'van een ander' };
  doc.header.license = 'CC';
  doc.imports.push({ uri: 'https://example.org/model.ifcx', integrity: 'x' });
  doc.schemas = { 'acme::cost': { value: { dataType: 'Object' } } };
  doc.data.splice(3, 0, { path: 'acme/wand', attributes: { 'acme::big': 'BIG', 'acme::fine': 'FINE' }, acmeField: [1, 2] });
  const line = doc.data.find((n: any) => n.attributes['openaec::cost::estimateItem'] && n.attributes['openaec::calc::price']);
  Object.assign(line.attributes, { 'openaec::planner::task': { id: 'taak-1' } });
  line.attributes['openaec::links'] = [...(line.attributes['openaec::links'] ?? []), { relation: 'plans', target: 'taak-1' }];
  line.attributes['openaec::calc::price'].later = { field: 'van een nieuwere versie' };
  line.children = { ...line.children, acme: 'acme/wand' };
  doc.data.push({ path: 'acme/wand', attributes: { 'acme::status': null } });
  return JSON.stringify(doc, null, 4).replace('"BIG"', '9007199254740993123').replace('"FINE"', '0.1234567890123456789012345').replace(/\n/g, '\r\n');
};

beforeEach(() => { store().documents.forEach((d) => store().removeDocument(d.id)); });

describe('IFCX: niets gaat verloren (#235)', () => {
  it.each<[string, () => string]>([
    ['een begroting met alles wat Calc kan', ownFile],
    ['het gedeelde testbestand van de Blueprint', () => shared],
    ['een begroting met gegevens van andere software', mixed],
    ['met een bytevolgordeteken', () => `\uFEFF${ownFile()}`],
    ['op één regel', () => JSON.stringify(JSON.parse(ownFile()))],
    ['een raming uit het gedeelde kostenprofiel', () => { const p = fullProject(); return generateOpenaecIfcx(p.schedule, p.items); }],
  ])('openen en opslaan zonder wijziging verandert geen byte: %s', (_name, make) => {
    const text = make();
    open(text);
    expect(active().filePath).toBe('C:\\werk\\a.ifcx');
    expect(save()).toBe(text);
  });

  it.each<[string, () => string]>([['shared.ifcx', () => shared], ['gemengd', mixed]])('na een wijziging staat alles van een ander er nog: %s', (_name, make) => {
    const text = make();
    open(text);
    store().setProjectInfo({ ...store().projectInfo, architect: 'Nieuwe naam' });
    store().addItem(null);
    const after = save();
    expect(lost(text, after).filter((line) => !/^.header.openaecSchema|(calc::document|project::metadata).modifiedAt/.test(line))).toEqual([]);
    expect(ifcxToProject(after)!.items).toHaveLength(store().items.length);
    // En een tweede keer opslaan verandert niets meer.
    expect(save()).toBe(after);
    open(after);
    expect(save()).toBe(after);
  });

  it('één gewijzigde omschrijving verandert alleen die regel', () => {
    const text = mixed();
    open(text);
    const { id } = post();
    store().updateItem(id, 'description', 'Anders');
    const after = save();
    const changed = lost(text, after).map((line) => line.split(': ')[0]);
    expect(changed.sort()).toEqual([
      `/data/${store().schedule.id}-project/attributes/openaec::calc::document/modifiedAt`,
      `/data/${store().schedule.id}-project/attributes/openaec::project::metadata/modifiedAt`,
      `/data/${id}/attributes/bsi::ifc::prop::Description`,
      `/data/${id}/attributes/openaec::calc::history`,
      `/data/${id}/attributes/openaec::label`,
    ].sort());
    expect(after).toContain('9007199254740993123');
    expect(after).toContain('0.1234567890123456789012345');
    // De opmaak van het bestand blijft: Windows-regeleinden en vier spaties.
    expect(after.replace(/\r\n/g, '')).not.toContain('\n');
    expect(ifcxToProject(after)!.items.find((i) => i.id === id)!.description).toBe('Anders');
  });

  it('een weggehaalde regel gaat weg, maar wat een ander erop zette blijft', () => {
    const text = mixed();
    open(text);
    const { id } = JSON.parse(text).data.filter((n: any) => n.attributes['openaec::planner::task']).map((n: any) => ({ id: n.path }))[0];
    store().deleteItem(id);
    const data = JSON.parse(save()).data as any[];
    const left = data.find((n) => n.path === id);
    expect(left.attributes).toEqual({ 'openaec::planner::task': { id: 'taak-1' }, 'openaec::links': [{ relation: 'plans', target: 'taak-1' }] });
    expect(left.children).toEqual({ acme: 'acme/wand' });
    expect(data.filter((n) => n.path === 'acme/wand')).toHaveLength(2);
    // Geen verwijzing naar een knoop die weg is.
    const paths = new Set(data.map((n) => n.path));
    expect(data.flatMap((n) => Object.values(n.children ?? {})).filter((path) => !paths.has(path))).toEqual([]);
  });

  it('via de projectgegevens (een programma waar Calc in zit) en terug naar .ifcx blijft alles staan', () => {
    const text = mixed();
    open(text);
    const native = projectData();
    expect(deserializeProject(native).items).toHaveLength(store().items.length);
    openProjectJson(native, 'a', null);
    expect(save()).toBe(text);
    // Zonder gegevens van een ander worden die niet twee keer zo groot.
    open(settledFile());
    expect(projectData()).not.toContain('ifcxSource');
  });

  it('een nieuwe opslag onder een andere naam houdt de gegevens van een ander', () => {
    open(shared);
    expect(lost(shared, save('D:\\elders\\nieuw.ifcx'))).toEqual([]);
  });

  it('een beschadigd bestand opent niet als lege begroting', () => {
    const doc = JSON.parse(settledFile());
    doc.data = doc.data.filter((n: any) => !n.attributes['openaec::calc::schedule']);
    const before = store().documents.length;
    expect(() => open(JSON.stringify(doc))).toThrow();
    expect(() => open(shared.slice(0, 900))).toThrow();
    expect(store().documents).toHaveLength(before);
  });

  it('zegt dat er nog geen begroting in het bestand staat', () => {
    const messages: string[] = [];
    openProjectJson(shared, 'shared', 'C:\\werk\\shared.ifcx', (result) => messages.push(...result.warnings));
    expect(messages).toHaveLength(1);
  });

  it('herstel na een storing onthoudt het geopende bestand', () => {
    open(mixed());
    const { ifcxSource } = active();
    const again = openProjectInStore(deserializeProject(serializeDocument(store(), active())), 'a', active().filePath);
    keepIfcxSource(again, ifcxSource!);
    expect(save()).toBe(ifcxSource!.text);
  });
});
