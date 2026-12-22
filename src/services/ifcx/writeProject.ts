import type { CostItem, CostSchedule, OfferteDocument, ProjectFile, SharedWork } from '@/types/costModel';
import { getStaartBreakdown } from '@/services/calculation/calculator';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { itemLabel, modelObjectPath, sharedEstimates, type SharedEstimate } from '@/services/ifc/sharedEstimate';
import type { TakeoffModel } from '@/services/ifc/ifcTakeoff';
import { MEASUREMENT_DECIMALS, lineValue, measurementDecimalsOf, subtotalValue } from '@/services/measurement/measurementLines';
import { toIfcGlobalId } from '@/services/ifc/ifcHelpers';
import type { RefKind, Refs } from './codec';
import {
  COMPANY, DESCRIPTION_KEY, DOCUMENT_ATTRIBUTES, EXCHANGE_SOURCE, IFC_GUID_KEY, ITEM_ATTRIBUTES, ITEM_KEY, ITEM_WORK, MEASUREMENTS_KEY, NAME_KEY, PRICE_KEY, priceFields,
  PDF_SOURCE, PROJECT_ATTRIBUTES, QUOTATION, SCHEDULE_ATTRIBUTES, SCHEDULE_KEY, SNAPSHOT, SPREADSHEET, TAKEOFF_MODEL, TOTALS_KEY,
  type FileData,
} from './calcSchema';
import { IFCX_LAYOUT, IFCX_SCHEMA_VERSION, ifcxSchemaUrl } from './schemaVersion';
import { WORK_KEY, cleanPath, ownWorkPath } from './work';

/**
 * Schrijf een compleet Calc-project als IFCX (IFC5-ontwikkeling, `ifcx_alpha`).
 *
 * Vorm van het bestand:
 * - `IfcProject` met projectgegevens, contract en bestandsgegevens;
 *   - `CostSchedules`: de `IfcCostSchedule` met de regels als boom van `IfcCostItem`;
 *   - eigen knopen voor offerte, bedrijf, spreadsheets, PDF's, IFC-modellen, momentopnamen.
 * - Posten met een bedrag dragen ook het gedeelde `openaec::cost::estimateItem` met
 *   `openaec::quantity`, zodat bijvoorbeeld de IFCX Explorer ze leest zonder Calc te kennen.
 * - Hangt zo'n post aan objecten uit een model, dan verwijst hij naar een `openaec::work`; zie `work.ts`.
 *
 * De velden en hun namen staan in `calcSchema.ts`; `readProject.ts` is de weg terug.
 */

export interface IfcxNode {
  path: string;
  children?: Record<string, string>;
  attributes: Record<string, unknown>;
}

export interface IfcxDocument {
  header: { id: string; ifcxVersion: string; dataVersion: string; author: string; timestamp: string; openaecSchema?: string; description: string };
  imports: { uri: string }[];
  schemas: Record<string, unknown>;
  data: IfcxNode[];
}

export const ifcClass = (code: string) => ({ code, uri: `https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3/class/${code}` });

/** Kop en verwijzing naar het schema, voor elk IFCX-bestand dat Calc schrijft. */
export function ifcxEnvelope(id: string, description: string, timestamp: string): Omit<IfcxDocument, 'data'> {
  return {
    header: {
      id,
      ifcxVersion: 'ifcx_alpha',
      dataVersion: '1.0.0',
      author: 'Open Calc Studio',
      timestamp,
      description,
    },
    imports: [{ uri: ifcxSchemaUrl(IFCX_SCHEMA_VERSION) }],
    schemas: {},
  };
}

/** Projectgegevens onder hun gedeelde naam, voor elke tool; Calc leest zijn eigen `openaec::calc::project`. */
export function projectMetadata(schedule: CostSchedule, file: { organization?: string; createdAt?: string; modifiedAt?: string } = {}): Record<string, unknown> {
  const values = {
    name: schedule.projectName || schedule.name, number: schedule.projectNumber, client: schedule.client, author: schedule.author,
    description: schedule.description, ...file,
  };
  const known = Object.entries(values).filter(([, value]) => value);
  return known.length > 0 ? { 'openaec::project::metadata': Object.fromEntries(known) } : {};
}

