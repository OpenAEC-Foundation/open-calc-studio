/**
 * New quantities for the open estimate from a list with article codes (#355):
 * an Excel or CSV file, or a CAD plugin. Rows are matched by code only; what is
 * not certain (a code twice, another unit, no number) is reported, never guessed.
 * Prices, resources and markups stay as they are.
 */
import { proposalContentKey, serializeDocument } from '@/services/file/documentSnapshot';
import { perUnitPostIds } from '@/services/calculation/perUnitQuantity';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { variantItems } from '@/services/grid/variantScope';
import { parseAmount } from '@/services/importers/core';
import { unusableRows, type TabularData } from '@/services/importers/genericTabularImporter';
import { matchTableUnit, readBareU } from '@/services/importers/tableUnits';
import { sameQuantity } from '@/services/measurement/measurementLines';
import { useAppStore } from '@/state/appStore';
import { patchedItems, type ItemPatch } from '@/state/slices/costItemsSlice';
import type { CostItem, CostSchedule } from '@/types/costModel';

/** A row of the list. `quantity` is null when the cell is empty or holds no number. */
export interface QuantityRow { code: string; description?: string; quantity: number | null; unit?: string }

export type QuantityUpdateStatus =
  | 'changed'      // the only one that can be applied
  | 'unchanged'
  | 'duplicate'    // the code is there more than once, in the list or in the estimate
  | 'otherUnit'
  | 'noQuantity'   // in the list, without a number; a 0 is a number
  | 'linked'       // the quantity has a source of its own: measurement lines or a link
  | 'notInList'
  | 'notInEstimate';

export interface QuantityUpdateRow {
  itemId?: string;
  code: string;
  description: string;
  unit: string;
  /** The unit as written in the list, when it is another one. */
  listUnit?: string;
  before: number | null;
  after: number | null;
  status: QuantityUpdateStatus;
  /** Lines below the item keep a quantity of their own, so its amount does not fully follow. */
  ownLineQuantities?: boolean;
}

export interface QuantityUpdatePlan {
  rows: QuantityUpdateRow[];
  /** Items without a code; these are left alone. */
  withoutCode: number;
  /** Total excluding tax, now and with every change. */
  beforeTotal: number;
  afterTotal: number;
}

export const QUANTITY_COLUMNS = ['ignore', 'code', 'description', 'unit', 'quantity'] as const;
export type QuantityColumn = (typeof QUANTITY_COLUMNS)[number];

/** The rows of a table with linked columns. */
export function quantityRows(table: TabularData, mapping: readonly QuantityColumn[]): { rows: QuantityRow[]; headers: string[] } {
  const column = (field: QuantityColumn) => mapping.indexOf(field);
  const [code, description, unit, quantity] = (['code', 'description', 'unit', 'quantity'] as const).map(column);
  const cell = (row: string[], col: number) => (col >= 0 ? (row[col] ?? '').trim() : '');
  // A formula that was never calculated reads as 0, which is not a quantity of 0.
  const unusable = unusableRows(table, quantity);
  return {
    headers: table.headers,
    rows: table.rows.map((row, index) => ({ row, index })).filter(({ row }) => cell(row, code) !== '').map(({ row, index }) => {
      const raw = unusable.has(index) ? '' : cell(row, quantity);
      const amount = raw === '' ? null : parseAmount(raw);
      return { code: cell(row, code), description: cell(row, description), unit: cell(row, unit), quantity: amount && !amount.invalid ? amount.value : null };
    }),
  };
}

/** Compares a unit as written in a table with one of the estimate. No unit in the table is no difference, and neither is a "u" that can be both. */
export function unitComparer(headers: string[], units: string[]): (written: string, own: string) => boolean {
  const bareU = readBareU(headers, units);
  const known = (unit: string) => matchTableUnit(unit, bareU.unit) ?? unit.trim().toLowerCase();
  return (written, own) => !written.trim() || (!bareU.sure && /^u\.?$/i.test(written.trim()) && (own === 'st' || own === 'uur')) || known(written) === known(own);
}

const keyOf = (code: string) => code.trim().toLowerCase();

