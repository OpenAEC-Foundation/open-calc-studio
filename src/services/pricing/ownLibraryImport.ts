// Turn a file into an own price library (issue #104): library JSON, a CSV or
// Excel table, a BMEcat/DICO supplier catalogue, a ZSX price list or a BC3
// price database (#127). Every format ends up as
// library JSON and goes through parseLibraryJson, so validation and article IDs
// are the same as for the built-in libraries.
import type { ResourceLibraryItem, ResourceType } from '@/types/costModel';
import { uiText } from '@/i18n/uiText';
import { decodeCsvText, parseCsv, autoDetectMapping, type TabularData } from '@/services/importers/genericTabularImporter';
import { loadWorkbookReader } from '@/services/importers/loadWorkbookReader';
import { importBmecat } from '@/services/importers/bmecatImporter';
import { importKetenstandaard, looksLikeKetenstandaard } from '@/services/importers/ketenstandaardImporter';
import { importZsx } from '@/services/importers/zsxImporter';
import { bc3PriceList, decodeBc3 } from '@/services/importers/bc3Importer';
import { xmlRecordTable } from '@/services/importers/xmlRecordTable';
import { parseAmount } from '@/services/importers/core';
import { parseLibraryJson } from './libraryJson';
import { isBuiltInCatalogueId } from './priceLibraries';
import { getOwnLibrary, listOwnLibraries, ownLibraryItems, ownLibraryJson, type OwnLibrary, type OwnLibraryInfo, type OwnLibraryJson, type OwnLibraryOrigin } from './ownLibraries';

export const OWN_LIBRARY_FILE_TYPES = '.json,.csv,.tsv,.txt,.xlsx,.xls,.xml,.bmecat,.zsx,.bc3';

export interface PrepareOptions {
  /**
   * Re-import: the file becomes a newer version of this own library and keeps
   * its catalogue ID, so price links in estimates stay valid even when the file
   * has another name or ID.
   */
  updateId?: string;
  now?: Date;
  /** Source column index to library field; overrides header detection. */
  columnMapping?: LibraryColumnMapping;
  /** The format the user chose (for example ZSX for a .xml file); overrides detection. */
  format?: OwnLibraryOrigin;
  /** Type of the articles whose type the file does not tell. */
  resourceType?: ResourceType;
  /**
   * Currency of the prices when the file does not state it, as the user chose
   * or as in the open estimate. Without one a price update is never possible.
   */
  currency?: string;
}

export const LIBRARY_COLUMN_FIELDS = ['ignore', 'code', 'description', 'unit', 'unitPrice', 'priceQuantity', 'type', 'category', 'priceDate', 'source', 'currency', 'vatBasis'] as const;
export type LibraryColumnField = typeof LIBRARY_COLUMN_FIELDS[number];
export type LibraryColumnMapping = LibraryColumnField[];

const isExcel = (fileName: string) => /\.xlsx?$/i.test(fileName);

/**
 * Parse once for a column preview; JSON, BC3, BMEcat and ZSX do not need a
 * mapping. Other XML is read as a table of its repeating element (#203).
 */
export async function readOwnLibraryTable(fileName: string, content: string | ArrayBuffer | Uint8Array): Promise<TabularData | null> {
  if (!isExcel(fileName)) return readTextTable(fileName, content);
  if (typeof content === 'string') throw invalid('expected a binary Excel file.');
  return (await loadWorkbookReader()).parseXlsxTabular(content, fileName);
}

/** The tables that are text: read without the Excel library, so without waiting for it. */
function readTextTable(fileName: string, content: string | ArrayBuffer | Uint8Array): TabularData | null {
  if (/\.xml$/i.test(fileName)) {
    const xml = typeof content === 'string' ? content : decodeCsvText(content);
    return xmlKind(xml) === 'records' ? xmlRecordTable(xml, fileName) : null;
  }
  if (/\.(csv|tsv|txt)$/i.test(fileName)) return parseCsv(typeof content === 'string' ? content : decodeCsvText(content), fileName);
  return null;
}