/**
 * De objecten uit een ingelezen IFC-model die een werk noemt, als knoop zonder vorm: genoeg om te
 * zien waar het werk over gaat. `reserve` is `false` voor een pad dat al bezet is.
 */
export function modelObjectNodes(model: TakeoffModel, works: SharedWork[], reserve: (path: string) => boolean): IfcxNode[] {
  const named = new Set(works.flatMap((work) => (work.attributes[WORK_KEY] as { elements?: unknown[] } | undefined)?.elements ?? []));
  if (named.size === 0) return [];
  return model.elements.flatMap((element) => {
    const path = modelObjectPath(model, element);
    if (!named.has(path) || !reserve(path)) return [];
    return [{ path, attributes: { ...(/^Ifc/.test(element.type) ? { 'bsi::ifc::class': ifcClass(element.type) } : {}), 'openaec::label': element.name } }];
  });
}

/** Deelt unieke paden uit. */
class Paths {
  private used = new Set<string>();
  constructor(private opened: OpenedPaths | undefined) {}
  /**
   * `key` zegt welk onderdeel dit is (zie `openedPaths`): stond het al in het geopende bestand, dan
   * houdt het zijn eigen knoop. Een nieuw onderdeel blijft van elke knoop af die daar al is.
   */
  take(preferred: string, key?: string): string {
    const own = key && this.opened?.byKey.get(key)?.find((path) => !this.used.has(path));
    if (own) { this.used.add(own); return own; }
    const base = cleanPath(preferred);
    let path = base;
    for (let n = 2; this.used.has(path) || this.opened?.all.has(path); n++) path = `${base}-${n}`;
    this.used.add(path);
    return path;
  }
  /** Een regel. Uit een bestand van een ander heeft hij het pad van die knoop als id, en komt hij daar weer op. */
  item(id: string, prefix: string, key: string): string {
    const theirs = !prefix && this.opened?.all.has(id) && !this.opened.calc.has(id) && this.reserve(id);
    return theirs ? id : this.take(prefix + id, key);
  }
  /** Het werk dat Calc zelf bij een post schrijft; een werk van een ander is al eerder bezet. */
  ownWork(itemId: string): string {
    const path = ownWorkPath(itemId);
    return this.opened?.works.has(path) && this.reserve(path) ? path : this.take(path);
  }
  /** Een pad dat letterlijk zo moet blijven; `false` als het al bezet is. */
  reserve(path: string): boolean {
    return !this.used.has(path) && !!this.used.add(path);
  }
}

/** Zoekt paden op in de eigen begroting en anders in de omliggende (een momentopname wijst naar de spreadsheets van het project). */
class Scope implements Refs {
  private paths = new Map<string, string>();
  constructor(readonly unmapped: Set<string> | undefined, private outer?: Scope) {}
  set(kind: RefKind, id: string, path: string) { this.paths.set(`${kind}:${id}`, path); }
  toPath(kind: RefKind, id: string): string { return this.paths.get(`${kind}:${id}`) ?? this.outer?.toPath(kind, id) ?? id; }
  toId(_kind: RefKind, path: string): string { return path; }
}

/** Leesbare, unieke namen voor de kinderen van een knoop. */
class Names {
  private used = new Set<string>();
  readonly children: [string, string][] = [];
  add(preferred: string, path: string) {
    let base = String(preferred).replace(/[^a-zA-Z0-9_\-. ]/g, '').trim() || 'item';
    // Een heel getal als sleutel zet JavaScript vooraan, en `__proto__` verdwijnt: beide niet als naam.
    if (/^(\d+|__.*)$/.test(base)) base = `item ${base}`;
    let name = base;
    for (let n = 2; this.used.has(name); n++) name = `${base}_${n}`;
    this.used.add(name);
    this.children.push([name, path]);
  }
}

