import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseIfcx } from '@ifc-lite/ifcx';
import type { ProjectFile } from '@/types/costModel';
import { deserializeProject } from '@/services/file/fileService';
import { calcSchemas } from '@/services/ifcx/calcSchema';
import { ifcxToProject } from '@/services/ifcx/readProject';
import { ifcxSchemaOf } from '@/services/ifcx/schemaOf';
import { schemaPartText } from '@/services/ifcx/schemaPart';
import { IFCX_SCHEMA_VERSION } from '@/services/ifcx/schemaVersion';
import { projectToIfcx, serializeIfcx } from '@/services/ifcx/writeProject';
import { generateOpenaecIfcx } from '@/services/ifc/openaecIfcxGenerator';
import { toIfcGlobalId } from '@/services/ifc/ifcHelpers';
import { getKostprijs, recalculateItems } from '@/services/calculation/calculator';
import { canSaveInPlace, fileContentFor, hasForeignContent } from '@/services/ifcx/ifcxFile';
import { isIfcxExchangeJson } from '@/services/importers/ifcxDetection';
import { importIfcx } from '@/services/importers/ifcxImporter';
import { importBudget } from '@/lib/importers';
import { fullProject } from './helpers/fullProject';
import { SHARED_SCHEMAS, validateIfcx } from './helpers/ifcxValidator';

/** Een leeg veld (`null` of afwezig) is in Calc hetzelfde; IFCX schrijft het niet. */
const withoutEmpty = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutEmpty);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, withoutEmpty(v)]));
};
const sample = (name: string) => deserializeProject(readFileSync(`src/data/samples/${name}.ifcCalc`, 'utf8'));
const schemas = { ...SHARED_SCHEMAS, ...calcSchemas() };

