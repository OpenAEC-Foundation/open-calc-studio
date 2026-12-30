import { WORKBOOK_LIMITS } from './workbookLimits';
import { uiText } from '../../i18n/uiText';
import type { CellObject } from 'xlsx';
import { BudgetBuilder, parseAmount, unknownUnitsWarning } from './core';
import { matchTableUnit, readBareU, hasRomanceHeading } from './tableUnits';
import { decodeWindows1252 } from './windows1252';
import type { ImportCellDiagnostics, ImportResult } from './types';
import type { CostItem, CostUnit } from '@/types/costModel';

/**
 * Generieke Excel/CSV-importer met kolom-mapping.
 *
 * Veel begrotingen worden uitgewisseld als "gewoon" Excel- of CSV-bestand met
 * een vrije kolomindeling. Deze importer leest de rijen in en laat de gebruiker
 * (via een mapping-dialoog) elke bronkolom aan een doelveld koppelen. De pure
 * logica hier — parsen, auto-detectie en opbouw — staat los van de UI, zodat
 * ze testbaar is.
 */

/** Doelvelden waaraan een bronkolom gekoppeld kan worden. */
export type TargetField =
  | 'ignore'
  | 'code'
  | 'nr'
  | 'description'
  | 'note'
  | 'unit'
  | 'quantity'
  | 'materialPrice'
  | 'laborPrice'
  | 'equipmentPrice'
  | 'unitPrice'
  | 'total';

/**
 * Doelvelden in dropdown-volgorde. `label` is de NL-terugvaltekst; de dialoog
 * vertaalt via `dialogs:columnMapping.fields.<field>`.
 */
export const TARGET_FIELDS: { field: TargetField; label: string }[] = [
  { field: 'ignore', label: '— negeren —' },
  { field: 'code', label: 'Code' },
  { field: 'nr', label: 'Nr' },
  { field: 'description', label: 'Omschrijving' },
  { field: 'note', label: 'Notitie' },
  { field: 'unit', label: 'Eenheid' },
  { field: 'quantity', label: 'Hoeveelheid' },
  { field: 'materialPrice', label: 'Materiaal (prijs/eh)' },
  { field: 'laborPrice', label: 'Arbeid (prijs/eh)' },
  { field: 'equipmentPrice', label: 'Materieel (prijs/eh)' },
  { field: 'unitPrice', label: 'Eenheidsprijs' },
  { field: 'total', label: 'Totaal (bedrag)' },
];

/** Mapping: bronkolom-index → doelveld. `ignore` = kolom overslaan. */
export type ColumnMapping = TargetField[];

export interface TabularData {
  headers: string[];
  rows: string[][];
  sourceName: string;
  /**
   * Excel only: cells without a usable value (#88). `row` indexes `rows`,
   * `col` indexes the row array. `noCachedValue` = a formula whose result was
   * never calculated (a file written by a script and never saved in Excel:
   * no stored result, or a placeholder 0); `error` = an Excel error such as
   * #REF!. Errors and missing results arrive in `rows` as ''.
   */
  cellIssues?: TabularCellIssue[];
  /** Per column: `rows` indices of issues beyond the stored maximum (no address kept). */
  cellIssuesOverflow?: Record<number, number[]>;
  /**
   * Excel only: per column, `rows` indices of formula cells whose stored
   * result is used. That is the result Excel last saved; it is imported as it
   * is and never recalculated (#88).
   */
  formulaCells?: Record<number, number[]>;
  /** Excel only: where the table stands in the file, counted from 0; `rows` has the sheet row of each table row (#356). */
  source?: { sheet: string; column: number; rows: number[] };
  /** Excel only: the tables on the other sheets, in the order of the file. */
  otherSheets?: TabularData[];
}

export interface TabularCellIssue {
  row: number;
  col: number;
  /** Sheet-qualified address, e.g. "Blad1!B3". */
  address: string;
  kind: 'noCachedValue' | 'error';
  /** The Excel error text (#REF!, #DIV/0!) for `error`. */
  text?: string;
}

// ── Parsen ────────────────────────────────────────────────────────────────

/** Detecteer het scheidingsteken van een CSV-kop (; , of tab). NL-Excel: ';'. */
function detectDelimiter(headerLine: string): string {
  const counts: Record<string, number> = { ';': 0, ',': 0, '\t': 0 };
  for (const ch of headerLine) if (ch in counts) counts[ch] += 1;
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best && best[1] > 0 ? best[0] : ';';
}

/**
 * Lees CSV-tekst in rijen, teken voor teken over de hele tekst (knownbug 60).
 * Een `"` opent alleen aan het begin van een veld een geciteerd veld; daarbinnen
 * mogen scheidingstekens en regeleinden staan (Excel schrijft cellen met
 * meerdere regels zo) en is `""` één aanhalingsteken. Een `"` midden in een
 * veld (`Buis 4" PVC`) is een gewoon teken. Lege regels vallen weg. Sluit een
 * geciteerd veld nooit, dan telt die openende `"` als gewoon teken en lezen we
 * vanaf daar opnieuw, zodat de rest van het bestand niet in één cel verdwijnt.
 */
