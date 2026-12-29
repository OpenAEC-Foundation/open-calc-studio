/**
 * Excel clipboard service — copies cost items to the system clipboard
 * in TSV format so they can be pasted directly into Excel/Google Sheets.
 */
import type { CostItem, GridColumn } from '@/types/costModel';
import { cellNumber, isNumberColumn, type TransferContext } from '@/services/grid/cellTransfer';
import { regelHours } from '@/services/calculation/labourHours';
import { priceIsHourlyRate, regelHourlyRate } from '@/services/calculation/regelParts';
import i18next from 'i18next';
import { resourceTypeLabel } from '@/components/grid/resourceTypeLabel';
import { decimalSeparator, formatNumber as fmtNumber, formatCurrency as fmtCurrency } from '@/utils/formatting';

// In RTL-talen (ar, he, fa, ur) zet Intl een onzichtbaar richtingsteken
// (U+200E/U+200F) voor een negatief getal. Excel ziet de cel dan als tekst.
const BIDI_MARKS = new RegExp(`[${String.fromCharCode(0x200e, 0x200f)}]`, 'g');
const formatNumber = (v: number | null) => fmtNumber(v).replace(BIDI_MARKS, '');
const formatCurrency = (v: number | null) => fmtCurrency(v).replace(BIDI_MARKS, '');

/** `header`: de kolomnaam in grid.json, zodat de koppen de taal van de app volgen (#278). */
const COLUMNS = [
  { key: 'nr', header: 'nr' },
  { key: 'code', header: 'code' },
  { key: 'description', header: 'description' },
  { key: 'unit', header: 'unit' },
  { key: 'quantity', header: 'hoeveelheid' },
  { key: 'unitPrice', header: 'unitPrice' },
  { key: 'total', header: 'total' },
] as const;

/**
 * Getal voor het klembord, in de getalnotatie van de app (knownbug 28): met
 * een punt maakte een Nederlandse Excel van 12.5 een datum. Zonder
 * scheidingsteken voor duizendtallen en zonder afronding op twee decimalen,
 * zodat het spreadsheet het hele getal krijgt; 0 blijft 0.
 */
function clipboardNumber(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '';
  // 10 decimalen: genoeg voor elke invoer, en float-ruis (0.1 + 0.2) valt weg.
  const plain = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 10 }).format(value);
  return (plain === '-0' ? '0' : plain).replace('.', decimalSeparator());
}

function getCellValue(item: CostItem, key: string): string {
  // Een wit- of tekstregel heeft geen bedrag: daar geen losse nullen.
  const noAmount = item.rowType === 'witregel' || item.rowType === 'tekstregel';
  switch (key) {
    case 'nr': return item.nr ?? '';
    case 'code': return item.code;
    case 'description': return item.description;
    case 'unit': return item.unit ?? '';
    case 'quantity': return clipboardNumber(item.quantity);
    case 'unitPrice': return noAmount && !item.unitPrice ? '' : clipboardNumber(item.unitPrice);
    case 'total': return noAmount && !item.total ? '' : clipboardNumber(item.total);
    default: return '';
  }
}

/**
 * Extract the display value of a grid cell given an item and column key.
 * Mirrors the logic in GridCell's getValue() but as a standalone utility.
 */
