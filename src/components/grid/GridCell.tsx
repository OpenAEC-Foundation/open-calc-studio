import { droppedRows } from '@/services/execution/droppedRows';
import { isDirectModel, priceAddsToRate, priceIsHourlyRate, regelHourlyRate, regelParts } from '@/services/calculation/regelParts';
import React from 'react';
import { useTranslation } from 'react-i18next';
import type { CostItem } from '@/types/costModel';
import type { GridColumn } from '@/types/costModel';
import { isContainerRowType } from '@/types/costModel';
import { formatNumber, formatCurrency } from '@/utils/formatting';
import { isHoursColumn, valueColumnKey, isCellEditable } from './gridConstants';
import { useAppStore, type AppStore } from '@/state/appStore';
import { followsPostQuantity } from '@/services/measurement/measurementLines';
import { perUnitPostIds } from '@/services/calculation/perUnitQuantity';
import { formatUnit } from '@/i18n/formatUnit';
import { resolvePdfQuantity } from '@/services/pdf/pdfWorkspace';
import { getScopedPostHours } from '@/services/grid/postHours';
import { variantPath } from '@/services/grid/variantNames';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { isDirectHourLine, isNormHourLine, regelHours } from '@/services/calculation/labourHours';
import { effectiveTarieven } from '@/services/calculation/calculator';
import { missingHoursPerUnit } from '@/services/calculation/hourLine';
import { uiText } from '@/i18n/uiText';
import { resourceTypeLabel } from './resourceTypeLabel';
import { regelKostenEd } from '@/services/grid/cellValue';
import { ExtraWorkIcon } from '@/components/execution/ExtraWorkIcon';
import { formatPerUnit, formatPerUnitPlain, hasNormDivisor, normDivisor, perUnitNorm } from '@/services/grid/perUnit';

/** Past de tekst niet in de cel, dan staat hij bij aanwijzen helemaal in beeld (#278). */
function showCutOffText({ currentTarget: el }: React.MouseEvent<HTMLElement>) {
  if (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight) el.title = el.textContent ?? '';
  else el.removeAttribute('title');
}

// Eén opzoektabel per items-lijst, gedeeld door alle cellen (geen find per cel).
const itemIndex = new WeakMap<CostItem[], Map<string, CostItem>>();
function itemById(items: CostItem[]): Map<string, CostItem> {
  let index = itemIndex.get(items);
  if (!index) { index = new Map(items.map(item => [item.id, item])); itemIndex.set(items, index); }
  return index;
}

/** Uren volgens de norm (aantal × norm ÷ capaciteit) per hoofdstuk en post, één keer per items-lijst. */
const normHoursIndex = new WeakMap<CostItem[], Map<string, number>>();
function normHoursById(items: CostItem[]): Map<string, number> {
  let hours = normHoursIndex.get(items);
  if (hours) return hours;
  hours = new Map();
  const byId = itemById(items);
  for (const it of items) {
    if (it.rowType !== 'regel') continue;
    const uren = (it.quantity ?? 0) * (it.normQuantity ?? 0) / ((it.normFactor ?? 1) || 1);
    const seen = new Set<string>();
    for (let id = it.parentId; id && !seen.has(id); id = byId.get(id)?.parentId ?? null) {
      seen.add(id);
      hours.set(id, (hours.get(id) ?? 0) + uren);
    }
  }
  normHoursIndex.set(items, hours);
  return hours;
}

/** De code van de dichtstbijzijnde rij (de rij zelf of een ouder) die aan `match` voldoet. */
function codeAbove(items: CostItem[], item: CostItem, match: (it: CostItem) => boolean): string {
  const byId = itemById(items);
  const seen = new Set<string>();
  for (let current: CostItem | undefined = item; current && !seen.has(current.id); current = current.parentId ? byId.get(current.parentId) : undefined) {
    if (match(current)) return current.code || '';
    seen.add(current.id);
  }
  return '';
}

/**
 * Wat een cel nodig heeft van ándere rijen dan zijn eigen: een los getal, een
 * tekst of ja/nee. Een cel volgt zo niet de hele begroting, maar tekent alleen
 * opnieuw als deze uitkomst verandert. De meeste cellen hebben niets nodig.
 */
