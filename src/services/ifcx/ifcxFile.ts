import type { IfcxSource, ProjectFile } from '@/types/costModel';
import { uiText } from '@/i18n/uiText';
import { deserializeProject } from '@/services/file/fileService';
import { TOTALS_KEY } from './calcSchema';
import { mergeIfcx, sameJson } from './lossless';
import { calcIfcxToProject, isCalcIfcx, isCalcNode } from './readProject';
import { SCHEMA_IMPORT } from './schemaOf';
import { projectToIfcx, type IfcxDocument, type OpenedPaths } from './writeProject';

/** `.ifcx` op schijf is IFCX; de andere eigen extensies zijn het `.ifcCalc`-formaat. */
export const isIfcxPath = (path: string): boolean => /\.ifcx$/i.test(path);

export const withoutMark = (text: string): string => (text.startsWith('\uFEFF') ? text.slice(1) : text);

/** `ifcxSource` hoort na het schrijven op het document: vanaf dat bestand begint het vergelijken opnieuw. */
export interface FileToWrite { content: string; ifcxSource?: IfcxSource }

/**
 * De inhoud voor een bestand met deze naam. `json` is het project zoals `serializeProject` het
 * geeft, eventueel met `ifcxSource`: het IFCX-bestand waar het uit komt. Een `.ifcx` houdt alles
 * wat daarin stond; een `.ifcCalc` neemt dat bestand mee als er gegevens van andere software in staan.
 */
export function fileToWrite(path: string, json: string): FileToWrite {
  if (isIfcxPath(path)) {
    const { ifcxSource, ...project } = deserializeProject(json);
    return ifcxSource ? saveInto(ifcxSource, project) : writeAnew(project);
  }
  if (!json.includes('"ifcxSource"')) return { content: json };
  const { ifcxSource, ...project } = JSON.parse(json) as ProjectFile;
  if (!ifcxSource) return { content: json };
  return { content: hasForeignContent(ifcxSource.text) ? json : JSON.stringify(project, null, 2), ifcxSource };
}

export const fileContentFor = (path: string, json: string): string => fileToWrite(path, json).content;

/** Voegt de bron toe aan de tekst van een project, zonder die opnieuw te hoeven lezen. */
export const withIfcxSource = (json: string, source: IfcxSource | undefined): string =>
  (source ? json.replace(/\s*\}\s*$/, () => `,\n  "ifcxSource": ${JSON.stringify(source)}\n}`) : json);

function writeAnew(project: ProjectFile): FileToWrite {
  const doc = projectToIfcx(project);
  const content = JSON.stringify(doc, null, 2);
  return { content, ifcxSource: { text: content, base: untimed(doc) } };
}

function openedPaths(doc: { data?: unknown }): OpenedPaths {
  const all = new Set<string>(), calc = new Set<string>();
  for (const node of Array.isArray(doc.data) ? doc.data : []) {
    if (typeof node?.path !== 'string') continue;
    all.add(node.path);
    if (isCalcNode(node)) calc.add(node.path);
  }
  return { all, calc };
}

const documentOf = (doc: IfcxDocument) => doc.data.find((node) => 'openaec::calc::document' in (node.attributes ?? {}))
  ?.attributes['openaec::calc::document'] as { formatVersion?: string; modifiedAt?: string } | undefined;

/** Het bestand zonder de tijd van opslaan: die is geen wijziging van de gebruiker. */
function untimed(doc: IfcxDocument): string {
  const file = documentOf(doc);
  return JSON.stringify({ ...doc, header: { ...doc.header, timestamp: '' },
    data: doc.data.map((node) => (file && node.attributes['openaec::calc::document'] === file
      ? { ...node, attributes: { ...node.attributes, 'openaec::calc::document': { ...file, modifiedAt: '' } } } : node)) });
}

/** Wat Calc nu zou schrijven voor dit project, om later te zien of er iets veranderd is. */
export function baseOf(json: string, opened: string): string {
  const { ifcxSource: _source, ...project } = deserializeProject(json);
  return untimed(projectToIfcx(project, { opened: openedPaths(JSON.parse(withoutMark(opened))) }));
}

/** Eén bestand onthouden: na opslaan is al bekend wat Calc van het nieuwe bestand begrijpt. */
let lastRead: { text: string; known: IfcxDocument } | undefined;

function saveInto(source: IfcxSource, project: ProjectFile): FileToWrite {
  const opened = JSON.parse(withoutMark(source.text)) as IfcxDocument;
  const paths = openedPaths(opened);
  const plain = (doc: IfcxDocument) => JSON.parse(JSON.stringify(doc)) as IfcxDocument;
  const ours = plain(projectToIfcx(project, { opened: paths }));
  const base = untimed(ours);
  if (source.base === base) return { content: source.text, ifcxSource: source };

  const calc = isCalcIfcx(opened.data);
  const read = (doc: IfcxDocument, from: OpenedPaths) => {
    const { ifcxSource: _source, ...known } = calcIfcxToProject(doc)!;
    return plain(projectToIfcx(known, { opened: from }));
  };
  const known = !calc ? JSON.parse(source.base ?? untimed(ours)) as IfcxDocument
    : lastRead?.text === source.text ? lastRead.known : read(opened, paths);
  const upgrade = calc && documentOf(opened)?.formatVersion !== documentOf(ours)?.formatVersion;
  const content = mergeIfcx(source.text, known, ours, { complete: calc ? upgrade ? 'upgrade' : undefined : 'new' });

  // Liever een fout dan verlies: het nieuwe bestand moet hetzelfde project geven als de tool toont.
  const written = JSON.parse(withoutMark(content)) as IfcxDocument;
  const result = read(written, openedPaths(written));
  if (!sameProject(result, read(ours, paths))) {
    // Staat er niets van een ander in, dan kan Calc het bestand gewoon helemaal opnieuw schrijven.
    if (calc && !hasForeignContent(source.text)) return writeAnew(project);
    throw new Error(uiText('files.ifcxNotKept', 'Not saved: this .ifcx file holds data of other software that would be lost. Use Save as to keep your estimate as .ifcCalc.'));
  }
  lastRead = { text: content, known: result };
  return { content, ifcxSource: { text: content, base } };
}