export function detectLibraryMapping(headers: string[]): LibraryColumnMapping {
  const generic = autoDetectMapping(headers);
  const seen = new Set<string>();
  return headers.map((h, i) => {
    const basic = generic[i];
    const field: LibraryColumnField = ['code', 'description', 'unit', 'unitPrice'].includes(basic)
      ? basic as LibraryColumnField
      : EXTRA_HEADERS.find(e => e.pattern.test(normHeader(h)))?.field ?? 'ignore';
    if (field !== 'ignore' && seen.has(field)) return 'ignore';
    seen.add(field);
    return field;
  });
}

/**
 * Does a table opened as an estimate look like a price list? Only when the
 * columns for a price library are there (code, description, a price), none of
 * an estimate (quantity, total), and nearly every row has a price. Estimates
 * almost always have a quantity or total column, and their chapter rows have
 * no price, so a real estimate rarely matches. It is only a hint: the user
 * decides.
 */
export function looksLikePriceList(data: TabularData): boolean {
  const estimate = autoDetectMapping(data.headers);
  if (estimate.includes('quantity') || estimate.includes('total')) return false;
  const library = detectLibraryMapping(data.headers);
  const price = library.indexOf('unitPrice');
  if (!library.includes('code') || !library.includes('description') || price < 0) return false;
  const rows = data.rows.filter(row => row.some(cell => String(cell ?? '').trim() !== ''));
  if (rows.length === 0) return false;
  const priced = rows.filter(row => {
    const text = String(row[price] ?? '').trim();
    return text !== '' && !parseAmount(text).invalid;
  }).length;
  return priced / rows.length >= 0.8;
}

export interface PreparedOwnLibrary {
  library: OwnLibrary;
  items: ResourceLibraryItem[];
  /** The own library this one replaces (same catalogue ID). */
  replaces?: OwnLibraryInfo;
  /** Codes of the replaced version that are not in this file; rows linked to them keep their price. */
  dropped: string[];
  /** Codes that appear more than once in the file; the later ones got a suffix (`~2`, `~3`). */
  duplicates: string[];
  warnings: string[];
  /** The file holds only changed articles; replacing a library with it loses the others. */
  partial?: boolean;
}

/** A bad file: the message is meant for the user. */
export class OwnLibraryFileError extends Error {}

function invalid(error: string): OwnLibraryFileError {
  return new OwnLibraryFileError(uiText('pricing.ownInvalid', 'This file is not a usable price library: {{error}}', { error }));
}

function baseName(fileName: string): string {
  const name = fileName.split(/[\\/]/).pop() ?? fileName;
  return name.replace(/\.[^.]+$/, '').trim() || 'own-library';
}

/** Never the catalogue ID of a built-in library: that one gets a suffix. */
function ownCatalogueId(preferred: string): string {
  const base = preferred.trim() || 'own-library';
  let id = base;
  for (let n = 2; isBuiltInCatalogueId(id); n++) id = `${base} (${n})`;
  return id;
}

const text = (value: unknown): string | undefined => typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;

type Draft = Omit<OwnLibraryJson, 'id'> & { preferredId: string };

function fromJson(content: string, fileName: string): Draft {
  let data: unknown;
  try { data = JSON.parse(content.replace(/^﻿/, '')); } catch (e) { throw invalid(e instanceof Error ? e.message : String(e)); }
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray((data as { resources?: unknown }).resources)) {
    throw invalid(uiText('pricing.ownNeedsResources', 'expected a JSON object with a list “resources”.'));
  }
  const d = data as Record<string, unknown>;
  const preferredId = text(d.id) ?? text(d.catalogueId) ?? text(d.name) ?? baseName(fileName);
  return {
    preferredId,
    name: text(d.name) ?? preferredId,
    version: text(d.version) ?? (typeof d.version === 'number' ? String(d.version) : 'unversioned'),
    ...(text(d.currency) ? { currency: text(d.currency) } : {}),
    ...(text(d.region) ? { region: text(d.region) } : {}),
    ...(text(d.description) ? { description: text(d.description) } : {}),
    resources: d.resources as unknown[],
  };
}

