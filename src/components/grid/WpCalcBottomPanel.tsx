import { estimateTotals } from '@/services/grid/estimateTotals';
import { useMemo, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { formatCurrency, formatNumber, formatNumberForEdit, formatDecimals, formatMoneyWhole, getNumberLocale, parseLocaleNumber } from '@/utils/formatting';
import { parseNumericInput } from '@/utils/numericInput';
import { computeBtwLaagDirect, computeKostprijsBreakdown, effectiveTarieven, getStaartBreakdown } from '@/services/calculation/calculator';
import { useVariantItems } from '@/hooks/useVariantItems';
import { reducedRateUnavailable } from '@/services/project/projectCountry';
import { countryName } from '@/utils/countries';
import type { CostItem } from '@/types/costModel';

/**
 * Full-content view for the "Hours & markups" tab: key figures on top, then
 * the hours per rate group and the direct costs per type on the left, and the
 * markup cascade from direct costs to the final amount on the right.
 */
export function UrenStaartView() {
  return (
    <div className="urenstaart-view">
      <div className="hm-page">
        <KeyFigures />
        <div className="hm-columns">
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

/** "0.00" / "0,00" in the app's number notation (formatDecimals leaves 0 blank). */
const zeroHours = () => (0).toLocaleString(getNumberLocale(), { minimumFractionDigits: 2 });

/** Labels of markup rows carry a trailing colon for the reports; the screen shows them without. */
const plainLabel = (label: string) => label.replace(/\s*:\s*$/, '');

/** Unit codes that mean hours ('uur' is the stored code; the rest come from imports). */
const HOUR_UNITS = new Set(['uur', 'uren', 'u', 'h', 'hr', 'hrs', 'hour', 'hours', 'std', 'manuur', 'mu']);

/**
 * Labour entered directly in hours: a line without a production norm whose
 * unit is hours and that is labour (resource type or a rate group), such as
 * "Groundworker 14 h". Machine hours (equipment) do not count.
 */
function isDirectHourLine(item: CostItem): boolean {
  if (item.normQuantity) return false;
  if (!HOUR_UNITS.has((item.unit ?? '').trim().toLowerCase().replace(/\.$/, ''))) return false;
  return item.resourceType === 'arbeid' || (!!item.tariefGroep && item.resourceType !== 'materieel');
}

interface HoursGroup {
  uren: number;
  /** Labour amount: hours × group rate for norm lines, quantity × own hourly price for direct hour lines. */
  bedrag: number;
  tarief: number;
  /** Has lines with hours entered directly: rescaling (which works on norms) cannot reach those. */
  direct: boolean;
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
    for (const item of scopedItems) {
      if (item.rowType !== 'regel') continue;
      const groep = item.tariefGroep || '-';
      const direct = isDirectHourLine(item);
      // Lines without hours (materials, equipment) stay out of the overview.
      if (!direct && !item.normQuantity && groep === '-') continue;
      if (!groups[groep]) {
        groups[groep] = { uren: 0, bedrag: 0, tarief: tarieven[groep] || 0, direct: false };
      }
      const g = groups[groep];
      const qty = item.quantity ?? 0;
      if (direct) {
        g.uren += qty;
        // Own hourly wage; a labour resource priced in the price column counts with its line total.
        g.bedrag += item.laborPrice ? qty * item.laborPrice : item.resourceType === 'arbeid' ? item.total : 0;
        g.direct = true;
      } else {
        const norm = item.normQuantity ?? 0;
        const cap = item.normFactor ?? 1;
        const uren = qty * norm / (cap || 1);
        g.uren += uren;
        g.bedrag += uren * g.tarief;
      }
    }
    // Lines without a rate group last: they are informative, not editable.
    const entries = Object.entries(groups).sort(([a], [b]) =>
      a === '-' ? 1 : b === '-' ? -1 : a.localeCompare(b));
    const totaalUren = entries.reduce((s, [, v]) => s + v.uren, 0);
    const totaalBedrag = entries.reduce((s, [, v]) => s + v.bedrag, 0);
    const anyDirect = entries.some(([, v]) => v.direct);
    return { tarieven, entries, totaalUren, totaalBedrag, anyDirect };
  }, [scopedItems, tarieven]);
}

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

  const money = (v: number) => formatMoneyWhole(v, currency);
  return (
    <div className="hm-figures">
      <Figure label={t('wpcalc.laborHours')} value={t('wpcalc.hoursUnit', { hours: formatNumber(totaalUren) || zeroHours() })} />
      <Figure label={t('wpcalc.directCosts')} value={money(figures.direct)} />
      {figures.costPrice != null && <Figure label={t('wpcalc.costPrice')} value={money(figures.costPrice)} />}
      <Figure label={t('wpcalc.totalExcl')} value={money(figures.excl)} highlight={figures.incl == null} />
      {figures.incl != null && <Figure label={t('wpcalc.totalIncl')} value={money(figures.incl)} highlight />}
    </div>
  );
}

