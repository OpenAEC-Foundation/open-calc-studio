import { estimateTotals } from '@/services/grid/estimateTotals';
import { contractSummary } from '@/services/execution/contractChanges';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { currencySymbol, formatCurrency, formatNumber, formatNumberForEdit, formatDecimals, formatMoneyKeepZero, formatMoneyWhole, getNumberLocale, parseLocaleNumber } from '@/utils/formatting';
import { parseNumericInput } from '@/utils/numericInput';
import { computeBtwLaagDirect, computeKostprijsBreakdown, computeStaartItemBreakdowns, effectiveTarieven, getStaartBreakdown } from '@/services/calculation/calculator';
import { isMarkupRow, markupBlocks } from '@/services/calculation/markupBlocks';
import { applyIndirectCosts, indirectCostLines, indirectCostsInfo } from '@/services/calculation/indirectCosts';
import { showsIndirectCosts } from '@/services/project/countryMarkups';
import { costPriceRowsToAdd } from '@/services/project/importedTail';
import { useVariantItems } from '@/hooks/useVariantItems';
import { projectCountryOf, reducedRateUnavailable } from '@/services/project/projectCountry';
import { taxDefaultsOf } from '@/data/country-defaults';
import { countryName } from '@/utils/countries';
import type { CostItem } from '@/types/costModel';
import { isDirectHourLine, isNormHourLine, normHours } from '@/services/calculation/labourHours';

/**
 * Full-content view for the "Hours & markups" tab, built from the app's own
 * components (oa-panel, oa-table, oa-field): key figures on top, then labour
 * hours and direct costs per type on the left and the markups from direct
 * costs to the final amount on the right. Both columns end on the same line.
 * When the screen is too low for all of it, the view opens scrolled past the key figures.
 */
export function UrenStaartView() {
  const viewRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const columnsRef = useRef<HTMLDivElement>(null);
  // Small screens: open on the hours and markups, with the key figures just above
  // (scroll up to see them). When everything fits, nothing moves.
  useLayoutEffect(() => {
    const view = viewRef.current, page = pageRef.current, columns = columnsRef.current;
    if (!view || !page || !columns) return;
    let placed = -1;
    const place = () => {
      // The person scrolled already: leave it.
      if (placed >= 0 && Math.abs(view.scrollTop - placed) > 1) return;
      page.style.paddingBottom = '';
      const overflow = view.scrollHeight - view.clientHeight;
      if (overflow <= 0) { view.scrollTop = 0; placed = 0; return; }
      const target = Math.round(columns.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop
        - parseFloat(getComputedStyle(view).paddingTop || '0'));
      // Just short of room to scroll that far: a little space at the bottom, so the key figures go fully out of view.
      if (overflow < target) page.style.paddingBottom = `${target - overflow}px`;
      view.scrollTop = target;
      placed = view.scrollTop;
    };
    place();
    // Heights settle after the first paint (fonts, numbers): place once more then.
    const frame = requestAnimationFrame(place);
    let live = true;
    void document.fonts?.ready.then(() => { if (live) place(); });
    return () => { live = false; cancelAnimationFrame(frame); };
  }, []);
  return (
    <div className="urenstaart-view" ref={viewRef}>
      <div className="hm-page" ref={pageRef}>
        <KeyFigures />
        <div className="hm-columns" ref={columnsRef}>
          <div className="hm-column">
            <UrenFullScreen />
            <DirectCostsCard />
          </div>
          <StaartFullScreen />
        </div>
      </div>
    </div>
  );
}

/** An app panel: header with the title as mono label (its explanation as tooltip), content below. */
function Panel({ title, hint, className, children }: { title: string; hint: string; className?: string; children: ReactNode }) {
  return (
    <section className={`oa-panel hm-panel${className ? ` ${className}` : ''}`}>
      <header className="oa-panel-header">
        <h3 className="hm-panel-title" title={hint}>{title}</h3>
      </header>
      <div className="hm-panel-body">{children}</div>
    </section>
  );
}

function TableHead({ columns }: { columns: string[] }) {
  return (
    <thead>
      <tr>
        {columns.map((c, i) => <th key={i} scope="col" className={i > 0 ? 'hm-num' : undefined}>{c}</th>)}
      </tr>
    </thead>
  );
}

/** "0.00" / "0,00" in the app's number notation (formatDecimals leaves 0 blank). */
const zeroHours = () => (0).toLocaleString(getNumberLocale(), { minimumFractionDigits: 2 });

/** Labels of markup rows carry a trailing colon for the reports; the screen shows them without. */
const plainLabel = (label: string) => label.replace(/\s*:\s*$/, '');

/** A line name: at most two lines on screen, the full text on hover. */
function Name({ text }: { text: string }) {
  return <span className="hm-name" title={text}>{text}</span>;
}

/** The rate groups the app calculates with; always listed, also when no line uses them yet. */
const RATE_GROUPS = ['A', 'B', 'C'];

interface HoursGroup {
  /** Hours from production norms: these follow the group rate and can be rescaled. */
  normUren: number;
  /** normUren × group rate. */
  normBedrag: number;
  tarief: number;
  /** Hours entered directly on lines with their own hourly price (not rescalable, not on the group rate). */
  directUren: number;
  directBedrag: number;
}

/** Hours per rate group of the visible variant, with the rates the labour cost is calculated with. */
function useHoursByGroup() {
  const eigenTarieven = useAppStore((s) => s.schedule.tarieven);
  // Dezelfde tarieven als waarmee het loon wordt berekend: een lege tabel
  // toont de standaardtarieven, niet 0 (en een nieuw tarief voor A laat B en C staan).
  const tarieven = useMemo(() => effectiveTarieven({ tarieven: eigenTarieven }), [eigenTarieven]);
  const scopedItems = useVariantItems();

  return useMemo(() => {
    const groups: Record<string, HoursGroup> = {};
    const group = (g: string) =>
      (groups[g] ??= { normUren: 0, normBedrag: 0, tarief: tarieven[g] || 0, directUren: 0, directBedrag: 0 });
    for (const g of [...RATE_GROUPS, ...Object.keys(tarieven)]) group(g);
    for (const item of scopedItems) {
      if (item.rowType !== 'regel') continue;
      const groep = item.tariefGroep || '-';
      const direct = isDirectHourLine(item);
      // Lines without hours (materials, equipment) stay out of the overview.
      if (!direct && !isNormHourLine(item) && groep === '-') continue;
      const g = group(groep);
      const qty = item.quantity ?? 0;
      if (direct) {
        g.directUren += qty;
        // Own hourly wage; a labour resource priced in the price column counts with its line total.
        g.directBedrag += item.laborPrice ? qty * item.laborPrice : item.resourceType === 'arbeid' ? item.total : 0;
      } else {
        const uren = normHours(item);
        g.normUren += uren;
        g.normBedrag += uren * (item.labourRate ?? g.tarief);
      }
    }
    // Lines without a rate group last: they are informative, not editable.
    if (groups['-'] && !groups['-'].normUren && !groups['-'].directUren) delete groups['-'];
    const entries = Object.entries(groups).sort(([a], [b]) =>
      a === '-' ? 1 : b === '-' ? -1 : a.localeCompare(b));
    const totaalUren = entries.reduce((s, [, v]) => s + v.normUren + v.directUren, 0);
    const totaalBedrag = entries.reduce((s, [, v]) => s + v.normBedrag + v.directBedrag, 0);
    const anyDirect = entries.some(([, v]) => v.directUren !== 0);
    return { tarieven, entries, totaalUren, totaalBedrag, anyDirect };
  }, [scopedItems, tarieven]);
}

