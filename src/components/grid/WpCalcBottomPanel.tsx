import { estimateTotals } from '@/services/grid/estimateTotals';
import { useLayoutEffect, useMemo, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { currencySymbol, formatCurrency, formatNumber, formatNumberForEdit, formatDecimals, formatMoneyKeepZero, formatMoneyWhole, getNumberLocale, parseLocaleNumber } from '@/utils/formatting';
import { parseNumericInput } from '@/utils/numericInput';
import { computeBtwLaagDirect, computeKostprijsBreakdown, effectiveTarieven, getStaartBreakdown } from '@/services/calculation/calculator';
import { useVariantItems } from '@/hooks/useVariantItems';
import { reducedRateUnavailable } from '@/services/project/projectCountry';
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
  const figures = useMemo(() => {
    const totals = estimateTotals(scopedItems);
    const breakdown = getStaartBreakdown(scopedItems);
    const hasPhase1 = scopedItems.some((i) => PHASE1_TYPES.includes(i.rowType));
    return {
      direct: breakdown.totaalKolommen,
      costPrice: hasPhase1 ? breakdown.kostprijsBouw1 : null,
      excl: totals.excl,
      incl: totals.hasVat ? totals.incl : null,
    };
  }, [scopedItems]);

  const money = (v: number) => formatMoneyKeepZero(v, currency);
  return (
    <div className="oa-panel hm-figures">
      <Figure label={t('wpcalc.laborHours')} value={t('wpcalc.hoursUnit', { hours: formatNumber(totaalUren) || zeroHours() })} />
      <Figure label={t('wpcalc.directCosts')} value={money(figures.direct)} />
      {figures.costPrice != null && <Figure label={t('wpcalc.costPrice')} value={money(figures.costPrice)} />}
      <Figure label={t('wpcalc.totalExcl')} value={money(figures.excl)} />
      {figures.incl != null && <Figure label={t('wpcalc.totalIncl')} value={money(figures.incl)} />}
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

/** The five cost columns of the estimate: what the first markups are calculated over. */
function DirectCostsCard() {
  const { t } = useTranslation('common');
  const scopedItems = useVariantItems();
  const amountHeader = useAmountHeader();
  const breakdown = useMemo(() => computeKostprijsBreakdown(scopedItems), [scopedItems]);
  const rows: Array<[string, number]> = [
    [t('wpcalc.colLabor'), breakdown.loon],
    [t('wpcalc.colMaterial'), breakdown.materiaal],
    [t('wpcalc.colEquipment'), breakdown.materieel],
    [t('wpcalc.typeProvision'), breakdown.stelpost],
    [t('wpcalc.typeSubcontract'), breakdown.onderaanneming],
  ];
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
      </tbody>
    </table>
    </Panel>
  );
}

const PHASE1_TYPES = ['staart_ak_oa', 'staart_abk', 'staart_garanties', 'staart_wvpm'];
const PHASE2_TYPES = ['staart_risico', 'staart_winst', 'staart_verzekering'];
// Legacy types (ukk/ak/wr) horen ín de excl.-btw-cascade, niet erachter.
const LEGACY_TYPES = ['staart_ukk', 'staart_ak', 'staart_wr'];

type StaartRow =
  | { kind: 'lead'; key: string; label: string; total: number }
  | { kind: 'subtotal'; key: string; label: string; total: number }
  | { kind: 'pct'; key: string; item: CostItem }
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
  // A country without a reduced rate for construction (#115): the low row is
  // greyed out and says why; rows marked low pay the standard rate.
  const noReducedRate = reducedRateUnavailable(schedule, items, i18n.language);
  const noReducedRateText = noReducedRate
    ? t('grid:staart.noReducedRate', { country: countryName(noReducedRate.country, i18n.language), name: noReducedRate.name, rate: formatNumberForEdit(noReducedRate.rate) })
    : '';
  const updateItem = useAppStore((s) => s.updateItem);
  const pushHistory = useAppStore((s) => s.pushHistory);

  const scopedItems = useVariantItems();
  const rows = useMemo<StaartRow[]>(() => {
    const staartItems = scopedItems.filter(i => i.rowType.startsWith('staart_'));
    const kp = scopedItems
      .filter(i => i.parentId === null && !i.rowType.startsWith('staart_'))
      .reduce((s, i) => s + i.total, 0);
    const find = (rt: string) => staartItems.find(i => i.rowType === rt);

    if (staartItems.length > 0) {
      const out: StaartRow[] = [];
      out.push({ kind: 'lead', key: 'direct', label: t('wpcalc.directCosts'), total: kp });

      // Stap 1: over de directe kosten (totaal kolommen)
      const phase1 = PHASE1_TYPES.map(find).filter((i): i is CostItem => !!i);
      if (phase1.length > 0) {
        for (const item of phase1) out.push({ kind: 'pct', key: item.id, item });
        const kostprijs = kp + phase1.reduce((s, i) => s + i.total, 0);
        out.push({ kind: 'subtotal', key: 'costPrice', label: t('wpcalc.costPrice'), total: kostprijs });
      }

      // Stap 2: over de kostprijs, plus de oude opslagtypes en de afronding
      const phase2 = [...PHASE2_TYPES, ...LEGACY_TYPES].map(find).filter((i): i is CostItem => !!i);
      // Afronding hoort ín het excl.-blok (vóór het excl.-subtotaal); het
      // bedrag is invulbaar als vaste sluitpost.
      const afrItem = find('staart_afronding');
      for (const item of phase2) out.push({ kind: 'pct', key: item.id, item });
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
        if (btwLaagItem) out.push({ kind: 'vatLow', key: btwLaagItem.id, item: btwLaagItem });
        if (btwItem) out.push({ kind: 'pct', key: btwItem.id, item: btwItem });
        out.push({ kind: 'final', key: 'incl', label: t('wpcalc.totalIncl'), total: aanneemsomExcl + (btwItem?.total ?? 0) + (btwLaagItem?.total ?? 0) });
      }
      return out;
    }

    // Fallback: use schedule.staartRows if available (from WpCalc import)
    if (schedule.staartRows && schedule.staartRows.length > 0) {
      return schedule.staartRows.map((r, i) => ({
        kind: 'plain' as const, key: `imp-${i}`, label: r.label, percentage: r.percentage, total: r.totaal ?? 0,
        bold: [32, 4, 64, 128].includes(r.itemtype),
      }));
    }
    return [];
  }, [scopedItems, schedule, t]);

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
  const onEnter = (commit: (input: HTMLInputElement) => void) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { commit(e.currentTarget); e.currentTarget.blur(); }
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
      case 'subtotal':
        return (
          <tr key={r.key} className="hm-sub">
            <td colSpan={3}>{r.label}</td>
            <td className="hm-num">{formatCurrency(r.total)}</td>
          </tr>
        );
      case 'pct':
        return (
          <tr key={r.key} className="hm-in">
            <td><Name text={plainLabel(r.item.description)} /></td>
            <td className="hm-num">{pctInput(r.item)}</td>
            <td className="hm-num hm-muted">
              {base(r.item)}
              {/* On the direct costs, not on the row above (#161, Spanish GG/BI): the base says so. */}
              {r.item.staartBasis === 'kostprijs' && <div className="hm-note hm-base-note">{t('wpcalc.directCosts')}</div>}
            </td>
            <td className="hm-num">{amount(r.item.total)}</td>
          </tr>
        );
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
        const markeringActief = computeBtwLaagDirect(items) > 0;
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
    <table className="oa-table hm-table hm-markup-table">
      <colgroup>
        <col />
        <col className="hm-col-pct" />
        <col className="hm-col-base" />
        <col className="hm-col-amount" />
      </colgroup>
      <TableHead columns={[t('wpcalc.colDescription'), t('wpcalc.colPercentage'), t('wpcalc.headerBasis'), amountHeader]} />
      <tbody>
        {rows.length > 0 ? rows.flatMap(r => (
          // A little air before each subtotal, so the blocks (direct costs, cost price, excl., incl.) read apart.
          r.kind === 'subtotal' || r.kind === 'excl' || r.kind === 'final'
            ? [<tr key={`gap-${r.key}`} className="hm-gap" aria-hidden="true"><td colSpan={4} /></tr>, renderRow(r)]
            : [renderRow(r)]
        )) : (
          <tr><td colSpan={4} className="hm-muted">{t('grid:staart.noTailCosts')}</td></tr>
        )}
      </tbody>
    </table>
    </Panel>
  );
}
