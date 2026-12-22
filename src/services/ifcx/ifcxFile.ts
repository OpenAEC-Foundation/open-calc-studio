import type { IfcxSource, ProjectFile } from '@/types/costModel';
import { uiText } from '@/i18n/uiText';
import { isIfcxPath } from '@/services/file/ownFormat';
import { deserializeProject } from '@/services/file/fileService';
import { TOTALS_KEY } from './calcSchema';
import { isWrittenRight, mergeIfcx } from './lossless';
import { lostFields } from './lostFields';
import { calcIfcxToProject, isCalcIfcx, openedPaths } from './readProject';
import { isNewerSchema, SCHEMA_IMPORT } from './schemaOf';
import { projectToIfcx, type IfcxDocument } from './writeProject';

export const withoutMark = (text: string): string => (text.startsWith('\uFEFF') ? text.slice(1) : text);

/** `ifcxSource` hoort na het schrijven op het document: vanaf dat bestand begint het vergelijken opnieuw. */
export interface FileToWrite { content: string; ifcxSource?: IfcxSource }

/**
 * De inhoud voor een `.ifcx`-bestand; een andere naam is een fout, want Calc bewaart niets anders (#244).
 * `json` is het project zoals `serializeProject` het geeft, eventueel met `ifcxSource`: het
 * IFCX-bestand waar het uit komt. Alles wat daarin stond blijft staan.
 * `onDisk` is wat er nu op die plek staat: een ander programma kan het intussen hebben opgeslagen.
 */
export function fileToWrite(path: string, json: string, onDisk?: string): FileToWrite {
  if (!isIfcxPath(path)) throw new Error(uiText('files.ifcxNameOnly', 'An estimate is saved as an .ifcx file. Choose a name that ends in .ifcx.'));
  const { ifcxSource, ...project } = deserializeProject(json);
  return ifcxSource ? saveInto(latest(ifcxSource, onDisk), project) : writeAnew(project);
}

/**
 * De projectgegevens voor een programma waar Calc in zit; dat is geen bestandsformaat. Het geopende
 * IFCX-bestand gaat mee als er gegevens van andere software in staan.
 */
export function projectDataFor(json: string): string {
  if (!json.includes('"ifcxSource"')) return json;
  const { ifcxSource, ...project } = JSON.parse(json) as ProjectFile;
  return !ifcxSource || hasForeignContent(ifcxSource.text) ? json : JSON.stringify(project, null, 2);
}

export const fileContentFor = (path: string, json: string): string => fileToWrite(path, json).content;

/** Voegt de bron toe aan de tekst van een project, zonder die opnieuw te hoeven lezen. */
export const withIfcxSource = (json: string, source: IfcxSource | undefined): string =>
  (source ? json.replace(/\s*\}\s*$/, () => `,\n  "ifcxSource": ${JSON.stringify(source)}\n}`) : json);

function writeAnew(project: ProjectFile): FileToWrite {
  const doc = projectToIfcx(project);
  const content = JSON.stringify(doc, null, 2);
  // Een begroting uit een ouder bestand of een import: alles moet in het nieuwe bestand staan (#244).
  const lost = lostFields(project, calcIfcxToProject(JSON.parse(content)));
  if (lost.length > 0) throw notKept(lost);
  return { content, ifcxSource: { text: content, base: untimed(doc) } };
}

const notKept = (fields: string[]) => new Error(uiText('files.ifcxNotKept',
  'Not saved: these data would be lost in the .ifcx file: {{fields}}. No file has been changed.', { fields: fields.join(', ') }));

const documentOf = (doc: IfcxDocument) => doc.data.find((node) => 'openaec::calc::document' in (node?.attributes ?? {}))
  ?.attributes['openaec::calc::document'] as { formatVersion?: string; modifiedAt?: string } | undefined;

