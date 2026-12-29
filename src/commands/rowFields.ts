/**
 * How commands name a row and its fields, next to the names in the store. The English names are those of the shared IFCX
 * schema (src/services/ifcx/calcSchema.ts). Here is also which fields go with which kind of row, and what a value does to
 * the fields next to it.
 */
import { hasQuantityPerParent, perUnitPostIds } from '@/services/calculation/perUnitQuantity';
import type { CostItem, ResourceType, RowType } from '@/types/costModel';
import type { ItemPatch } from '@/state/slices/costItemsSlice';
import { hasHourlyRate, regelParts } from '@/services/calculation/regelParts';
import { needsRateChoice } from '@/services/calculation/tariefChoice';
import { followsPostQuantity, hasMeasurementLines, measurementCells, lineValue, sameQuantity, MEASUREMENT_FIELDS } from '@/services/measurement/measurementLines';
import { DEFAULT_REFERENCE_CODES, formulaToDisplay } from '@/services/measurement/measurementRefs';
import { fail, filled, store } from './handlers/common';

/** The markups, VAT and rounding are rows too; the markup.* commands are for those. */
export const ROW_KIND: Record<RowType, string> = {
  chapter: 'chapter', begrotingspost: 'item', bewakingspost: 'controlItem', regel: 'resource', tekstregel: 'text', witregel: 'blankLine',
  staart_ukk: 'markupSiteCosts', staart_ak: 'markupOverheads', staart_wr: 'markupProfitAndRisk', staart_ak_oa: 'markupSubcontractOverheads',
  staart_abk: 'markupGeneralOverheads', staart_garanties: 'markupGuarantees', staart_wvpm: 'markupPreparationAndManagement',
  staart_risico: 'markupRisk', staart_winst: 'markupProfit', staart_verzekering: 'markupInsurance',
  staart_btw: 'vat', staart_btw_laag: 'vatLow', staart_afronding: 'rounding',
};
export const RESOURCE_KIND: Record<ResourceType, string> = {
  arbeid: 'labour', materiaal: 'material', materieel: 'equipment', onderaannemer: 'subcontractor', overig: 'other',
};
export const VAT_RATE = { hoog: 'high', laag: 'low' } as const;
export const SETTLEMENT = { V: 'adjustable', A: 'offer', N: 'notAdjustable', F: 'fictitious' } as const;

/** The name in the store of a name in a command. */
export function stored<T extends string>(names: Record<T, string>, value: string): T {
  return (Object.keys(names) as T[]).find(name => names[name] === value) ?? fail(`${value} is not one of ${Object.values(names).join(', ')}.`);
}

export type NewRowKind = 'chapter' | 'item' | 'controlItem' | 'resource' | 'text' | 'blankLine';

export interface RowValues {
  code?: string; description?: string; unit?: CostItem['unit']; quantity?: number | null; price?: number | null;
  resourceKind?: string | null; norm?: number | null; productionCapacity?: number | null;
  labourRateGroup?: 'A' | 'B' | 'C' | null; labourRate?: number | null; vatRate?: string | null; settlement?: string | null;
  notes?: string; bold?: boolean; italic?: boolean; underline?: boolean; align?: 'left' | 'center' | 'right'; textSize?: number | null;
}

const ALL = ['chapter', 'item', 'controlItem', 'resource', 'text', 'blankLine'];
const PRICED = ['item', 'controlItem', 'resource'], WITH_VAT = ['chapter', ...PRICED], TEXT = ['text', 'blankLine'];
/** The kinds of row that have a field. */
const GOES_WITH: Record<keyof RowValues, string[]> = {
  code: ALL, description: ALL, notes: ALL, unit: PRICED, quantity: PRICED, price: PRICED,
  resourceKind: ['resource'], norm: ['resource'], productionCapacity: ['resource'], labourRateGroup: ['resource'], labourRate: ['resource'],
  vatRate: WITH_VAT, settlement: ['chapter'], bold: TEXT, italic: TEXT, underline: TEXT, align: TEXT, textSize: TEXT,
};

const PLAIN = {
  code: 'code', description: 'description', notes: 'notes', norm: 'normQuantity', productionCapacity: 'normFactor', quantity: 'quantity',
  bold: 'textBold', italic: 'textItalic', underline: 'textUnderline', align: 'textAlign', textSize: 'textSize', unit: 'unit',
} as const satisfies Partial<Record<keyof RowValues, keyof CostItem>>;

/** What an item asks per unit itself; the store counts these three together. */
function ownPrice({ normUnitPrice, materialPrice, laborPrice }: CostItem): number | null {
  const parts = [normUnitPrice, materialPrice, laborPrice].filter(part => part != null);
  return parts.length ? parts.reduce<number>((sum, part) => sum + part!, 0) : null;
}

