/**
 * Writes the prices of the estimate into the Excel bill of quantities the
 * client sent (#356), such as a French DPGF or BPU/DQE. Only the price cells,
 * and amount cells without a formula, get a number. Everything else in the
 * file is copied as it is: the sheet is edited as text, not rebuilt.
 */
import { CFB } from 'xlsx';
import { markupFactor } from '@/services/calculation/markupFactor';
import { parseAmount } from '@/services/importers/core';
import { unusableRows, type TabularData } from '@/services/importers/genericTabularImporter';
import { sameQuantity } from '@/services/measurement/measurementLines';
import { unitComparer } from '@/services/quantity/quantityUpdate';
import type { CostItem } from '@/types/costModel';

export const PRICE_COLUMNS = ['ignore', 'code', 'description', 'unit', 'quantity', 'unitPrice', 'total'] as const;
export type PriceColumn = (typeof PRICE_COLUMNS)[number];

export type FillIssueStatus =
  | 'noPrice'        // the item has no price here; the cell stays empty
  | 'notInEstimate'  // a row of the file with a quantity or a unit, and no (certain) item for it
  | 'notInFile'
  | 'otherDescription' // the code is there with another text, so it can be another item; not filled in
  | 'otherUnit'        // not filled in: the price is for another unit
  | 'otherQuantity'  // priced; the client's quantity stays
  | 'formulaPrice';  // the price cell holds a formula, which stays
export interface FillIssue { status: FillIssueStatus; code: string; description: string; quantity?: number | null; fileQuantity?: number | null }

export interface FillResult {
  bytes: Uint8Array;
  filled: number;
  issues: FillIssue[];
  /** What the prices in the file come to, with the quantities of the file; null for a list without quantities. */
  fileTotal: number | null;
}