function Figure({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={`hm-figure${highlight ? ' is-highlight' : ''}`}>
      <div className="hm-figure-label">{label}</div>
      <div className="hm-figure-value">{value}</div>
    </div>
  );
}

function UrenFullScreen() {
  const { t } = useTranslation('common');
  const items = useAppStore((s) => s.items);
  const updateTarieven = useAppStore((s) => s.updateTarieven);
  const prorateUrenByTariefGroep = useAppStore((s) => s.prorateUrenByTariefGroep);
  const prorateUrenTotal = useAppStore((s) => s.prorateUrenTotal);
  const pushHistory = useAppStore((s) => s.pushHistory);
  const { tarieven, entries, totaalUren, totaalBedrag, anyDirect } = useHoursByGroup();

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

  return (
    <section className="hm-card">
      <h3 className="hm-card-title">{t('wpcalc.hoursByGroup')}</h3>
      <p className="hm-card-hint">{t('wpcalc.hoursHint')}</p>
      <table className="wpcalc-bottom-table hm-table">
        <thead>
          <tr>
            <th>{t('wpcalc.headerGroup')}</th>
            <th className="hm-num">{t('wpcalc.headerHours')}</th>
            <th className="hm-num">{t('wpcalc.headerHourlyRate')}</th>
            <th className="hm-num">{t('wpcalc.headerTotal')}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([groep, val]) => (
            <tr key={groep} className={groep === '-' ? 'hm-muted' : undefined}>
              <td>
                {groep !== '-' ? (
                  <span className="hm-group" title={`${t('wpcalc.rateGroup')} ${groep}`}>{groep}</span>
                ) : (
                  <span className="hm-nowrap">{t('wpcalc.noGroup')}</span>
                )}
              </td>
              <td className="hm-num">
                {groep !== '-' && !val.direct ? (
                  <input
                    key={`uren-${groep}-${val.uren}-${getNumberLocale()}`}
                    type="text"
                    className="hm-input uren-input"
                    defaultValue={formatNumber(val.uren)}
                    placeholder={zeroHours()}
                    title={t('grid:staart.groupHoursTitle')}
                    aria-label={`${t('wpcalc.headerHours')} ${groep}`}
                    onBlur={(e) => handleUrenChange(groep, e.target.value, val.uren)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        handleUrenChange(groep, e.currentTarget.value, val.uren);
                        e.currentTarget.blur();
                      }
                    }}
                  />
                ) : (
                  <span title={val.direct ? t('wpcalc.hoursDirectTitle') : undefined}>{formatNumber(val.uren) || '–'}</span>
                )}
              </td>
              <td className="hm-num">
                {groep !== '-' ? (
                  <span className="hm-nowrap">
                    <input
                      type="text"
                      key={`tarief-${groep}-${val.tarief}-${getNumberLocale()}`}
                      className="hm-input tarief-input"
                      defaultValue={formatDecimals(val.tarief, 2) || '0'}
                      aria-label={`${t('wpcalc.headerHourlyRate')} ${groep}`}
                      onBlur={(e) => handleTariefChange(groep, e.target.value, (formatDecimals(val.tarief, 2) || '0'))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          handleTariefChange(groep, e.currentTarget.value, (formatDecimals(val.tarief, 2) || '0'));
                          e.currentTarget.blur();
                        }
                      }}
                    />
                    <span className="hm-suffix">{t('wpcalc.perHour')}</span>
                  </span>
                ) : (
                  '–'
                )}
              </td>
              <td className="hm-num">{formatCurrency(val.bedrag) || '–'}</td>
            </tr>
          ))}
          <tr className="wpcalc-bottom-total">
            <td>{t('wpcalc.headerTotal')}</td>
            <td className="hm-num">
              {anyDirect ? (
                <span title={t('wpcalc.hoursDirectTitle')}>{formatNumber(totaalUren) || '–'}</span>
              ) : (
              <input
                key={`totaal-uren-${totaalUren}-${getNumberLocale()}`}
                type="text"
                className="hm-input uren-input uren-input-total"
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
            <td className="hm-num">{formatCurrency(totaalBedrag) || '–'}</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

/** The five cost columns of the estimate: what step 1 of the markups is calculated over. */
function DirectCostsCard() {
  const { t } = useTranslation('common');
  const scopedItems = useVariantItems();
  const breakdown = useMemo(() => computeKostprijsBreakdown(scopedItems), [scopedItems]);
  const rows: Array<[string, number]> = [
    [t('wpcalc.colLabor'), breakdown.loon],
    [t('wpcalc.colMaterial'), breakdown.materiaal],
    [t('wpcalc.colEquipment'), breakdown.materieel],
    [t('wpcalc.colProvision'), breakdown.stelpost],
    [t('wpcalc.colSubcontract'), breakdown.onderaanneming],
  ];
  const total = rows.reduce((s, [, v]) => s + v, 0);
  const share = (v: number) => (total > 0 && v !== 0 ? `${formatDecimals((v / total) * 100, 0) || '0'}%` : '');

  return (
    <section className="hm-card">
      <h3 className="hm-card-title">{t('wpcalc.directByType')}</h3>
      <p className="hm-card-hint">{t('wpcalc.directByTypeHint')}</p>
      <table className="hm-table hm-direct-table">
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label} className={value === 0 ? 'hm-muted' : undefined}>
              <td className="hm-nowrap">{label}</td>
              <td className="hm-num hm-base">{share(value)}</td>
              <td className="hm-num">{formatCurrency(value) || '–'}</td>
            </tr>
          ))}
          <tr className="wpcalc-bottom-total">
            <td>{t('wpcalc.headerTotal')}</td>
            <td></td>
            <td className="hm-num">{formatCurrency(total)}</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

