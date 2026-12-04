import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { formatCurrency, formatNumber, formatNumberForEdit, formatDecimals, formatMoneyWhole, getNumberLocale, parseLocaleNumber } from '@/utils/formatting';
import { parseNumericInput } from '@/utils/numericInput';
import { computeBtwLaagDirect, effectiveTarieven } from '@/services/calculation/calculator';
import { useVariantItems } from '@/hooks/useVariantItems';
import { reducedRateUnavailable } from '@/services/project/projectCountry';
import { countryName } from '@/utils/countries';

/**
 * Full-content view for the "Uren & Staart" bottom-nav tab: the hours
 * overview and the staart (tail-cost) cascade side by side.
 */
export function UrenStaartView() {
  return (
    <div className="urenstaart-view">
      <UrenFullScreen />
      <StaartFullScreen />
    </div>
  );
}

function UrenFullScreen() {
  const { t } = useTranslation('common');
  const items = useAppStore((s) => s.items);
  const schedule = useAppStore((s) => s.schedule);
  const updateTarieven = useAppStore((s) => s.updateTarieven);
  const prorateUrenByTariefGroep = useAppStore((s) => s.prorateUrenByTariefGroep);
  const prorateUrenTotal = useAppStore((s) => s.prorateUrenTotal);
  const pushHistory = useAppStore((s) => s.pushHistory);
  // Dezelfde tarieven als waarmee het loon wordt berekend: een lege tabel
  // toont de standaardtarieven, niet 0 (en een nieuw tarief voor A laat B en C staan).
  const eigenTarieven = schedule.tarieven;
  const tarieven = useMemo(() => effectiveTarieven({ tarieven: eigenTarieven }), [eigenTarieven]);
  const scopedItems = useVariantItems();

  const urenData = useMemo(() => {
    const groups: Record<string, { uren: number; tarief: number }> = {};
    for (const item of scopedItems) {
      if (item.rowType !== 'regel') continue;
      const groep = item.tariefGroep || '-';
      if (!groups[groep]) {
        groups[groep] = { uren: 0, tarief: tarieven[groep] || 0 };
      }
      const qty = item.quantity ?? 0;
      const norm = item.normQuantity ?? 0;
      const cap = item.normFactor ?? 1;
      groups[groep].uren += qty * norm / (cap || 1);
    }
    return groups;
  }, [scopedItems, tarieven]);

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

  const entries = Object.entries(urenData).sort(([a], [b]) => a.localeCompare(b));
  const totaalUren = entries.reduce((s, [, v]) => s + v.uren, 0);
  const totaalBedrag = entries.reduce((s, [, v]) => s + v.uren * v.tarief, 0);

  return (
    <div className="wpcalc-fullscreen-panel">
      <h3>{t('wpcalc.hoursOverview')}</h3>
      <table className="wpcalc-bottom-table">
        <thead>
          <tr>
            <th style={{ width: 200 }}>{t('wpcalc.headerType')}</th>
            <th style={{ width: 100, textAlign: 'right' }}>{t('wpcalc.headerHours')}</th>
            <th style={{ width: 100, textAlign: 'right' }}>{t('wpcalc.headerRate')}</th>
            <th style={{ width: 120, textAlign: 'right' }}>{t('wpcalc.headerTotal')}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([groep, val]) => (
            <tr key={groep}>
              <td>{t('wpcalc.rateGroup')} {groep}</td>
              <td style={{ textAlign: 'right' }}>
                {groep !== '-' ? (
                  <input
                    key={`uren-${groep}-${val.uren}-${getNumberLocale()}`}
                    type="text"
                    className="uren-input"
                    defaultValue={formatNumber(val.uren)}
                    title={t('grid:staart.groupHoursTitle')}
                    onBlur={(e) => handleUrenChange(groep, e.target.value, val.uren)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        handleUrenChange(groep, e.currentTarget.value, val.uren);
                        e.currentTarget.blur();
                      }
                    }}
                    style={{
                      width: 80,
                      textAlign: 'right',
                      border: '1px solid var(--theme-border)',
                      borderRadius: 3,
                      padding: '1px 4px',
                      background: 'var(--theme-bg)',
                      color: 'var(--theme-editable-text, var(--theme-text))',
                      fontSize: 'inherit',
                      fontFamily: 'inherit',
                    }}
                  />
                ) : (
                  formatNumber(val.uren)
                )}
              </td>
              <td style={{ textAlign: 'right' }}>
                {groep !== '-' ? (
                  <input
                    type="text"
                    key={`tarief-${groep}-${val.tarief}-${getNumberLocale()}`}
                    className="tarief-input"
                    defaultValue={formatDecimals(val.tarief, 2) || '0'}
                    onBlur={(e) => handleTariefChange(groep, e.target.value, (formatDecimals(val.tarief, 2) || '0'))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        handleTariefChange(groep, e.currentTarget.value, (formatDecimals(val.tarief, 2) || '0'));
                        e.currentTarget.blur();
                      }
                    }}
                    style={{
                      width: 80,
                      textAlign: 'right',
                      border: '1px solid var(--theme-border)',
                      borderRadius: 3,
                      padding: '1px 4px',
                      background: 'var(--theme-bg)',
                      color: 'var(--theme-editable-text, var(--theme-text))',
                      fontSize: 'inherit',
                      fontFamily: 'inherit',
                    }}
                  />
                ) : (
                  formatCurrency(val.tarief)
                )}
              </td>
              <td style={{ textAlign: 'right' }}>{formatCurrency(val.uren * val.tarief)}</td>
            </tr>
          ))}
          <tr className="wpcalc-bottom-total">
            <td>{t('wpcalc.headerTotal')}</td>
            <td style={{ textAlign: 'right' }}>
              <input
                key={`totaal-uren-${totaalUren}-${getNumberLocale()}`}
                type="text"
                className="uren-input uren-input-total"
                defaultValue={formatNumber(totaalUren)}
                title={t('grid:staart.totalHoursTitle')}
                onBlur={(e) => handleTotaalUrenChange(e.target.value, totaalUren)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleTotaalUrenChange(e.currentTarget.value, totaalUren);
                    e.currentTarget.blur();
                  }
                }}
                style={{
                  width: 80,
                  textAlign: 'right',
                  border: '1px solid var(--theme-border)',
                  borderRadius: 3,
                  padding: '1px 4px',
                  background: 'var(--theme-bg)',
                  color: 'var(--theme-editable-text, var(--theme-text))',
                  fontSize: 'inherit',
                  fontFamily: 'inherit',
                  fontWeight: 'bold',
                }}
              />
            </td>
            <td></td>
            <td style={{ textAlign: 'right' }}>{formatCurrency(totaalBedrag)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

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
  // Build staart display from staart_* items in the items array
  const { staartRows } = useMemo(() => {
    const staartItems = scopedItems.filter(i => i.rowType.startsWith('staart_'));
    const kp = scopedItems
      .filter(i => i.parentId === null && !i.rowType.startsWith('staart_'))
      .reduce((s, i) => s + i.total, 0);

    // If we have staart_* items, build rows from them
    if (staartItems.length > 0) {
      const rows: Array<{ id: string; label: string; percentage: number | null; total: number; rowType: string; isBold: boolean }> = [];

      // Totaal kolommen header
      rows.push({ id: '', label: t('grid:staart.totalColumns'), percentage: null, total: kp, rowType: '', isBold: true });

      // Phase 1: over totaal kolommen
      const phase1Types = ['staart_ak_oa', 'staart_abk', 'staart_garanties', 'staart_wvpm'];
      for (const rt of phase1Types) {
        const item = staartItems.find(i => i.rowType === rt);
        if (item) rows.push({ id: item.id, label: item.description, percentage: item.staartPercentage, total: item.total, rowType: rt, isBold: false });
      }

      // Kostprijs subtotaal
      const kostprijsBouw1 = kp + staartItems.filter(i => phase1Types.includes(i.rowType)).reduce((s, i) => s + i.total, 0);
      rows.push({ id: '', label: t('grid:staart.totalCostPrice'), percentage: null, total: kostprijsBouw1, rowType: '', isBold: true });

      // Phase 2: over kostprijs
      const phase2Types = ['staart_risico', 'staart_winst', 'staart_verzekering'];
      for (const rt of phase2Types) {
        const item = staartItems.find(i => i.rowType === rt);
        if (item) rows.push({ id: item.id, label: item.description, percentage: item.staartPercentage, total: item.total, rowType: rt, isBold: false });
      }

      // Legacy types (ukk/ak/wr) horen ín de excl.-btw-cascade, niet erachter
      const legacyTypes = ['staart_ukk', 'staart_ak', 'staart_wr'];
      for (const rt of legacyTypes) {
        const item = staartItems.find(i => i.rowType === rt);
        if (item) rows.push({ id: item.id, label: item.description, percentage: item.staartPercentage, total: item.total, rowType: rt, isBold: false });
      }

      // Afronding hoort ín het excl.-blok (vóór het excl.-subtotaal); het
      // bedrag is invulbaar als vaste sluitpost.
      const afrItem = staartItems.find(i => i.rowType === 'staart_afronding');
      if (afrItem) rows.push({ id: afrItem.id, label: afrItem.description || t('grid:staart.rounding'), percentage: null, total: afrItem.total, rowType: 'staart_afronding', isBold: false });

      // Totaal excl. btw = kostprijs + opslagen + afronding. Dit is hét
      // invulbare eindbedrag: typ het gewenste bedrag (excl. btw, incl.
      // opslagen) en de afronding wordt automatisch het verschil.
      const aanneemsomExcl = kostprijsBouw1 + staartItems
        .filter(i => phase2Types.includes(i.rowType) || legacyTypes.includes(i.rowType))
        .reduce((s, i) => s + i.total, 0) + (afrItem?.total ?? 0);
      rows.push({ id: afrItem?.id ?? '', label: t('grid:staart.totalExclVatInclMarkups'), percentage: null, total: aanneemsomExcl, rowType: 'excl_doel', isBold: true });

      // BTW (over het afgeronde excl-bedrag): laag tarief over de ingevulde
      // grondslag, hoog tarief over de rest.
      const btwLaagItem = staartItems.find(i => i.rowType === 'staart_btw_laag');
      if (btwLaagItem) rows.push({ id: btwLaagItem.id, label: btwLaagItem.description, percentage: btwLaagItem.staartPercentage, total: btwLaagItem.total, rowType: 'staart_btw_laag', isBold: false });
      const btwItem = staartItems.find(i => i.rowType === 'staart_btw');
      if (btwItem) rows.push({ id: btwItem.id, label: btwItem.description, percentage: btwItem.staartPercentage, total: btwItem.total, rowType: 'staart_btw', isBold: false });

      // Eindtotaal incl. btw (alleen tonen als er een btw-regel is)
      if (btwItem || btwLaagItem) {
        rows.push({ id: '', label: t('grid:staart.totalInclVat'), percentage: null, total: aanneemsomExcl + (btwItem?.total ?? 0) + (btwLaagItem?.total ?? 0), rowType: '', isBold: true });
      }

      return { staartRows: rows, kostprijs: kp, aanneemsom: aanneemsomExcl };
    }

    // Fallback: use schedule.staartRows if available (from WpCalc import)
    if (schedule.staartRows && schedule.staartRows.length > 0) {
      return {
        staartRows: schedule.staartRows.map(r => ({
          id: '', label: r.label, percentage: r.percentage, total: r.totaal ?? 0,
          rowType: '', isBold: [32, 4, 64, 128].includes(r.itemtype),
        })),
        kostprijs: kp, aanneemsom: kp,
      };
    }

    return { staartRows: [{ id: '', label: t('grid:staart.noTailCosts'), percentage: null, total: 0, rowType: '', isBold: false }], kostprijs: kp, aanneemsom: kp };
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

  return (
    <div className="wpcalc-fullscreen-panel">
      <h3>{t('wpcalc.tailCosts')}</h3>
      <table className="wpcalc-bottom-table">
        <thead>
          <tr>
            <th style={{ textAlign: 'left' }}>{t('wpcalc.colDescription')}</th>
            <th style={{ textAlign: 'right' }}>%</th>
            <th style={{ textAlign: 'right' }}>{t('wpcalc.colTotal')}</th>
          </tr>
        </thead>
        <tbody>
          {staartRows.map((r, i) => (
            noReducedRate && r.rowType === 'staart_btw_laag' ? (
              <tr key={i} className="wpcalc-bottom-unavailable" aria-disabled="true" title={noReducedRateText} style={{ color: 'var(--theme-text-secondary)' }}>
                <td>
                  <div>{r.label}</div>
                  <div style={{ fontSize: 10 }}>{noReducedRateText}</div>
                </td>
                <td style={{ textAlign: 'right' }}>-</td>
                {/* Rows still marked low pay the standard rate here: show that part, so the VAT rows add up. */}
                <td style={{ textAlign: 'right' }}>{r.total !== 0 ? formatCurrency(r.total) : ''}</td>
              </tr>
            ) : (
            <tr key={i} className={r.isBold ? 'wpcalc-bottom-total' : ''}>
              <td>{r.label}</td>
              <td style={{ textAlign: 'right' }}>
                {r.id && r.percentage != null ? (
                  <input
                    // Taal in de key: na een taalwissel opnieuw tekenen in de
                    // nieuwe notatie, anders leest "1,125" (NL) als 1125 (EN).
                    key={`pct-${r.id}-${r.percentage}-${getNumberLocale()}`}
                    type="text"
                    defaultValue={formatNumberForEdit(r.percentage) || '0'}
                    onBlur={e => handlePercentageChange(r.id, e.target, r.percentage)}
                    onKeyDown={e => { if (e.key === 'Enter') { handlePercentageChange(r.id, e.target as HTMLInputElement, r.percentage); (e.target as HTMLInputElement).blur(); } }}
                    style={{ width: 50, textAlign: 'right', border: '1px solid var(--theme-border)', borderRadius: 3, padding: '1px 4px', background: 'var(--theme-bg)', color: 'var(--theme-editable-text, var(--theme-text))', fontSize: 'inherit', fontFamily: 'inherit' }}
                  />
                ) : (
                  r.percentage != null ? `${r.percentage}%` : ''
                )}
              </td>
              <td style={{ textAlign: 'right' }}>
                {r.rowType === 'staart_afronding' && r.id ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <select
                      value={String(items.find(i => i.id === r.id)?.staartAfrondingStap ?? 0)}
                      title={t('grid:staart.roundingStepTitle')}
                      onChange={e => {
                        pushHistory(items, t('grid:undo.roundingStep'));
                        updateItem(r.id, 'staartAfrondingStap', parseFloat(e.target.value));
                      }}
                      style={{ border: '1px solid var(--theme-border)', borderRadius: 3, padding: '1px 2px', background: 'var(--theme-bg)', color: 'var(--theme-text)', fontSize: 10, fontFamily: 'inherit' }}
                    >
                      <option value="0">{t('grid:staart.roundingNone')}</option>
                      <option value="1">{t('grid:staart.roundTo1', { amount: formatMoneyWhole(1, currency) })}</option>
                      <option value="10">{t('grid:staart.roundTo10', { amount: formatMoneyWhole(10, currency) })}</option>
                      <option value="100">{t('grid:staart.roundTo100', { amount: formatMoneyWhole(100, currency) })}</option>
                      <option value="1000">{t('grid:staart.roundTo1000', { amount: formatMoneyWhole(1000, currency) })}</option>
                    </select>
                    <input
                      key={`afr-${formatNumberForEdit(Math.round(r.total * 100) / 100)}`}
                      type="text"
                      defaultValue={formatNumberForEdit(Math.round(r.total * 100) / 100)}
                      placeholder={t('grid:staart.autoPlaceholder')}
                      title={t('grid:staart.roundingAmountTitle')}
                      onBlur={e => handleAfrondingChange(r.id, e.target.value, formatNumberForEdit(Math.round(r.total * 100) / 100))}
                      onKeyDown={e => { if (e.key === 'Enter') { handleAfrondingChange(r.id, (e.target as HTMLInputElement).value, formatNumberForEdit(Math.round(r.total * 100) / 100)); (e.target as HTMLInputElement).blur(); } }}
                      style={{ width: 80, textAlign: 'right', border: '1px solid var(--theme-border)', borderRadius: 3, padding: '1px 4px', background: 'var(--theme-bg)', color: 'var(--theme-editable-text, var(--theme-text))', fontSize: 'inherit', fontFamily: 'inherit' }}
                    />
                  </span>
                ) : r.rowType === 'staart_btw_laag' && r.id ? (() => {
                  const laagItem = items.find(i => i.id === r.id);
                  // Per-onderdeel markering (btwTarief) actief? Dan is de
                  // grondslag berekend en niet handmatig aanpasbaar.
                  const markeringActief = computeBtwLaagDirect(items) > 0;
                  const berekend = laagItem?.staartItemBreakdown?.bedrag ?? 0;
                  const basisStr = markeringActief
                    ? formatNumberForEdit(Math.round(berekend * 100) / 100)
                    : (laagItem?.staartBtwBasis != null && laagItem.staartBtwBasis !== 0
                        ? formatNumberForEdit(Math.round(laagItem.staartBtwBasis * 100) / 100)
                        : '');
                  return (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 10, color: 'var(--theme-text-muted, var(--theme-text))' }}>{t('grid:staart.over')}</span>
                      <input
                        key={`grondslag-${basisStr}`}
                        type="text"
                        defaultValue={basisStr}
                        placeholder={t('grid:staart.basePlaceholder')}
                        disabled={markeringActief}
                        title={markeringActief
                          ? t('grid:staart.vatBaseComputedTitle')
                          : t('grid:staart.vatBaseManualTitle')}
                        onBlur={e => handleGrondslagChange(r.id, e.target.value, basisStr)}
                        onKeyDown={e => { if (e.key === 'Enter') { handleGrondslagChange(r.id, (e.target as HTMLInputElement).value, basisStr); (e.target as HTMLInputElement).blur(); } }}
                        style={{ width: 80, textAlign: 'right', border: '1px solid var(--theme-border)', borderRadius: 3, padding: '1px 4px', background: 'var(--theme-bg)', color: 'var(--theme-editable-text, var(--theme-text))', fontSize: 'inherit', fontFamily: 'inherit', opacity: markeringActief ? 0.7 : 1 }}
                      />
                      <span style={{ minWidth: 70, display: 'inline-block', textAlign: 'right' }}>{r.total !== 0 ? formatCurrency(r.total) : ''}</span>
                    </span>
                  );
                })() : r.rowType === 'excl_doel' && r.id ? (
                  <input
                    key={`eind-${formatNumberForEdit(Math.round(r.total * 100) / 100)}`}
                    type="text"
                    defaultValue={formatNumberForEdit(Math.round(r.total * 100) / 100)}
                    title={t('grid:staart.finalAmountTitle')}
                    onBlur={e => handleEindbedragChange(r.id, e.target.value, formatNumberForEdit(Math.round(r.total * 100) / 100))}
                    onKeyDown={e => { if (e.key === 'Enter') { handleEindbedragChange(r.id, (e.target as HTMLInputElement).value, formatNumberForEdit(Math.round(r.total * 100) / 100)); (e.target as HTMLInputElement).blur(); } }}
                    style={{ width: 90, textAlign: 'right', fontWeight: 700, border: '1px solid var(--theme-border)', borderRadius: 3, padding: '1px 4px', background: 'var(--theme-bg)', color: 'var(--theme-editable-text, var(--theme-text))', fontSize: 'inherit', fontFamily: 'inherit' }}
                  />
                ) : (
                  r.total !== 0 ? formatCurrency(r.total) : ''
                )}
              </td>
            </tr>
            )
          ))}
        </tbody>
      </table>
    </div>
  );
}