const withChildren = (path: string, attributes: Record<string, unknown>, names: Names): IfcxNode =>
  (names.children.length > 0 ? { path, children: Object.fromEntries(names.children), attributes } : { path, attributes });

/** De paden in het bestand dat open is (#235): Calc gebruikt zijn eigen knopen opnieuw en blijft van die van anderen af. */
export interface OpenedPaths {
  all: ReadonlySet<string>;
  /** Knopen met een attribuut van Calc, ook die van een andere begroting in hetzelfde bestand. */
  calc: ReadonlySet<string>;
  /** Knopen met een gedeeld werk. */
  works: ReadonlySet<string>;
  /** De knopen van dit project, met wat ze zijn: `item:<id>`, `sheet:<id>`, `snapshot:<id>/item:<id>`, … */
  byKey: ReadonlyMap<string, string[]>;
}

export interface IfcxWriteOptions {
  opened?: OpenedPaths;
  /** Verzamelt velden uit het project die niet in het schema staan (voor tests). */
  unmapped?: Set<string>;
}

class Writer {
  readonly data: IfcxNode[] = [];
  readonly paths: Paths;
  /** De bewaarde werken, en erachter die Calc zelf bij een post schrijft. */
  readonly works: SharedWork[];
  constructor(readonly unmapped: Set<string> | undefined, kept: SharedWork[], opened: OpenedPaths | undefined) {
    this.paths = new Paths(opened);
    // Hun pad staat vast, dus vóór alle andere.
    this.works = kept.filter((work) => this.paths.reserve(work.path));
  }

  /**
   * De regels als boom onder `names`. Zonder `estimates` (een momentopname of brongegevens)
   * krijgen ze geen IFC-klasse en geen gedeelde kosten, zodat andere tools ze niet meetellen.
   */
  items(items: CostItem[], prefix: string, part: string, names: Names, scope: Scope, decimals: number, estimates?: Map<string, SharedEstimate>) {
    const paths = new Map<CostItem, string>();
    for (const item of items) {
      const path = this.paths.item(item.id, prefix, `${part}item:${item.id}`);
      paths.set(item, path);
      scope.set('item', item.id, path);
    }
    const byParent = new Map<string | null, CostItem[]>();
    const ids = new Set(items.map((item) => item.id));
    for (const item of items) {
      // Een regel zonder bestaande ouder komt bovenaan te staan in plaats van te verdwijnen.
      const parent = item.parentId && ids.has(item.parentId) ? item.parentId : null;
      const siblings = byParent.get(parent);
      if (siblings) siblings.push(item); else byParent.set(parent, [item]);
    }
    const written = new Set<CostItem>();
    /** De laatste `sortOrder` per ouder: teruglezen gaat op dat getal, dus het moet oplopen. */
    const last = new Map<Names, number>();
    const write = (item: CostItem, parentNames: Names) => {
      if (written.has(item)) return;
      written.add(item);
      const path = paths.get(item)!;
      const attributes: Record<string, unknown> = {};
      const estimate = estimates?.get(item.id);
      const label = itemLabel(item);
      if (estimates) attributes['bsi::ifc::class'] = ifcClass('IfcCostItem');
      if (label) attributes['openaec::label'] = label;
      attributes[NAME_KEY] = String(item.code ?? '');
      attributes[DESCRIPTION_KEY] = item.description ?? '';
      // Dezelfde GlobalId als in de IFC-export; een ongeldige zegt een andere tool niets.
      const ifcGuid = toIfcGlobalId(item.ifcGuid);
      if (ifcGuid) attributes[IFC_GUID_KEY] = ifcGuid;
      for (const attribute of ITEM_ATTRIBUTES) attribute.write(item, attributes, scope);
      priceFields.afterWrite(item, attributes[PRICE_KEY] as Parameters<typeof priceFields.afterWrite>[1]);
      const line = attributes[ITEM_KEY] as { id?: string; kind: string; sortOrder: number };
      if (path === item.id || !item.id) delete line.id;
      const previous = last.get(parentNames);
      if (isMarkup(item) && previous !== undefined && line.sortOrder <= previous) line.sortOrder = previous + 1;
      last.set(parentNames, line.sortOrder);
      addLineResults(attributes[MEASUREMENTS_KEY], item, decimals);
      if (estimate) {
        attributes['openaec::quantity'] = estimate.quantity;
        // De hoeveelheid staat op de post zelf, dus de verwijzing wijst naar deze knoop.
        attributes['openaec::cost::estimateItem'] = { quantity: path, ...estimate.estimate };
        if (estimate.targets.length > 0) attributes['openaec::links'] = estimate.targets.map((target) => ({ relation: 'costs', target }));
        if (estimate.work && !item.workReferences?.length) {
          const work = this.paths.ownWork(item.id);
          attributes[ITEM_WORK.key] = [{ work }];
          this.works.push({ path: work, attributes: { [WORK_KEY]: estimate.work } });
        }
      }
      parentNames.add(item.code || item.nr || line.kind, path);
      // De ouder staat vóór zijn kinderen in het bestand, maar kent hun namen pas daarna.
      const at = this.data.push({ path, attributes }) - 1;
      const own = new Names();
      for (const child of inOrder(byParent.get(item.id))) write(child, own);
      this.data[at] = withChildren(path, attributes, own);
    };
    for (const item of inOrder(byParent.get(null))) write(item, names);
    // Regels in een kring (elkaars ouder) worden zo ook niet stil overgeslagen.
    for (const item of items) write(item, names);
  }