/** Thin strip of key figures at the top of the sheet; same amounts and decimals as the ledgers below. */
function KeyFigures() {
  const { t } = useTranslation('common');
  const currency = useAppStore((s) => s.schedule.currency);
  const scopedItems = useVariantItems();
  const { totaalUren } = useHoursByGroup();
  const showIndirect = useShowIndirectCosts(scopedItems);
  const schedule = useAppStore((s) => s.schedule);
  const agreed = useMemo(() => contractSummary(scopedItems, schedule), [scopedItems, schedule]);
  const figures = useMemo(() => {
    const totals = estimateTotals(scopedItems);
    const breakdown = getStaartBreakdown(scopedItems);
    // The same cost price as in the markups table: direct costs plus the markups that belong to it.
    const { markups, costPriceRows } = markupBlocks(scopedItems);
    return {
      // With indirect costs (#161) the direct costs are without them, as in the markups table.
      direct: breakdown.totaalKolommen - (showIndirect ? indirectCostsInfo(scopedItems).amount : 0),
      costPrice: costPriceRows > 0
        ? breakdown.totaalKolommen + markups.slice(0, costPriceRows).reduce((s, i) => s + i.total, 0)
        : null,
      excl: totals.excl,
      incl: totals.hasVat ? totals.incl : null,
    };
  }, [scopedItems, showIndirect]);

  const money = (v: number) => formatMoneyKeepZero(v, currency);
  return (
    <div className="oa-panel hm-figures">
      <Figure label={t('wpcalc.laborHours')} value={t('wpcalc.hoursUnit', { hours: formatNumber(totaalUren) || zeroHours() })} />
      <Figure label={t('wpcalc.directCosts')} value={money(figures.direct)} />
      {figures.costPrice != null && <Figure label={t('wpcalc.costPrice')} value={money(figures.costPrice)} />}
      <Figure label={t('wpcalc.totalExcl')} value={money(figures.excl)} />
      {figures.incl != null && <Figure label={t('wpcalc.totalIncl')} value={money(figures.incl)} />}
      {/* These are the calculation, with the extra work in it; what was agreed with the client is another sum (#46). */}
      {agreed && <Figure label={t('execution.contractSumAfter')} value={money(agreed.after)} />}
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="hm-figure">
      <div className="hm-figure-label">{label}</div>
      <div className="hm-figure-value">{value}</div>
    </div>
  );
}

/** "Amount (€)": the currency goes in the column header, never after each value. */
function useAmountHeader() {
  const { t } = useTranslation('common');
  const currency = useAppStore((s) => s.schedule.currency);
  return t('wpcalc.headerAmountIn', { currency: currencySymbol(currency) });
}

function UrenFullScreen() {
  const { t } = useTranslation('common');
  const items = useAppStore((s) => s.items);
  const updateTarieven = useAppStore((s) => s.updateTarieven);
  const prorateUrenByTariefGroep = useAppStore((s) => s.prorateUrenByTariefGroep);
  const prorateUrenTotal = useAppStore((s) => s.prorateUrenTotal);
  const pushHistory = useAppStore((s) => s.pushHistory);
  const { tarieven, entries, totaalUren, totaalBedrag, anyDirect } = useHoursByGroup();
  const amountHeader = useAmountHeader();

  // De velden tonen de notatie van de app-taal ("1.234,50"); parseFloat zou dat als 1,234
  // lezen. Parse daarom zoals de rest van de app, en doe niets als de tekst
  // niet is gewijzigd: alleen focus + blur mag nooit iets herschalen
  // (knownbug 15), ook niet door afronding in de weergave.
  const handleTariefChange = (groep: string, value: string, shown: string) => {
    if (value.trim() === shown.trim()) return;
    const num = parseNumericInput(value);
    if (num === null) return;
    // Zelfde getal in een andere notatie (bijv. na een taalwissel): niets doen.
    if (Math.abs(num - (tarieven[groep] ?? 0)) < 0.005) return;
    // Eigen undo-stap: de geschiedenis bewaart ook de tarieven (knownbug 10).
    pushHistory(items, t('grid:undo.hourlyRate', { group: groep }));
    updateTarieven({ ...tarieven, [groep]: num });
  };

  /** Commit a new total uren for a tariefgroep — rescales norm naar rato. */
  const handleUrenChange = (groep: string, value: string, currentUren: number) => {
    if (value.trim() === formatNumber(currentUren).trim()) return;
    const num = parseNumericInput(value);
    if (num === null || num < 0) return;
    // No-op if unchanged (avoid clobbering precision)
    if (Math.abs(num - currentUren) < 0.001) return;
    // Only A/B/C tariefgroepen are valid rescale targets; '-' (no group) is read-only
    if (groep !== 'A' && groep !== 'B' && groep !== 'C') return;
    pushHistory(items, t('grid:undo.hoursGroupProrate', { group: groep }));
    prorateUrenByTariefGroep(groep, num);
  };

  /** Commit a new GRAND total uren — rescales all regels naar rato. */
  const handleTotaalUrenChange = (value: string, currentTotal: number) => {
    if (value.trim() === formatNumber(currentTotal).trim()) return;
    const num = parseNumericInput(value);
    if (num === null || num < 0) return;
    if (Math.abs(num - currentTotal) < 0.001) return;
    pushHistory(items, t('grid:undo.totalHoursProrate'));
    prorateUrenTotal(num);
  };

  const dash = <span className="hm-nil">–</span>;
  const rescalable = (groep: string) => groep === 'A' || groep === 'B' || groep === 'C';

  return (
    <Panel title={t('wpcalc.laborHours')} hint={t('wpcalc.hoursHint')}>
    <table className="oa-table wpcalc-bottom-table hm-table hm-hours-table">
      <colgroup>
        <col />
        <col className="hm-col-hours" />
        <col className="hm-col-rate" />
        <col className="hm-col-amount" />
      </colgroup>
      <TableHead columns={[t('wpcalc.headerGroup'), t('wpcalc.headerHours'), t('wpcalc.headerRate'), amountHeader]} />
      <tbody>
        {entries.map(([groep, val]) => {
          const uren = val.normUren + val.directUren;
          const bedrag = val.normBedrag + val.directBedrag;
          // Alleen regels met een eigen prijs per uur: het groepstarief blijft
          // aan te passen (#173), en grijs erachter staat wat die regels echt
          // rekenen, zodat de rij toch klopt.
          const ownPriceOnly = val.directUren !== 0 && val.normUren === 0;
          return (
            <tr
              key={groep}
              className={groep === '-' ? 'hm-muted' : undefined}
              title={val.directUren !== 0 ? t('wpcalc.hoursDirectTitle') : undefined}
            >
              <td title={groep !== '-' ? `${t('wpcalc.rateGroup')} ${groep}` : undefined}>
                {groep !== '-' ? groep : t('wpcalc.noGroup')}
              </td>
              <td className="hm-num">
                {rescalable(groep) && val.normUren > 0 && val.directUren === 0 ? (
                  <input
                    key={`uren-${groep}-${val.normUren}-${getNumberLocale()}`}
                    type="text"
                    className="oa-field oa-field--compact hm-input uren-input"
                    defaultValue={formatNumber(val.normUren)}
                    placeholder={zeroHours()}
                    title={t('grid:staart.groupHoursTitle')}
                    aria-label={`${t('wpcalc.headerHours')} ${groep}`}
                    onBlur={(e) => handleUrenChange(groep, e.target.value, val.normUren)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        handleUrenChange(groep, e.currentTarget.value, val.normUren);
                        e.currentTarget.blur();
                      }
                    }}
                  />
                ) : (formatNumber(uren) || dash)}
              </td>
              <td className="hm-num">
                {/* Het groepstarief is altijd aan te passen (#173); regels met een
                    eigen prijs per uur rekenen met die prijs (zie de titel). */}
                {groep !== '-' ? (
                  <input
                    type="text"
                    key={`tarief-${groep}-${val.tarief}-${getNumberLocale()}`}
                    className="oa-field oa-field--compact hm-input tarief-input"
                    data-rate-group={groep}
                    defaultValue={formatDecimals(val.tarief, 2) || '0'}
                    aria-label={`${t('wpcalc.headerRate')} ${groep}`}
                    onBlur={(e) => handleTariefChange(groep, e.target.value, (formatDecimals(val.tarief, 2) || '0'))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        handleTariefChange(groep, e.currentTarget.value, (formatDecimals(val.tarief, 2) || '0'));
                        e.currentTarget.blur();
                      }
                    }}
                  />
                ) : dash}
                {ownPriceOnly && groep !== '-' && (
                  <span className="hm-own-rate" title={t('wpcalc.hoursDirectTitle')}>({formatCurrency(val.directBedrag / val.directUren)})</span>
                )}
              </td>
              <td className="hm-num">{formatCurrency(bedrag) || dash}</td>
            </tr>
          );
        })}
        <tr className="wpcalc-bottom-total hm-sub">
          <td>{t('wpcalc.headerTotal')}</td>
          <td className="hm-num">
            {anyDirect ? (
              <span title={t('wpcalc.hoursDirectTitle')}>{formatNumber(totaalUren) || dash}</span>
            ) : (
              <input
                key={`totaal-uren-${totaalUren}-${getNumberLocale()}`}
                type="text"
                className="oa-field oa-field--compact hm-input uren-input uren-input-total"
                defaultValue={formatNumber(totaalUren)}
                placeholder={zeroHours()}
                title={t('grid:staart.totalHoursTitle')}
                aria-label={`${t('wpcalc.headerHours')} ${t('wpcalc.headerTotal')}`}
                onBlur={(e) => handleTotaalUrenChange(e.target.value, totaalUren)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleTotaalUrenChange(e.currentTarget.value, totaalUren);
                    e.currentTarget.blur();
                  }
                }}
              />
            )}
          </td>
          <td></td>
          <td className="hm-num">{formatCurrency(totaalBedrag) || dash}</td>
        </tr>
      </tbody>
    </table>
    </Panel>
  );
}