const cents = (value: number) => Math.round((value + Math.sign(value) * 1e-9) * 100) / 100;
/** Prices are in cents; a price below 1, such as one per Wc, keeps four decimals. */
const priceOf = (value: number) => (Math.abs(value) < 1 ? Math.round(value * 1e4 + Math.sign(value) * 1e-7) / 1e4 : cents(value));
const plain = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/** `items` are the calculated rows of the chosen variant. */
export function fillWorkbook(
  file: Uint8Array, table: TabularData, mapping: readonly PriceColumn[], items: CostItem[], { spreadMarkups }: { spreadMarkups: boolean },
): FillResult {
  const source = table.source;
  if (!source) throw Error('Prices can only be written into an .xlsx file.');
  const [cCode, cDescription, cUnit, cQuantity, cPrice, cTotal] = (['code', 'description', 'unit', 'quantity', 'unitPrice', 'total'] as const).map((field) => mapping.indexOf(field));
  if (cPrice < 0 || (cCode < 0 && cDescription < 0)) throw Error('Link the unit price, and the code or the description.');
  const cell = (row: string[], col: number) => (col >= 0 ? (row[col] ?? '').trim() : '');

  const unusable = unusableRows(table, cQuantity);
  const rows = table.rows.map((row, index) => {
    const raw = unusable.has(index) ? '' : cell(row, cQuantity);
    const amount = raw === '' ? null : parseAmount(raw);
    return { sheetRow: source.rows[index] + 1, code: cell(row, cCode), description: cell(row, cDescription), unit: cell(row, cUnit), quantity: amount && !amount.invalid ? amount.value : null };
  }).filter((row) => row.code || row.description);
  const sameUnit = unitComparer(table.headers, rows.map((row) => row.unit));
  const posts = items.filter((item) => item.rowType === 'begrotingspost');

  // Code and description together first, then the code where one side has no description, then the description where the row has no code. Equal keys go in order, but only when both sides
  // have as many of them: otherwise it is not certain which is which.
  const itemOf = new Map<(typeof rows)[number], CostItem>();
  const used = new Set<string>();
  const pair = (key: (entry: { code: string; description: string }) => string) => {
    const group = <T extends { code: string; description: string }>(entries: T[]) => {
      const map = new Map<string, T[]>();
      for (const entry of entries) { const k = key(entry); if (k) map.set(k, [...(map.get(k) ?? []), entry]); }
      return map;
    };
    const free = group(posts.filter((post) => !used.has(post.id)));
    for (const [k, list] of group(rows.filter((row) => !itemOf.has(row)))) {
      const match = free.get(k);
      if (match?.length !== list.length) continue;
      list.forEach((row, i) => { itemOf.set(row, match[i]); used.add(match[i].id); });
    }
  };
  if (cCode >= 0 && cDescription >= 0) pair((entry) => (plain(entry.code) && plain(entry.description) ? `${plain(entry.code)}\n${plain(entry.description)}` : ''));
  const otherText = new Map<(typeof rows)[number], CostItem>();
  if (cCode >= 0) {
    pair((entry) => plain(entry.code));
    // The same code with another text can be another item: "1.2" is easily reused. A wrong price is worse than none.
    for (const [row, item] of itemOf) {
      if (row.description && item.description && plain(row.description) !== plain(item.description)) { itemOf.delete(row); otherText.set(row, item); }
    }
  }
  // A row with a code of its own is another item, however alike the text.
  if (cDescription >= 0) pair((entry) => (cCode < 0 || !entry.code ? plain(entry.description) : ''));

  const factor = spreadMarkups ? markupFactor(items) : 1;
  const issues: FillIssue[] = [];
  const updates = new Map<number, { price: number; amount: number | null; row: (typeof rows)[number] }>();
  for (const row of rows) {
    const item = itemOf.get(row);
    const other = otherText.get(row);
    if (other) { issues.push({ status: 'otherDescription', code: row.code, description: `${row.description} / ${other.description}` }); continue; }
    if (!item) { if (row.quantity || row.unit) issues.push({ status: 'notInEstimate', code: row.code, description: row.description, fileQuantity: row.quantity }); continue; }
    if (!sameUnit(row.unit, item.unit)) { issues.push({ status: 'otherUnit', code: item.code, description: `${item.description} (${row.unit} / ${item.unit})` }); continue; }
    const price = priceOf(item.unitPrice * factor);
    if (!price) { issues.push({ status: 'noPrice', code: item.code, description: item.description }); continue; }
    if (row.quantity !== null && !sameQuantity(row.quantity, item.quantity)) {
      issues.push({ status: 'otherQuantity', code: item.code, description: item.description, quantity: item.quantity, fileQuantity: row.quantity });
    }
    updates.set(row.sheetRow, { price, amount: row.quantity === null ? null : cents(row.quantity * price), row });
  }
  for (const post of posts) if (!used.has(post.id)) issues.push({ status: 'notInFile', code: post.code, description: post.description, quantity: post.quantity });

  const kept = new Set<number>();
  const bytes = editSheet(file, source.sheet, (xml) => writeRows(xml, updates, source.column + cPrice, cTotal < 0 ? null : source.column + cTotal, kept));
  for (const sheetRow of kept) { const { code, description } = updates.get(sheetRow)!.row; issues.push({ status: 'formulaPrice', code, description }); }
  const written = [...updates].filter(([sheetRow]) => !kept.has(sheetRow)).map(([, update]) => update);
  return { bytes, filled: written.length, issues, fileTotal: written.some((update) => update.amount !== null) ? cents(written.reduce((sum, update) => sum + (update.amount ?? 0), 0)) : null };
}

// ── The file ──────────────────────────────────────────────────────────────

const columnName = (index: number): string => (index < 26 ? '' : columnName(Math.floor(index / 26) - 1)) + String.fromCharCode(65 + (index % 26));
const columnIndex = (ref: string): number => [.../^[A-Z]+/.exec(ref)![0]].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1;
const attribute = (attributes: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes)?.[1];

/** Puts a number in a cell of a row, with the look the cell has. False when the cell holds a formula. */
function writeCell(cells: string, prefix: string, ref: string, value: number): string | false {
  const pattern = new RegExp(`<${prefix}c\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${prefix}c>)`, 'g');
  let insertAt = cells.length;
  for (let match = pattern.exec(cells); match; match = pattern.exec(cells)) {
    const own = attribute(match[1], 'r');
    if (!own) throw Error('This Excel file does not name its cells. Open it in Excel, save it and try again.');
    if (own === ref) {
      if (new RegExp(`<${prefix}f\\b`).test(match[2] ?? '')) return false;
      const style = attribute(match[1], 's');
      return `${cells.slice(0, match.index)}<${prefix}c r="${ref}"${style ? ` s="${style}"` : ''}><${prefix}v>${value}</${prefix}v></${prefix}c>${cells.slice(match.index + match[0].length)}`;
    }
    if (columnIndex(own) > columnIndex(ref)) { insertAt = match.index; break; }
  }
  return `${cells.slice(0, insertAt)}<${prefix}c r="${ref}"><${prefix}v>${value}</${prefix}v></${prefix}c>${cells.slice(insertAt)}`;
}