  /** Alles van één begroting onder een houder: het project zelf, of een momentopname. */
  estimate(holder: { attributes: Record<string, unknown>; names: Names }, source: { schedule: CostSchedule; items: CostItem[]; offerte?: OfferteDocument }, prefix: string, part: string, scope: Scope, live: boolean) {
    const { schedule, items, offerte } = source;
    const { attributes, names } = holder;
    const schedulePath = this.paths.take(prefix + (schedule.id || 'schedule'), `${part}schedule`);
    const sources = schedule.pdfWorkspace?.sources ?? [];
    const models = schedule.ifcTakeoff?.models ?? [];
    const pdfPaths = sources.map((source) => { const path = this.paths.take(prefix + source.id, `${part}pdf:${source.id}`); scope.set('pdf', source.id, path); return path; });
    const modelPaths = models.map((model) => { const path = this.paths.take(prefix + model.id, `${part}model:${model.id}`); scope.set('model', model.id, path); return path; });

    // Net als in de IFC-export hoort de GlobalId bij het project, niet bij de begroting.
    const ifcGuid = toIfcGlobalId(schedule.ifcGuid);
    if (ifcGuid) attributes[IFC_GUID_KEY] = ifcGuid;

    // De regels eerst: hun paden zijn nodig voor de verwijzingen in de offerte en in de termijnen (#46).
    const scheduleNames = new Names();
    const scheduleNode: IfcxNode = { path: schedulePath, attributes: {} };
    const at = this.data.push(scheduleNode) - 1;
    const estimates = live ? new Map(sharedEstimates(schedule, items).map((e) => [e.item.id, e])) : undefined;
    this.items(items, prefix, part, scheduleNames, scope, measurementDecimalsOf(schedule), estimates);
    for (const attribute of PROJECT_ATTRIBUTES) attribute.write(schedule, attributes, scope);

    const own: Record<string, unknown> = {};
    if (live) own['bsi::ifc::class'] = ifcClass('IfcCostSchedule');
    if (schedule.name) own['openaec::label'] = schedule.name;
    own[NAME_KEY] = schedule.name ?? '';
    own[DESCRIPTION_KEY] = schedule.description ?? '';
    for (const attribute of SCHEDULE_ATTRIBUTES) attribute.write(schedule, own, scope);
    if (schedulePath === schedule.id || !schedule.id) delete (own[SCHEDULE_KEY] as { id?: string }).id;
    if (live) own[TOTALS_KEY] = totalsOf(schedule, items);
    this.data[at] = withChildren(schedulePath, own, scheduleNames);
    names.add('CostSchedules', schedulePath);

    const value = <T extends object>(attribute: { write(source: { value: T }, attributes: Record<string, unknown>, refs: Refs): void }, content: T, label: string, code?: string) => {
      const out: Record<string, unknown> = {};
      if (code && live) out['bsi::ifc::class'] = ifcClass(code);
      if (label) out['openaec::label'] = label;
      attribute.write({ value: content }, out, scope);
      return out;
    };
    if (offerte) {
      const path = this.paths.take(`${prefix}${offerte.id || `${schedule.id}-quotation`}`, `${part}quotation`);
      this.data.push({ path, attributes: value(QUOTATION, offerte, offerte.offerteNummer, 'IfcDocumentInformation') });
      names.add('Quotation', path);
    }
    sources.forEach((source, i) => {
      this.data.push({ path: pdfPaths[i], attributes: value(PDF_SOURCE, source, source.fileName, 'IfcDocumentInformation') });
      names.add(`Drawing-${i + 1}`, pdfPaths[i]);
    });
    models.forEach((model, i) => {
      const objects = live ? modelObjectNodes(model, this.works, (path) => this.paths.reserve(path)) : [];
      const objectNames = new Names();
      for (const object of objects) objectNames.add(String(object.attributes['openaec::label']), object.path);
      this.data.push(withChildren(modelPaths[i], value(TAKEOFF_MODEL, model, model.fileName), objectNames), ...objects);
      names.add(`Model-${i + 1}`, modelPaths[i]);
    });
    if (schedule.budgetExchange) {
      const { snapshot, ...exchange } = schedule.budgetExchange;
      const path = this.paths.take(`${prefix}exchange`, `${part}exchange`);
      const exchangeNames = new Names();
      const exchangeNode = this.data.push({ path, attributes: {} }) - 1;
      this.items(snapshot ?? [], `${path}-`, `${part}exchange/`, exchangeNames, new Scope(this.unmapped, scope), MEASUREMENT_DECIMALS);
      this.data[exchangeNode] = withChildren(path, value(EXCHANGE_SOURCE, exchange, exchange.fileName), exchangeNames);
      names.add('ExchangeSource', path);
    }
  }
}

