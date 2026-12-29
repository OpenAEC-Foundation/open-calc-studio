import type { IfcxSource, ProjectFile } from '@/types/costModel';
import { uiText } from '@/i18n/uiText';
import { deserializeProject } from '@/services/file/fileService';
import { effectiveTarieven, recalculateItems } from '@/services/calculation/calculator';
import type { IfcxSave } from '@/vendor/ifcx-save/ifcx-save.mjs';
import { DESCRIPTION_KEY, ITEM_KEY, MEASUREMENTS_KEY, NAME_KEY, PRICE_KEY, TOTALS_KEY } from './calcSchema';
import { fileToWrite, isIfcxPath, saveInto, withoutMark, type FileToWrite } from './ifcxFile';
import { sameJson } from './lossless';
import { calcIfcxToProject } from './readProject';
import { projectToIfcx, type IfcxDocument, type IfcxNode } from './writeProject';

/**
 * Opslaan in een bestand dat iemand anders intussen ook opsloeg (#250).
 *
 * `ifcx-save` voegt de twee versies samen, voor elke OpenAEC-tool op dezelfde manier. Hier staat alleen
 * wat Calc van zijn eigen gegevens weet:
 * - Wat Calc uitrekent (totalen, prijs van een post, nummering) is geen wijziging van de gebruiker. Dat
 *   telt niet mee bij het vergelijken, en wordt na het samenvoegen opnieuw uitgerekend.
 * - De volgorde staat als getal op elke regel. Zetten twee mensen een regel in hetzelfde hoofdstuk, dan
 *   schuiven alle regels eronder op; ook dat is geen botsing.
 * - Een andere eenheid bij de prijs of hoeveelheid van een ander is er wel een.
 */

type Json = Record<string, unknown>;
type Attributes = Record<string, unknown>;

const HISTORY_KEY = 'openaec::calc::history';
const RESOURCE_KEY = 'openaec::calc::resource';
/** Rekent Calc uit of leidt het af. */
const DERIVED = [TOTALS_KEY, 'openaec::quantity', 'openaec::cost::estimateItem', 'openaec::label', 'openaec::project::metadata', 'openaec::calc::document', HISTORY_KEY];
/** Idem, van een attribuut met ook invoer; of alleen hoe het op het scherm staat. */
const DERIVED_FIELDS: Record<string, string[]> = {
  [ITEM_KEY]: ['sortOrder', 'number', 'collapsed'],
  [PRICE_KEY]: ['total', 'unitPrice', 'sumOfUnitPrices'],
  [MEASUREMENTS_KEY]: ['collapsed'],
  'openaec::calc::markup': ['breakdown'],
  'openaec::calc::variants': ['active'],
  'openaec::calc::spreadsheet': ['zoom'],
  'openaec::calc::pdfWorkspace': ['active'],
};
/** De velden hiervan zeggen elk iets op zichzelf: twee mensen mogen er elk een ander veld van wijzigen. */
const SEPARATE = ['openaec::calc::project', 'openaec::calc::company', 'openaec::calc::contract', 'openaec::calc::variants', 'openaec::calc::reportSettings', 'openaec::calc::decimals', 'openaec::calc::spreadsheet'];

const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const read = (text: string) => JSON.parse(withoutMark(text)) as IfcxDocument;

let library: Promise<IfcxSave> | undefined;
/** Pas laden als het nodig is: de meeste keren dat iemand opslaat, is het bestand nog zoals het was. */
export const ifcxSave = (): Promise<IfcxSave> => (library ??= (async () => {
  const [{ loadSave }, { default: text }] = await Promise.all([import('@/vendor/ifcx-save/ifcx-save.mjs'), import('@/vendor/ifcx-save/wasm')]);
  return loadSave(Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0)));
})().catch((error) => { library = undefined; throw error; }));