describe('compleet project in IFCX', () => {
  const cases: [string, () => ProjectFile][] = [
    ['elk veld gevuld', fullProject],
    ...['voorbeeld', 'sample-en', 'sample-pt'].map((name): [string, () => ProjectFile] => [name, () => sample(name)]),
  ];

  it.each(cases)('%s: schrijven en teruglezen geeft hetzelfde project', (_name, make) => {
    const project = make();
    const unmapped = new Set<string>();
    const doc = projectToIfcx(project, { unmapped });
    expect([...unmapped]).toEqual([]);
    const back = ifcxToProject(JSON.stringify(doc))!;
    // Een heel oud bestand zonder datums krijgt ze bij het schrijven.
    // En een ongeldige IFC-guid gaat niet mee, net als in de IFC-export.
    const items = project.items.map((item) => ({ ...item, ifcGuid: toIfcGlobalId(item.ifcGuid) ?? '' }));
    const dated = { ...project, items, createdAt: project.createdAt || back.createdAt, modifiedAt: project.modifiedAt || back.modifiedAt };
    expect(withoutEmpty(back)).toEqual(withoutEmpty(JSON.parse(JSON.stringify(dated))));
  });

  it.each(cases)('%s: elk attribuut klopt met het schema', (_name, make) => {
    const project = make();
    expect(validateIfcx(projectToIfcx(project).data, schemas)).toEqual([]);
    expect(validateIfcx(JSON.parse(generateOpenaecIfcx(project.schedule, project.items)).data, schemas)).toEqual([]);
  });

  it('nog eens opslaan geeft precies hetzelfde bestand', () => {
    const first = serializeIfcx(fullProject());
    expect(serializeIfcx(ifcxToProject(first)!)).toBe(first);
  });

  it('elke verwijzing naar een knoop bestaat, en elk pad is uniek en zonder /', () => {
    const doc = projectToIfcx(fullProject());
    const paths = doc.data.map((node) => node.path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.filter((path) => path.includes('/'))).toEqual([]);
    const children = doc.data.flatMap((node) => Object.values(node.children ?? {}));
    expect(children.filter((path) => !paths.includes(path))).toEqual([]);
    // Elke knoop behalve het project hangt precies één keer in de boom.
    expect([...children].sort()).toEqual(paths.slice(1).sort());
  });

  it('legt de schemaversie alleen in imports vast; een bestand dat haar ook in de kop heeft, houdt dat', () => {
    const { header, imports } = projectToIfcx(sample('voorbeeld'));
    expect(header.ifcxVersion).toBe('ifcx_alpha');
    expect(header).not.toHaveProperty('openaecSchema');
    expect(imports).toEqual([{ uri: `https://github.com/OpenAEC-Foundation/ifcx-schema/releases/download/v${IFCX_SCHEMA_VERSION}/openaec.ifcx` }]);
    expect(projectToIfcx(fullProject()).header.openaecSchema).toBe(IFCX_SCHEMA_VERSION);
  });

  it('schrijft de projectgegevens ook onder hun gedeelde naam', () => {
    const project = fullProject();
    const expected = { name: 'Begroting / versie 2', number: '2026-01', client: 'Opdrachtgever', author: 'Calculator', description: 'Omschrijving' };
    expect(projectToIfcx(project).data[0].attributes['openaec::project::metadata'])
      .toEqual({ ...expected, organization: 'Bouwbedrijf', createdAt: project.createdAt, modifiedAt: project.modifiedAt });
    expect(JSON.parse(generateOpenaecIfcx(project.schedule, project.items)).data[0].attributes['openaec::project::metadata']).toEqual(expected);
  });

  it('een bestand van schemaversie 2026.52.0 opent zonder verlies en is op zijn plek op te slaan', () => {
    const text = readFileSync('src/test/fixtures/ifcx/full-project-2026.52.0.ifcx', 'utf8');
    const back = ifcxToProject(text)!;
    // Wat er na die versie bij kwam, staat er niet in.
    const expected = fullProject();
    for (const { schedule, items } of [expected, ...expected.snapshots!]) {
      schedule.ifcx = { schemaInHeader: true };
      for (const item of items) { delete item.workReferences; delete item.quantityPerParent; }
      for (const item of schedule.budgetExchange!.snapshot) { delete item.workReferences; delete item.quantityPerParent; }
      delete schedule.offers;
      delete schedule.reportSignatures;
      // De bron per meetregel (#161) kwam er na 2026.52.0 bij.
      for (const item of [...items, ...schedule.budgetExchange!.snapshot]) for (const line of item.measurementLines ?? []) delete line.link;
      delete schedule.execution;
      for (const key of ['signContractor', 'signClient', 'signPlace', 'signBoxes'] as const) delete schedule.contract![key];
    }
    expect(withoutEmpty(back)).toEqual(withoutEmpty(expected));
    expect(canSaveInPlace('a.ifcx', text)).toBe(true);
    const saved = JSON.parse(serializeIfcx(back));
    expect(ifcxSchemaOf(text)).toBe('2026.52.0');
    expect(saved.imports[0].uri).toContain(`/v${IFCX_SCHEMA_VERSION}/`);
    expect(saved.header.openaecSchema).toBe(IFCX_SCHEMA_VERSION);
    expect(withoutEmpty(ifcxToProject(JSON.stringify(saved)))).toEqual(withoutEmpty(back));
  });

  it('andere IFC5-lezers vinden het project en de regels, zonder die uit momentopnamen', async () => {
    const project = fullProject();
    const bytes = new TextEncoder().encode(serializeIfcx(project));
    const parsed = await parseIfcx(bytes.buffer as ArrayBuffer);
    const types = [...parsed.pathToId.values()].map((id) => parsed.entities.getTypeName(id).toLowerCase());
    expect(types.filter((type) => type === 'ifccostitem')).toHaveLength(project.items.length);
    expect(types.filter((type) => type === 'ifccostschedule')).toHaveLength(1);
  });

  it('de gedeelde kosten tellen op tot de directe kosten', () => {
    const project = sample('voorbeeld');
    project.items = recalculateItems(project.items);
    const doc = projectToIfcx(project);
    const total = doc.data.reduce((sum, node) => sum + ((node.attributes['openaec::cost::estimateItem'] as { total: number } | undefined)?.total ?? 0), 0);
    expect(total).toBeCloseTo(getKostprijs(project.items), 2);
    expect(doc.data.find((node) => 'openaec::calc::totals' in node.attributes)!.attributes['openaec::calc::totals']).toMatchObject({ directCosts: Math.round(total * 100) / 100 });
  });

  it('een regel zonder bestaande ouder of in een kring gaat niet verloren', () => {
    const project = sample('voorbeeld');
    const [a, b, c] = project.items.slice(0, 3);
    a.parentId = 'bestaat-niet'; b.parentId = c.id; c.parentId = b.id;
    const back = ifcxToProject(serializeIfcx(project))!;
    expect(back.items.map((item) => item.id).sort()).toEqual(project.items.map((item) => item.id).sort());
  });

  it('opslagregels houden de volgorde van de lijst, ook als hun sortOrder niet oploopt', () => {
    const project = sample('voorbeeld');
    const markups = project.items.filter((item) => item.rowType.startsWith('staart_'));
    markups.forEach((item, i) => { item.sortOrder = -i; });
    const back = ifcxToProject(serializeIfcx(project))!;
    expect(back.items.filter((item) => item.rowType.startsWith('staart_')).map((item) => item.id)).toEqual(markups.map((item) => item.id));
  });

  it('weigert een indeling die deze versie niet kent', () => {
    const doc = projectToIfcx(fullProject());
    (doc.data[0].attributes['openaec::calc::document'] as { layout: number }).layout = 99;
    expect(() => ifcxToProject(JSON.stringify(doc))).toThrow(/IFCX 99/);
  });

  it('opent als gewoon project, en bij importeren met dezelfde regels', async () => {
    const project = fullProject();
    const text = serializeIfcx(project);
    expect(isIfcxExchangeJson(text)).toBe(false);
    expect(deserializeProject(text).items).toHaveLength(project.items.length);
    expect(importIfcx(text).items).toHaveLength(project.items.length);
    expect((await importBudget(new TextEncoder().encode(text).buffer as ArrayBuffer, 'x.ifcx')).items).toHaveLength(project.items.length);
  });

  it('een .ifcx-pad krijgt IFCX, elk ander pad het eigen formaat', () => {
    const json = JSON.stringify(fullProject());
    expect(ifcxToProject(fileContentFor('C:\\werk\\Begroting.IFCX', json))).not.toBeNull();
    expect(fileContentFor('begroting.ifcCalc', json)).toBe(json);
  });

  it('ziet of er iets van een ander in een bestand staat', () => {
    const own = () => projectToIfcx(fullProject());
    const onlyOurs = (change: (doc: any) => void) => { const doc = own(); change(doc); return !hasForeignContent(JSON.stringify(doc)); };
    expect(onlyOurs(() => {})).toBe(true);
    expect(onlyOurs((doc) => doc.data.push({ path: 'wand', attributes: { 'openaec::label': 'Wand' } }))).toBe(false);
    expect(onlyOurs((doc) => { doc.data[1].attributes['openaec::planner::task'] = { id: 'x' }; })).toBe(false);
    expect(onlyOurs((doc) => { doc.data[1].attributes['openaec::links'] = [{ relation: 'plans', target: 'x' }]; })).toBe(false);
    // Een aangepaste of onbekende waarde binnen een bekend attribuut.
    expect(onlyOurs((doc) => { doc.data.find((n: any) => n.attributes['openaec::cost::estimateItem']).attributes['openaec::cost::estimateItem'].rate = 123456; })).toBe(false);
    expect(onlyOurs((doc) => { doc.data.find((n: any) => n.attributes['openaec::calc::price']).attributes['openaec::calc::price'].nieuwVeld = 1; })).toBe(false);
    expect(onlyOurs((doc) => { doc.data.find((n: any) => n.attributes['openaec::calc::estimateLine']).attributes['openaec::calc::estimateLine'].kind = 'markupNew'; })).toBe(false);
    // Buiten `data`, en een lege knoop.
    expect(onlyOurs((doc) => { doc.header.license = 'CC'; })).toBe(false);
    expect(onlyOurs((doc) => { doc.extra = {}; })).toBe(false);
    expect(onlyOurs((doc) => { doc.data.push(null); })).toBe(false);
    expect(onlyOurs((doc) => { doc.imports = [null]; })).toBe(false);
    // Een oudere formaatversie van Calc zelf is geen vreemde inhoud.
    expect(onlyOurs((doc) => { doc.data[0].attributes['openaec::calc::document'].formatVersion = '2.3.0'; })).toBe(true);
    expect(onlyOurs((doc) => { doc.data.push({ path: doc.data[1].path, attributes: {} }); })).toBe(false);
    expect(onlyOurs((doc) => doc.imports.push({ uri: 'https://voorbeeld.nl/model.ifcx' }))).toBe(false);
  });

  it('Opslaan vervangt een .ifcx, maar geen IFCX onder een andere naam', () => {
    const text = serializeIfcx(fullProject());
    expect(canSaveInPlace('a.ifcx', text)).toBe(true);
    expect(canSaveInPlace('a.ifcx', JSON.stringify(fullProject()))).toBe(true);
    // Als .json opgeslagen IFCX zou anders ongemerkt van formaat wisselen.
    expect(canSaveInPlace('a.json', text)).toBe(false);
  });

  it.each([
    ['een GlobalId die bij het lezen wordt hersteld', (p: ProjectFile) => { p.schedule.ifcGuid = 'XEKm7QhhQTFEvhs2QvhNfR'; p.items[0].ifcGuid = 'ch0100000000000000001'; }],
    ['een post zonder eenheid', (p: ProjectFile) => { p.items.find((i) => i.rowType === 'begrotingspost')!.unit = undefined as never; }],
    ['een begroting zonder id', (p: ProjectFile) => { p.schedule.id = ''; }],
  ])('een bestand van Calc zelf heeft niets van een ander: %s', (_name, change) => {
    const project = sample('voorbeeld');
    change(project);
    expect(hasForeignContent(fileContentFor('a.ifcx', JSON.stringify(project)))).toBe(false);
  });

  it('zegt per regelsoort wat het bedrag is, zodat een ander het kan narekenen', () => {
    const project = sample('voorbeeld');
    const rule = project.items.find((i) => i.rowType === 'regel')!;
    Object.assign(rule, { quantity: 3, normQuantity: 2, normFactor: 4, normUnitPrice: 10, laborPrice: null, labourRate: undefined, tariefGroep: null });
    project.items = recalculateItems(project.items);
    const { data } = projectToIfcx(project);
    const of = (id: string) => data.find((node) => node.path === id)!.attributes as Record<string, any>;
    const { 'openaec::calc::resource': resource, 'openaec::calc::price': price, 'openaec::calc::estimateLine': line } = of(rule.id);
    expect(price.unitPrice).toBeUndefined();
    expect(price.total).toBe(15);
    expect(line.quantity * resource.norm / (resource.productionCapacity || 1) * resource.resourceUnitPrice).toBeCloseTo(price.total, 6);
    // Alleen een bewakingspost heeft een som van eenheidsprijzen; een opslag niet.
    expect(data.filter((node) => 'sumOfUnitPrices' in ((node.attributes['openaec::calc::price'] as object | undefined) ?? {}))).toEqual([]);
    const post = project.items.find((i) => i.rowType === 'begrotingspost' && i.quantity)!;
    expect(of(post.id)['openaec::calc::price'].unitPrice).toBeCloseTo(post.unitPrice, 9);
  });

  it('noemt een gewijzigd veld bij zijn naam in het schema', () => {
    const project = sample('voorbeeld');
    project.items[0].history = [{ field: 'resourceType', oldValue: 'arbeid', newValue: null, timestamp: '2026-12-22T10:00:00.000Z', user: '' }];
    const doc = projectToIfcx(project);
    const node = doc.data.find((n) => 'openaec::calc::history' in n.attributes)!;
    expect(node.attributes['openaec::calc::history']).toMatchObject([{ field: 'resource.kind', old: { text: 'labour' } }]);
    expect(ifcxToProject(JSON.stringify(doc))!.items[0].history).toEqual(project.items[0].history);
  });

  it('een logo als kale base64 (via MCP) wordt een data-URL', () => {
    const project = fullProject();
    project.companyInfo!.logoRight = 'iVBORw0KGgo=';
    expect(ifcxToProject(serializeIfcx(project))!.companyInfo!.logoRight).toBe('data:image/png;base64,iVBORw0KGgo=');
  });

  it('herkent alleen een Calc-project', () => {
    expect(ifcxToProject('{"data":[{"path":"wand","attributes":{"openaec::label":"Wand"}}]}')).toBeNull();
    expect(ifcxToProject('{"schedule":{},"items":[]}')).toBeNull();
  });
});

describe('schemadeel voor ifcx-schema', () => {
  it('docs/ifcx/open-calc-studio.ifcx is bijgewerkt (npm run generate:ifcx-schema)', () => {
    expect(readFileSync('docs/ifcx/open-calc-studio.ifcx', 'utf8').replace(/\r\n/g, '\n')).toBe(schemaPartText());
  });

  it('beschrijft alleen namen die van Calc zijn', () => {
    expect(Object.keys(calcSchemas()).filter((key) => !key.startsWith('openaec::calc::'))).toEqual([]);
  });
});