/**
 * The five cost columns of the estimate: what the first markups are calculated over.
 * Indirect costs (#161) are lines in the items; here they have a row of their own under
 * the direct costs, as in the markups table, instead of counting as provisional sums.
 */
function DirectCostsCard() {
  const { t } = useTranslation('common');
  const scopedItems = useVariantItems();
  const amountHeader = useAmountHeader();
  const { all, inIndirect } = useMemo(() => ({
    all: computeKostprijsBreakdown(scopedItems),
    inIndirect: computeKostprijsBreakdown(indirectCostLines(scopedItems)),
  }), [scopedItems]);
  const columns = [
    ['wpcalc.colLabor', 'loon'],
    ['wpcalc.colMaterial', 'materiaal'],
    ['wpcalc.colEquipment', 'materieel'],
    ['wpcalc.typeProvision', 'stelpost'],
    ['wpcalc.typeSubcontract', 'onderaanneming'],
  ] as const;
  const rows = columns.map(([label, column]): [string, number] => {
    const value = all[column] - inIndirect[column];
    // What is left of a column with only indirect costs is rounding noise.
    return [t(label), Math.abs(value) < 0.005 ? 0 : value];
  });
  const indirect = columns.reduce((s, [, column]) => s + inIndirect[column], 0);
  const total = rows.reduce((s, [, v]) => s + v, 0);
  const share = (v: number) => (total > 0 && v !== 0 ? `${formatDecimals((v / total) * 100, 0) || '0'}%` : '');

  return (
    <Panel title={t('wpcalc.directByType')} hint={t('wpcalc.directByTypeHint')} className="hm-panel-fill">
    <table className="oa-table hm-table hm-direct-table">
      <colgroup>
        <col />
        <col className="hm-col-rate" />
        <col className="hm-col-amount" />
      </colgroup>
      <TableHead columns={[t('wpcalc.headerType'), t('wpcalc.headerShare'), amountHeader]} />
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label} className={value === 0 ? 'hm-muted' : undefined}>
            <td>{label}</td>
            <td className="hm-num hm-muted">{share(value) || <span className="hm-nil">–</span>}</td>
            <td className="hm-num">{formatCurrency(value) || <span className="hm-nil">–</span>}</td>
          </tr>
        ))}
        <tr className="wpcalc-bottom-total hm-sub">
          <td>{t('wpcalc.directCosts')}</td>
          <td></td>
          <td className="hm-num">{formatCurrency(total)}</td>
        </tr>
        {indirect !== 0 && (
          <>
            <tr>
              <td>{t('wpcalc.indirectCosts')}</td>
              <td></td>
              <td className="hm-num">{formatCurrency(indirect)}</td>
            </tr>
            <tr className="wpcalc-bottom-total hm-sub">
              <td>{t('wpcalc.withIndirectCosts')}</td>
              <td></td>
              <td className="hm-num">{formatCurrency(total + indirect)}</td>
            </tr>
          </>
        )}
      </tbody>
    </table>
    </Panel>
  );
}

/** Overheads calculated on the direct costs without provisional sums and subcontracting (labour, material, equipment). */
const COST_COLUMN_TYPES = ['staart_abk', 'staart_garanties', 'staart_wvpm'];
/**
 * Every markup can leave out or count the markups above it (CostItem.staartBasis).
 * Counting them is the default, except for the overhead on subcontracting: that one
 * is on the subcontracting alone until the person chooses otherwise.
 */