function valueFromOtherRows(state: AppStore, item: CostItem, key: string, isChapterFooter: boolean | undefined): string | number | boolean | undefined {
  const { items, schedule } = state;
  if (isChapterFooter) {
    const chapterId = item.id.replace('footer:', '');
    switch (valueColumnKey(key)) {
      // UI-2 Uren: alleen arbeidsuren (labourHours), dezelfde som als op de posten.
      case 'hoeveelheid': return key === 'uren' ? getScopedPostHours(items, schedule).get(chapterId) : normHoursById(items).get(chapterId);
      // Alleen de actieve variant, net als de posten erboven.
      case 'total': return itemById(variantCalculatedItems(items, schedule)).get(chapterId)?.total;
      default: return undefined;
    }
  }
  switch (key) {
    // Uren op posten: binnen de actieve variant, net als het urenoverzicht.
    case 'uren': return item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost'
      ? getScopedPostHours(items, schedule).get(item.id) : undefined;
    case 'chapterCode': return codeAbove(items, item, (it) => it.rowType === 'chapter' && !it.parentId);
    case 'paragraphCode': return codeAbove(items, item, (it) => it.rowType === 'chapter' && it.depth === 1);
    case 'branch': return schedule.branches?.find((b) => b.id === (item.branchId ?? 'main'))?.name;
    // Rekenregel die het aantal van zijn post volgt (#165).
    case 'quantity': return item.rowType === 'regel' && !!item.parentId
      && followsPostQuantity(item, itemById(items).get(item.parentId), perUnitPostIds(items).has(item.parentId));
    default: return undefined;
  }
}

interface Props {
  item: CostItem;
  column: GridColumn;
  colWidth: number;
  rowIndex: number;
  isActive: boolean;
  isCellSelected?: boolean;
  hideTotal: boolean;
  /** Heeft deze rij onderliggende rijen? Bepaalt of de chevron klikbaar is. */
  hasChildren?: boolean;
  isChapterFooter?: boolean;
  resourceTotals?: Record<string, number>;
  /** Cel-niveau wijzigingsmarkering: deze cel is gewijzigd sinds bijhouden aan staat. */
  isChangedCell?: boolean;
  onToggleCollapse?: () => void;
}