/** Alle knopen op hun pad; een pad mag vaker voorkomen, dan telt de laatste waarde. */
function byPath(doc: IfcxDocument): Map<string, IfcxNode> {
  const nodes = new Map<string, IfcxNode>();
  for (const node of doc.data) {
    if (typeof node?.path !== 'string') continue;
    const before = nodes.get(node.path);
    nodes.set(node.path, { path: node.path, children: { ...before?.children, ...node.children }, attributes: { ...before?.attributes, ...node.attributes } });
  }
  return nodes;
}
const childrenOf = (node: IfcxNode | undefined): string[] => Object.values(node?.children ?? {}).filter((path) => typeof path === 'string');
const field = (attributes: Attributes | undefined, key: string, name: string): unknown => (isObject(attributes?.[key]) ? (attributes[key] as Json)[name] : undefined);

/** Velden die Calc bij deze regel uitrekent. */
function derivedFields(key: string, attributes: Attributes): string[] {
  const fields = DERIVED_FIELDS[key] ?? [];
  const lines = field(attributes, MEASUREMENTS_KEY, 'lines');
  if (key === ITEM_KEY && Array.isArray(lines) && lines.length > 0) return [...fields, 'quantity'];
  const hourly = field(attributes, RESOURCE_KEY, 'labourRateGroup') ?? field(attributes, RESOURCE_KEY, 'labourRate');
  return key === PRICE_KEY && hourly != null ? [...fields, 'labour'] : fields;
}

const withoutResults = (measurements: unknown): unknown => (isObject(measurements) && Array.isArray(measurements.lines)
  ? { ...measurements, collapsed: undefined, lines: measurements.lines.map((line) => (isObject(line) ? { ...line, result: undefined } : line)) } : measurements);

/** De attributen van nu, met voor alles wat Calc zelf uitrekent de waarde van `before`: alleen invoer verschilt dan nog. */
function inputOnly(attributes: Attributes, before: Attributes): Attributes {
  const result: Attributes = { ...attributes };
  const back = (into: Json, from: Json, key: string) => { if (from[key] === undefined) delete into[key]; else into[key] = from[key]; };
  for (const key of DERIVED) back(result, before, key);
  for (const [key, value] of Object.entries(result)) {
    const was = before[key];
    if (!isObject(value) || !isObject(was)) continue;
    const fields = derivedFields(key, attributes);
    if (fields.length > 0) {
      const input = { ...value };
      for (const name of fields) back(input, was, name);
      result[key] = input;
    }
    if (key === MEASUREMENTS_KEY && sameJson(withoutResults(value), withoutResults(was))) result[key] = was;
  }
  return result;
}

/**
 * Het bestand van nu, zonder wat Calc bij de ander uitrekende op plekken die hier echt wijzigen. Zette de ander een regel
 * boven deze, dan is alleen het volgnummer van deze anders; dat mag een andere hoeveelheid hier niet tegenhouden.
 * `changes` krijgt op zo'n plek de waarde van de ander als die precies hetzelfde invulde.
 */
function withoutTheirResults(now: IfcxDocument, theirs: Map<string, IfcxNode>, base: Map<string, IfcxNode>, changes: IfcxDocument): IfcxDocument | null {
  const mine = new Map(changes.data.map((node) => [node.path, node]));
  const back = new Map<string, Attributes>();
  for (const [path, was] of base) {
    const other = theirs.get(path);
    if (!other || sameJson(other.attributes, was.attributes)) continue;
    const input = inputOnly(other.attributes, was.attributes);
    const own = mine.get(path);
    if (!own) {
      // Hier weggehaald, en bij de ander alleen anders uitgerekend.
      if (sameJson(input, was.attributes)) back.set(path, was.attributes);
      continue;
    }
    for (const [key, value] of Object.entries(own.attributes ?? {})) {
      if (was.attributes[key] === undefined || other.attributes[key] === undefined || sameJson(value, was.attributes[key])) continue;
      if (sameJson(input[key], was.attributes[key])) back.set(path, { ...back.get(path), [key]: was.attributes[key] });
      else if (sameJson(input[key], value)) own.attributes[key] = other.attributes[key];
    }
  }
  if (back.size === 0) return null;
  const last = new Map(now.data.map((node, i) => [node?.path, i]));
  return { ...now, data: now.data.map((node, i) => {
    const values = last.get(node?.path) === i ? back.get(node.path) : undefined;
    if (!values) return node;
    return { ...node, attributes: mine.has(node.path) ? { ...node.attributes, ...values } : values };
  }) };
}