/** What the list would change. Reads only. */
export function previewQuantityUpdate(items: CostItem[], schedule: CostSchedule, list: QuantityRow[], headers: string[] = []): QuantityUpdatePlan {
  const visible = variantItems(items, schedule);
  const posts = visible.filter((item) => item.rowType === 'begrotingspost');
  const group = <T extends { code: string }>(entries: T[]) => {
    const map = new Map<string, T[]>();
    for (const entry of entries) if (keyOf(entry.code)) map.set(keyOf(entry.code), [...(map.get(keyOf(entry.code)) ?? []), entry]);
    return map;
  };
  const inEstimate = group(posts), inList = group(list);

  const sameUnit = unitComparer(headers, list.map((row) => row.unit ?? ''));

  const perUnit = perUnitPostIds(items);
  const linesOf = new Map<string, CostItem[]>();
  for (const item of items) if (item.parentId && item.rowType === 'regel') linesOf.set(item.parentId, [...(linesOf.get(item.parentId) ?? []), item]);
  const ownLines = (post: CostItem) => (linesOf.get(post.id) ?? []).some((line) => !line.percentageBase && line.quantityPerParent === undefined && !followsWith(post, line, perUnit));

  const rows: QuantityUpdateRow[] = posts.filter((post) => keyOf(post.code)).map((post) => {
    const matches = inList.get(keyOf(post.code)) ?? [];
    const match = matches[0];
    const row = { itemId: post.id, code: post.code, description: post.description, unit: post.unit as string, before: post.quantity, after: match?.quantity ?? null };
    if (!match) return { ...row, status: 'notInList' };
    if (matches.length > 1 || inEstimate.get(keyOf(post.code))!.length > 1) return { ...row, after: matches.length > 1 ? null : row.after, status: 'duplicate' };
    if (match.quantity === null) return { ...row, status: 'noQuantity' };
    if (!sameUnit(match.unit ?? '', post.unit)) return { ...row, listUnit: match.unit, status: 'otherUnit' };
    if (post.quantity !== null && sameQuantity(post.quantity, match.quantity)) return { ...row, status: 'unchanged' };
    if (post.measurementLines?.length || post.quantityLink || post.excelLink) return { ...row, status: 'linked' };
    return { ...row, status: 'changed', ...(ownLines(post) ? { ownLineQuantities: true } : {}) };
  });
  const chapters = new Set(visible.filter((item) => item.rowType === 'chapter').map((item) => keyOf(item.code)));
  for (const row of list) {
    const key = keyOf(row.code);
    // A heading in the list: a row without a quantity that is no item here.
    if (!key || inEstimate.has(key) || row.quantity === null || (chapters.has(key) && row.quantity === 0)) continue;
    rows.push({ code: row.code, description: row.description ?? '', unit: row.unit ?? '', before: null, after: row.quantity, status: 'notInEstimate' });
  }

  const total = (next: CostItem[]) => estimateTotals(variantCalculatedItems(next, schedule)).excl;
  return {
    rows, withoutCode: posts.filter((post) => !keyOf(post.code)).length,
    beforeTotal: total(items),
    afterTotal: total(applyRows(items, schedule, rows, rows.filter((row) => row.status === 'changed').map((row) => row.itemId!))),
  };
}

/**
 * A line with exactly the quantity of its item goes along, as it does when the
 * measurement lines of an item change (`setMeasurementLines`). From empty or 0
 * there is nothing to go along with, and next to lines with a fixed ratio (#233)
 * every other line is fixed.
 */
function followsWith(post: CostItem, line: CostItem, perUnit: ReadonlySet<string>): boolean {
  return !!post.quantity && !perUnit.has(post.id) && line.rowType === 'regel' && !line.quantityLink && !line.excelLink && sameQuantity(line.quantity, post.quantity);
}

function applyRows(items: CostItem[], schedule: CostSchedule, rows: QuantityUpdateRow[], selected: string[]): CostItem[] {
  const updates = new Map(rows.filter((row) => row.itemId).map((row) => [row.itemId!, row]));
  const chosen = new Set(selected);
  for (const id of chosen) if (updates.get(id)?.status !== 'changed') throw Error('Only rows with status changed can be applied.');
  const byId = new Map(items.map((item) => [item.id, item]));
  const perUnit = perUnitPostIds(items);
  const patches: ItemPatch[] = [];
  for (const item of items) {
    if (chosen.has(item.id)) patches.push({ id: item.id, field: 'quantity', value: updates.get(item.id)!.after });
    else if (item.parentId && chosen.has(item.parentId) && followsWith(byId.get(item.parentId)!, item, perUnit)) {
      patches.push({ id: item.id, field: 'quantity', value: updates.get(item.parentId)!.after });
    }
  }
  return patches.length ? patchedItems({ items, schedule }, patches) ?? items : items;
}

const MAX_AGE = 30 * 60_000;
const proposals = new Map<string, { documentId: string; base: string; plan: QuantityUpdatePlan; created: number }>();

function openDocument() {
  const state = useAppStore.getState();
  const doc = state.documents.find((d) => d.id === state.activeDocumentId);
  if (!doc) throw Error('Open an estimate first.');
  return { state, doc, key: () => proposalContentKey(serializeDocument(state, doc)) };
}

/** Prepares an update of the open estimate; `applyQuantityUpdate` carries it out. */
export function proposeQuantityUpdate(list: QuantityRow[], headers: string[] = []): QuantityUpdatePlan & { proposalId: string } {
  const { state, doc, key } = openDocument();
  for (const [id, proposal] of proposals) if (Date.now() - proposal.created > MAX_AGE) proposals.delete(id);
  if (proposals.size >= 16) proposals.delete(proposals.keys().next().value!);
  const plan = previewQuantityUpdate(state.items, state.schedule, list, headers);
  const proposalId = crypto.randomUUID();
  proposals.set(proposalId, { documentId: doc.id, base: key(), plan, created: Date.now() });
  return { proposalId, ...plan };
}

/** Takes over the new quantities of these rows, as one step for undo. Returns how many items changed. */
export function applyQuantityUpdate(proposalId: string, itemIds: string[]): number {
  const proposal = proposals.get(proposalId);
  if (!proposal) throw Error('Unknown or expired quantity proposal.');
  const { state, doc, key } = openDocument();
  if (proposal.documentId !== doc.id || Date.now() - proposal.created > MAX_AGE || key() !== proposal.base) throw Error('The estimate changed or the proposal expired. Create a new preview.');
  const ids = [...new Set(itemIds)];
  if (!ids.length) throw Error('Select the rows to update.');
  const items = applyRows(state.items, state.schedule, proposal.plan.rows, ids);
  state.pushHistory(state.items, 'Update quantities');
  useAppStore.setState({ items });
  state.updateDocument(doc.id, { isModified: true });
  proposals.delete(proposalId);
  return ids.length;
}