function parseCsvRows(text: string, delim: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQuotes = false;
  let cells = 0;
  const endField = () => {
    row.push(cur.trim()); cur = '';
    if (row.length > WORKBOOK_LIMITS.columns) throw Error('CSV exceeds 1,024 columns.');
  };
  const endRow = () => {
    endField();
    if (row.every((c) => c === '')) { row = []; return; }
    cells += row.length;
    if (cells > WORKBOOK_LIMITS.cells) throw Error('CSV exceeds two million cells.');
    rows.push(row); row = [];
    if (rows.length > WORKBOOK_LIMITS.rows) throw Error('CSV exceeds 100,000 rows.');
  };
  // Openende quotes die nooit sluiten: die lezen we als gewoon teken.
  const literalQuotes = new Set<number>();
  let opened = { at: -1, rows: 0, row: [] as string[], cells: 0 };
  for (let i = 0; i <= text.length; i++) {
    if (i === text.length) {
      if (!inQuotes) break;
      literalQuotes.add(opened.at);
      rows.length = opened.rows; row = opened.row; cells = opened.cells;
      cur = ''; inQuotes = false; i = opened.at - 1;
      continue;
    }
    const ch = text[i];
    if (inQuotes) {
      // Een regeleinde in een cel wordt altijd "\n" (ook "\r\n" uit Windows/Excel),
      // anders kwam de "\r" als _x000d_ in een xlsx-export terecht.
      if (ch === '\r') { cur += '\n'; if (text[i + 1] === '\n') i += 1; }
      else if (ch !== '"') cur += ch;
      else if (text[i + 1] === '"') { cur += '"'; i += 1; }
      else inQuotes = false;
    } else if (ch === '"' && cur.trim() === '' && !literalQuotes.has(i)) {
      // Alleen witruimte vóór de quote: dat is het begin van het veld.
      inQuotes = true; cur = '';
      opened = { at: i, rows: rows.length, row: row.slice(), cells };
    } else if (ch === delim) {
      endField();
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      endRow();
    } else {
      cur += ch;
    }
  }
  if (cur !== '' || row.length > 0) endRow();
  return rows;
}

export function parseCsv(text: string, sourceName = 'CSV-import'): TabularData {
  if (text.length * 2 > WORKBOOK_LIMITS.bytes) throw Error('CSV exceeds the supported size.');
  const clean = text.replace(/^\uFEFF/, ''); // strip BOM
  const firstLine = clean.split(/\r?\n/).find((l) => l.trim().length > 0);
  if (firstLine === undefined) return { headers: [], rows: [], sourceName };
  const [headers = [], ...rows] = parseCsvRows(clean, detectDelimiter(firstLine));
  return { headers, rows, sourceName };
}

/**
 * Bytes van een CSV naar tekst: UTF-8 als dat geldig is, anders Windows-1252,
 * de codering van Nederlandstalige Excel bij "CSV (gescheiden door
 * lijstscheidingsteken)" (knownbug 260).
 */
export function decodeCsvText(data: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    // Eigen tabel in plaats van TextDecoder('windows-1252'): sommige Node-
    // versies lezen dat label als Latin-1, waardoor 0x80 geen € wordt.
    return decodeWindows1252(data instanceof Uint8Array ? data : new Uint8Array(data));
  }
}

/**
 * Waarom een cel geen bruikbare waarde heeft, of null (#88). Ook gebruikt
 * door de Excel-koppeling.
 * - Een foutcel eerst: SheetJS 0.20 kent nieuwere fouten (#SPILL!, #CALC!)
 *   niet als code, dan is alleen `w` gevuld. Een formule zonder uitkomst,
 *   geschreven als <f>…</f> zonder <v>, leest SheetJS ook als t 'e', maar
 *   zonder v én zonder w: die valt door naar de volgende regel.
 * - Een formule (ook binnen een matrix: `F`) zonder uitkomst: een stub
 *   (t 'z'), geen v, of het hele bestand is nooit in Excel berekend.
 */
export function cellIssueKind(cell: CellObject, uncalculated: boolean): Pick<TabularCellIssue, 'kind' | 'text'> | null {
  if (cell.t === 'e' && (cell.v !== undefined || cell.w)) return { kind: 'error', text: cell.w || '#ERROR' };
  if ((cell.f || cell.F) && (uncalculated || cell.t === 'z' || cell.v === undefined)) return { kind: 'noCachedValue' };
  return null;
}

// ── Auto-detectie ───────────────────────────────────────────────────────────