/** Een botsing: niets opslaan, en zeggen waar. `places` zijn paden, eventueel met wat erachter staat. */
function clash(places: string[], ...versions: Map<string, IfcxNode>[]): Error {
  const names = places.map((place) => {
    let node: IfcxNode | undefined;
    let child: IfcxNode | undefined;
    for (const version of versions) for (const [path, candidate] of version) {
      if ((place !== path && !place.startsWith(`${path}/`)) || path.length < (node?.path.length ?? 0)) continue;
      node ??= candidate;
      if (path.length > node.path.length) [node, child] = [candidate, undefined];
      // Een plek onder een hoofdstuk: noem de regel die daar staat.
      child ??= version.get(candidate.children?.[place.slice(path.length + 1)] ?? '');
    }
    node = child ?? node;
    const { attributes } = node ?? {};
    const row = attributes && ITEM_KEY in attributes ? [attributes[NAME_KEY], attributes[DESCRIPTION_KEY]].filter(Boolean).join(' ') : '';
    return (row || String(attributes?.['openaec::label'] ?? '') || place).slice(0, 80);
  });
  const all = [...new Set(names)];
  return new Error(uiText('files.ifcxClash', 'Not saved: someone else changed the same thing in this file after you opened it: {{places}}. Save your version under another name.',
    { places: all.slice(0, 5).join('; ') + (all.length > 5 ? '; …' : '') }));
}

/** De regels onder één ouder op volgorde, met wat allebei de kanten deden. `null` als ze anders sorteerden. */
function mergeOrder(present: string[], base: string[], ours: string[], theirs: string[]): string[] | null {
  const common = (list: string[]) => list.filter((path) => [present, base, ours, theirs].every((other) => other.includes(path)));
  const [was, mine, other] = [base, ours, theirs].map((list) => common(list).join('\n'));
  if (mine !== was && other !== was && mine !== other) return null;
  const [lead, follow] = mine !== was ? [ours, theirs] : [theirs, ours];
  const result = lead.filter((path) => present.includes(path));
  follow.forEach((path, i) => {
    if (!present.includes(path) || result.includes(path)) return;
    const previous = follow.slice(0, i).reverse().find((before) => result.includes(before));
    result.splice(previous === undefined ? 0 : result.indexOf(previous) + 1, 0, path);
  });
  return [...result, ...present.filter((path) => !result.includes(path))];
}