export const GridCell: React.FC<Props> = React.memo(({ item, column, colWidth, rowIndex, isActive, isCellSelected, hideTotal, hasChildren, isChapterFooter, resourceTotals, isChangedCell, onToggleCollapse }) => {
  const { t } = useTranslation('grid');
  const gridView = useAppStore((s) => s.gridView);
  const fromOtherRows = useAppStore((s) => valueFromOtherRows(s, item, column.key, isChapterFooter));
  // Bedragen met het aantal decimalen van de begrotingsvaluta (JPY 0, EUR 2).
  const currency = useAppStore((s) => s.schedule.currency);
  const eigenTarieven = useAppStore((s) => s.schedule.tarieven);
  // De cel houdt de korte naam (de kolom is smal); bij aanwijzen staat de optieset erbij (#325).
  const variantName = useAppStore((s) => {
    const own = column.key === 'branch' ? s.schedule.branches?.find((b) => b.id === item.branchId) : undefined;
    return own && own.id !== 'main' ? variantPath(s.schedule.branches!, own) : undefined;
  });
  const pdfWorkspace = useAppStore((s) =>
    (isHoursColumn(column.key) || column.key === 'quantity') && item.quantityLink?.source === 'pdf'
      ? s.schedule.pdfWorkspace : undefined);

  const getRowTypeAbbr = (): string => {
    switch (item.rowType) {
      case 'chapter':
      case 'begrotingspost':
      case 'bewakingspost':
      case 'regel':
      case 'tekstregel':
      case 'witregel':
      case 'staart_ukk':
      case 'staart_ak':
      case 'staart_wr':
      case 'staart_afronding':
        return t(`rowTypeAbbr.${item.rowType}`);
      default: return '';
    }
  };

  const rt = item.rowType;
  const isRegel = rt === 'regel';
  const isBgr = rt === 'begrotingspost';
  const isBwk = rt === 'bewakingspost';
  // UI-2 Uren op een (bewakings)post: een som, geen eigen invoer (#165).
  const isPostHoursCell = column.key === 'uren' && (isBgr || isBwk);

  // In UI-2 (wpcalc), chapter rows show NO values in any numeric column
  const isChapterInWpcalc = rt === 'chapter' && gridView === 'wpcalc';

  const getValue = (): string => {
    // Chapter footer rows: show aggregated totals
    if (isChapterFooter) {
      if (column.key === 'description') return '+';
      if (!resourceTotals) return '';
      // Show resource breakdown columns
      switch (valueColumnKey(column.key)) {
        case 'hoeveelheid': {
          return fromOtherRows ? formatNumber(fromOtherRows as number) : '';
        }
        case 'arbeidTotal':
        case 'materiaalTotal':
        case 'materieelTotal':
        case 'stelpostTotal':
        case 'onderaannemingTotal': {
          const val = resourceTotals[column.key];
          return val ? formatCurrency(val, currency) : '';
        }
        case 'unitPrice': {
          // Subtotaal = sum of all resource columns
          const sum = (resourceTotals.arbeidTotal || 0) + (resourceTotals.materiaalTotal || 0) +
            (resourceTotals.materieelTotal || 0) + (resourceTotals.stelpostTotal || 0) +
            (resourceTotals.onderaannemingTotal || 0);
          return sum ? formatCurrency(sum, currency) : '';
        }
        case 'total': {
          // The chapter's total
          return fromOtherRows != null ? formatCurrency(fromOtherRows as number, currency) : '';
        }
        default: return '';
      }
    }

    // Chapters in UI-2: only show description (and chapterCode/paragraphCode).
    // De uren-som staat NIET op de hoofdstukrij maar alleen op de footerrij
    // (de blauwe "+"-optelling onderaan) — daar is hij ook bewerkbaar.
    if (isChapterInWpcalc && column.key !== 'description' && column.key !== 'chapterCode'
      && column.key !== 'paragraphCode' && column.key !== 'rowNumber' && column.key !== 'branch') {
      return '';
    }

    switch (valueColumnKey(column.key)) {
      case 'sortIndex':
        return String(rowIndex + 1);
      case 'rowType':
        return getRowTypeAbbr();
      case 'branch':
        return (fromOtherRows as string | undefined) ?? 'main';
      case 'rowNumber':
        return item.nr ?? '';
      case 'quantity':
        if (rt.startsWith('staart_')) return item.quantity != null ? `${item.quantity}%` : '';
        return (isRegel || isBgr || isBwk) ? formatNumber(item.quantity) : '';
      case 'productienorm':
        if (!isRegel) return '';
        // UI-2: een norm in uren zegt dat erbij ("0,5 u/m²"); een verbruiksnorm
        // (2 kg per m²) blijft een kaal getal. Zo zie je welke van de twee het is.
        // Een regel in uren (norm 1 u/u) houdt ook het kale getal.
        if (gridView === 'wpcalc') {
          // Per eenheid = norm ÷ capaciteit: UI-2 heeft geen kolom Capaciteit (#173).
          const perUnit = perUnitNorm(item);
          if (isNormHourLine(item) && item.unit !== 'uur') {
            return t('grid:normHoursPer', { norm: formatPerUnit(perUnit), unit: formatUnit(item.unit, t) });
          }
          return formatPerUnit(perUnit);
        }
        return formatNumber(item.normQuantity);
      case 'productiecapaciteit':
        return isRegel ? formatNumber(item.normFactor) : '';
      case 'hoeveelheid': {
        // UI-2 Uren op een regel: alleen arbeidsuren. Materiaal of materieel
        // met een verbruiksnorm (BC3: 1,05 m³ beton per m³) is geen uren.
        if (isRegel && column.key === 'uren') {
          const h = regelHours(item);
          return h ? formatNumber(h) : '';
        }
        if (isRegel) {
          // Berekend: Aantal × Productienorm / Productiecapaciteit
          const qty = item.quantity ?? 0;
          const norm = item.normQuantity ?? 0;
          const cap = item.normFactor ?? 1;
          if (qty === 0 || norm === 0) return '';
          return formatNumber(qty * norm / (cap || 1));
        }
        // UI-2 Uren op een post: de som van de uren van de regels eronder.
        // Het aantal van de post (bijv. 28 m²) is geen uren (#165).
        if (isPostHoursCell) {
          return fromOtherRows ? formatNumber(fromOtherRows as number) : '';
        }
        // Op begrotingspost/bewakingspost/tekstregel: toon quantity als hoeveelheid
        if (isBgr || isBwk || rt === 'tekstregel') return formatNumber(item.quantity);
        return '';
      }
      case 'unit':
        // Opslag blijft de code ('uur', 'st', …); alleen de weergave is vertaald.
        return (isBgr || isBwk || isRegel || rt === 'tekstregel') ? formatUnit(item.unit, t) : '';
      case 'verrekenbaar':
        return rt === 'chapter' ? (item.verrekenbaar ?? '') : '';
      case 'normUnitPrice': {
        // UI-2 (#173): op een regel met uurloon en zonder eigen prijs ís de
        // prijs het uurloon. Dan lees je ook deze regel als Aantal × Per eenheid × Prijs.
        if (isRegel && gridView === 'wpcalc' && priceIsHourlyRate(item)) {
          return formatCurrency(regelHourlyRate(item, effectiveTarieven({ tarieven: eigenTarieven })) ?? null, currency);
        }
        if (isRegel) return formatCurrency(item.normUnitPrice, currency);
        if (isBgr || isBwk) {
          // Eigen prijs van een (bewakings)post: prijs/middel, plus een
          // eventueel geïmporteerd materiaal-/loonbedrag (BasCalc pint de
          // postprijs daar) — anders is er wél een totaal maar geen
          // zichtbare eenheidsprijs.
          const eigen = (item.normUnitPrice ?? 0) + (item.materialPrice ?? 0) + (item.laborPrice ?? 0);
          return eigen !== 0 ? formatCurrency(eigen, currency) : '';
        }
        return '';
      }
      case 'unitPrice':
        // Eenheidsprijs: op regel, bewakingspost, begrotingspost
        return (isRegel || isBwk || isBgr) ? formatCurrency(item.unitPrice, currency) : '';
      case 'total':
        // Totaal column: only for chapters and begrotingsposten, not for regels/bewakingsposten
        if (isRegel || rt === 'tekstregel' || rt === 'witregel') return '';
        return hideTotal ? '' : formatCurrency(item.total, currency);
      // Top-level chapter, or the depth-1 chapter (paragraaf), above this row
      case 'chapterCode':
      case 'paragraphCode':
        return (fromOtherRows as string | undefined) ?? '';
      case 'tarief': {
        // Eigen uurloon (#173) als getal, anders de groep.
        if (!isRegel) return '';
        if (item.labourRate != null) return formatNumber(item.labourRate);
        if (!item.tariefGroep) return '';
        // Groep met zijn bedrag erachter, zodat je ziet wat C kost: "C · 82,00".
        const r = effectiveTarieven({ tarieven: eigenTarieven })[item.tariefGroep] ?? 0;
        return `${item.tariefGroep} · ${formatNumber(r)}`;
      }
      case 'resourceType':
        return isRegel && item.resourceType ? resourceTypeLabel(item.resourceType, t) : '';
      case 'kostenEd': {
        // Kosten per eenheid, zelfde model als de calculator (regelKostenEd).
        if (isRegel) {
          const kostenEh = regelKostenEd(item);
          return kostenEh ? formatCurrency(kostenEh, currency) : '';
        }
        if (isBgr || isBwk) {
          // For containers: unitPrice / quantity (per-unit derived)
          const qty = item.quantity ?? 0;
          if (qty > 0) return formatCurrency(item.total / qty, currency);
          return item.unitPrice ? formatCurrency(item.unitPrice, currency) : '';
        }
        return '';
      }
      case 'materiaalTotal':
      case 'arbeidTotal':
      case 'materieelTotal':
      case 'onderaannemingTotal':
      case 'stelpostTotal': {
        if (!resourceTotals) return '';
        const val = resourceTotals[column.key];
        return val ? formatCurrency(val, currency) : '';
      }
      default:
        return String(item[column.key as keyof CostItem] ?? '');
    }
  };

  // Generate cell-specific formula tooltip
  const getCellTooltip = (): string => {
    const fmtN = (v: number | null) => v != null ? formatNumber(v) : '?';
    const fmtC = (v: number | null) => v != null ? formatCurrency(v, currency) : '?';
    const isWpc = gridView === 'wpcalc';

    if (isChapterFooter) return '';

    switch (valueColumnKey(column.key)) {
      case 'hoeveelheid':
        if (isRegel && column.key === 'uren' && (isDirectHourLine(item) || !regelHours(item))) return '';
        if (isRegel) {
          const q = item.quantity ?? 0;
          const n = item.normQuantity ?? 0;
          const c = item.normFactor ?? 1;
          const hv = q * n / (c || 1);
          // UI-2 heeft geen kolom Capaciteit; deelt de regel er wel door, dan zegt de uitleg dat.
          if (isWpc && (c || 1) !== 1) return t('common:tooltip.hoursFormulaCap', { qty: fmtN(item.quantity), norm: fmtN(item.normQuantity), cap: fmtN(c), result: formatNumber(hv) });
          if (isWpc) return t('common:tooltip.hoursFormula', { qty: fmtN(item.quantity), norm: fmtN(item.normQuantity), result: formatNumber(hv) });
          return t('common:tooltip.quantityFormula', { qty: fmtN(item.quantity), norm: fmtN(item.normQuantity), cap: fmtN(item.normFactor), result: formatNumber(hv) });
        }
        if (isPostHoursCell) return '';
        if (isBgr || isBwk) return t('common:tooltip.quantityDirect', { qty: fmtN(item.quantity) });
        return '';
      case 'productienorm':
        // UI-2: zeg wat de norm hier is. Met loon zijn het uren per eenheid,
        // zonder loon verbruik (en geldt de prijs per eenheid van dat verbruik).
        if (isRegel && isWpc && missingHoursPerUnit(item)) return t('grid:hourLine.missingNorm', { unit: formatUnit(item.unit, t) });
        if (!isRegel || !isWpc || !item.normQuantity) return column.tooltip ?? '';
        {
          const what = isNormHourLine(item)
            ? t('common:tooltip.normHours', { unit: formatUnit(item.unit, t), hours: formatNumber(regelHours(item)) })
            : t('common:tooltip.normUse', { unit: formatUnit(item.unit, t) });
          // Met een deler uit UI-1: zeg waar het getal vandaan komt ("1 ÷ 10").
          if (!hasNormDivisor(item)) return what;
          return `${t('grid:perUnit.divisor', { norm: formatPerUnitPlain(item.normQuantity), cap: formatPerUnitPlain(normDivisor(item)) })}\n${what}`;
        }
      case 'tarief': {
        // Eigen uurloon (#173): zeg dat het afwijkt, en van welke groep.
        if (isRegel && item.labourRate != null) {
          if (!item.tariefGroep) return t('common:tooltip.ownRate', { rate: fmtC(item.labourRate) });
          const groupRate = effectiveTarieven({ tarieven: eigenTarieven })[item.tariefGroep] ?? 0;
          return t('common:tooltip.ownRateGroup', { rate: fmtC(item.labourRate), group: item.tariefGroep, groupRate: fmtC(groupRate) });
        }
        if (!isRegel || !item.tariefGroep) return column.tooltip ?? '';
        const rate = effectiveTarieven({ tarieven: eigenTarieven })[item.tariefGroep] ?? 0;
        // Zonder norm rekent de groep niet mee: dan is het alleen een label (#168).
        if (!item.normQuantity) return t('common:tooltip.tariefUnused', { group: item.tariefGroep, rate: fmtC(rate) });
        const perUnit = item.normQuantity / (item.normFactor || 1);
        return t('common:tooltip.tarief', { group: item.tariefGroep, rate: fmtC(rate), unit: formatUnit(item.unit, t), norm: fmtN(perUnit), labour: fmtC(perUnit * rate) });
      }
      case 'normUnitPrice':
        if (isRegel && isWpc && priceIsHourlyRate(item)) {
          if (item.labourRate != null) return t('common:tooltip.priceOwnRate', { rate: fmtC(item.labourRate), column: t('grid:columns.tarief') });
          const groupRate = effectiveTarieven({ tarieven: eigenTarieven })[item.tariefGroep ?? ''] ?? 0;
          return t('common:tooltip.priceGroupRate', { group: item.tariefGroep, rate: fmtC(groupRate) });
        }
        // Oude regel met prijs én uurloon: zeg dat ze optellen (#173).
        if (isRegel && isWpc && priceAddsToRate(item)) {
          return `${t('common:tooltip.materialPricePerUnit', { price: fmtC(item.normUnitPrice) })}
${t('common:tooltip.priceAddsToRate')}`;
        }
        if (isRegel && isWpc) return t('common:tooltip.materialPricePerUnit', { price: fmtC(item.normUnitPrice) });
        return isRegel ? t('common:tooltip.resourcePrice', { price: fmtC(item.normUnitPrice) }) : '';
      case 'arbeidTotal': {
        if (!isRegel || !resourceTotals) return '';
        const lab = item.laborPrice ?? 0;
        const qty = item.quantity ?? 0;
        // Een arbeidsregel zet ook zijn prijs onder Loon: dan klopt "loon per
        // eenheid × aantal" niet en noemen we alleen de uitkomst.
        if (item.resourceType === 'arbeid' || !(lab > 0)) {
          return t('common:tooltip.resourceCostFormula', { label: t('columns.labour'), result: fmtC(resourceTotals.arbeidTotal || 0) });
        }
        return t('common:tooltip.laborFormula', { laborPrice: fmtC(lab), qty: fmtN(qty), result: fmtC(resourceTotals.arbeidTotal || 0) });
      }
      case 'materiaalTotal': {
        if (!isRegel || !resourceTotals) return '';
        const nup = item.normUnitPrice ?? 0;
        const qty = item.quantity ?? 0;
        const norm = item.normQuantity ?? 0;
        // Verbruiksnorm zonder loon: aantal × norm ÷ capaciteit × prijs (calcRegel).
        if (!((item.laborPrice ?? 0) > 0) && norm !== 0) {
          const cap = item.normFactor || 1;
          return t('common:tooltip.materialNormFormula', { qty: fmtN(qty), norm: fmtN(cap !== 1 ? norm / cap : norm), price: fmtC(nup), result: fmtC(resourceTotals.materiaalTotal || 0) });
        }
        return t('common:tooltip.materialFormula', { price: fmtC(nup), qty: fmtN(qty), result: fmtC(resourceTotals.materiaalTotal || 0) });
      }
      case 'materieelTotal':
      case 'stelpostTotal':
      case 'onderaannemingTotal': {
        if (!isRegel || !resourceTotals) return '';
        const val = resourceTotals[column.key] || 0;
        const label = t(`resourceNames.${column.key}`);
        return t('common:tooltip.resourceCostFormula', { label, result: fmtC(val) });
      }
      case 'kostenEd': {
        if (isRegel) {
          const nup = item.normUnitPrice ?? 0;
          const lab = item.laborPrice ?? 0;
          // Norm zonder loon: de regel rekent norm ÷ capaciteit × prijs; de
          // formule prijs + loon zou dan niet kloppen.
          if (!isDirectModel(item)) return '';
          return t('common:tooltip.costPerUnitFormula', { price: fmtC(nup), labor: fmtC(lab), result: fmtC(nup + lab) });
        }
        return '';
      }
      case 'unitPrice':
        if (isRegel) {
          if (isWpc) {
            // Kosten per eenheid zoals de regel echt rekent (ook bij een norm zonder loon).
            const qty = item.quantity ?? 0;
            return t('common:tooltip.subtotalFormula', { qty: fmtN(qty), costPerUnit: fmtC(regelParts(item).costPerUnit), result: fmtC(item.unitPrice) });
          }
          const q = item.quantity ?? 0;
          const n = item.normQuantity ?? 0;
          const c = item.normFactor ?? 1;
          const hv = q * n / (c || 1);
          return t('common:tooltip.unitPriceFormula', { qty: formatNumber(hv), resourcePrice: fmtC(item.normUnitPrice), result: fmtC(item.unitPrice) });
        }
        if (isBwk) return t('common:tooltip.unitPriceSumRules', { result: fmtC(item.unitPrice) });
        if (isBgr) return t('common:tooltip.unitPriceDivFormula', { total: fmtC(item.total), qty: fmtN(item.quantity), result: fmtC(item.unitPrice) });
        return '';
      case 'total':
        if (isRegel) {
          if (isWpc) return t('common:tooltip.totalWpcalc', { result: fmtC(item.total) });
          return t('common:tooltip.totalFromUnitPrice', { result: fmtC(item.unitPrice) });
        }
        if (isBwk) return t('common:tooltip.totalSumRules', { result: fmtC(item.total) });
        if (isBgr) return t('common:tooltip.totalSumMonitorPosts', { result: fmtC(item.total) });
        if (rt === 'chapter') return t('common:tooltip.totalSumChildren', { result: fmtC(item.total) });
        return '';
      case 'branch':
        return variantName ?? column.tooltip ?? '';
      default:
        return column.tooltip ?? '';
    }
  };

  const editable = isCellEditable(column.key, rt, gridView);
  const alignClass = column.align === 'right' ? ' align-right' : column.align === 'center' ? ' align-center' : '';
  const isChapterBold = item.rowType === 'chapter';
  const canCollapse = isContainerRowType(item.rowType);

  const isWitregel = item.rowType === 'witregel';
  const isDescCol = column.key === 'description';
  const isHoeveelheidCol = (isHoursColumn(column.key) || column.key === 'quantity') && !isPostHoursCell;
  const showExcelIcon = isHoeveelheidCol && !!item.excelLink;
  const showQuantityLinkIcon = isHoeveelheidCol && !!item.quantityLink;
  // Hoeveelheid uit meetregels (#96): Σ, met de herkomst achter een klik.
  // Alleen in de eigen hoeveelheidskolom van de post: de kolommen
  // Hoeveelheid (UI-1) en Uren (UI-2) herhalen daar het aantal, en een Σ
  // onder Uren deed alsof de uren uit de meetregels kwamen. De inschrijfstaat
  // heeft geen kolom Aantal; daar staat hij bij Hoeveelheid.
  const isPostQuantityCol = column.key === 'quantity' || (gridView === 'inschrijfstaat' && column.key === 'hoeveelheid');
  const showMeasurementIcon = isPostQuantityCol && !!item.measurementLines?.length && !item.quantityLink;
  // Rekenregel die het aantal van zijn post volgt (#165): dat gebeurt zonder
  // opgeslagen verwijzing, dus het teken is de enige plek waar je het ziet.
  const followsPost = column.key === 'quantity' && fromOtherRows === true;
  const unresolvedPdfLink = showQuantityLinkIcon && item.quantityLink?.source === 'pdf'
    && resolvePdfQuantity(item.quantityLink, pdfWorkspace) === null;
  const cellTooltip = getCellTooltip();

  // Sommen op posten zijn afgeleide waarden (optelling van onderliggende
  // regels) — cursief + eigen kleur, zodat ze niet als dubbele invoer lezen.
  const isDerivedSum = (isBgr || isBwk) && (column.type === 'computed' || isPostHoursCell) && !isChapterFooter;

  // Extra or omitted work (#46): the row of a variation order says so before its code, or before its name where the view has no codes of its own.
  const isOrderMark = column.key === (gridView === 'wpcalc' ? 'description' : 'code') && !isChapterFooter;
  const order = useAppStore(s => (isOrderMark ? s.schedule.execution?.variations?.find(candidate => (candidate.chapterId ?? candidate.droppedId) === item.id) : undefined));
  const isDropped = useAppStore(s => droppedRows(s.schedule.execution?.variations, s.items).has(item.id));
  const orderText = order && `${t(order.droppedId ? 'common:execution.lessWork' : 'common:execution.moreWork')} ${t(order.approvedOn ? 'common:execution.orderAgreed' : 'common:execution.orderPending', { number: order.number })}`;

  return (
    <div
      className={`grid-cell${isActive ? ' active' : ''}${isCellSelected ? ' cell-selected' : ''}${alignClass}${isChapterBold ? ' bold' : ''}${column.key === 'rowType' ? ' type-cell' : ''}${isWitregel && isDescCol ? ' witregel-desc' : ''}${editable ? ' editable-value' : ''}${isDescCol ? ' col-description' : ''}${isDerivedSum ? ' derived-sum' : ''}${isChangedCell ? ' changed-cell' : ''}${colWidth === 0 ? ' is-hidden' : ''}${isDropped ? ' is-dropped' : ''}`}
      title={cellTooltip || (isDropped && isDescCol ? t('common:execution.variationDrops') : undefined)}
      data-col={column.key}
      style={{
        width: colWidth,
        minHeight: 24,
        paddingLeft: isDescCol && colWidth !== 0 ? (gridView === 'wpcalc'
          ? (item.rowType === 'chapter' && item.depth === 0 ? 4 : 4 + item.depth * 16) // UI-2: top chapters flush, rest indented by depth
          : item.depth * 16 + 4
        ) : undefined,
      }}
    >
      {/* Containerrijen houden de plek van de chevron altijd vrij, ook als er
          niets onder hangt — anders verspringt de omschrijving per rij. Alleen
          rijen die echt iets bevatten krijgen een klikbare knop. */}
      {isDescCol && canCollapse && (
        hasChildren ? (
          <button
            className={`grid-collapse-btn${item.isCollapsed ? ' is-collapsed' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleCollapse?.();
            }}
            title={item.isCollapsed ? t('expand') : t('collapse')}
            aria-label={item.isCollapsed ? t('expand') : t('collapse')}
            aria-expanded={!item.isCollapsed}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="2,3 5,7 8,3" />
            </svg>
          </button>
        ) : (
          <span className="grid-collapse-spacer" aria-hidden="true" />
        )
      )}
      {order && (
        <button type="button" className="grid-extra-work" title={orderText} aria-label={orderText}
          onMouseDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); useAppStore.getState().setActiveContentTab('uitvoering'); }}>
          <ExtraWorkIcon less={!!order.droppedId} />
        </button>
      )}
      {showExcelIcon && (
        <svg className="grid-excel-link-icon" width="10" height="10" viewBox="0 0 16 16" fill="currentColor">
          <path d="M4.715 6.542 3.343 7.914a3 3 0 1 0 4.243 4.243l1.828-1.829A3 3 0 0 0 8.586 5.5L8 6.086a1.002 1.002 0 0 0-.154.199 2 2 0 0 1 .861 3.337L6.88 11.45a2 2 0 1 1-2.83-2.83l.793-.792a4.018 4.018 0 0 1-.128-1.287z"/>
          <path d="M11.286 9.458 12.657 8.086a3 3 0 0 0-4.243-4.243L6.586 5.672A3 3 0 0 0 7.414 10.5l.586-.586a1.002 1.002 0 0 0 .154-.199 2 2 0 0 1-.861-3.337L9.12 4.55a2 2 0 1 1 2.83 2.83l-.793.792c.112.42.155.855.128 1.287z"/>
        </svg>
      )}
      {showMeasurementIcon && (
        <button type="button" className="grid-quantity-origin grid-measurement-origin" title={uiText('origin.kind.measurement', 'Measurement lines')}
          aria-label={uiText('origin.kind.measurement', 'Measurement lines')}
          onMouseDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); useAppStore.getState().showQuantityOrigin(item.id); }}>
          Σ
        </button>
      )}
      {followsPost && (
        <button type="button" className="grid-quantity-origin grid-follows-post" title={uiText('origin.followsPostShort', 'Follows the quantity of the item. Typing another number stops this.')}
          aria-label={uiText('origin.kind.post', 'Follows the item')}
          onMouseDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); useAppStore.getState().showQuantityOrigin(item.id); }}>
          ↑
        </button>
      )}
      {showQuantityLinkIcon && (
        <button type="button" className="grid-quantity-origin" title={unresolvedPdfLink ? t('pdfLinkMissing') : uiText('origin.title', 'Quantity origin')}
          aria-label={uiText('origin.title', 'Quantity origin')}
          onMouseDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); useAppStore.getState().showQuantityOrigin(item.id); }}>
          {unresolvedPdfLink ? '⚠' : '🔗'}
        </button>
      )}
      {(isWitregel || item.rowType === 'tekstregel') && isDescCol ? (
        // Wit- en tekstregels: terugloop — de rij groeit mee (getRowHeight).
        // Opmaak geldt voor de hele regel (zie tabblad Tekstopmaak).
        <span onMouseEnter={showCutOffText} style={{
          whiteSpace: 'pre-wrap',
          overflow: 'hidden',
          wordBreak: 'break-word',
          lineHeight: '13px',
          flex: 1,
          fontWeight: item.textBold ? 700 : undefined,
          fontStyle: item.textItalic ? 'italic' : undefined,
          textDecoration: item.textUnderline ? 'underline' : undefined,
          textAlign: item.textAlign && item.textAlign !== 'left' ? item.textAlign : undefined,
          fontSize: item.textSize ? `${item.textSize}px` : undefined,
        }}>{getValue()}</span>
      ) : (
        <span onMouseEnter={cellTooltip ? undefined : showCutOffText} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{getValue()}</span>
      )}
      {/* Btw-tarief-markering: klein label achter de omschrijving zodat
          zichtbaar is welke onderdelen laag/hoog belast zijn (rechtermuisknop
          → Btw-tarief). Kinderen zonder eigen markering erven van hun ouder. */}
      {isDescCol && item.btwTarief && (
        <span
          title={item.btwTarief === 'laag'
            ? t('vat.lowBadgeTitle')
            : t('vat.highBadgeTitle')}
          style={{
            marginLeft: 6, flexShrink: 0, fontSize: 9, lineHeight: '12px',
            padding: '0 4px', borderRadius: 6,
            background: item.btwTarief === 'laag' ? 'rgba(16,185,129,0.15)' : 'rgba(217,119,6,0.15)',
            color: item.btwTarief === 'laag' ? '#059669' : '#B45309',
            border: `1px solid ${item.btwTarief === 'laag' ? 'rgba(5,150,105,0.4)' : 'rgba(180,83,9,0.4)'}`,
          }}
        >
          {item.btwTarief === 'laag' ? t('vat.lowBadge') : t('vat.highBadge')}
        </span>
      )}
    </div>
  );
});

GridCell.displayName = 'GridCell';