/**
 * The changes in the store that fill in these fields of a row. In the order in which the store has to do them: a unit
 * and a kind of resource fill in what is still empty (hours: rate group A and norm 1), so the price, the norm and the
 * rate go before the one that completes these.
 */
export function rowPatches(item: CostItem, values: RowValues): ItemPatch[] {
  const kind = ROW_KIND[item.rowType];
  for (const field of Object.keys(values) as (keyof RowValues)[]) {
    if (!GOES_WITH[field].includes(kind)) {
      fail(`a row of kind ${kind} has no ${field}. It takes: ${Object.keys(GOES_WITH).filter(name => GOES_WITH[name as keyof RowValues].includes(kind)).join(', ')}.`);
    }
  }
  if (values.labourRateGroup && values.labourRate != null) fail('give labourRateGroup or labourRate, not both.');
  if (values.quantity !== undefined && (values.quantity ?? null) !== (item.quantity ?? null)) {
    if (hasMeasurementLines(item)) fail(`the quantity of row ${item.id} is the sum of its measurement lines; change these with row.setMeasurementLines.`);
    if (item.quantityLink || item.excelLink) fail(`the quantity of row ${item.id} comes from another source; cut that link first with quantity.unlink.`);
  }
  const resource = kind === 'resource';
  const newPrice = values.price !== undefined && values.price !== (resource ? item.normUnitPrice ?? null : ownPrice(item));
  if (newPrice && item.percentageBase) fail(`the price of row ${item.id} follows from the rows above it; set its norm, the percentage as a fraction.`);
  const resourceType = values.resourceKind === undefined ? item.resourceType ?? null : values.resourceKind ? stored(RESOURCE_KIND, values.resourceKind) : null;
  if ((values.labourRateGroup || values.labourRate != null) && values.norm === undefined && needsRateChoice({ ...item, resourceType })) {
    fail(`the norm of row ${item.id} is usage now (${item.normQuantity} per unit), and with a labour rate it means hours per unit. Give norm as well, in hours.`);
  }
  const rate = {
    tariefGroep: values.labourRateGroup === undefined ? item.tariefGroep : values.labourRateGroup,
    labourRate: values.labourRate === undefined ? item.labourRate : values.labourRate,
  };

  const patches: ItemPatch[] = [];
  const set = (field: keyof CostItem, value: ItemPatch['value']) => {
    if ((item[field] ?? null) !== value) patches.push({ id: item.id, field, value });
  };
  const plain = (...fields: (keyof typeof PLAIN)[]) => { for (const field of fields) if (values[field] !== undefined) set(PLAIN[field], values[field]!); };

  plain('code', 'description', 'notes', 'quantity');
  if (newPrice) {
    set('normUnitPrice', values.price!);
    // `price` is the whole, except next to a labour rate: then it comes on top of the wage.
    if (!resource) set('materialPrice', null);
    if (!resource || !hasHourlyRate(rate)) set('laborPrice', null);
  }
  plain('norm', 'productionCapacity', 'unit');
  if (values.labourRate != null) { set('labourRate', values.labourRate); set('tariefGroep', null); }
  else if (values.labourRateGroup) { set('labourRate', null); set('tariefGroep', values.labourRateGroup); }
  else {
    if (values.labourRate === null) set('labourRate', null);
    if (values.labourRateGroup === null) set('tariefGroep', null);
  }
  set('resourceType', resourceType);
  if (values.vatRate !== undefined) set('btwTarief', values.vatRate && stored(VAT_RATE, values.vatRate));
  if (values.settlement !== undefined) set('verrekenbaar', values.settlement && stored(SETTLEMENT, values.settlement));
  // Without these a text looks the usual way.
  if (values.bold !== undefined && !!item.textBold !== values.bold) plain('bold');
  if (values.italic !== undefined && !!item.textItalic !== values.italic) plain('italic');
  if (values.underline !== undefined && !!item.textUnderline !== values.underline) plain('underline');
  if (values.align !== undefined && (item.textAlign ?? 'left') !== values.align) plain('align');
  plain('textSize');
  return patches;
}

/** The price per unit, if it is one: the store also uses the field for the amount of a resource and for a sum of prices. */
function unitPrice(item: CostItem): number | null {
  if (item.rowType === 'regel') return regelParts(item).costPerUnit;
  if (!item.quantity) return null;
  return item.rowType === 'begrotingspost' || Math.abs(item.quantity * item.unitPrice - item.total) < 0.01 ? item.unitPrice : null;
}