// Column headers on top of the generic table import (code, description, unit, price).
const EXTRA_HEADERS: { field: 'code' | 'description' | 'unitPrice' | 'priceQuantity' | 'type' | 'category' | 'priceDate' | 'source' | 'currency' | 'vatBasis'; pattern: RegExp }[] = [
  { field: 'code', pattern: /^(id|itemcode|itemno|item|artikel|articlecode|articleno|articlenumber|artikelnummer|artnr|nummer|bestelnummer|bestelnr|sku)$/ },
  { field: 'description', pattern: /^(name|title|itemname|resource|artikelomschrijving|productomschrijving)$/ },
  { field: 'unitPrice', pattern: /^(rate|unitrate|defaultunitprice|cost|unitcost|kosten|nettoprijs|netto|inkoopprijs)$/ },
  { field: 'priceQuantity', pattern: /^(prijsper|prijsperaantal|aantalperprijs|priceper|pricequantity|pricebasis)$/ },
  { field: 'type', pattern: /^(type|resourcetype|soort|middelsoort|tipo)$/ },
  { field: 'category', pattern: /^(category|categorie|group|groep|chapter|hoofdstuk|categoria|section)$/ },
  { field: 'priceDate', pattern: /^(pricedate|prijsdatum|date|datum|peildatum)$/ },
  { field: 'currency', pattern: /^(currency|valuta|moneda)$/ },
  { field: 'vatBasis', pattern: /^(vatbasis|btwbasis)$/ },
  { field: 'source', pattern: /^(source|bron|pricesource|prijsbron)$/ },
];

const TYPE_WORDS: Record<string, ResourceType> = {
  arbeid: 'arbeid', labour: 'arbeid', labor: 'arbeid',
  materiaal: 'materiaal', material: 'materiaal', materials: 'materiaal',
  materieel: 'materieel', equipment: 'materieel', plant: 'materieel', machinery: 'materieel',
  onderaannemer: 'onderaannemer', subcontractor: 'onderaannemer', subcontract: 'onderaannemer',
  overig: 'overig', other: 'overig',
};

/**
 * Article ID of a row without a code: from its description and unit, never
 * from its position, so a newer version of the file with rows added above
 * still links the same article.
 */
function contentId(description: string, unit: string): string {
  const text = `${description.trim().toLowerCase().replace(/\s+/g, ' ')}|${unit.trim().toLowerCase()}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 0x01000193); }
  return `d-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Decimal style of a whole price column: a supplier list uses one style, so
 * "1,234" in a column that also has "12.50" is a thousand, not 1.234. Null
 * when the column does not tell (each price is then read on its own).
 */
function columnDecimals(texts: string[]): 'dot' | 'comma' | null {
  let dot = false, comma = false;
  for (const text of texts) {
    const t = text.replace(/[^\d.,]/g, '');
    if (/,\d{3}\.\d+$/.test(t) || /\.\d{1,2}$/.test(t) || /\.\d{4,}$/.test(t)) dot = true;
    if (/\.\d{3},\d+$/.test(t) || /,\d{1,2}$/.test(t) || /,\d{4,}$/.test(t)) comma = true;
  }
  return dot && !comma ? 'dot' : comma && !dot ? 'comma' : null;
}

/**
 * How many units the price is for: 100 in "100", "per 100" or "100 ST". A cell
 * without a number (a supplier may write the unit there) means one. "1.000" is
 * a thousand, unless every cell of the column has three decimals ("1.000",
 * "100.000"): then a program wrote them.
 */
function priceQuantities(texts: string[]): number[] {
  const numbers = texts.map(text => /\d[\d.,]*/.exec(text)?.[0].replace(/[.,]$/, '') ?? '');
  const grouped = (n: string) => /^\d{1,3}([.,]\d{3})+$/.test(n);
  const filled = numbers.filter(n => n !== '');
  const threeDecimals = filled.length > 1 && filled.every(n => /^\d+[.,]\d{3}$/.test(n));
  return numbers.map(n => {
    const { value, invalid: bad } = parseAmount(grouped(n) && !threeDecimals ? n.replace(/[.,]/g, '') : n);
    return !bad && value > 0 ? value : 1;
  });
}

/** A price date as YYYY-MM-DD: as written, or from an Excel date cell (a day number since 1899-12-30). */
function isoDate(text: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  if (/^\d{5}(\.\d+)?$/.test(text)) {
    const days = Math.floor(Number(text));
    if (days > 20000 && days < 80000) return new Date(Date.UTC(1899, 11, 30) + days * 86_400_000).toISOString().slice(0, 10);
  }
  return null;
}

const normHeader = (h: string) => h.trim().toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[\s._/]+/g, '');