/** Het bestand zonder de tijd van opslaan: die is geen wijziging van de gebruiker. */
function untimed(doc: IfcxDocument): string {
  const blank = (value: unknown) => (value && typeof value === 'object' && 'modifiedAt' in value ? { ...value, modifiedAt: '' } : value);
  const times = ['openaec::calc::document', 'openaec::project::metadata'];
  return JSON.stringify({ ...doc, header: { ...doc.header, timestamp: '' },
    data: doc.data.map((node) => (times.some((key) => key in node.attributes)
      ? { ...node, attributes: Object.fromEntries(Object.entries(node.attributes).map(([key, value]) => [key, times.includes(key) ? blank(value) : value])) } : node)) });
}

/** Wat Calc nu zou schrijven voor dit project, om later te zien of er iets veranderd is. */
export function baseOf(json: string, opened: string): string {
  const { ifcxSource: _source, ...project } = deserializeProject(json);
  return untimed(projectToIfcx(project, { opened: openedPaths(JSON.parse(withoutMark(opened))) }));
}

/** Bewaarde een ander programma het bestand na het openen, dan komt de begroting in dat nieuwere bestand. */
function latest(source: IfcxSource, onDisk: string | undefined): IfcxSource {
  if (onDisk === undefined || onDisk === source.text) return source;
  let now: IfcxDocument;
  try { now = JSON.parse(withoutMark(onDisk)); } catch { return source; }
  if (!Array.isArray(now?.data)) return source;
  // De begroting zelf mag dan niet veranderd zijn: Calc kan niet kiezen tussen twee versies.
  const estimate = (doc: IfcxDocument) => {
    const project = calcIfcxToProject(doc);
    return project && untimed(projectToIfcx(project));
  };
  if (estimate(now) !== estimate(JSON.parse(withoutMark(source.text)))) {
    throw new Error(uiText('files.ifcxChanged', 'Not saved: another program changed the estimate in this file after you opened it. Save your version under another name.'));
  }
  return { ...source, text: onDisk };
}

function saveInto(source: IfcxSource, project: ProjectFile): FileToWrite {
  const opened = JSON.parse(withoutMark(source.text)) as IfcxDocument;
  const plain = (doc: IfcxDocument) => JSON.parse(JSON.stringify(doc)) as IfcxDocument;
  const ours = plain(projectToIfcx(project, { opened: openedPaths(opened) }));
  // Ook na de eerste keer opslaan kan er iets bij komen wat niet in het bestand past.
  // Vóór de vergelijking hieronder: die ziet een onbekend veld niet als wijziging.
  const unfit = lostFields(project, calcIfcxToProject(ours));
  if (unfit.length > 0) throw notKept(unfit);
  const base = untimed(ours);
  if (source.base === base) return { content: source.text, ifcxSource: source };

  const calc = isCalcIfcx(opened.data);
  const read = (doc: IfcxDocument) => plain(projectToIfcx(calcIfcxToProject(doc)!, { opened: openedPaths(doc) }));
  // Wat Calc bij het openen zelf liet vallen of aanvulde, is geen wijziging van de gebruiker.
  const known = source.base ? JSON.parse(source.base) as IfcxDocument : calc ? read(opened) : ours;
  const version = documentOf(opened)?.formatVersion;
  const upgrade = !!version && isNewerSchema(documentOf(ours)!.formatVersion!, version);
  const content = mergeIfcx(source.text, known, ours, { complete: !calc ? 'new' : upgrade ? 'upgrade' : undefined });

  // Liever een fout dan verlies: het nieuwe bestand moet geven wat de tool toont.
  const result = read(JSON.parse(withoutMark(content)) as IfcxDocument);
  if (!isWrittenRight(result, ours) && !(calc && isWrittenRight(result, ours, known, read(opened)))) {
    const lost = lostFields(project, calcIfcxToProject(JSON.parse(withoutMark(content))));
    throw notKept(lost.length > 0 ? lost : ['openaec::calc']);
  }
  return { content, ifcxSource: { text: content, base } };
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
 * Mag Opslaan dit geopende bestand vervangen? Alleen als het al IFCX is: wat Calc niet kent blijft
 * staan. Een ouder bestand blijft zoals het is, ook als het de naam `.ifcx` kreeg (#244).
 */
export function canSaveInPlace(path: string, content: string): boolean {
  if (!isIfcxPath(path)) return false;
  try { return Array.isArray(JSON.parse(withoutMark(content))?.data); } catch { return false; }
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