/** Where a quantity comes from. A resource goes along with its item when that has measurement lines, or when it keeps an amount per unit of the item. */
export function quantitySourceOf(item: CostItem): 'manual' | 'measurementLines' | 'item' | 'sheet' | 'drawing' | 'model' | 'excel' {
  if (item.quantityLink) return ({ spreadsheet: 'sheet', pdf: 'drawing', ifc: 'model' } as const)[item.quantityLink.source];
  if (item.excelLink) return 'excel';
  if (hasMeasurementLines(item)) return 'measurementLines';
  const { items } = store();
  return item.rowType === 'regel' && followsPostQuantity(item, items.find(row => row.id === item.parentId), perUnitPostIds(items).has(item.parentId ?? '')) ? 'item' : 'manual';
}

/** What goes unnoticed easily after filling in these fields of a row; `items` are the rows that count. */
export function rowNote(item: CostItem, items: readonly CostItem[], fields: readonly string[]): string | undefined {
  if (item.rowType !== 'begrotingspost' && item.rowType !== 'bewakingspost') return undefined;
  if (!fields.includes('price') && !fields.includes('quantity')) return undefined;
  const below = items.filter(row => row.parentId === item.id);
  const others = below.filter(row => row.rowType === 'regel' && !row.percentageBase && !hasQuantityPerParent(row) && !sameQuantity(row.quantity, item.quantity)).length;
  const notes = [
    fields.includes('price') && ownPrice(item) && below.some(row => row.total) ? 'The price does not count, because the rows below it have an amount.' : '',
    fields.includes('quantity') && others ? `${others} of the resources below it ${others === 1 ? 'has' : 'have'} another quantity and ${others === 1 ? 'does' : 'do'} not follow the item.` : '',
  ];
  return notes.filter(Boolean).join(' ') || undefined;
}

/** A row as commands give it: without what is empty. `full` adds the notes, the looks of a text. */
export function rowOutput(item: CostItem, full = false) {
  const kind = ROW_KIND[item.rowType];
  const priced = PRICED.includes(kind), resource = kind === 'resource';
  const source = priced ? quantitySourceOf(item) : 'manual';
  return filled({
    id: item.id, parentId: item.parentId, kind, number: item.nr, code: item.code, description: item.description,
    ...(priced ? { quantity: item.quantity, unit: item.unit, price: resource ? item.normUnitPrice : ownPrice(item) || null } : {}),
    ...(resource ? {
      priceFrom: item.percentageBase ? 'rowsAbove' : null, resourceKind: item.resourceType && RESOURCE_KIND[item.resourceType], norm: item.normQuantity, productionCapacity: item.normFactor,
      labourRateGroup: item.tariefGroep, labourRate: item.labourRate, labourPrice: item.laborPrice || null,
    } : {}),
    vatRate: item.btwTarief && VAT_RATE[item.btwTarief],
    settlement: kind === 'chapter' && item.verrekenbaar ? SETTLEMENT[item.verrekenbaar] : null,
    variantId: item.branchId,
    quantitySource: source === 'manual' ? null : source,
    ...(priced ? { unitPrice: unitPrice(item) } : {}),
    ...(kind === 'text' || kind === 'blankLine' ? {} : { total: item.total }),
    ...(full ? {
      notes: item.notes, bold: item.textBold || null, italic: item.textItalic || null, underline: item.textUnderline || null,
      align: item.textAlign === 'left' ? null : item.textAlign, textSize: item.textSize,
    } : {}),
  });
}

/** The measurement lines of an item with the outcome of each. Own columns go by their name. */
export function measurementsOutput(item: CostItem, items: readonly CostItem[], decimals: number) {
  const own = item.measurementColumns ?? [];
  const context = { post: item, items, codes: DEFAULT_REFERENCE_CODES, decimal: '.' as const };
  const nameOf = (cell: string) => own.find(column => column.key === cell)?.name ?? cell;
  return (item.measurementLines ?? []).map(line => filled({
    id: line.id, description: line.description,
    ...Object.fromEntries(MEASUREMENT_FIELDS.map(cell => [cell, line[cell]])),
    ownColumns: own.length && line.extra ? Object.fromEntries(own.filter(({ key }) => line.extra![key] != null).map(({ key, name }) => [name, line.extra![key]])) : null,
    formulas: line.formulas && Object.keys(line.formulas).length
      ? Object.fromEntries(measurementCells(item).filter(cell => line.formulas![cell]).map(cell => [nameOf(cell), formulaToDisplay(line.formulas![cell]!, context)])) : null,
    formula: line.expression, surchargePercentage: line.surcharge, subtotal: line.subtotal,
    result: line.subtotal ? null : lineValue(line, decimals),
  }));
}