function fromTable(data: TabularData, fileName: string, provided?: LibraryColumnMapping): { draft: Draft; warnings: string[] } {
  const mapping = provided ?? detectLibraryMapping(data.headers);
  if (mapping.length !== data.headers.length || mapping.some(f => !LIBRARY_COLUMN_FIELDS.includes(f))
    || new Set(mapping.filter(f => f !== 'ignore')).size !== mapping.filter(f => f !== 'ignore').length) {
    throw invalid('Invalid or duplicate library column mapping.');
  }
  const column = (field: LibraryColumnField) => mapping.indexOf(field);
  const cCode = column('code');
  const cDesc = column('description');
  const cUnit = column('unit');
  const cPrice = column('unitPrice');
  const cPriceQuantity = column('priceQuantity');
  const cType = column('type');
  const cCat = column('category');
  const cDate = column('priceDate');
  const cSource = column('source');
  const cCurrency = column('currency');
  const cVat = column('vatBasis');
  if (cCode < 0 || cDesc < 0) {
    throw new OwnLibraryFileError(uiText('pricing.ownColumns', 'The table needs at least a column "Code" and a column "Description" (headers in English or Dutch, such as "Omschrijving"). Found: {{columns}}.', { columns: data.headers.join(', ') || '—' }));
  }
  const cell = (row: string[], col: number) => (col >= 0 ? String(row[col] ?? '').trim() : '');
  const rows = data.rows
    .map((row, i) => ({ row, line: i + 2 }))
    .filter(({ row }) => cell(row, cCode) !== '' || cell(row, cDesc) !== '');
  const decimals = columnDecimals(rows.map(({ row }) => cell(row, cPrice)));
  const quantities = priceQuantities(rows.map(({ row }) => cell(row, cPriceQuantity)));
  const badPrices: { code: string; line: number; price: string }[] = [];
  const resources = rows
    .map(({ row, line }, i) => {
      const priceText = cell(row, cPrice);
      const amount = parseAmount(decimals === 'dot' ? priceText.replace(/,/g, '') : decimals === 'comma' ? priceText.replace(/\./g, '') : priceText);
      // "On request" or a negative price is no price: the article comes in without one.
      const bad = priceText !== '' && (amount.invalid || amount.value < 0);
      if (bad) badPrices.push({ code: cell(row, cCode) || cell(row, cDesc), line, price: priceText });
      const type = TYPE_WORDS[cell(row, cType).toLowerCase()];
      const date = isoDate(cell(row, cDate));
      const code = cell(row, cCode);
      const unit = cell(row, cUnit) || 'st';
      return {
        ...(code ? {} : { id: contentId(cell(row, cDesc), unit) }),
        code,
        description: cell(row, cDesc),
        unit,
        ...(type ? { resourceType: type } : {}),
        category: cell(row, cCat),
        defaultUnitPrice: priceText === '' || bad ? null : perUnit(amount.value, quantities[i]),
        source: cell(row, cSource) || fileName,
        priceDate: date,
        ...(cell(row, cCurrency) ? { currency: cell(row, cCurrency).toUpperCase() } : {}),
        ...(cell(row, cVat) ? { vatBasis: cell(row, cVat).toLowerCase() } : {}),
      };
    });
  // Not one price that can be read: that is the wrong column, not a list with exceptions.
  const priced = rows.filter(({ row }) => cell(row, cPrice) !== '').length;
  if (badPrices.length > 0 && badPrices.length === priced) {
    throw invalid(uiText('pricing.ownRowPrice', 'row {{row}}: price “{{price}}” is not a number.', { row: badPrices[0].line, price: badPrices[0].price }));
  }
  const warnings = badPrices.length === 0 ? [] : [uiText('pricing.ownBadPrices', 'Imported without a price, because the price in the file is not a usable number ({{count}}): {{codes}}', {
    count: badPrices.length, codes: badPrices.slice(0, 10).map(b => `${b.code} (${b.price})`).join(', ') + (badPrices.length > 10 ? ', …' : ''),
  })];
  const name = baseName(fileName);
  return { draft: { preferredId: name, name, version: 'unversioned', resources }, warnings };
}