const PHASE1_TYPES = ['staart_ak_oa', 'staart_abk', 'staart_garanties', 'staart_wvpm'];
const PHASE2_TYPES = ['staart_risico', 'staart_winst', 'staart_verzekering'];
// Legacy types (ukk/ak/wr) horen ín de excl.-btw-cascade, niet erachter.
const LEGACY_TYPES = ['staart_ukk', 'staart_ak', 'staart_wr'];

type StaartRow =
  | { kind: 'section'; key: string; step: number; label: string }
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
      out.push({ kind: 'subtotal', key: 'direct', label: t('wpcalc.directCosts'), total: kp });

      // Stap 1: over de directe kosten (totaal kolommen)
      const phase1 = PHASE1_TYPES.map(find).filter((i): i is CostItem => !!i);
      if (phase1.length > 0) {
        out.push({ kind: 'section', key: 's1', step: 1, label: t('wpcalc.stepDirect') });
        for (const item of phase1) out.push({ kind: 'pct', key: item.id, item });
        const kostprijs = kp + phase1.reduce((s, i) => s + i.total, 0);
        out.push({ kind: 'subtotal', key: 'costPrice', label: t('wpcalc.costPrice'), total: kostprijs });
      }

      // Stap 2: over de kostprijs, plus de oude opslagtypes en de afronding
      const phase2 = [...PHASE2_TYPES, ...LEGACY_TYPES].map(find).filter((i): i is CostItem => !!i);
      // Afronding hoort ín het excl.-blok (vóór het excl.-subtotaal); het
      // bedrag is invulbaar als vaste sluitpost.
      const afrItem = find('staart_afronding');
      if (phase2.length > 0 || afrItem) {
        out.push({ kind: 'section', key: 's2', step: phase1.length > 0 ? 2 : 1, label: t('wpcalc.stepCostPrice') });
        for (const item of phase2) out.push({ kind: 'pct', key: item.id, item });
        if (afrItem) out.push({ kind: 'rounding', key: afrItem.id, item: afrItem });
      }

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
        const step = out.filter(r => r.kind === 'section').length + 1;
        out.push({ kind: 'section', key: 's3', step, label: t('wpcalc.stepVat') });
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

  const amount = (v: number) => (v !== 0 ? formatCurrency(v) : '');
  const base = (item: CostItem) => {
    const b = item.staartItemBreakdown?.bedrag;
    return b ? t('wpcalc.overAmount', { amount: formatMoneyWhole(b, currency) }) : '';
  };
  const editText = (v: number) => formatNumberForEdit(Math.round(v * 100) / 100);
  const onEnter = (commit: (input: HTMLInputElement) => void) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { commit(e.currentTarget); e.currentTarget.blur(); }
  };

  const pctInput = (item: CostItem) => item.staartPercentage == null ? null : (
    <span className="hm-nowrap">
      <input
        // Taal in de key: na een taalwissel opnieuw tekenen in de
        // nieuwe notatie, anders leest "1,125" (NL) als 1125 (EN).
        key={`pct-${item.id}-${item.staartPercentage}-${getNumberLocale()}`}
        type="text"
        className="hm-input hm-input-pct"
        aria-label={`${plainLabel(item.description)} %`}
        defaultValue={formatNumberForEdit(item.staartPercentage ?? 0) || '0'}
        onBlur={e => handlePercentageChange(item.id, e.target, item.staartPercentage)}
        onKeyDown={onEnter(input => handlePercentageChange(item.id, input, item.staartPercentage))}
      />
      <span className="hm-suffix">%</span>
    </span>
  );

  const renderRow = (r: StaartRow) => {
    switch (r.kind) {
      case 'section':
        return (
          <tr key={r.key} className="hm-section">
            <td colSpan={4}>{r.label}</td>
          </tr>
        );
      case 'subtotal':
        return (
          <tr key={r.key} className="hm-subtotal">
            <td colSpan={3}>{r.label}</td>
            <td className="hm-num">{formatCurrency(r.total)}</td>
          </tr>
        );
      case 'pct':
        return (
          <tr key={r.key}>
            <td>{plainLabel(r.item.description)}</td>
            <td className="hm-num">{pctInput(r.item)}</td>
            <td className="hm-num hm-base">{base(r.item)}</td>
            <td className="hm-num">{amount(r.item.total)}</td>
          </tr>
        );
      case 'rounding': {
        const item = r.item;
        const shown = editText(item.total);
        return (
          <tr key={r.key}>
            <td>{plainLabel(item.description || t('grid:staart.rounding'))}</td>
            <td className="hm-num" colSpan={2}>
              <select
                className="hm-select"
                value={String(items.find(i => i.id === item.id)?.staartAfrondingStap ?? 0)}
                title={t('grid:staart.roundingStepTitle')}
                aria-label={t('grid:staart.roundingStepTitle')}
                onChange={e => {
                  pushHistory(items, t('grid:undo.roundingStep'));
                  updateItem(item.id, 'staartAfrondingStap', parseFloat(e.target.value));
                }}
              >
                <option value="0">{t('grid:staart.roundingNone')}</option>
                <option value="1">{t('grid:staart.roundTo1', { amount: formatMoneyWhole(1, currency) })}</option>
                <option value="10">{t('grid:staart.roundTo10', { amount: formatMoneyWhole(10, currency) })}</option>
                <option value="100">{t('grid:staart.roundTo100', { amount: formatMoneyWhole(100, currency) })}</option>
                <option value="1000">{t('grid:staart.roundTo1000', { amount: formatMoneyWhole(1000, currency) })}</option>
              </select>
            </td>
            <td className="hm-num">
              <input
                key={`afr-${shown}`}
                type="text"
                className="hm-input hm-input-amount"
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
          <tr key={r.key} className="hm-subtotal hm-excl">
            <td colSpan={3}>{t('wpcalc.totalExcl')}</td>
            <td className="hm-num">
              {r.id ? (
                <input
                  key={`eind-${shown}`}
                  type="text"
                  className="hm-input hm-input-amount hm-input-strong"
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
            <tr key={r.key} className="wpcalc-bottom-unavailable hm-muted" aria-disabled="true" title={noReducedRateText}>
              <td>
                <div>{plainLabel(item.description)}</div>
                <div className="hm-note">{noReducedRateText}</div>
              </td>
              <td className="hm-num">–</td>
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
          <tr key={r.key}>
            <td>{plainLabel(item.description)}</td>
            <td className="hm-num">{pctInput(item)}</td>
            <td className="hm-num hm-base">
              <span className="hm-nowrap">
                {t('grid:staart.over')}{' '}
                <input
                  key={`grondslag-${basisStr}`}
                  type="text"
                  className="hm-input hm-input-amount"
                  defaultValue={basisStr}
                  placeholder={t('grid:staart.basePlaceholder')}
                  disabled={markeringActief}
                  title={markeringActief ? t('grid:staart.vatBaseComputedTitle') : t('grid:staart.vatBaseManualTitle')}
                  aria-label={t('grid:staart.basePlaceholder')}
                  onBlur={e => handleGrondslagChange(item.id, e.target.value, basisStr)}
                  onKeyDown={onEnter(input => handleGrondslagChange(item.id, input.value, basisStr))}
                />
              </span>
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
          <tr key={r.key} className={r.bold ? 'hm-subtotal' : undefined}>
            <td>{plainLabel(r.label)}</td>
            <td className="hm-num">{r.percentage != null ? `${r.percentage}%` : ''}</td>
            <td></td>
            <td className="hm-num">{amount(r.total)}</td>
          </tr>
        );
    }
  };

  return (
    <section className="hm-card hm-markups">
      <h3 className="hm-card-title">{t('wpcalc.markups')}</h3>
      <p className="hm-card-hint">{t('wpcalc.markupsHint')}</p>
      {rows.length > 0 ? (
        <table className="hm-table hm-markup-table">
          <colgroup>
            <col />
            <col className="hm-col-pct" />
            <col className="hm-col-base" />
            <col className="hm-col-amount" />
          </colgroup>
          <tbody>{rows.map(renderRow)}</tbody>
        </table>
      ) : (
        <p className="hm-empty">{t('grid:staart.noTailCosts')}</p>
      )}
    </section>
  );
}