// Koppen worden vóór vergelijking genormaliseerd: kleine letters, zonder
// accenten, spaties en leestekens ("Mano de obra" → "manodeobra",
// "Medición" → "medicion", "Ud." → "ud"). Spaanse koppen volgen Presto/BC3 (#40);
// Franse koppen volgen de DPGF (#353).
// Een toevoeging tussen haakjes en een valutateken tellen niet mee:
// "Prijs (€)", "Totaal €" en "Hoeveelheid (m2)" (knownbug 85).
const HEADER_SYNONYMS: { field: TargetField; pattern: RegExp }[] = [
  { field: 'code', pattern: /^(code|stabu|nlsfb|nl-sfb|besteksnr|besteknr|artikelnr|artikelcode|codigo|cod|ref|reference|article)$/ },
  { field: 'nr', pattern: /^(nr|nummer|regelnr|volgnr|positie|pos|numero|num|nº|n°|orden)$/ },
  { field: 'description', pattern: /^(omschrijving|omschr|oms|description|benaming|naam|werk|activiteit|resumen|descripcion|concepto|designacion|designation(des?(ouvrages|travaux|prestations|articles))?|libelle)$/ },
  { field: 'unit', pattern: /^(eh|ehd|eenh|eenheid|unit|ud|uds|unidad|unidades|unite|unites)$/ },
  { field: 'quantity', pattern: /^(hoeveelheid|hoev|hvh|aantal|qty|quantity|medicion|cantidad|cant|quantites?(estimees?|prevues?)?|qtes?)$/ },
  { field: 'materialPrice', pattern: /^(materiaal|materiaalprijs|mat|matprijs|material|materiales|fourniture|fournitures|materiaux)$/ },
  { field: 'laborPrice', pattern: /^(arbeid|arbeidsprijs|loon|loonprijs|labor|labour|uurprijs|urenprijs|manodeobra|mo|pose|maind['’]?(oe|œ)uvre)$/ },
  { field: 'equipmentPrice', pattern: /^(materieel|materieelprijs|equipment|machinery|plant|maquinaria|equipo|equipos|materiel)$/ },
  { field: 'unitPrice', pattern: /^(eenheidsprijs|ehprijs|ehprs|prijs|price|unitprice|stukprijs|tarief|prijspereh|prijseh|precio|preciounitario|prixunitaire(en)?(ht|horstaxes?)?|pu(en)?(ht)?|prix)$/ },
  { field: 'total', pattern: /^(totaal|bedrag|total|amount|subtotaal|regeltotaal|importe|montant(total)?(en)?(ht|horstaxes?)?|totalht|prixtotal|prixtotalht)$/ },
];

const headerKey = (header: string): string => header.trim().toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
  .replace(/\([^)]*\)/g, '').replace(/[€$£]/g, '').replace(/[\s._/]+/g, '');

/**
 * De kolommen van een meetbestand uit een pdf-meetprogramma, zoals Planispan
 * (#239). Zo'n bestand heeft twee eenheden: `unit` voor lengtes en
 * `area_unit` voor oppervlaktes. De oppervlakte is de hoeveelheid, dus hoort
 * `area_unit` erbij; met `unit` werd 12 m² als 12 m ingelezen. Pagina,
 * meet-ID en bestandsnaam gaan naar de notitie, zodat de herkomst vindbaar blijft.
 */
const MEASUREMENT_FIELDS: Record<string, TargetField> = {
  name: 'description', area: 'quantity', areaunit: 'unit',
  pdfname: 'note', page: 'note', pagelabel: 'note', measurementid: 'note', note: 'note',
};

/** Een meetbestand: elke rij is een meting met een eigen ID, een oppervlakte en de eenheid daarvan. */
function isMeasurementTable(headers: string[]): boolean {
  const keys = headers.map(headerKey);
  return ['measurementid', 'area', 'areaunit'].every((key) => keys.includes(key));
}

/** The words of a row that only adds up other rows. "Totaalstation huren" and "Total cleaning" are work, so the whole text counts. */
const TOTAL_ROW = /^(montant )?(sous-?\s?total|subtotal|subtotaal|zwischensumme|subtotale)\b|^(montant )?(total|totaal|totale|gesamtsumme|summe)( (general|generaal|generale|lot|chapitre|hoofdstuk|capitulo|h\.?\s?t\.?|t\.?t\.?c\.?|hors|toutes|excl|incl|exkl|inkl|zonder|met|netto|brutto|ex)\b.*)?[\s:.]*$|^(montant )?(tva|t\.v\.a\.|btw|iva|mwst|ust|vat)( .*)?\d[\d.,]*\s*%.*$|^(tva|btw|iva|mwst|vat)[\s:]*$/;
const plainText = (description: string): string => description.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/\s+/g, ' ').trim();
const isTotalRow = (description: string): boolean => TOTAL_ROW.test(plainText(description));

const TAX_WORDS = new Set(['tva', 'btw', 'iva', 'mwst', 'mehrwertsteuer', 'umsatzsteuer']);
/** Also ordinary words: "vat" is a barrel in Dutch, UST an underground tank. They need a percentage somewhere on the row. */
const AMBIGUOUS_TAX_WORDS = new Set(['vat', 'ust']);
/** What stands around the tax in a row that is nothing but the tax. */
const TAX_FILLERS = new Set(('montant de la du dont total totaal totale importe bedrag betrag amount plus zzgl zuzuglich a au al at taux tarief tipo rate '
  + 'normal normale reduit reduite intermediaire hoog hoge laag lage general reducido standard reduced').split(' '));
/** No country has a higher VAT rate; "TVA 100" and "Vat 200" are something else. */
const HIGHEST_TAX_RATE = 30;

/**
 * A row that is nothing but the tax: "TVA", "Montant TVA à 5,5 %", "21% BTW", "zzgl. 19% MwSt.". It is left out even when
 * its rate stands in the unit, quantity or price column (#356). One other word ("TVA sur location") makes it work again.
 */
function isTaxRow(description: string, rateCells: string[]): boolean {
  const text = plainText(description).replace(/\b([a-z])\.(?=[a-z]\b)/g, '$1');
  let tax = false;
  let ambiguous = false;
  for (const word of text.split(/[\s%:;()[\]@/–-]+|[.,](?!\d)/)) {
    if (!word || TAX_FILLERS.has(word)) continue;
    if (TAX_WORDS.has(word)) tax = true;
    else if (AMBIGUOUS_TAX_WORDS.has(word)) ambiguous = true;
    else if (!/^\d{1,2}([.,]\d{1,3})?$/.test(word) || Number(word.replace(',', '.')) > HIGHEST_TAX_RATE) return false;
  }
  if (tax || !ambiguous) return tax;
  // Excel stores a cell shown as 20% as 0.2.
  const [unit, quantity, price] = rateCells;
  return [description, ...rateCells].some((text) => text.includes('%')) || (!unit && [quantity, price].filter(Boolean).every((raw) => /^0[.,]\d+$/.test(raw)) && !!(quantity || price));
}

/** Rows that only add up other rows, or only hold the tax. The label can stand in the first column when that cell is merged. */
function summaryRowTest(mapping: ColumnMapping): (row: string[]) => boolean {
  const cell = (row: string[], field: TargetField) => (row[mapping.indexOf(field)] ?? '').trim();
  const codeField: TargetField = mapping.includes('code') ? 'code' : 'nr';
  return (row) => {
    const code = cell(row, codeField);
    const description = cell(row, 'description');
    if (code && description) return false;
    const label = description || code;
    const rateCells = [cell(row, 'unit'), cell(row, 'quantity'), cell(row, 'unitPrice')];
    const onlyTotal = [...rateCells, cell(row, 'materialPrice'), cell(row, 'laborPrice'), cell(row, 'equipmentPrice')].every((value) => !value);
    return (onlyTotal && isTotalRow(label)) || isTaxRow(label, rateCells);
  };
}

/** Raad per bronkolom een doelveld op basis van de kop. Elk veld max. één keer, behalve de notitie. */
export function autoDetectMapping(headers: string[]): ColumnMapping {
  if (isMeasurementTable(headers)) return headers.map((h) => MEASUREMENT_FIELDS[headerKey(h)] ?? 'ignore');
  const used = new Set<TargetField>();
  // "U" above a column is the unit in a French or Spanish table; elsewhere it can be hours.
  const bareU = hasRomanceHeading(headers) && !headers.some((h) => HEADER_SYNONYMS.some((syn) => syn.field === 'unit' && syn.pattern.test(headerKey(h))));
  return headers.map((h) => {
    const norm = headerKey(h);
    if (bareU && norm === 'u' && !used.has('unit')) { used.add('unit'); return 'unit'; }
    for (const syn of HEADER_SYNONYMS) {
      if (used.has(syn.field)) continue;
      if (syn.pattern.test(norm)) { used.add(syn.field); return syn.field; }
    }
    return 'ignore';
  });
}

/** The same, where the numbering of a file ("N°") is the code when it has no code column, as in the import. */
export function detectCodeMapping<F extends string>(headers: string[], known: readonly F[]): F[] {
  const guessed = autoDetectMapping(headers);
  return guessed.map((field) => {
    const own = field === 'nr' && !guessed.includes('code') ? 'code' : field;
    return ((known as readonly string[]).includes(own) ? own : 'ignore') as F;
  });
}

/** Rows whose cell in this column has no usable value: an Excel error, or a formula that was never calculated (#88). */
export function unusableRows(data: TabularData, col: number): Set<number> {
  return new Set([...(data.cellIssues ?? []).filter((issue) => issue.col === col).map((issue) => issue.row), ...(data.cellIssuesOverflow?.[col] ?? [])]);
}

// ── Formulecellen en cellen zonder waarde (#88) ─────────────────────────────

/** Doelvelden met een getal; alleen daar telt een formule of een kapotte cel. */
const NUMBER_FIELDS: readonly TargetField[] = ['quantity', 'materialPrice', 'laborPrice', 'equipmentPrice', 'unitPrice', 'total'];

/** De kolom die de opbouw per getalveld gebruikt: bij een dubbele koppeling alleen de eerste. */
function numberColumns(mapping: ColumnMapping): Set<number> {
  return new Set(NUMBER_FIELDS.map((field) => mapping.indexOf(field)).filter((col) => col >= 0));
}

/**
 * Welke getalkolommen de opbouw voor een rij werkelijk gebruikt. Hoeveelheid,
 * materiaal, arbeid en materieel altijd; de eenheidsprijs alleen zonder
 * materiaal/arbeid; het totaal alleen als ook de eenheidsprijs leeg is. Een
 * Totaal-kolom vol formules (=B2*C2) naast een eenheidsprijs telt dus niet:
 * die uitkomst komt nooit in de begroting.
 */
function usedColumnsTest(mapping: ColumnMapping): (row: string[], col: number) => boolean {
  const [cQty, cMat, cLab, cEq, cUp, cTot] = NUMBER_FIELDS.map((field) => mapping.indexOf(field));
  const filled = (row: string[], idx: number) => idx >= 0 && (row[idx] ?? '').trim() !== '';
  return (row, col) => {
    if (col < 0) return false;
    if (col === cQty || col === cMat || col === cLab || col === cEq) return true;
    if (filled(row, cMat) || filled(row, cLab)) return false;
    if (col === cUp) return true;
    return col === cTot && !filled(row, cUp);
  };
}

/** Een rij wordt geïmporteerd als hij niet leeg is, een omschrijving of code heeft en geen totaal- of btw-regel is. */
function importedRowTest(mapping: ColumnMapping): (row: string[] | undefined) => boolean {
  const filled = (row: string[], idx: number) => idx >= 0 && (row[idx] ?? '').trim() !== '';
  const cDesc = mapping.indexOf('description');
  const cCode = mapping.indexOf('code');
  const isSummaryRow = summaryRowTest(mapping);
  return (row) => !!row && (filled(row, cDesc) || filled(row, cCode)) && !isSummaryRow(row);
}

export interface TabularCellSummary {
  /** Getallen in gekoppelde getalkolommen die een opgeslagen Excel-formule-uitkomst zijn. */
  formulaValues: number;
  /** Cellen in gekoppelde getalkolommen zonder bruikbare waarde (komen leeg binnen). */
  unusableCells: number;
}

/**
 * Tel voor deze kolomkoppeling de formule-uitkomsten en de cellen zonder
 * bruikbare waarde, alleen in getalkolommen en op rijen die geïmporteerd
 * worden. De kolomdialoog toont dit vóór het importeren (#88).
 */
export function summarizeCells(data: TabularData, mapping: ColumnMapping): TabularCellSummary {
  const cols = numberColumns(mapping);
  const imported = importedRowTest(mapping);
  const used = usedColumnsTest(mapping);
  // Telt alleen op regels die geïmporteerd worden, in een kolom die die regel gebruikt.
  const counts = (r: number, c: number) => imported(data.rows[r]) && used(data.rows[r], c);
  // Alleen een formule die een getal oplevert telt: =ALS(…;"";…) geeft een
  // lege cel en tekst als "n.v.t." komt als onleesbaar getal al apart in beeld.
  const isNumber = (r: number, c: number) => {
    const raw = (data.rows[r]?.[c] ?? '').trim();
    return raw !== '' && !parseAmount(raw).invalid;
  };
  let formulaValues = 0;
  let unusableCells = 0;
  for (const c of cols) {
    formulaValues += (data.formulaCells?.[c] ?? []).filter((r) => counts(r, c) && isNumber(r, c)).length;
    unusableCells += (data.cellIssuesOverflow?.[c] ?? []).filter((r) => counts(r, c)).length;
  }
  for (const issue of data.cellIssues ?? []) {
    if (cols.has(issue.col) && counts(issue.row, issue.col)) unusableCells += 1;
  }
  return { formulaValues, unusableCells };
}

export interface BuildOptions {
  /**
   * De gebruiker heeft de formule-uitkomsten al gezien in de kolomdialoog.
   * Zonder deze vlag komt er een melding bij, zodat ook een import zonder
   * dialoog laat weten dat de getallen opgeslagen uitkomsten zijn.
   */
  formulaValuesReviewed?: boolean;
}

// ── Opbouw ───────────────────────────────────────────────────────────────

/**
 * Bouw een ImportResult uit de rijen en de kolom-mapping.
 *
 * Heuristiek voor de rijsoort: een rij met (alleen) code/omschrijving en géén
 * hoeveelheid of bedrag wordt een hoofdstuk; overige rijen worden een
 * begrotingspost. De ouder volgt uit een hiërarchische code ("01.01.001"
 * valt onder hoofdstuk "01.01", dat onder "01" valt); zonder zo'n code komt
 * de rij onder het laatst geziene hoofdstuk.
 */
export function buildFromMapping(data: TabularData, mapping: ColumnMapping, options: BuildOptions = {}): ImportResult {
  const builder = new BudgetBuilder();
  const warnings: string[] = [];

  const colOf = (field: TargetField): number => mapping.indexOf(field);
  const cDesc = colOf('description');
  const cCode = colOf('code');
  const cNr = colOf('nr');
  const cUnit = colOf('unit');
  const cQty = colOf('quantity');
  const cMat = colOf('materialPrice');
  const cLab = colOf('laborPrice');
  const cEq = colOf('equipmentPrice');
  const cUp = colOf('unitPrice');
  const cTot = colOf('total');

  if (cDesc < 0) warnings.push(uiText("diagnostics.genericTabularImporter.noColumnIsMappedToDescription", "No column is mapped to Description."));
  if (cQty < 0 && cUp < 0 && cTot < 0 && cMat < 0 && cLab < 0 && cEq < 0) {
    warnings.push(uiText("diagnostics.genericTabularImporter.noPriceOrQuantityColumnIsMapped", "No price or quantity column is mapped; everything will be imported as chapters."));
  }

  const cell = (row: string[], idx: number): string => (idx >= 0 ? (row[idx] ?? '').trim() : '');

  // Alle kolommen die aan Notitie hangen, elk op een regel met de kop ervoor ("page: 2").
  const noteCols = mapping.flatMap((field, col) => (field === 'note' ? [col] : []));
  const noteOf = (row: string[]): string => noteCols
    .filter((col) => cell(row, col) !== '')
    .map((col) => (data.headers[col] ? `${data.headers[col]}: ${cell(row, col)}` : cell(row, col)))
    .join('\n');

  // Meetbestand (#239): elke rij is een meting, nooit een hoofdstuk.
  const measurements = isMeasurementTable(data.headers);
  const cMeasurementId = measurements ? data.headers.map(headerKey).indexOf('measurementid') : -1;
  let withoutQuantity = 0;
  const unknownUnits = new Set<string>();
  // "u" is in een Nederlands bestand een uur en in een Frans bestand een stuk;
  // een eenheid die we niet kennen (ft², kWc) blijft staan, met een melding (#353).
  const bareU = readBareU(data.headers, data.rows.map((row) => cell(row, cUnit)));
  let bareUGuessed = false;
  const unitOf = (row: string[]): CostUnit => {
    const raw = cell(row, cUnit);
    if (!raw) return 'st';
    if (!bareU.sure && /^u\.?$/i.test(raw)) bareUGuessed = true;
    const unit = matchTableUnit(raw, bareU.unit);
    if (unit) return unit;
    unknownUnits.add(raw);
    return raw as CostUnit;
  };

  // Getallen en bedragen: valutatekens ("€ 1.234,56") tellen niet mee. Tekst
  // die geen getal is, komt als 0 binnen — met een melding, niet stil (#82).
  // Een eenduidige valuta bij de bedragen wordt de valuta van de begroting.
  let invalidCount = 0;
  let invalidExample = '';
  const currencies = new Set<string>();
  const parseNumber = (raw: string, money = false): number => {
    const parsed = parseAmount(raw);
    if (parsed.invalid) {
      invalidCount += 1;
      if (!invalidExample) invalidExample = raw;
    }
    if (money && parsed.currency) currencies.add(parsed.currency);
    return parsed.value;
  };
  let currentChapter: CostItem | null = null;

  // Hoofdstukken op code, zodat Spaanse capítulos/subcapítulos als boom
  // binnenkomen (#40): zoek het langste voorvoegsel dat een hoofdstuk is.
  const chaptersByCode = new Map<string, CostItem>();
  const chapterForCode = (code: string): CostItem | null => {
    const parts = code.split('.');
    for (let n = parts.length - 1; n > 0; n--) {
      const chapter = chaptersByCode.get(parts.slice(0, n).join('.'));
      if (chapter) return chapter;
    }
    return null;
  };
  const under = (parent: CostItem | null) => ({ parentId: parent?.id ?? null, depth: parent ? parent.depth + 1 : 0 });

  // Excel-cellen zonder bruikbare waarde in een getalkolom: niet stil als
  // leeg/0 laten binnenkomen, maar met adres melden (#88).
  // Alleen kolommen die de regel gebruikt (zie usedColumnsTest), net als summarizeCells.
  const numberCols = numberColumns(mapping);
  const usedColumn = usedColumnsTest(mapping);
  const issuesByRow = new Map<number, TabularCellIssue[]>();
  for (const issue of data.cellIssues ?? []) {
    if (!numberCols.has(issue.col)) continue;
    if (!usedColumn(data.rows[issue.row] ?? [], issue.col)) continue;
    issuesByRow.set(issue.row, [...(issuesByRow.get(issue.row) ?? []), issue]);
  }
  const reportedIssues: TabularCellIssue[] = [];
  // Codes with something below them: "2.1" makes "2" a chapter.
  const parentCodes = new Set<string>();
  if (cUnit >= 0) {
    for (const row of data.rows) {
      const parts = (cCode >= 0 ? cell(row, cCode) : cell(row, cNr)).split('.');
      for (let n = parts.length - 1; n > 0; n--) parentCodes.add(parts.slice(0, n).join('.'));
    }
  }
  const totalRows: string[] = [];
  const isSummaryRow = summaryRowTest(mapping);

  for (const [rowIndex, row] of data.rows.entries()) {
    if (row.every((c) => !c || !c.trim())) continue;

    // Een meting zonder naam blijft herkenbaar aan haar ID.
    const description = cell(row, cDesc) || cell(row, cMeasurementId);
    const notes = noteOf(row);
    // Zonder Code-kolom is de eigen nummering van het bestand (kop "Nr", "Nº",
    // "Pos" …) de code. In `nr` zou ze verloren gaan: dat veld wordt bij elke
    // herberekening opnieuw uitgerekend (1, 1.01 …). Zo blijven "12.01" en
    // "17.01.01" staan én bouwen ze de hoofdstukboom op (#95).
    const code = cCode >= 0 ? cell(row, cCode) : cell(row, cNr);
    if (!description && !code) continue;
    // "Sous-total", "TOTAL HT" and "TVA 20 %" add up what is already in the rows above.
    if (isSummaryRow(row)) { totalRows.push(description || code); continue; }
    const rowIssues = issuesByRow.get(rowIndex) ?? [];
    reportedIssues.push(...rowIssues);

    const qtyRaw = cell(row, cQty);
    const matRaw = cell(row, cMat);
    const labRaw = cell(row, cLab);
    const eqRaw = cell(row, cEq);
    const upRaw = cell(row, cUp);
    const totRaw = cell(row, cTot);

    const hasQty = qtyRaw !== '';
    const hasMoney = [matRaw, labRaw, eqRaw, upRaw, totRaw].some((v) => v !== '');

    // Een regel met een kapotte getalcel blijft een post (met lege waarde),
    // anders zou hij stil een hoofdstuk worden (#88).
    if (measurements && !hasQty) withoutQuantity += 1;
    // A row with a unit is an item that still needs a quantity or a price (a French BPU has no quantities).
    else if (!hasQty && !hasMoney && rowIssues.length === 0 && (!cell(row, cUnit) || parentCodes.has(code))) {
      const ch = builder.add({
        ...under(code ? chapterForCode(code) : null), rowType: 'chapter',
        code, description: description || code, unit: 'st', notes,
      });
      if (code) chaptersByCode.set(code, ch);
      currentChapter = ch;
      continue;
    }
    const parent = (code ? chapterForCode(code) : null) ?? currentChapter;

    let materialPrice = matRaw !== '' ? parseNumber(matRaw, true) : null;
    const laborPrice = labRaw !== '' ? parseNumber(labRaw, true) : null;
    const equipmentPrice = eqRaw !== '' ? parseNumber(eqRaw, true) : null;
    let quantity = hasQty ? parseNumber(qtyRaw) : null;
    const explicitUnit = upRaw !== '' ? parseNumber(upRaw, true) : null;
    const explicitTotal = totRaw !== '' ? parseNumber(totRaw, true) : null;

    // Met materieel (maquinaria) erbij past de splitsing niet meer op één
    // kale post: die kent alleen loon plus één eigen prijs. Leg elke
    // kostensoort dan vast als rekenregel onder de post, zodat Loon,
    // Materiaal en Materieel elk in hun eigen kolom komen. Een 0 telt als leeg.
    if (equipmentPrice) {
      const post = builder.add({
        ...under(parent),
        rowType: 'begrotingspost',
        code,
        nr: cell(row, cNr),
        description,
        notes,
        unit: unitOf(row),
        quantity,
      });
      const qty = quantity ?? 1;
      // Zonder arbeid/materiaal kan een eenheidsprijs of totaal méér bevatten
      // dan het materieel alleen; dat restant mag niet stil wegvallen.
      let otherPrice = materialPrice;
      if (!laborPrice && !materialPrice) {
        const statedUnit = explicitUnit ?? (explicitTotal != null && quantity ? explicitTotal / quantity : null);
        if (statedUnit != null && statedUnit > equipmentPrice) otherPrice = statedUnit - equipmentPrice;
      }
      const parts: { price: number | null; resourceType: 'arbeid' | 'materiaal' | 'materieel'; label: string }[] = [
        { price: laborPrice, resourceType: 'arbeid', label: uiText('diagnostics.genericTabularImporter.labour', 'Labour') },
        { price: otherPrice, resourceType: 'materiaal', label: uiText('diagnostics.genericTabularImporter.material', 'Material') },
        { price: equipmentPrice, resourceType: 'materieel', label: uiText('diagnostics.genericTabularImporter.equipment', 'Equipment') },
      ];
      let postTotal = 0;
      for (const part of parts) {
        if (!part.price) continue;
        const total = qty * part.price;
        postTotal += total;
        builder.add({
          parentId: post.id,
          depth: post.depth + 1,
          rowType: 'regel',
          description: part.label,
          unit: post.unit,
          quantity: qty,
          resourceType: part.resourceType,
          ...(part.resourceType === 'arbeid' ? { laborPrice: part.price } : { normUnitPrice: part.price }),
          unitPrice: total,
          total,
        });
      }
      post.total = postTotal;
      post.unitPrice = quantity ? postTotal / quantity : postTotal;
      continue;
    }

    // Een kale begrotingspost (zonder regels) haalt zijn totaal bij de
    // herberekening uit hoeveelheid × (materiaal + arbeid). Zit er geen
    // materiaal/arbeid-split in maar wél een eenheidsprijs of totaal, dan
    // stoppen we die waarde in de materiaal-kolom zodat het bedrag de
    // herberekening overleeft (anders zou de post op € 0 uitkomen).
    if (materialPrice == null && laborPrice == null) {
      if (explicitUnit != null) {
        materialPrice = explicitUnit;
      } else if (explicitTotal != null) {
        if (quantity == null || quantity === 0) { quantity = 1; materialPrice = explicitTotal; }
        else { materialPrice = explicitTotal / quantity; }
      }
    }
    const unitPrice = (materialPrice ?? 0) + (laborPrice ?? 0);
    const total = (quantity ?? 0) * unitPrice;

    builder.add({
      ...under(parent),
      rowType: 'begrotingspost',
      code,
      nr: cell(row, cNr),
      description,
      notes,
      unit: unitOf(row),
      quantity,
      materialPrice,
      laborPrice,
      unitPrice,
      total,
    });
  }

  if (builder.length === 0) warnings.push(uiText("diagnostics.genericTabularImporter.noUsableRowsFoundWithThisColumn", "No usable rows found with this column mapping."));
  if (withoutQuantity > 0) {
    warnings.push(uiText('diagnostics.genericTabularImporter.measurementsWithoutQuantity', 'Measurements without a value in the quantity column were imported without a quantity: {{p0}}. For lengths or counts, import the file again and link that column to Quantity.', { p0: withoutQuantity }));
  }
  if (totalRows.length > 0) {
    warnings.push(uiText('diagnostics.totalRowsLeftOut', 'Rows with a total were left out, because Calc adds up the items itself: {{rows}}.', { rows: totalRows.slice(0, 8).join(', ') + (totalRows.length > 8 ? ', …' : '') }));
  }
  const unitWarning = unknownUnitsWarning(unknownUnits);
  if (unitWarning) warnings.push(unitWarning);
  if (bareUGuessed) {
    warnings.push(bareU.unit === 'uur'
      ? uiText('diagnostics.importUnits.uReadAsHours', 'The unit "u" was read as hours. If it means pieces in this file, change the unit of those rows.')
      : uiText('diagnostics.importUnits.uReadAsPieces', 'The unit "u" was read as pieces. If it means hours in this file, change the unit of those rows.'));
  }
  if (invalidCount > 0) {
    warnings.push(uiText('diagnostics.unreadableNumbers', '{{count}} values could not be read as a number and were imported as 0 (for example "{{example}}").', { count: invalidCount, example: invalidExample }));
  }
  // Boven het maximum per kolom kennen we alleen de rij; die telt wel mee.
  const summary = summarizeCells(data, mapping);
  const issueCount = summary.unusableCells;
  const columnName = (col: number) => data.headers[col] || '?';
  if (issueCount > 0) {
    const describe = (issue: TabularCellIssue) => {
      const column = columnName(issue.col);
      return issue.kind === 'error' ? `${issue.address} ${issue.text} (${column})` : `${issue.address} (${column})`;
    };
    const shown = reportedIssues.slice(0, 5).map(describe);
    if (issueCount > shown.length) shown.push('…');
    warnings.push(uiText('diagnostics.formulaCellsWithoutValue', 'Cells in number columns without a usable value were imported as empty ({{count}}): {{cells}}. They contain a formula that was never calculated in Excel, or an Excel error. Open the file in Excel, correct the errors or recalculate (F9), save it and import again.', { count: issueCount, cells: shown.join(', ') }));
  }
  if (summary.formulaValues > 0 && !options.formulaValuesReviewed) {
    warnings.push(uiText('diagnostics.formulaValuesStored', 'Values from Excel formulas: {{count}}. These are the results last saved in Excel; they were imported as they are and not recalculated.', { count: summary.formulaValues }));
  }
  // Dezelfde informatie gestructureerd, voor aanroepers zonder UI (SDK, MCP).
  const cellDiagnostics: ImportCellDiagnostics | undefined = summary.formulaValues > 0 || issueCount > 0
    ? {
      formulaValues: summary.formulaValues,
      unusableCells: issueCount,
      cells: reportedIssues.map((issue) => ({
        address: issue.address,
        field: mapping[issue.col],
        column: columnName(issue.col),
        kind: issue.kind,
        ...(issue.text ? { text: issue.text } : {}),
      })),
    }
    : undefined;

  return {
    // Alleen bij precies één valuta; bij gemengde valuta's blijft de standaard
    // staan. Bedragen worden nooit omgerekend.
    schedule: { name: data.sourceName || 'Import', ...(currencies.size === 1 ? { currency: [...currencies][0] } : {}) },
    items: builder.items,
    warnings,
    format: 'tabular',
    ...(cellDiagnostics ? { cellDiagnostics } : {}),
  };
}