const isFlat = (item: CostItem) =>
  item.rowType === 'staart_ak_oa' ? item.staartBasis !== 'cumulatief' : item.staartBasis === 'kostprijs';
const basisFor = (item: CostItem, flat: boolean): 'cumulatief' | 'kostprijs' | null =>
  item.rowType === 'staart_ak_oa' ? (flat ? null : 'cumulatief') : (flat ? 'kostprijs' : null);

type StaartRow =
  | { kind: 'lead'; key: string; label: string; total: number }
  | { kind: 'indirect'; key: string; pct: number; base: number; total: number }
  | { kind: 'indirectApply'; key: string; pct: number; differ: number }
  | { kind: 'subtotal'; key: string; label: string; total: number }
  | { kind: 'pct'; key: string; item: CostItem; markup?: boolean }
  | { kind: 'add'; key: string; inCostPrice: boolean }
  | { kind: 'addCostPrice'; key: string; names: string }
  | { kind: 'none'; key: string }
  | { kind: 'rounding'; key: string; item: CostItem }
  | { kind: 'excl'; key: string; id: string; total: number }
  | { kind: 'vatLow'; key: string; item: CostItem }
  | { kind: 'final'; key: string; label: string; total: number }
  | { kind: 'plain'; key: string; label: string; percentage: number | null; total: number; bold: boolean };