const isMarkup = (item: CostItem) => item.rowType.startsWith('staart_');
/** Regels op `sortOrder`; opslagregels erna in de volgorde van de lijst, want zo rekent Calc ze door. */
const inOrder = (items: CostItem[] = []): CostItem[] => [
  ...items.filter((item) => !isMarkup(item)).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
  ...items.filter(isMarkup),
];

/** Uitkomst per meetregel, zodat een andere tool de afmetingenstaat kan tonen zonder te rekenen. */
function addLineResults(measurements: unknown, item: CostItem, decimals: number): void {
  const lines = item.measurementLines;
  const written = (measurements as { lines?: Record<string, unknown>[] } | undefined)?.lines;
  if (!lines || !written || written.length !== lines.length) return;
  lines.forEach((line, i) => {
    const result = line.subtotal ? subtotalValue(lines, i, decimals) : lineValue(line, decimals);
    if (Number.isFinite(result)) written[i].result = result;
  });
}

function totalsOf(schedule: CostSchedule, items: CostItem[]) {
  const t = getStaartBreakdown(variantCalculatedItems(items, schedule));
  const vat = t.btwAmount + t.btwLaagAmount;
  const amount = (n: number) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : 0);
  return { directCosts: amount(t.kostprijs), totalExclVat: amount(t.aanneemsomAfgerond - vat), vat: amount(vat), totalInclVat: amount(t.aanneemsomAfgerond) };
}

