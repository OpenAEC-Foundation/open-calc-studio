import { columnFieldKey, isCellEditable } from '@/components/grid/gridConstants';
import { effectiveTarieven } from '@/services/calculation/calculator';
import { shouldBeHourLine } from '@/services/calculation/hourLine';
import { priceIsHourlyRate, regelHourlyRate } from '@/services/calculation/regelParts';
import { needsRateChoice, needsTariefChoice } from '@/services/calculation/tariefChoice';
import { measurementDecimalsOf, quantityMatchesLines, sameQuantity } from '@/services/measurement/measurementLines';
import type { GridView } from '@/state/slices/uiSlice';
import type { ItemPatch } from '@/state/slices/costItemsSlice';
import type { CostItem, CostSchedule, GridColumn } from '@/types/costModel';
import { getGridCellNumber } from './cellValue';
import { hasNormDivisor, perUnitNorm } from './perUnit';

/**
 * De waarde van een cel overnemen in een andere cel (#278): doorvoeren met
 * Ctrl+D en plakken van een gekopieerd blok cellen. Puur: lezen en zeggen wat
 * er in de doelrij verandert. Schrijven doet het grid, in één keer.
 *
 * De regels zijn die van typen in de cel (useGridEditing). Waar typen eerst
 * vraagt wat je bedoelt (een uurloon op een verbruiksregel, een norm met een
 * deler uit UI-1, een prijs die zou vervallen), blijft de cel hier zoals hij
 * is: niets verandert stil van betekenis.
 */

export type CellValue =
  | { kind: 'text'; text: string }
  | { kind: 'number'; number: number | null }
  /** Een keuze (eenheid, soort, verrekenbaarheid) past alleen in dezelfde kolom. */
  | { kind: 'choice'; column: string; value: string | null }
  | { kind: 'wage'; group: CostItem['tariefGroep']; rate: number | null };

export interface TransferContext {
  gridView: GridView;
  schedule: CostSchedule;
  /** Alleen nodig voor de kolommen met kosten per soort en de uren van een post. */
  resourceTotals?: Map<string, Record<string, number>>;
  postHours?: Map<string, number>;
}

const COMPUTED_NUMBERS = new Set([
  'unitPrice', 'total', 'kostenEd', 'arbeidTotal', 'materiaalTotal', 'materieelTotal', 'stelpostTotal', 'onderaannemingTotal',
]);

/** Toont deze kolom getallen? */
export function isNumberColumn(column: Pick<GridColumn, 'key' | 'type'>): boolean {
  return column.type === 'number' || column.type === 'currency' || COMPUTED_NUMBERS.has(column.key);
}

/** Het hele getal achter de cel, zonder afronding; null als de cel geen getal toont. */
export function cellNumber(item: CostItem, column: Pick<GridColumn, 'key'>, ctx: TransferContext): number | null {
  const wpcalc = ctx.gridView === 'wpcalc';
  // UI-2 toont per eenheid: norm ÷ deler (#173).
  if (wpcalc && column.key === 'productienorm') return item.rowType === 'regel' ? perUnitNorm(item) : null;
  return getGridCellNumber(item, column.key, ctx.resourceTotals?.get(item.id), ctx.postHours,
    wpcalc ? effectiveTarieven(ctx.schedule) : undefined);
}

/** Wat er in de cel staat; undefined als deze kolom niets zegt over dit rijtype. */
export function readCell(item: CostItem, column: GridColumn, ctx: TransferContext): CellValue | undefined {
  const editable = isCellEditable(column.key, item.rowType, ctx.gridView);
  if (isNumberColumn(column)) {
    const number = cellNumber(item, column, ctx);
    // Een lege invulcel is "leeg"; een lege berekende cel zegt niets.
    return number !== null || editable ? { kind: 'number', number } : undefined;
  }
  if (column.key === 'rowNumber') return item.nr ? { kind: 'text', text: item.nr } : undefined;
  if (!editable) return undefined;
  if (column.type === 'text') {
    return { kind: 'text', text: String(item[columnFieldKey(column.key) as keyof CostItem] ?? '') };
  }
  if (column.type === 'tarief-select') return { kind: 'wage', group: item.tariefGroep ?? null, rate: item.labourRate ?? null };
  if (column.type === 'unit-select' || column.type === 'resource-select' || column.type === 'vn-select') {
    return { kind: 'choice', column: column.key, value: (item[columnFieldKey(column.key) as keyof CostItem] as string | null | undefined) ?? null };
  }
  return undefined;
}

type Change = [field: string, value: ItemPatch['value']];