export function getGridCellDisplayValue(
  item: CostItem,
  colKey: string,
  postHours?: Map<string, number>,
  /** Alleen in UI-2: uurlonen per groep, zodat Prijs het uurloon geeft zoals de cel (#173). */
  wpRates?: Record<string, number>,
): string {
  const rt = item.rowType;
  const isRegel = rt === 'regel';
  const isBgr = rt === 'begrotingspost';
  const isBwk = rt === 'bewakingspost';

  switch (colKey) {
    case 'sortIndex':
      return '';
    case 'rowType': {
      switch (rt) {
        case 'chapter':
        case 'begrotingspost':
        case 'bewakingspost':
        case 'regel':
        case 'tekstregel':
        case 'witregel': return i18next.t(`grid:rowTypeAbbr.${rt}`).trim();
        default: return '';
      }
    }
    case 'rowNumber':
      return item.nr ?? '';
    case 'code':
      return item.code ?? '';
    case 'description':
      return item.description ?? '';
    case 'quantity':
      if (rt.startsWith('staart_')) return item.quantity != null ? `${item.quantity}%` : '';
      return (isRegel || isBgr || isBwk) ? formatNumber(item.quantity) : '';
    case 'productienorm':
      return isRegel ? formatNumber(item.normQuantity) : '';
    case 'productiecapaciteit':
      return isRegel ? formatNumber(item.normFactor) : '';
    case 'hoeveelheid':
    case 'uren': {
      if (isRegel && colKey === 'uren') {
        const h = regelHours(item);
        return h ? formatNumber(h) : '';
      }
      if (isRegel) {
        const qty = item.quantity ?? 0;
        const norm = item.normQuantity ?? 0;
        const cap = item.normFactor ?? 1;
        if (qty === 0 || norm === 0) return '';
        return formatNumber(qty * norm / (cap || 1));
      }
      // UI-2 Uren op een post: de som van de uren eronder (getPostHours).
      if (colKey === 'uren' && (isBgr || isBwk)) {
        const h = postHours?.get(item.id) ?? 0;
        return h ? formatNumber(h) : '';
      }
      if (isBgr || isBwk || rt === 'tekstregel') return formatNumber(item.quantity);
      return '';
    }
    case 'unit':
      return (isBgr || isBwk || isRegel || rt === 'tekstregel') ? String(item.unit ?? '') : '';
    case 'verrekenbaar':
      return rt === 'chapter' ? (item.verrekenbaar ?? '') : '';
    case 'normUnitPrice':
      if (isRegel && wpRates && priceIsHourlyRate(item)) return formatCurrency(regelHourlyRate(item, wpRates) ?? null);
      return isRegel ? formatCurrency(item.normUnitPrice) : '';
    case 'unitPrice':
      return (isRegel || isBwk || isBgr) ? formatCurrency(item.unitPrice) : '';
    case 'total':
      return formatCurrency(item.total);
    case 'tarief':
      // Eigen uurloon (#173) als getal, anders de groep: zoals in de cel.
      return isRegel ? (item.labourRate != null ? formatNumber(item.labourRate) : (item.tariefGroep ?? '')) : '';
    case 'resourceType':
      return isRegel && item.resourceType ? resourceTypeLabel(item.resourceType, i18next.t.bind(i18next)) : '';
    default:
      return String((item as any)[colKey] ?? '');
  }
}

/**
 * De cel als tekst voor een spreadsheet: getallen heel, in de notatie van de
 * app en zonder valuta of duizendtallen, zoals bij hele rijen (#278). Overige
 * cellen zoals ze in het grid staan.
 */
export function cellClipboardText(item: CostItem, column: GridColumn, ctx: TransferContext): string {
  if (isNumberColumn(column)) return clipboardNumber(cellNumber(item, column, ctx));
  if (column.key === 'tarief' && item.rowType === 'regel' && item.labourRate != null) return clipboardNumber(item.labourRate);
  return getGridCellDisplayValue(item, column.key);
}

/**
 * Eén TSV-cel. Tekst met een tab, regeleinde of `"` gaat tussen aanhalingstekens
 * met verdubbelde `"`, zoals Excel en Sheets dat lezen; anders schuiven de
 * kolommen bij het plakken (knownbug 27).
 */
export function tsvCell(value: string): string {
  return /[\t\r\n"]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Build a TSV string from cost items */
function itemsToTsv(items: CostItem[]): string {
  const header = COLUMNS.map(c => i18next.t(`grid:columns.${c.header}`)).join('\t');
  const rows = items.map(item =>
    COLUMNS.map(c => tsvCell(getCellValue(item, c.key))).join('\t')
  );
  return [header, ...rows].join('\n');
}

/** Copy items to the system clipboard as TSV (for Excel paste) */
export async function copyItemsToExcel(items: CostItem[]): Promise<void> {
  await writeClipboardText(itemsToTsv(items));
}

/** Text on the system clipboard, also where the browser does not offer the clipboard API. */
export async function writeClipboardText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Fallback for older browsers / restricted contexts
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    // Selecting the text takes the focus; give it back, or the next key goes nowhere.
    const focused = document.activeElement;
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand?.('copy');
    document.body.removeChild(textarea);
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  }
}