/** De wijzigingen van de gebruiker (`opened` → `ours`) in het bestand zoals het nu is. */
export async function mergeIntoCurrent(current: string, opened: string, ours: string, modifiedAt?: string): Promise<string> {
  const [now, before, mine] = [current, opened, ours].map(read);
  const [theirs, base, own] = [now, before, mine].map(byPath);
  const extraHistory = new Map<string, unknown[]>();
  const clashes: string[] = [];

  const changes: IfcxDocument = { ...mine, header: before.header, imports: before.imports, data: mine.data.map((node) => {
    const was = base.get(node.path);
    if (!was) return node;
    // Namen van kinderen zijn voor de lezer. Twee nieuwe regels heten al snel allebei `resource_3`.
    const theirChildren: Record<string, string> = theirs.get(node.path)?.children ?? {};
    const oldName = new Map(Object.entries(was.children ?? {}).map(([name, path]) => [path, name]));
    const kept = Object.entries(node.children ?? {}).filter(([, path]) => oldName.has(path)).map(([, path]) => [oldName.get(path)!, path]);
    const names = new Set([...Object.keys(theirChildren), ...Object.keys(was.children ?? {}), ...kept.map(([name]) => name)]);
    const added = Object.entries(node.children ?? {}).filter(([, path]) => !oldName.has(path)).map(([name, path]) => {
      let free = name;
      for (let n = 2; names.has(free); n++) free = `${name}_${n}`;
      names.add(free);
      return [free, path];
    });
    const history = node.attributes?.[HISTORY_KEY];
    if (Array.isArray(history)) {
      const known = Array.isArray(was.attributes[HISTORY_KEY]) ? was.attributes[HISTORY_KEY] as unknown[] : [];
      const extra = history.filter((entry) => !known.some((old) => sameJson(old, entry)));
      if (extra.length > 0) extraHistory.set(node.path, extra);
    }
    return { ...node, ...(node.children || childrenOf(was).length > 0 ? { children: Object.fromEntries([...kept, ...added]) } : {}), attributes: inputOnly(node.attributes ?? {}, was.attributes) };
  }) };

  // € 10 per m en € 12 per m²: samen € 12 per m, en dat bedoelde niemand.
  const mineNow = byPath(changes);
  for (const [path, was] of base) {
    const [a, b] = [mineNow.get(path), theirs.get(path)];
    if (!(ITEM_KEY in was.attributes) || !a || !b) continue;
    const other = inputOnly(b.attributes, was.attributes);
    const unit = (attributes: Attributes) => field(attributes, ITEM_KEY, 'unit') !== field(was.attributes, ITEM_KEY, 'unit');
    const numbers = (attributes: Attributes) => [PRICE_KEY, RESOURCE_KEY, MEASUREMENTS_KEY].some((key) => !sameJson(attributes[key], was.attributes[key]));
    if ((unit(a.attributes) && numbers(other)) || (unit(other) && numbers(a.attributes))) clashes.push(path);
  }
  if (clashes.length > 0) throw clash(clashes, base, theirs, own);

  let text: string;
  const { save, saveOnto } = await ifcxSave();
  const input = withoutTheirResults(now, theirs, base, changes);
  const file = input ? save(current, JSON.stringify(now), JSON.stringify(input)) : current;
  try { text = saveOnto(file, opened, JSON.stringify(before), JSON.stringify(changes), SEPARATE); } catch (error) {
    const places = /in this file: ([^]*)\.$/.exec((error as Error).message)?.[1].split(', ');
    throw places ? clash(places, base, theirs, own) : error;
  }

  const merged = read(text);
  const nodes = byPath(merged);
  const isRow = (path: string) => ITEM_KEY in (nodes.get(path)?.attributes ?? {});
  // Verplaatsten ze allebei dezelfde regel, dan staat hij nu op twee plekken of nergens meer.
  const parents = new Map<string, number>();
  for (const node of nodes.values()) for (const child of childrenOf(node)) parents.set(child, (parents.get(child) ?? 0) + 1);
  const reached = new Set<string>();
  const visit = (path: string) => { if (!reached.has(path)) { reached.add(path); childrenOf(nodes.get(path)).forEach(visit); } };
  for (const path of nodes.keys()) if (!parents.has(path)) visit(path);
  const astray = [...nodes.keys()].filter((path) => isRow(path) && (parents.get(path) !== 1 || !reached.has(path)));
  if (astray.length > 0) throw clash(astray, base, theirs, own);

  const order = (version: Map<string, IfcxNode>, parent: string) => childrenOf(version.get(parent)).filter((path) => ITEM_KEY in (version.get(path)?.attributes ?? {}))
    .sort((a, b) => Number(field(version.get(a)!.attributes, ITEM_KEY, 'sortOrder') ?? 0) - Number(field(version.get(b)!.attributes, ITEM_KEY, 'sortOrder') ?? 0));
  const places = new Map<string, number>();
  for (const parent of nodes.keys()) {
    const present = childrenOf(nodes.get(parent)).filter(isRow);
    if (present.length === 0) continue;
    const sorted = mergeOrder(present, order(base, parent), order(own, parent), order(theirs, parent));
    if (!sorted) throw clash([parent], base, theirs, own);
    const numbers = sorted.map((path) => Number(field(nodes.get(path)!.attributes, ITEM_KEY, 'sortOrder') ?? 0));
    // Staan ze al goed, dan blijven de getallen van het bestand.
    if (numbers.some((number, i) => i > 0 && number <= numbers[i - 1])) sorted.forEach((path, i) => places.set(path, i));
  }
  for (const { path, attributes } of merged.data) {
    if (places.has(path) && isObject(attributes?.[ITEM_KEY])) attributes[ITEM_KEY] = { ...attributes[ITEM_KEY] as Json, sortOrder: places.get(path) };
  }
  for (const [path, extra] of extraHistory) {
    const node = merged.data.filter((candidate) => candidate.path === path).pop();
    if (node) node.attributes = { ...node.attributes, [HISTORY_KEY]: [...(nodes.get(path)?.attributes[HISTORY_KEY] as unknown[] | undefined ?? []), ...extra] };
  }

  const project = calcIfcxToProject(merged);
  if (!project) return text;
  const { schedule } = project;
  project.items = recalculateItems(project.items, effectiveTarieven(schedule), schedule.priceRounding, schedule.measurementDecimals);
  return saveInto({ text }, { ...project, modifiedAt: modifiedAt ?? project.modifiedAt }, 'upgrade').content;
}