/** A price for `quantity` units as a price for one, without the digits a division invents. */
const perUnit = (price: number, quantity: number) => quantity === 1 ? price : Math.round(price / quantity * 1e6) / 1e6;

/** BMEcat/DICO catalogue, Ketenstandaard or ZSX price list: each gives a list of resources. */
function fromSupplierXml(result: { resources: ResourceLibraryItem[]; warnings: string[]; currency?: string; supplier?: string }, fileName: string): { draft: Draft; warnings: string[] } {
  const name = baseName(fileName);
  return {
    warnings: result.warnings,
    draft: {
      preferredId: name, name: result.supplier ?? name, version: 'unversioned',
      ...(result.currency ? { currency: result.currency } : {}),
      resources: result.resources.map(r => ({
        id: r.code || contentId(r.description, r.unit), code: r.code, description: r.description, unit: r.unit,
        resourceType: r.resourceType, category: r.category, defaultUnitPrice: r.defaultUnitPrice, source: fileName,
        ...(r.priceDate ? { priceDate: r.priceDate } : {}),
      })),
    },
  };
}

/** A copy of exactly these bytes, as the ArrayBuffer decodeBc3 expects. */
const bytesOf = (content: ArrayBuffer | Uint8Array): ArrayBuffer =>
  content instanceof Uint8Array ? content.slice().buffer : content;

/**
 * A BC3 price database (#127): every priced concept, with the chapter it is
 * in as category. The file's own codes stay the article IDs, so a newer
 * version of the same database updates the prices of linked rows.
 */
function fromBc3(text: string, fileName: string): { draft: Draft; warnings: string[] } {
  if (!/~C\|/.test(text)) throw invalid(uiText('pricing.ownBc3NoConcepts', 'no ~C records found; is this a BC3 file?'));
  const { entries, currency, negative, unpriced } = bc3PriceList(text);
  const name = baseName(fileName);
  const list = (codes: string[]) => ({ n: codes.length, codes: codes.slice(0, 10).join(', ') + (codes.length > 10 ? ', …' : '') });
  const warnings: string[] = [];
  if (!currency) warnings.push(uiText('pricing.ownBc3NoCurrency', 'The file does not state its currency. Older BC3 files are often in pesetas: check the prices before you use them.'));
  if (negative.length > 0) warnings.push(uiText('pricing.ownBc3Negative', 'Left out because the price is negative ({{n}}): {{codes}}', list(negative)));
  if (unpriced.length > 0) warnings.push(uiText('pricing.ownBc3Unpriced', 'Imported without a price because the price in the file is 0 ({{n}}): {{codes}}', list(unpriced)));
  return {
    warnings,
    draft: {
      preferredId: name, name, version: 'unversioned',
      ...(currency ? { currency } : {}),
      resources: entries.map(e => ({ id: e.code, ...e, source: fileName })),
    },
  };
}