/** Hetzelfde project? Op pad vergeleken: de volgorde van knopen en namen van kinderen zijn geen inhoud. */
function sameProject(a: IfcxDocument, b: IfcxDocument): boolean {
  const nodes = (doc: IfcxDocument) => Object.fromEntries(doc.data.map((node) => [node.path,
    { attributes: node.attributes, children: Object.fromEntries(Object.values(node.children ?? {}).map((path) => [path, true])) }]));
  return sameJson(nodes(a), nodes(b));
}

/** Staat alles uit `file` met dezelfde waarde in `own`? Wat Calc er zelf bij schrijft mag. */
function contains(own: unknown, file: unknown): boolean {
  if (Array.isArray(file)) return Array.isArray(own) && own.length === file.length && file.every((entry, i) => contains(own[i], entry));
  if (file && typeof file === 'object') {
    return !!own && typeof own === 'object'
      // De totalen rekent Calc zelf uit.
      && Object.entries(file).every(([key, value]) => key === TOTALS_KEY || key in own && contains((own as Record<string, unknown>)[key], value));
  }
  return own === file;
}

/**
 * Staat er in dit IFCX-bestand iets wat Calc niet kent? Een andere tool (of een nieuwere Calc) kan
 * knopen, attributen of waarden hebben toegevoegd. Vergelijkt met wat Calc er zelf van zou maken.
 */
export function hasForeignContent(text: string): boolean {
  if (lastChecked?.text !== text) lastChecked = { text, foreign: findForeignContent(text) };
  return lastChecked.foreign;
}

/** Een ingebedde Calc vraagt dit bij elke wijziging voor hetzelfde bestand. */
let lastChecked: { text: string; foreign: boolean } | undefined;

function findForeignContent(text: string): boolean {
  let doc: IfcxDocument;
  try { doc = JSON.parse(withoutMark(text)); } catch { return true; }
  const sources = doc.imports ?? [];
  if (Object.keys(doc.schemas ?? {}).length > 0 || !Array.isArray(sources) || sources.some((entry) => !SCHEMA_IMPORT.test(entry?.uri ?? ''))) return true;
  const project = calcIfcxToProject(doc);
  if (!project) return true;
  // De versie van het project gaat bij het lezen omhoog; dat is geen verschil in inhoud.
  const written = projectToIfcx({ ...project, version: documentOf(doc)?.formatVersion ?? project.version });
  // Wat een ander buiten `data` heeft gezet; tijd en schemaversie mogen verschillen.
  const { timestamp: _timestamp, openaecSchema: _schema, ...header } = doc.header ?? {};
  const { header: _header, imports, schemas: _schemas, data: _data, ...rest } = doc;
  if (Object.keys(rest).length > 0 || !contains(written.header, header) || (imports ?? []).some((entry) => Object.keys(entry).length > 1)) return true;
  const rewritten = new Map(written.data.map((node) => [node.path, node]));
  const seen = new Set<string>();
  return !doc.data.every((node) => {
    if (!node || typeof node !== 'object') return false;
    const own = rewritten.get(node.path);
    if (!own || seen.has(node.path)) return false;
    seen.add(node.path);
    return contains(own, node);
  });
}

/**
 * Mag Opslaan dit geopende bestand vervangen? Een `.ifcx` altijd: wat Calc niet kent blijft staan.
 * IFCX onder een andere naam (`.json`) niet, want dan zou het bestand van formaat wisselen.
 */
export function canSaveInPlace(path: string, content: string): boolean {
  let doc: { data?: unknown; schedule?: unknown };
  try { doc = JSON.parse(withoutMark(content)); } catch { return true; }
  return isIfcxPath(path) || !!doc?.schedule || !Array.isArray(doc?.data);
}

/** Een compleet Calc-project in deze tekst: IFCX of het eigen formaat. */
export function holdsCalcProject(content: string): boolean {
  try {
    const doc = JSON.parse(withoutMark(content));
    return isCalcIfcx(doc?.data) || (!!doc?.schedule && Array.isArray(doc.items));
  } catch { return false; }
}

const nodesOf = (json: string): unknown[] => (JSON.parse(withoutMark(json)) as { data: unknown[] }).data;

/**
 * Kan de begroting naast de rest in dit bestand van een andere tool? Niet bij exports van Calc zelf
 * van vóór het gedeelde schema: die worden geïmporteerd, niet aangevuld.
 */
export const canAddEstimateTo = (json: string): boolean => !nodesOf(json).some((node) => {
  const { attributes, children } = (node ?? {}) as { attributes?: object; children?: object };
  return Object.keys(attributes ?? {}).some((key) => /^ifcx::(ocs|cost)::/.test(key)) || Object.values(children ?? {}).some((child) => !!child && typeof child === 'object');
});

/**
 * Een bestand met onderdelen van een Calc-project maar zonder het project zelf is beschadigd. Het
 * opent dan niet als (deels) lege begroting: liever een fout dan verlies.
 */
export function assertComplete(json: string): void {
  if (!nodesOf(json).some(isCalcNode)) return;
  throw new Error(uiText('files.ifcxIncomplete', 'This IFCX file is incomplete: it holds parts of an estimate, but not the estimate itself.'));
}
