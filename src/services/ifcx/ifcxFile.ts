import { deserializeProject } from '@/services/file/fileService';
import { TOTALS_KEY } from './calcSchema';
import { calcIfcxToProject, isCalcIfcx } from './readProject';
import { projectToIfcx, serializeIfcx, type IfcxDocument } from './writeProject';

/** `.ifcx` op schijf is IFCX; de andere eigen extensies zijn het `.ifcCalc`-formaat. */
export const isIfcxPath = (path: string): boolean => /\.ifcx$/i.test(path);

/** De inhoud voor een bestand met deze naam, met dezelfde migraties als bij het openen. `json` is het project zoals `serializeProject` het geeft. */
export const fileContentFor = (path: string, json: string): string =>
  (isIfcxPath(path) ? serializeIfcx(deserializeProject(json)) : json);

const OWN_SCHEMA = /^https:\/\/github\.com\/OpenAEC-Foundation\/ifcx-schema\/releases\/download\/v[\d.]+\/openaec\.ifcx$/;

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
 * Gaat er niets verloren als Calc dit bestand opnieuw schrijft? Een andere tool (of een nieuwere
 * Calc) kan knopen, attributen of waarden hebben toegevoegd of aangepast die Calc niet overneemt;
 * dan mag Opslaan het bestand niet vervangen. Vergelijkt met wat Calc er zelf van zou maken.
 */
function onlyOwnContent(doc: IfcxDocument): boolean {
  const sources = doc.imports ?? [];
  if (Object.keys(doc.schemas ?? {}).length > 0 || !Array.isArray(sources) || sources.some((entry) => !OWN_SCHEMA.test(entry?.uri ?? ''))) return false;
  const project = calcIfcxToProject(doc);
  if (!project) return false;
  // De versie van het project gaat bij het lezen omhoog; dat is geen verschil in inhoud.
  const written = projectToIfcx({ ...project, version: formatVersionOf(doc) ?? project.version });
  // Wat een ander buiten `data` heeft gezet; tijd en schemaversie mogen verschillen.
  const { timestamp: _timestamp, openaecSchema: _schema, ...header } = doc.header ?? {};
  const { header: _header, imports, schemas: _schemas, data: _data, ...rest } = doc;
  if (Object.keys(rest).length > 0 || !contains(written.header, header) || (imports ?? []).some((entry) => Object.keys(entry).length > 1)) return false;
  const rewritten = new Map(written.data.map((node) => [node.path, node]));
  const seen = new Set<string>();
  return doc.data.every((node) => {
    if (!node || typeof node !== 'object') return false;
    const own = rewritten.get(node.path);
    if (!own || seen.has(node.path)) return false;
    seen.add(node.path);
    return contains(own, node);
  });
}

const formatVersionOf = (doc: IfcxDocument): string | undefined => {
  for (const node of doc.data) {
    const file = node?.attributes?.['openaec::calc::document'] as { formatVersion?: string } | undefined;
    if (file) return file.formatVersion;
  }
  return undefined;
};

/** Mag Opslaan dit geopende bestand vervangen? Zo niet, dan opent het als nieuw, nog niet opgeslagen document. */
export function canSaveInPlace(path: string, content: string): boolean {
  let doc: IfcxDocument;
  try { doc = JSON.parse(content); } catch { return true; }
  if (!isCalcIfcx(doc?.data)) return true;
  return isIfcxPath(path) && onlyOwnContent(doc);
}

/** Een compleet Calc-project in deze tekst: IFCX of het eigen formaat. */
export function holdsCalcProject(content: string): boolean {
  try {
    const doc = JSON.parse(content);
    return isCalcIfcx(doc?.data) || (!!doc?.schedule && Array.isArray(doc.items));
  } catch { return false; }
}