/** A ZSX price list is XML with <Middel> elements. */
const looksLikeZsx = (xml: string) => /<Middel[\s>/]/.test(xml);
const looksLikeBmecat = (xml: string) => /<(ARTICLE|PRODUCT)[\s>/]/.test(xml);
/** The estimate XML formats Calc imports: CUF, GAEB, ÖNORM, RAW RSX/RSU, Trad, XPWE, XC4. */
const looksLikeEstimate = (xml: string) =>
  /<(?:[\w-]+:)?(CUF|BEGROTING|BUNDELING|Begroting|GAEB|onlv|onlb|PweDocumento|XC4)[\s>/]/.test(xml) || /<dl22\./.test(xml);

/**
 * Which reader an XML price list needs: ZSX, BMEcat/DICO (also the Ketenstandaard article message), or (#203) any other
 * list of repeating records, read as a table. 'unknown' = no list in it.
 */
export function xmlKind(xml: string): 'zsx' | 'bmecat' | 'records' | 'unknown' {
  if (looksLikeZsx(xml)) return 'zsx';
  if (looksLikeBmecat(xml) || looksLikeKetenstandaard(xml)) return 'bmecat';
  // An estimate is a list too, but not a price list: leave it to the message
  // that points to Import → New estimate.
  if (looksLikeEstimate(xml)) return 'unknown';
  try {
    return xmlRecordTable(xml, '') ? 'records' : 'unknown';
  } catch {
    return 'unknown';
  }
}

/** The origin of an XML file; an unknown one goes to BMEcat, which explains what is wrong. */
function xmlOrigin(xml: string): OwnLibraryOrigin {
  const kind = xmlKind(xml);
  return kind === 'zsx' ? 'zsx' : kind === 'records' ? 'table' : 'bmecat';
}

function originOf(ext: string, text: () => string): OwnLibraryOrigin {
  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv' || ext === 'tsv' || ext === 'txt') return 'table';
  if (ext === 'zsx') return 'zsx';
  if (ext === 'bmecat') return 'bmecat';
  if (ext === 'xml') return xmlOrigin(text());
  if (ext === 'bc3') return 'bc3';
  if (ext === 'json') return 'json';
  // No known extension: sniff.
  const content = text();
  if (/^﻿?\s*~V\|/.test(content)) return 'bc3';
  if (!content.trimStart().startsWith('<')) return 'json';
  return xmlOrigin(content);
}

/** `prepareOwnLibrary` for any file, also Excel: that is read first, by a part of the app that is loaded on demand. */
export async function prepareOwnLibraryFile(fileName: string, content: string | ArrayBuffer | Uint8Array, options: PrepareOptions = {}): Promise<PreparedOwnLibrary> {
  if (!isExcel(fileName) || (options.format ?? 'table') !== 'table') return prepareOwnLibrary(fileName, content, options);
  await loadWorkbookReader(); // Outside the catch: a failed download is not a bad file.
  let table: TabularData | null;
  try {
    table = await readOwnLibraryTable(fileName, content);
  } catch (e) {
    throw e instanceof OwnLibraryFileError ? e : invalid(e instanceof Error ? e.message : String(e));
  }
  return prepareOwnLibraryFromTable(table!, fileName, options);
}