export function projectToIfcx(project: ProjectFile, options: IfcxWriteOptions = {}): IfcxDocument {
  const { schedule } = project;
  // Een momentopname heeft dezelfde werken als het project.
  const writer = new Writer(options.unmapped, [schedule, ...(project.snapshots ?? []).map((snapshot) => snapshot.schedule)].flatMap((source) => source.ifcx?.works ?? []), options.opened);
  const scope = new Scope(options.unmapped);
  const projectPath = writer.paths.take(`${schedule.id || 'schedule'}-project`, 'project');
  const sheets = project.spreadsheets?.sheets ?? project.subSheets ?? [];
  const sheetPaths = sheets.map((sheet) => { const path = writer.paths.take(sheet.id || 'sheet', `sheet:${sheet.id}`); scope.set('sheet', sheet.id, path); return path; });

  const names = new Names();
  const name = schedule.projectName || schedule.name;
  const attributes: Record<string, unknown> = { 'bsi::ifc::class': ifcClass('IfcProject') };
  if (name) attributes['openaec::label'] = name;
  attributes[NAME_KEY] = name ?? '';
  const timestamp = project.modifiedAt || new Date().toISOString();
  const fileData: FileData = { ...project, createdAt: project.createdAt || timestamp, modifiedAt: timestamp, activeSheetId: project.spreadsheets?.activeSheetId ?? null, layout: IFCX_LAYOUT };
  for (const attribute of DOCUMENT_ATTRIBUTES) attribute.write(fileData, attributes, scope);
  Object.assign(attributes, projectMetadata(schedule, { organization: project.companyInfo?.name, createdAt: fileData.createdAt, modifiedAt: fileData.modifiedAt }));

  writer.data.push({ path: projectPath, attributes });
  writer.estimate({ attributes, names }, project, '', '', scope, true);

  if (project.companyInfo) {
    const path = writer.paths.take(`${schedule.id || 'schedule'}-company`, 'company');
    const own: Record<string, unknown> = { 'bsi::ifc::class': ifcClass('IfcOrganization') };
    if (project.companyInfo.name) own['openaec::label'] = project.companyInfo.name;
    COMPANY.write({ value: project.companyInfo }, own, scope);
    writer.data.push({ path, attributes: own });
    names.add('Company', path);
  }
  sheets.forEach((sheet, i) => {
    const own: Record<string, unknown> = sheet.name ? { 'openaec::label': sheet.name } : {};
    SPREADSHEET.write({ value: sheet }, own, scope);
    writer.data.push({ path: sheetPaths[i], attributes: own });
    names.add(`Spreadsheet-${i + 1}`, sheetPaths[i]);
  });
  (project.snapshots ?? []).forEach((snapshot, i) => {
    const path = writer.paths.take(`snapshot-${i + 1}`, `snapshot:${snapshot.id}`);
    const own: Record<string, unknown> = snapshot.label ? { 'openaec::label': snapshot.label } : {};
    const { schedule: _schedule, items: _items, offerte: _offerte, ...header } = snapshot;
    const snapshotScope = new Scope(options.unmapped, scope);
    SNAPSHOT.write({ value: header }, own, snapshotScope);
    const snapshotNames = new Names();
    const at = writer.data.push({ path, attributes: own }) - 1;
    writer.estimate({ attributes: own, names: snapshotNames }, snapshot, `${path}-`, `snapshot:${snapshot.id}/`, snapshotScope, false);
    writer.data[at] = withChildren(path, own, snapshotNames);
    names.add(`Snapshot-${i + 1}`, path);
  });
  for (const work of writer.works) {
    writer.data.push(work);
    names.add(work.path, work.path);
  }
  writer.data[0] = withChildren(projectPath, attributes, names);

  const envelope = ifcxEnvelope(`urn:openaec:open-calc-studio:${schedule.id || 'schedule'}`, `Open Calc Studio estimate: ${schedule.name ?? ''}`, timestamp);
  if (schedule.ifcx?.schemaInHeader) envelope.header.openaecSchema = IFCX_SCHEMA_VERSION;
  return { ...envelope, data: writer.data };
}

/** Het project als tekst voor een `.ifcx`-bestand. */
export const serializeIfcx = (project: ProjectFile): string => JSON.stringify(projectToIfcx(project), null, 2);