const hasPrice = (item: CostItem) => !!item.normUnitPrice || !!item.materialPrice || !!item.laborPrice;
/** UI-2: de regel wordt een uurregel en zijn prijs zou vervallen. Typen vraagt dat eerst. */
const wouldDropPrice = (before: CostItem, after: CostItem, ctx: TransferContext) =>
  ctx.gridView === 'wpcalc' && shouldBeHourLine(after) && !shouldBeHourLine(before) && hasPrice(before);

function changesFor(item: CostItem, column: GridColumn, value: CellValue, ctx: TransferContext): Change[] {
  if (!column.editable || !isCellEditable(column.key, item.rowType, ctx.gridView)) return [];
  const field = columnFieldKey(column.key);

  if (column.type === 'text') {
    if (value.kind !== 'text' || (item[field as keyof CostItem] ?? '') === value.text) return [];
    return [[field, value.text]];
  }

  if (column.type === 'number' || column.type === 'currency') {
    if (value.kind !== 'number') return [];
    const current = cellNumber(item, column, ctx);
    if (field === 'normUnitPrice') {
      // Bedragen krijgen hoogstens twee decimalen, zoals bij typen.
      const price = value.number === null ? null : Math.round(value.number * 100) / 100;
      if (price === current) return [];
      if (ctx.gridView === 'wpcalc' && priceIsHourlyRate(item)) {
        if (price !== null && price <= 0) return [];
        const rate = regelHourlyRate(item, effectiveTarieven(ctx.schedule));
        if (price !== null && rate != null && price === Math.round(rate * 100) / 100) return [];
        const changes: Change[] = [];
        if (price !== null || item.labourRate != null) changes.push(['labourRate', price]);
        if (item.tariefGroep) changes.push(['tariefGroep', null]);
        return changes;
      }
      const changes: Change[] = [];
      if (item.rowType !== 'regel') {
        // De eigen prijs van een post: een geïmporteerd bedrag vervalt, anders telt het dubbel.
        if (item.materialPrice != null) changes.push(['materialPrice', null]);
        if (item.laborPrice != null) changes.push(['laborPrice', null]);
      }
      return [...changes, ['normUnitPrice', price]];
    }
    if (value.number === current) return [];
    if (field === 'quantity' && value.number !== null && current !== null && sameQuantity(value.number, current)) return [];
    if (field === 'normQuantity' && ctx.gridView === 'wpcalc' && value.number !== null && hasNormDivisor(item)) return [];
    return [[field, value.number]];
  }

  if (column.type === 'tarief-select') {
    if (value.kind !== 'wage') return [];
    const { group, rate } = value;
    if ((item.tariefGroep || null) === (group || null) && (item.labourRate ?? null) === rate) return [];
    if (rate !== null ? needsRateChoice(item) : needsTariefChoice(item, group)) return [];
    const after: CostItem = { ...item, labourRate: rate, tariefGroep: group, resourceType: item.resourceType || 'arbeid' };
    if (wouldDropPrice(item, after, ctx)) return [];
    // Zelfde volgorde als bij typen, zodat het loon niet tussendoor vervalt.
    if (rate !== null) return [['labourRate', rate], ...(item.tariefGroep ? [['tariefGroep', null] as Change] : [])];
    return [...(item.labourRate != null ? [['labourRate', null] as Change] : []), ['tariefGroep', group]];
  }

  if (value.kind !== 'choice' || value.column !== column.key) return [];
  if (((item[field as keyof CostItem] as string | null | undefined) ?? null) === value.value) return [];
  if (wouldDropPrice(item, { ...item, [field]: value.value }, ctx)) return [];
  return [[field, value.value]];
}

/** Alle wijzigingen in één rij, van links naar rechts; elke cel kijkt naar de rij zoals hij dan is. */
export function writeCells(
  item: CostItem, cells: { column: GridColumn; value: CellValue | undefined }[], ctx: TransferContext,
): { patches: ItemPatch[]; dropsMeasurementLines: boolean } {
  let row = item;
  const patches: ItemPatch[] = [];
  let dropsMeasurementLines = false;
  for (const { column, value } of cells) {
    if (!value) continue;
    for (const [field, next] of changesFor(row, column, value, ctx)) {
      if (field === 'quantity' && row.measurementLines?.length
        && !quantityMatchesLines({ quantity: next as number | null, measurementLines: row.measurementLines }, measurementDecimalsOf(ctx.schedule))) {
        dropsMeasurementLines = true;
      }
      patches.push({ id: item.id, field, value: next });
      row = { ...row, [field]: next };
    }
  }
  return { patches, dropsMeasurementLines };
}