/** Read a file into an own library. Throws a message for the user on a bad file. Not for Excel: see `prepareOwnLibraryFile`. */
export function prepareOwnLibrary(fileName: string, content: string | ArrayBuffer | Uint8Array, options: PrepareOptions = {}): PreparedOwnLibrary {
  const ext = (fileName.match(/\.([^.\\/]+)$/)?.[1] ?? '').toLowerCase();
  let decoded: string | undefined;
  // UTF-8, else Windows-1252. Not by the encoding an XML file declares: text
  // from another import arrives here as UTF-8 under its old declaration.
  const asText = () => decoded ??= typeof content === 'string' ? content : decodeCsvText(content);
  const origin = options.format ?? originOf(ext, asText);
  let draft: Draft;
  let warnings: string[] = [];
  try {
    if (origin === 'table') {
      const table = readTextTable(fileName, content) ?? (ext === 'xml' || isExcel(fileName) ? null : xmlRecordTable(asText(), fileName));
      if (!table) throw invalid('Unsupported table format.');
      ({ draft, warnings } = fromTable(table, fileName, options.columnMapping));
    } else if (origin === 'bmecat') {
      const xml = asText();
      if (looksLikeKetenstandaard(xml)) {
        const result = importKetenstandaard(xml, options.now);
        ({ draft, warnings } = fromSupplierXml(result, fileName));
        // A second list of this supplier is a library of its own: tell them apart.
        const { name, preferredId } = draft;
        if (name && listOwnLibraries().some(own => own.name === name && own.id !== ownCatalogueId(preferredId))) draft.name = `${name} (${baseName(fileName)})`;
        return { ...finishPrepared(draft, warnings, origin, fileName, options), ...(result.partial ? { partial: true } : {}) };
      }
      // Any XML that is not ZSX lands here; one without articles is most
      // likely an estimate (CUF, GAEB, RSX, ...), so point to the right import.
      if (!looksLikeBmecat(xml)) throw new OwnLibraryFileError(uiText('pricing.ownNotPriceXml', 'Open Calc Studio cannot read this XML file as a price list: it has no list of articles in a format we know. Is it an estimate (CUF, GAEB, RSX, …)? Open it with Import → New estimate. Is it a price list from a supplier? Email it to info@open-aec.com, so we can add the format.'));
      ({ draft, warnings } = fromSupplierXml(importBmecat(xml), fileName));
    } else if (origin === 'bc3') {
      ({ draft, warnings } = fromBc3(typeof content === 'string' ? content : decodeBc3(bytesOf(content)), fileName));
    } else if (origin === 'zsx') {
      ({ draft, warnings } = fromSupplierXml(importZsx(asText()), fileName));
    } else {
      draft = fromJson(asText(), fileName);
    }
  } catch (e) {
    if (e instanceof OwnLibraryFileError) throw e;
    throw invalid(e instanceof Error ? e.message : String(e));
  }
  return finishPrepared(draft, warnings, origin, fileName, options);
}

/**
 * A table that was already read (for example in the estimate import, where
 * the user chose "Import as price library instead") becomes an own library
 * without reading the file again.
 */
export function prepareOwnLibraryFromTable(table: TabularData, fileName: string, options: PrepareOptions = {}): PreparedOwnLibrary {
  let draft: Draft;
  let warnings: string[];
  try {
    ({ draft, warnings } = fromTable(table, fileName, options.columnMapping));
  } catch (e) {
    if (e instanceof OwnLibraryFileError) throw e;
    throw invalid(e instanceof Error ? e.message : String(e));
  }
  return finishPrepared(draft, warnings, 'table', fileName, options);
}