function StaartFullScreen() {
  const { t, i18n } = useTranslation('common');
  const items = useAppStore((s) => s.items);
  const schedule = useAppStore((s) => s.schedule);
  const currency = schedule.currency;
  const amountHeader = useAmountHeader();
  // A country without a reduced rate for construction (#115): no low row, or, while rows are
  // still marked low, a greyed-out one that says why; those rows pay the standard rate.
  const noReducedRate = reducedRateUnavailable(schedule, items, i18n.language);
  const noReducedRateText = noReducedRate
    ? t('grid:staart.noReducedRate', { country: countryName(noReducedRate.country, i18n.language), name: noReducedRate.name, rate: formatNumberForEdit(noReducedRate.rate) })
    : '';
  // No standard tax rate known (the US, Canada, India, …): the row starts at 0 % and says so until it is filled in.
  const country = projectCountryOf(schedule);
  const unknownRateText = country && !taxDefaultsOf(country) ? t('projectInfo.countryNoTax', { country: countryName(country, i18n.language) }) : '';
  const updateItem = useAppStore((s) => s.updateItem);
  const pushHistory = useAppStore((s) => s.pushHistory);
  const moveMarkup = useAppStore((s) => s.moveMarkup);
  const addMarkup = useAppStore((s) => s.addMarkup);
  const addCostPrice = useAppStore((s) => s.addCostPrice);
  const deleteItem = useAppStore((s) => s.deleteItem);
  /** A markup just added: its name gets the cursor, ready to be typed over. */
  const [newId, setNewId] = useState<string | null>(null);
  const [focusFirstPct, setFocusFirstPct] = useState(false);
  /** The markup being dragged, and where it would land. */
  const [dragId, setDragId] = useState<string | null>(null);
  /** The handle being held: a drag starts once the pointer has moved a little. */
  const held = useRef<{ id: string; startY: number; dragging: boolean } | null>(null);
  const [drop, setDrop] = useState<{ id: string; position: 'before' | 'after' } | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);

  const lowRateMissing = !!noReducedRate;
  const scopedItems = useVariantItems();
  const showIndirect = useShowIndirectCosts(scopedItems);
  const setItems = useAppStore((s) => s.setItems);
  const updateDocument = useAppStore((s) => s.updateDocument);
  const activeDocumentId = useAppStore((s) => s.activeDocumentId);
  const rows = useMemo<StaartRow[]>(() => {
    const staartItems = scopedItems.filter(i => i.rowType.startsWith('staart_'));
    const kp = scopedItems
      .filter(i => i.parentId === null && !i.rowType.startsWith('staart_'))
      .reduce((s, i) => s + i.total, 0);
    const find = (rt: string) => staartItems.find(i => i.rowType === rt);

    // Without any tail row (an import) the table is there too, to add a markup (#330).
    // Only the rows of an old WpCalc import, when it still has nothing else, go below.
    if (staartItems.length > 0 || !schedule.staartRows?.length) {
      const out: StaartRow[] = [];
      if (showIndirect) {
        // Indirect costs (#161): a line in every item, so part of the direct costs above.
        // Shown apart: direct costs, indirect costs, and the two together (the PEM in Spain).
        const ci = indirectCostsInfo(scopedItems);
        out.push({ kind: 'lead', key: 'direct', label: t('wpcalc.directCosts'), total: kp - ci.amount });
        out.push({ kind: 'indirect', key: 'indirect', pct: ci.pct, base: kp - ci.amount, total: ci.amount });
        if (ci.differ > 0) out.push({ kind: 'indirectApply', key: 'indirect-apply', pct: ci.pct, differ: ci.differ });
        out.push({ kind: 'subtotal', key: 'withIndirect', label: t('wpcalc.withIndirectCosts'), total: kp });
      } else {
        out.push({ kind: 'lead', key: 'direct', label: t('wpcalc.directCosts'), total: kp });
      }

      // The markups in the order they are calculated in, top to bottom (#189): first the ones
      // that belong to the cost price, then "Cost price", then the ones on top of it. Each
      // block ends with a line to add a markup there.
      const { markups, costPriceRows } = markupBlocks(staartItems);
      markups.forEach((item, n) => {
        out.push({ kind: 'pct', key: item.id, item, markup: true });
        if (n === costPriceRows - 1) {
          out.push({ kind: 'add', key: 'add-cost-price', inCostPrice: true });
          const kostprijs = kp + markups.slice(0, costPriceRows).reduce((s, i) => s + i.total, 0);
          out.push({ kind: 'subtotal', key: 'costPrice', label: t('wpcalc.costPrice'), total: kostprijs });
        }
      });
      if (staartItems.length === 0) out.push({ kind: 'none', key: 'none' });
      out.push({ kind: 'add', key: 'add', inCostPrice: false });
      // Own markups only, or those of an import: no cost price yet, so a line to add it (#383).
      const overheads = costPriceRowsToAdd(staartItems, country, i18n.language);
      if (overheads.length > 0) out.push({ kind: 'addCostPrice', key: 'add-cost-price-block', names: overheads.map(i => plainLabel(i.description)).join(', ') });

      // Afronding hoort ín het excl.-blok (vóór het excl.-subtotaal); het
      // bedrag is invulbaar als vaste sluitpost.
      const afrItem = find('staart_afronding');
      if (afrItem) out.push({ kind: 'rounding', key: afrItem.id, item: afrItem });

      // Totaal excl. btw = kostprijs + opslagen + afronding. Dit is hét
      // invulbare eindbedrag: typ het gewenste bedrag (excl. btw, incl.
      // opslagen) en de afronding wordt automatisch het verschil.
      const aanneemsomExcl = estimateTotals(scopedItems).excl;
      out.push({ kind: 'excl', key: 'excl', id: afrItem?.id ?? '', total: aanneemsomExcl });

      // BTW (over het afgeronde excl-bedrag): laag tarief over de ingevulde
      // grondslag, hoog tarief over de rest.
      const btwLaagItem = find('staart_btw_laag');
      const btwItem = find('staart_btw');
      if (btwItem || btwLaagItem) {
        // A country without a reduced rate for construction (#115): no row for it. Only when
        // rows are still marked low does it stay, greyed out, so the tax rows add up.
        const hideLow = lowRateMissing && Math.round((btwLaagItem?.total ?? 0) * 100) === 0;
        if (btwLaagItem && !hideLow) out.push({ kind: 'vatLow', key: btwLaagItem.id, item: btwLaagItem });
        if (btwItem) out.push({ kind: 'pct', key: btwItem.id, item: btwItem });
        out.push({ kind: 'final', key: 'incl', label: t('wpcalc.totalIncl'), total: aanneemsomExcl + (btwItem?.total ?? 0) + (btwLaagItem?.total ?? 0) });
      }
      return out;
    }

    // Fallback: schedule.staartRows (from WpCalc import)
    return schedule.staartRows.map((r, i) => ({
      kind: 'plain' as const, key: `imp-${i}`, label: r.label, percentage: r.percentage, total: r.totaal ?? 0,
      bold: [32, 4, 64, 128].includes(r.itemtype),
    }));
  }, [scopedItems, schedule, t, lowRateMissing, showIndirect, country, i18n.language]);

  const handlePercentageChange = (id: string, input: HTMLInputElement, current: number | null) => {
    // "5%" en "5 %" zijn hier gewoon 5: sinds de strikte getallezer (knownbug 18)
    // telt een procentteken anders als ongeldig.
    const num = parseLocaleNumber(input.value.trim().replace(/\s*%$/, '')) ?? NaN;
    // Ongewijzigd (klik-in/klik-uit): niets opslaan en geen undo-stap. Een
    // leeg percentage staat als "0" in het veld en telt dus als 0 (knownbug 37).
    if (Math.abs(num - (current ?? 0)) < 1e-9) return;
    // Onleesbaar: de oude waarde terug in het veld, anders toont het iets
    // anders dan er gerekend wordt.
    if (isNaN(num)) { input.value = formatNumberForEdit(current ?? 0) || '0'; return; }
    if (id) {
      pushHistory(items, t('grid:undo.tailPercentage'));
      updateItem(id, 'staartPercentage', num);
      updateItem(id, 'quantity', num);
    }
  };

  // Indirect costs (#161): one percentage, set as a line in every item of the estimate
  // (all variants: each item has its own line).
  const setIndirectCosts = (pct: number) => {
    pushHistory(items, t('wpcalc.indirectCosts'));
    setItems(applyIndirectCosts(items, pct));
    if (activeDocumentId) updateDocument(activeDocumentId, { isModified: true });
  };
  const handleIndirectChange = (input: HTMLInputElement, current: number) => {
    const num = parseLocaleNumber(input.value.trim().replace(/\s*%$/, '')) ?? NaN;
    if (Math.abs(num - current) < 1e-9) return;
    if (isNaN(num) || num < 0) { input.value = formatNumberForEdit(current) || '0'; return; }
    setIndirectCosts(num);
  };

  // A new name for a markup (#189). Empty or unchanged: the old name stays.
  // Names keep their trailing colon when they had one: the reports print it.
  const handleNameChange = (item: CostItem, input: HTMLInputElement) => {
    const old = plainLabel(item.description);
    // A colon typed at the end is not part of the name: the stored one stays.
    const name = input.value.replace(/[\s:]+$/, '').trim();
    if (!name || name === old) { input.value = old; return; }
    pushHistory(items, t('grid:undo.markupName'));
    updateItem(item.id, 'description', /:\s*$/.test(item.description) ? `${name}:` : name);
  };

  const handleBaseChange = (item: CostItem, value: string) => {
    pushHistory(items, t('grid:undo.markupBase'));
    updateItem(item.id, 'staartBasis', basisFor(item, value === 'kostprijs'));
  };

  // What each markup would be calculated on, either way: its own amount for the base it has
  // now, and the amount it would get with the other base. The list shows both.
  const baseAmounts = useMemo(() => {
    const out = new Map<string, { flat: number; stacked: number }>();
    for (const item of scopedItems) {
      if (!isMarkupRow(item)) continue;
      const flat = isFlat(item);
      const own = item.staartItemBreakdown?.bedrag ?? 0;
      const other = computeStaartItemBreakdowns(
        scopedItems.map(i => (i.id === item.id ? { ...i, staartBasis: basisFor(item, !flat) } : i)),
      ).find(i => i.id === item.id)?.staartItemBreakdown?.bedrag ?? 0;
      out.set(item.id, flat ? { flat: own, stacked: other } : { flat: other, stacked: own });
    }
    return out;
  }, [scopedItems]);
  /**
   * The costs a markup is calculated on, in words. The overheads on the cost columns
   * leave provisional sums and subcontracting out, the overhead on subcontracting takes only
   * that; the other markups take all direct costs.
   */
  const baseCosts = (item: CostItem) =>
    item.rowType === 'staart_ak_oa' ? t('grid:resourceNames.onderaannemingTotal')
      : COST_COLUMN_TYPES.includes(item.rowType) ? t('grid:staart.baseOwnCosts') : t('wpcalc.directCosts');
  /** The two choices, short: those costs without or with the markups above. The amount says the rest. */
  const baseChoice = (stacked: boolean) => t(stacked ? 'grid:staart.baseWithAbove' : 'grid:staart.baseWithoutAbove');
  const baseOption = (item: CostItem, stacked: boolean) => {
    const amounts = baseAmounts.get(item.id);
    const shown = amounts ? formatCurrency(stacked ? amounts.stacked : amounts.flat) : '';
    return shown ? `${baseChoice(stacked)} — ${shown}` : baseChoice(stacked);
  };

  const handleAdd = (inCostPrice: boolean) => {
    pushHistory(items, t('grid:staart.addMarkup'));
    // With the colon the reports print after a markup name, like the standard markups.
    setNewId(addMarkup(`${t('grid:staart.newMarkup')}:`, inCostPrice));
  };
  const handleAddCostPrice = () => {
    pushHistory(items, t('wpcalc.costPrice'));
    addCostPrice();
    setFocusFirstPct(true);
  };
  // The button is gone after the click: on to the first of the new percentages.
  useEffect(() => {
    if (!focusFirstPct) return;
    const input = tableRef.current?.querySelector<HTMLInputElement>('.hm-input-pct');
    input?.focus();
    input?.select();
    setFocusFirstPct(false);
  }, [focusFirstPct, rows]);
  useEffect(() => {
    if (!newId) return;
    const input = tableRef.current?.querySelector<HTMLInputElement>(`[data-markup-name="${newId}"]`);
    if (!input) return;
    input.focus();
    input.select();
    setNewId(null);
  }, [newId, rows]);

  const handleRemove = (item: CostItem) => {
    pushHistory(items, t('grid:staart.removeMarkup'));
    deleteItem(item.id);
  };

  const blocks = useMemo(() => markupBlocks(scopedItems), [scopedItems]);
  const markupIds = blocks.markups.map(i => i.id);
  /**
   * A markup stays in its own block: one that belongs to the cost price cannot go
   * below "Cost price", and the others cannot go above it. (Rounding and tax are
   * no place to drop on at all.) In an estimate where the blocks are already mixed,
   * as an import can be, every place is allowed.
   */
  const canMove = (id: string, targetId: string, position: 'before' | 'after') => {
    if (id === targetId) return false;
    const from = markupIds.indexOf(id), to = markupIds.indexOf(targetId);
    if (from < 0 || to < 0) return false;
    // Dropped where it already is.
    if (to - from === (position === 'before' ? 1 : -1)) return false;
    return blocks.mixed || blocks.inCostPrice(blocks.markups[from]) === blocks.inCostPrice(blocks.markups[to]);
  };
  const move = (id: string, targetId: string, position: 'before' | 'after') => {
    if (!canMove(id, targetId, position)) return;
    pushHistory(items, t('grid:undo.markupOrder'));
    moveMarkup(id, targetId, position);
  };
  // Keyboard: arrow up/down on the handle moves the markup one place; the handle keeps focus.
  const onGripKey = (id: string) => (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Escape' && held.current) { endDrag(); return; }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const n = markupIds.indexOf(id);
    const up = e.key === 'ArrowUp';
    const neighbour = markupIds[up ? n - 1 : n + 1];
    if (!neighbour) return;
    move(id, neighbour, up ? 'before' : 'after');
    requestAnimationFrame(() => tableRef.current?.querySelector<HTMLButtonElement>(`[data-grip="${id}"]`)?.focus());
  };
  // Dragging by the handle, with pointer events: HTML5 drag and drop does not work in the
  // desktop app's webview while the native file drop is on (see CostGrid and useTreeDrag).
  const dropAt = (y: number) => {
    for (const row of tableRef.current?.querySelectorAll<HTMLTableRowElement>('tr[data-markup-row]') ?? []) {
      const box = row.getBoundingClientRect();
      if (y >= box.top && y < box.bottom) {
        return { id: row.dataset.markupRow!, position: y < box.top + box.height / 2 ? 'before' as const : 'after' as const };
      }
    }
    return null;
  };
  const endDrag = () => { held.current = null; setDragId(null); setDrop(null); };
  const gripPointer = (id: string) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      held.current = { id, startY: e.clientY, dragging: false };
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      const h = held.current;
      if (!h) return;
      if (!h.dragging && Math.abs(e.clientY - h.startY) < 4) return;
      if (!h.dragging) { h.dragging = true; setDragId(h.id); }
      // A drop line only where this markup may go.
      const at = dropAt(e.clientY);
      const next = at && canMove(h.id, at.id, at.position) ? at : null;
      if (next?.id !== drop?.id || next?.position !== drop?.position) setDrop(next);
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      const h = held.current;
      const at = h?.dragging ? dropAt(e.clientY) : null;
      endDrag();
      if (h && at) move(h.id, at.id, at.position);
    },
    onPointerCancel: endDrag,
  });

  // Afronding invullen: het getypte bedrag wordt een vaste sluitpost;
  // leegmaken schakelt terug naar automatisch afronden. Ongewijzigde tekst
  // commit niets (anders zou klik-in/klik-uit een automatische afronding
  // stilletjes vastpinnen).
  const handleAfrondingChange = (id: string, value: string, original: string) => {
    if (!id || value.trim() === original.trim()) return;
    if (value.trim() === '') {
      pushHistory(items, t('grid:undo.roundingAuto'));
      updateItem(id, 'staartVastBedrag', null);
      updateItem(id, 'staartDoelbedrag', null);
      return;
    }
    const num = parseNumericInput(value);
    if (num === null) return;
    pushHistory(items, t('grid:undo.fillRounding'));
    updateItem(id, 'staartDoelbedrag', null);
    updateItem(id, 'staartVastBedrag', num);
  };

  // Grondslag laag btw-tarief: het bedrag (excl. btw) waarover het lage
  // tarief rekent; het hoge tarief rekent automatisch over de rest.
  // Leegmaken of 0 = geen laag-belast deel.
  const handleGrondslagChange = (id: string, value: string, original: string) => {
    if (!id || value.trim() === original.trim()) return;
    if (value.trim() === '') {
      pushHistory(items, t('grid:undo.vatBaseClear'));
      updateItem(id, 'staartBtwBasis', null);
      return;
    }
    const num = parseNumericInput(value);
    if (num === null) return;
    pushHistory(items, t('grid:undo.vatBaseSet'));
    updateItem(id, 'staartBtwBasis', num);
  };

  // Eindbedrag (excl. btw, incl. opslagen) invullen: pint het doelbedrag op
  // het afronding-item — de afronding wordt automatisch het verschil met de
  // berekende som; de btw rekent daarna over het afgeronde excl-bedrag.
  const handleEindbedragChange = (id: string, value: string, original: string) => {
    if (!id || value.trim() === original.trim()) return;
    if (value.trim() === '') {
      pushHistory(items, t('grid:undo.roundingAuto'));
      updateItem(id, 'staartVastBedrag', null);
      updateItem(id, 'staartDoelbedrag', null);
      return;
    }
    const num = parseNumericInput(value);
    if (num === null) return;
    pushHistory(items, t('grid:undo.finalAmountSet'));
    updateItem(id, 'staartVastBedrag', null);
    updateItem(id, 'staartDoelbedrag', num);
  };

  const dash = <span className="hm-nil">–</span>;
  const amount = (v: number) => (v !== 0 ? formatCurrency(v) : dash);
  /** The amount a percentage is calculated over: a plain grey number, its column says what it is. */
  const base = (item: CostItem) => {
    const b = item.staartItemBreakdown?.bedrag;
    return b ? formatCurrency(b) : '';
  };
  /** Amount fields show the amount as the table does (1.234,56); empty when zero, so a placeholder shows. */
  const editText = (v: number) => (Math.round(v * 100) === 0 ? '' : formatCurrency(v));
  // Enter commits once: leaving the field does it (its blur handler); a field that does
  // not have the focus gets the commit directly. Both at once made two undo steps.
  const onEnter = (commit: (input: HTMLInputElement) => void) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    if (document.activeElement === e.currentTarget) e.currentTarget.blur();
    else commit(e.currentTarget);
  };

  const pctInput = (item: CostItem) => item.staartPercentage == null ? null : (
    <input
      // Taal in de key: na een taalwissel opnieuw tekenen in de
      // nieuwe notatie, anders leest "1,125" (NL) als 1125 (EN).
      key={`pct-${item.id}-${item.staartPercentage}-${getNumberLocale()}`}
      type="text"
      className="oa-field oa-field--compact hm-input hm-input-pct"
      data-markup={item.rowType}
      aria-label={`${plainLabel(item.description)} %`}
      defaultValue={formatNumberForEdit(item.staartPercentage ?? 0) || '0'}
      onBlur={e => handlePercentageChange(item.id, e.target, item.staartPercentage)}
      onKeyDown={onEnter(input => handlePercentageChange(item.id, input, item.staartPercentage))}
    />
  );

  const renderRow = (r: StaartRow) => {
    switch (r.kind) {
      case 'lead':
        return (
          <tr key={r.key} className="hm-lead">
            <td colSpan={3}>{r.label}</td>
            <td className="hm-num">{formatCurrency(r.total) || dash}</td>
          </tr>
        );
      case 'indirect':
        return (
          <tr key={r.key} className="hm-in">
            <td><Name text={t('wpcalc.indirectCosts')} /></td>
            <td className="hm-num">
              <input
                key={`ci-${r.pct}-${getNumberLocale()}`}
                type="text"
                className="oa-field oa-field--compact hm-input hm-input-pct"
                data-indirect-costs=""
                title={t('wpcalc.indirectCostsHint')}
                aria-label={`${t('wpcalc.indirectCosts')} %`}
                defaultValue={formatNumberForEdit(r.pct) || '0'}
                onBlur={e => handleIndirectChange(e.target, r.pct)}
                onKeyDown={onEnter(input => handleIndirectChange(input, r.pct))}
              />
            </td>
            <td className="hm-num hm-muted">{r.total !== 0 ? formatCurrency(r.base) : ''}</td>
            <td className="hm-num">{amount(r.total)}</td>
          </tr>
        );
      case 'indirectApply':
        return (
          <tr key={r.key} className="hm-in hm-add">
            <td colSpan={4}>
              <button type="button" className="hm-add-button" data-indirect-apply="" onClick={() => setIndirectCosts(r.pct)}>
                {t('wpcalc.indirectCostsApply', { count: r.differ, pct: formatNumberForEdit(r.pct) })}
              </button>
            </td>
          </tr>
        );
      case 'subtotal':
        return (
          <tr key={r.key} className="hm-sub">
            <td colSpan={3}>{r.label}</td>
            <td className="hm-num">{formatCurrency(r.total)}</td>
          </tr>
        );
      case 'pct': {
        const item = r.item;
        if (!r.markup) {
          return (
            <tr key={r.key} className="hm-in">
              <td>
                <Name text={plainLabel(item.description)} />
                {unknownRateText && !item.staartPercentage && <div className="hm-note">{unknownRateText}</div>}
              </td>
              <td className="hm-num">{pctInput(item)}</td>
              <td className="hm-num hm-muted">{base(item)}</td>
              <td className="hm-num">{amount(item.total)}</td>
            </tr>
          );
        }
        // A markup (#189): its own name, its place in the order and what it is calculated on.
        const name = plainLabel(item.description);
        const flat = isFlat(item);
        const dropClass = drop?.id === item.id && dragId !== item.id ? ` hm-drop-${drop.position}` : '';
        return (
          <tr key={r.key} data-markup-row={item.id} className={`hm-in hm-markup${dragId === item.id ? ' hm-dragging' : ''}${dropClass}`}>
            <td>
              <div className="hm-markup-name">
                <button
                  type="button"
                  className="hm-grip"
                  data-grip={item.id}
                  title={t('grid:staart.dragTitle')}
                  aria-label={`${t('grid:staart.dragTitle')}: ${name}`}
                  {...gripPointer(item.id)}
                  onKeyDown={onGripKey(item.id)}
                >⋮⋮</button>
                <input
                  key={`name-${item.id}-${item.description}`}
                  data-markup-name={item.id}
                  type="text"
                  className="oa-field oa-field--compact hm-input hm-input-name"
                  defaultValue={name}
                  title={name}
                  aria-label={t('grid:staart.nameTitle')}
                  onBlur={e => handleNameChange(item, e.target)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') onEnter(input => handleNameChange(item, input))(e);
                    else if (e.key === 'Escape') { e.currentTarget.value = name; e.currentTarget.blur(); }
                  }}
                />
                <button
                  type="button"
                  className="hm-remove"
                  title={t('grid:staart.removeMarkup')}
                  aria-label={`${t('grid:staart.removeMarkup')}: ${name}`}
                  onClick={() => handleRemove(item)}
                >×</button>
              </div>
            </td>
            <td className="hm-num">{pctInput(item)}</td>
            <td className="hm-num hm-muted">
              {/* The amount is the list: point at it to choose what the markup is calculated on. */}
              {/* The list itself is invisible; it names each base and the amount that goes with it. */}
              <span className="hm-base">
                {base(item) || dash}
                <select
                  className="hm-base-select"
                  title={`${t('grid:staart.baseTitle')}: ${baseCosts(item)} · ${baseChoice(!flat)}`}
                  value={flat ? 'kostprijs' : 'cumulatief'}
                  aria-label={`${t('grid:staart.baseTitle')}: ${name}`}
                  onChange={e => handleBaseChange(item, e.target.value)}
                >
                  <option value="kostprijs">{baseOption(item, false)}</option>
                  <option value="cumulatief">{baseOption(item, true)}</option>
                </select>
              </span>
            </td>
            <td className="hm-num">{amount(item.total)}</td>
          </tr>
        );
      }
      case 'add':
        return (
          <tr key={r.key} className="hm-in hm-add">
            <td colSpan={4}>
              <button type="button" className="hm-add-button" data-in-cost-price={r.inCostPrice || undefined} onClick={() => handleAdd(r.inCostPrice)}>
                + {r.inCostPrice ? t('grid:staart.addMarkupDirect')
                  : blocks.costPriceRows > 0 ? t('grid:staart.addMarkupCostPrice') : t('grid:staart.addMarkup')}
              </button>
            </td>
          </tr>
        );
      case 'addCostPrice':
        return (
          <tr key={r.key} className="hm-in hm-add">
            <td colSpan={4}>
              <button type="button" className="hm-add-button" data-add-cost-price="" title={`${r.names}: 0 %`} onClick={handleAddCostPrice}>
                + {t('wpcalc.costPrice')}
              </button>
            </td>
          </tr>
        );
      case 'none':
        return <tr key={r.key}><td colSpan={4} className="hm-muted">{t('grid:staart.noTailCosts')}</td></tr>;
      case 'rounding': {
        const item = r.item;
        const shown = editText(item.total);
        const src = items.find(i => i.id === item.id) ?? item;
        // An amount typed in by hand (or a total excl. VAT pinned below) overrides the step: the list says so.
        const custom = src.staartVastBedrag != null || src.staartDoelbedrag != null;
        const bd = item.staartItemBreakdown;
        // The amount being rounded: the running total just before this row.
        const before = bd ? bd.totaal - bd.subtotaal : 0;
        return (
          <tr key={r.key} className="hm-in">
            <td><Name text={plainLabel(item.description || t('grid:staart.rounding'))} /></td>
            <td className="hm-num">
              <select
                className="oa-field oa-field--compact hm-select"
                value={custom ? 'custom' : String(src.staartAfrondingStap ?? 0)}
                title={t('grid:staart.roundingStepTitle')}
                aria-label={t('grid:staart.roundingStepTitle')}
                onChange={e => {
                  if (e.target.value === 'custom') return;
                  pushHistory(items, t('grid:undo.roundingStep'));
                  // Choosing a step goes back to automatic rounding: drop a hand-typed amount or pinned total.
                  if (src.staartVastBedrag != null) updateItem(item.id, 'staartVastBedrag', null);
                  if (src.staartDoelbedrag != null) updateItem(item.id, 'staartDoelbedrag', null);
                  updateItem(item.id, 'staartAfrondingStap', parseFloat(e.target.value));
                }}
              >
                <option value="0">{t('grid:staart.roundingOff')}</option>
                <option value="1">{formatMoneyWhole(1, currency)}</option>
                <option value="10">{formatMoneyWhole(10, currency)}</option>
                <option value="100">{formatMoneyWhole(100, currency)}</option>
                <option value="1000">{formatMoneyWhole(1000, currency)}</option>
                {custom && <option value="custom">{t('grid:staart.roundingCustom')}</option>}
              </select>
            </td>
            <td className="hm-num hm-muted">{before ? formatCurrency(before) : ''}</td>
            <td className="hm-num">
              <input
                key={`afr-${shown}`}
                type="text"
                className="oa-field oa-field--compact hm-input hm-input-amount"
                defaultValue={shown}
                placeholder={t('grid:staart.autoPlaceholder')}
                title={t('grid:staart.roundingAmountTitle')}
                aria-label={t('grid:staart.roundingAmountTitle')}
                onBlur={e => handleAfrondingChange(item.id, e.target.value, shown)}
                onKeyDown={onEnter(input => handleAfrondingChange(item.id, input.value, shown))}
              />
            </td>
          </tr>
        );
      }
      case 'excl': {
        const shown = editText(r.total);
        return (
          <tr key={r.key} className="hm-sub hm-excl">
            <td colSpan={3}>{t('wpcalc.totalExcl')}</td>
            <td className="hm-num">
              {r.id ? (
                <input
                  key={`eind-${shown}`}
                  type="text"
                  className="oa-field oa-field--compact hm-input hm-input-amount"
                  defaultValue={shown}
                  title={t('grid:staart.finalAmountTitle')}
                  aria-label={t('wpcalc.totalExcl')}
                  onBlur={e => handleEindbedragChange(r.id, e.target.value, shown)}
                  onKeyDown={onEnter(input => handleEindbedragChange(r.id, input.value, shown))}
                />
              ) : formatCurrency(r.total)}
            </td>
          </tr>
        );
      }
      case 'vatLow': {
        const item = r.item;
        if (noReducedRate) {
          return (
            <tr key={r.key} className="hm-in wpcalc-bottom-unavailable hm-muted" aria-disabled="true" title={noReducedRateText}>
              <td>
                <div>{plainLabel(item.description)}</div>
                <div className="hm-note">{noReducedRateText}</div>
              </td>
              <td className="hm-num">{dash}</td>
              <td></td>
              {/* Rows still marked low pay the standard rate here: show that part, so the VAT rows add up. */}
              <td className="hm-num">{amount(item.total)}</td>
            </tr>
          );
        }
        // Per-onderdeel markering (btwTarief) actief? Dan is de
        // grondslag berekend en niet handmatig aanpasbaar.
        const markeringActief = computeBtwLaagDirect(scopedItems) > 0;
        const berekend = item.staartItemBreakdown?.bedrag ?? 0;
        const basisStr = markeringActief
          ? editText(berekend)
          : (item.staartBtwBasis != null && item.staartBtwBasis !== 0 ? editText(item.staartBtwBasis) : '');
        return (
          <tr key={r.key} className="hm-in">
            <td><Name text={plainLabel(item.description)} /></td>
            <td className="hm-num">{pctInput(item)}</td>
            <td className="hm-num">
              <input
                key={`grondslag-${basisStr}`}
                type="text"
                className="oa-field oa-field--compact hm-input hm-input-amount"
                defaultValue={basisStr}
                placeholder={t('grid:staart.basePlaceholder')}
                disabled={markeringActief}
                title={markeringActief ? t('grid:staart.vatBaseComputedTitle') : t('grid:staart.vatBaseManualTitle')}
                aria-label={t('grid:staart.basePlaceholder')}
                onBlur={e => handleGrondslagChange(item.id, e.target.value, basisStr)}
                onKeyDown={onEnter(input => handleGrondslagChange(item.id, input.value, basisStr))}
              />
            </td>
            <td className="hm-num">{amount(item.total)}</td>
          </tr>
        );
      }
      case 'final':
        return (
          <tr key={r.key} className="hm-final">
            <td colSpan={3}>{r.label}</td>
            <td className="hm-num">{formatCurrency(r.total)}</td>
          </tr>
        );
      case 'plain':
        return (
          <tr key={r.key} className={r.bold ? 'hm-sub' : 'hm-in'}>
            <td><Name text={plainLabel(r.label)} /></td>
            <td className="hm-num">{r.percentage != null ? formatDecimals(r.percentage, 2) : ''}</td>
            <td></td>
            <td className="hm-num">{amount(r.total)}</td>
          </tr>
        );
    }
  };

  return (
    <Panel title={t('wpcalc.markups')} hint={t('wpcalc.markupsHint')}>
    <table className="oa-table hm-table hm-markup-table" ref={tableRef}>
      <colgroup>
        <col />
        <col className="hm-col-pct" />
        <col className="hm-col-base" />
        <col className="hm-col-amount" />
      </colgroup>
      <TableHead columns={[t('wpcalc.colDescription'), t('wpcalc.colPercentage'), t('wpcalc.headerBasis'), amountHeader]} />
      <tbody>
        {rows.flatMap(r => (
          // A little air before each subtotal, so the blocks (direct costs, cost price, excl., incl.) read apart.
          r.kind === 'subtotal' || r.kind === 'excl' || r.kind === 'final'
            ? [<tr key={`gap-${r.key}`} className="hm-gap" aria-hidden="true"><td colSpan={4} /></tr>, renderRow(r)]
            : [renderRow(r)]
        ))}
      </tbody>
    </table>
    </Panel>
  );
}

/**
 * The indirect costs (#161) have their own row in Spain and Mexico, and in any
 * estimate whose items carry them (a BC3 import).
 */
function useShowIndirectCosts(scopedItems: CostItem[]): boolean {
  const country = useAppStore((s) => s.schedule.country);
  return useMemo(
    () => showsIndirectCosts(country) || indirectCostsInfo(scopedItems).withLine > 0,
    [country, scopedItems],
  );
}