/** Kort kenmerk van een tekst, om te zien of een bestand nog is zoals wij het achterlieten. */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return `${text.length}-${(hash >>> 0).toString(36)}`;
}

/** Wat er van de begroting in een bestand staat, zonder de tijd van opslaan en zonder wat er open- of dichtgeklapt stond. */
const estimateIn = (doc: IfcxDocument): string | null => {
  const project = calcIfcxToProject(doc);
  return project && JSON.stringify(projectToIfcx({ ...project, createdAt: '-', modifiedAt: '-',
    schedule: { ...project.schedule, activeBranchId: undefined },
    items: project.items.map((item) => ({ ...item, isCollapsed: false, measurementLinesCollapsed: undefined })) }));
};

/** `merged`: iemand anders wijzigde de begroting ook, en dat staat nu in het bestand maar nog niet op het scherm. */
export interface FileToSave extends FileToWrite { merged?: boolean }

/** Als `fileToWrite`, voor een bestand dat er al staat: `onDisk` is de tekst ervan, vlak voor het schrijven gelezen. */
export async function fileToSave(path: string, json: string, onDisk: string | undefined): Promise<FileToSave> {
  if (onDisk === undefined || !isIfcxPath(path)) return fileToWrite(path, json);
  const { ifcxSource: source, ...project } = deserializeProject(json);
  if (!source || onDisk === source.text) return fileToWrite(path, json);
  let now: IfcxDocument;
  try { now = read(onDisk); } catch { return fileToWrite(path, json); }
  if (!Array.isArray(now?.data)) return fileToWrite(path, json);
  // Zette een ander programma er alleen eigen gegevens bij, dan gaat het verder vanaf dat bestand.
  if (estimateIn(now) === estimateIn(read(source.text))) return saveInto({ ...source, text: onDisk }, project as ProjectFile);

  const mine = saveInto(source, project as ProjectFile);
  const content = mine.content === source.text ? onDisk : await mergeIntoCurrent(onDisk, source.text, mine.content, project.modifiedAt);
  // Het scherm toont de wijzigingen van de ander nog niet. De volgende keer telt dus weer wat Calc zelf schreef als
  // begin, en niet het samengevoegde bestand: anders gaan die wijzigingen er dan weer uit.
  const ifcxSource: IfcxSource = { ...mine.ifcxSource!, onDisk: fingerprint(content) };
  return { content, ifcxSource, merged: source.onDisk !== fingerprint(onDisk) };
}