function finishPrepared(draft: Draft, warnings: string[], origin: OwnLibraryOrigin, fileName: string, options: PrepareOptions): PreparedOwnLibrary {
  const target = options.updateId === undefined ? undefined : getOwnLibrary(options.updateId);
  if (options.updateId !== undefined && !target) throw new OwnLibraryFileError(uiText('pricing.ownNotFound', 'The own library to update is no longer on this computer.'));
  const { preferredId, ...rest } = draft;
  const id = target?.id ?? ownCatalogueId(preferredId);
  const previous = ownLibraryJson(id);
  const duplicates = suffixDuplicates(draft.resources, previous?.resources ?? []);
  // A BC3 or JSON file without a currency is not filled in: old BC3 prices are
  // often in pesetas, and a JSON library is written by hand.
  if (!rest.currency && (origin === 'table' || origin === 'zsx' || origin === 'bmecat')) {
    const currency = options.currency ?? previous?.currency;
    if (currency) rest.currency = currency;
  }
  const json: OwnLibraryJson = {
    ...rest,
    id,
    // An update keeps the name the user gave the library.
    name: target?.name ?? rest.name,
  };

  let items: ResourceLibraryItem[];
  try { items = parseLibraryJson(json); } catch (e) { throw invalid(e instanceof Error ? e.message : String(e)); }
  if (items.length === 0) throw new OwnLibraryFileError(uiText('pricing.ownEmpty', 'This file has no resources.'));

  if (options.resourceType) {
    // The type in the file or its category goes first.
    for (const [i, item] of items.entries()) {
      if (item.resourceType !== 'overig' || (json.resources[i] as { resourceType?: unknown }).resourceType) continue;
      item.resourceType = options.resourceType;
      (json.resources[i] as { resourceType?: ResourceType }).resourceType = options.resourceType;
    }
  }

  const replaces = target ?? getOwnLibrary(json.id);
  const library: OwnLibrary = {
    id: json.id, name: json.name, version: json.version,
    ...(json.currency ? { currency: json.currency } : {}),
    ...(json.region ? { region: json.region } : {}),
    // A new version stays the country library it was (#161).
    ...(replaces?.countryLibraryFor ? { countryLibraryFor: replaces.countryLibraryFor } : {}),
    origin, count: items.length, fileName: fileName.split(/[\\/]/).pop() ?? fileName,
    importedAt: (options.now ?? new Date()).toISOString(), library: json,
  };
  return { library, items, replaces, dropped: replaces ? droppedCodes(replaces.id, items) : [], duplicates, warnings };
}


/**
 * Supplier lists repeat codes (sizes, packaging). Instead of refusing the
 * file, the second and later rows with an ID get `~2`, `~3`; the code shown
 * stays. Returns the repeated codes.
 *
 * In a newer version the rows may stand in another order. A code that is
 * repeated in either version therefore keeps its ID by description and unit;
 * a row that matches none gets a new ID. So a linked line never gets the
 * price of another size: at worst it says its article is gone.
 */
function suffixDuplicates(resources: unknown[], previous: unknown[]): string[] {
  type Raw = Record<string, unknown>;
  const isRaw = (raw: unknown): raw is Raw => !!raw && typeof raw === 'object' && !Array.isArray(raw);
  const keyOf = (r: Raw) => String(r.id ?? r.code ?? '');
  const contentOf = (r: Raw) => contentId(String(r.description ?? ''), String(r.unit ?? ''));
  const groups = new Map<string, Raw[]>();
  for (const r of resources.filter(isRaw)) {
    const key = keyOf(r);
    if (key !== '') groups.set(key, [...groups.get(key) ?? [], r]);
  }
  // The rows of the previous version, by the ID they had before a suffix.
  const before = new Map<string, Raw[]>();
  const used = new Set(groups.keys());
  for (const r of previous.filter(isRaw)) {
    const id = keyOf(r);
    used.add(id);
    const key = id.replace(/~\d+$/, '');
    before.set(key, [...before.get(key) ?? [], r]);
  }
  const repeated: string[] = [];
  for (const [key, rows] of groups) {
    const old = before.get(key) ?? [];
    if (rows.length > 1) repeated.push(String(rows[0].code ?? key) || key);
    if (rows.length === 1 && old.length <= 1) continue;
    const free = [...old];
    const rest = rows.filter(r => {
      const at = free.findIndex(o => contentOf(o) === contentOf(r));
      if (at < 0) return true;
      r.id = keyOf(free.splice(at, 1)[0]);
      return false;
    });
    // The first row of a code that is new here keeps the code itself as its ID.
    if (old.length === 0) rest.shift();
    let n = 2;
    for (const r of rest) {
      while (used.has(`${key}~${n}`)) n++;
      r.id = `${key}~${n}`;
      used.add(r.id as string);
    }
  }
  return repeated;
}

function droppedCodes(id: string, items: ResourceLibraryItem[]): string[] {
  const kept = new Set(items.map(item => item.id));
  return (ownLibraryItems(id) ?? []).filter(item => !kept.has(item.id)).map(item => item.code || item.id);
}