/** Fills the rows in `updates` (numbered as in Excel); `kept` gets the rows whose price is a formula. */
function writeRows(xml: string, updates: Map<number, { price: number; amount: number | null }>, priceColumn: number, amountColumn: number | null, kept: Set<number>): string {
  const missing = new Set(updates.keys());
  const next = xml.replace(/<((?:\w+:)?)row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1row>)/g, (whole, prefix: string, attributes: string, cells: string | undefined) => {
    const number = Number(attribute(attributes, 'r'));
    const update = updates.get(number);
    if (!update) return whole;
    missing.delete(number);
    const priced = writeCell(cells ?? '', prefix, `${columnName(priceColumn)}${number}`, update.price);
    if (priced === false) { kept.add(number); return whole; }
    const amounts = amountColumn === null || update.amount === null ? priced : writeCell(priced, prefix, `${columnName(amountColumn)}${number}`, update.amount) || priced;
    return `<${prefix}row${attributes}>${amounts}</${prefix}row>`;
  });
  if (missing.size > 0) throw Error('This Excel file does not number its rows. Open it in Excel, save it and try again.');
  return next;
}

const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');
const elements = (doc: Document, name: string) => [...doc.getElementsByTagNameNS('*', name)];

function editSheet(file: Uint8Array, sheetName: string, edit: (xml: string) => string): Uint8Array {
  if (file[0] !== 0x50 || file[1] !== 0x4b) throw Error('Prices can only be written into an .xlsx file.');
  const zip = CFB.read(file, { type: 'array' });
  const part = (path: string) => CFB.find(zip, `/${path}`) ?? (() => { throw Error(`This Excel file has no ${path}.`); })();
  const text = (path: string) => new TextDecoder().decode(Uint8Array.from(part(path).content as ArrayLike<number>));
  const put = (path: string, xml: string) => { const entry = part(path); entry.content = new TextEncoder().encode(xml) as never; entry.size = entry.content.length; };

  const workbook = text('xl/workbook.xml');
  const sheet = elements(parse(workbook), 'sheet').find((element) => element.getAttribute('name') === sheetName);
  const id = sheet && [...sheet.attributes].find((a) => a.localName === 'id' && a.name !== 'id')?.value;
  const target = elements(parse(text('xl/_rels/workbook.xml.rels')), 'Relationship').find((element) => element.getAttribute('Id') === id)?.getAttribute('Target');
  if (!target) throw Error(`Sheet not found: ${sheetName}`);
  const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
  put(path, edit(text(path)));
  put('xl/workbook.xml', recalculateOnOpen(workbook));
  return Uint8Array.from(CFB.write(zip, { type: 'array', fileType: 'zip', compression: true } as never) as ArrayLike<number>);
}

/** The totals in the file are formulas with the results of before; Excel works them out again when it opens the file. */
function recalculateOnOpen(workbook: string): string {
  const own = /<((?:\w+:)?)calcPr\b([^>]*?)(\/?)>/;
  if (own.test(workbook)) return workbook.replace(own, (_, prefix: string, attributes: string, end: string) => `<${prefix}calcPr${attributes.replace(/\sfullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"${end}>`);
  // Its place in the file is fixed: after the names, or else after the sheets.
  const after = /<\/((?:\w+:)?)definedNames>/.test(workbook) ? 'definedNames' : /<\/((?:\w+:)?)externalReferences>/.test(workbook) ? 'externalReferences' : 'sheets';
  return workbook.replace(new RegExp(`</((?:\\w+:)?)${after}>`), (end, prefix: string) => `${end}<${prefix}calcPr calcId="0" fullCalcOnLoad="1"/>`);
}
