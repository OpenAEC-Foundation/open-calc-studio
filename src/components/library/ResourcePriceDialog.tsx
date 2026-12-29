import '../panels/panels.css';
import './ResourcePriceDialog.css';
import { useDeferredValue, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { runCommand } from '@/commands/buttons';
import Modal from '@/components/common/Modal';
import { formatUnit } from '@/i18n/formatUnit';
import { uiText } from '@/i18n/uiText';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { variantItems } from '@/services/grid/variantScope';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { outsideList, planResourcePrices, pricedResources, type ResourcePriceChange } from '@/services/pricing/resourcePrices';
import { patchedItems, scaledPrices } from '@/state/slices/costItemsSlice';
import { useAppStore } from '@/state/appStore';
import { currencyDigits, decimalSeparator, formatCurrencyKeepZero, formatDecimals, formatMoneyKeepZero, formatNumber } from '@/utils/formatting';
import { parseNumericInput } from '@/utils/numericInput';
import { Banner } from './Banner';

/** Bij een langere lijst begint het typen in het filterveld, anders bij de eerste prijs. */
const FILTER_FROM = 10;
const PAGE = 100;

/** Getypte prijzen houden tot vier decimalen: kleine materialen kosten soms minder dan een cent. */
const typedPrice = (text: string): number | null => {
  const value = parseNumericInput(text);
  return value === null ? null : Math.round(value * 10000) / 10000;
};

/** Een berekende prijs als getypte tekst: zonder scheiding van duizendtallen. */
const priceText = (price: number, digits: number): string => {
  const [whole, decimals = ''] = String(Math.round(price * 10000) / 10000).split('.');
  const padded = decimals.padEnd(digits, '0');
  return padded ? `${whole}${decimalSeparator()}${padded}` : whole;
};

const signedPercent = (value: number): string => `${value > 0 ? '+' : ''}${formatDecimals(value, 0, 1) || 0}%`;

const readList = () => {
  const { items, schedule } = useAppStore.getState();
  return pricedResources(items, schedule);
};

/** Enter gaat naar de prijs eronder, zoals in een rekenblad. */
function nextPrice(e: KeyboardEvent<HTMLInputElement>): void {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const next = e.currentTarget.closest('tr')?.nextElementSibling?.querySelector<HTMLInputElement>('.rp-new-price');
  next?.focus();
  next?.select();
}

/** De prijs van een middel één keer wijzigen voor de hele begroting (#292). */
export function ResourcePriceDialog() {
  const { t } = useTranslation();
  const items = useAppStore((s) => s.items);
  const schedule = useAppStore((s) => s.schedule);
  const documentId = useAppStore((s) => s.activeDocumentId);
  const closeDialog = useAppStore((s) => s.closeDialog);
  const [openedFor] = useState(documentId);
  // De lijst zoals hij getoond is: Toepassen wijzigt alleen regels die nog zo zijn.
  const [{ resources }, setList] = useState(readList);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [percent, setPercent] = useState('');
  const [wages, setWages] = useState(true);
  const [filter, setFilter] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [message, setMessage] = useState('');

  // Een assistent kan een andere begroting naar voren halen; deze lijst hoort daar niet bij.
  useEffect(() => { if (documentId !== openedFor) closeDialog(); }, [documentId, openedFor, closeDialog]);

  const currency = schedule.currency;
  const showPrice = (price: number | null) => price === null ? '—' : formatDecimals(price, currencyDigits(currency), 6) || formatCurrencyKeepZero(0, currency);
  const invalid = (id: string) => !!typed[id]?.trim() && typedPrice(typed[id]) === null;
  const pct = percent.trim() ? parseNumericInput(percent) : 0;
  const badPct = pct === null || pct <= -100;
  const factor = badPct ? 1 : 1 + pct / 100;
  /** Wat iemand zelf typt gaat voor het percentage. */
  const newPrice = (id: string, price: number | null) =>
    typed[id] ?? (price && factor !== 1 ? priceText(price * factor, currencyDigits(currency)) : '');

  const changes = useMemo<ResourcePriceChange[]>(() => resources.flatMap(({ id, price, rowIds }) => {
    const next = typedPrice(newPrice(id, price));
    return next === null || next === price ? [] : [{ id, price: next, rowIds }];
  }), [resources, typed, factor, currency]);
  const hasInvalid = badPct || resources.some(({ id }) => invalid(id));

  // Wat niet in de lijst staat, maar wel met het percentage meegaat.
  const wageLines = useMemo(() => variantItems(items, schedule).filter(({ rowType, tariefGroep, laborPrice, labourRate }) =>
    rowType === 'regel' && !!(tariefGroep || laborPrice || labourRate)).length, [items, schedule]);
  const pricedItems = useMemo(() => variantItems(items, schedule).filter(({ rowType, normUnitPrice }) =>
    rowType !== 'regel' && !rowType.startsWith('staart_') && !!normUnitPrice).length, [items, schedule]);

  // Alle bedragen opnieuw rekenen duurt bij een grote begroting langer dan een toetsaanslag.
  const previewed = useDeferredValue(changes);
  const previewFactor = useDeferredValue(factor);
  const before = useMemo(() => estimateTotals(variantCalculatedItems(items, schedule)).excl, [items, schedule]);
  const preview = useMemo(() => {
    const { patches } = planResourcePrices(items, schedule, previewed);
    let next = patches.length ? patchedItems({ items, schedule }, patches) ?? items : items;
    let nextSchedule = schedule;
    if (previewFactor !== 1) {
      const scaled = scaledPrices({ items: next, schedule }, previewFactor, outsideList(items, schedule, wages));
      next = scaled.items;
      nextSchedule = { ...schedule, tarieven: scaled.tarieven };
    }
    if (next === items) return { lines: 0, total: before };
    const old = new Map(variantItems(items, schedule).map((item) => [item.id, item]));
    const lines = variantItems(next, nextSchedule).filter(({ id, rowType, normUnitPrice, laborPrice }) => {
      const was = old.get(id);
      return rowType === 'regel' && !!was && ((was.normUnitPrice ?? 0) !== (normUnitPrice ?? 0) || (was.laborPrice ?? 0) !== (laborPrice ?? 0));
    }).length;
    return { lines, total: estimateTotals(variantCalculatedItems(next, nextSchedule)).excl };
  }, [items, schedule, previewed, before, previewFactor, wages]);
  const difference = preview.total - before;

  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = resources.filter(({ code, description }) => {
    const text = `${code} ${description}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });

  /** Hoeveel een prijs verandert, in procenten; leeg als hij gelijk blijft of er geen oude prijs is. */
  const priceChange = (id: string, price: number | null): string => {
    const next = typedPrice(newPrice(id, price));
    return next === null || !price || next === price ? '' : signedPercent((next / price - 1) * 100);
  };

  const canApply = (changes.length > 0 || preview.lines > 0) && !hasInvalid;
  async function apply() {
    const now = useAppStore.getState();
    if (now.activeDocumentId !== openedFor || !canApply) return;
    const { patches, skippedRowIds } = planResourcePrices(now.items, now.schedule, changes);
    const others = factor === 1 ? {} : { otherPricesFactor: factor, wages };
    if ((patches.length || factor !== 1) && await runCommand('resourcePrice.set', { ...(changes.length ? { changes } : {}), ...others }, t('ribbon:home.resourcePrices')) === undefined) return;
    if (!skippedRowIds.length) { closeDialog(); return; }
    setList(readList());
    setTyped({});
    setPercent('');
    setMessage(t('dialogs:resourcePrices.skipped', { changed: patches.length, skipped: skippedRowIds.length }));
  }

  const longList = resources.length > FILTER_FROM;
  const outside = [
    { label: t('grid:columns.labour'), lines: wageLines, follows: wages },
    { label: t('dialogs:bc3Review.posts'), lines: pricedItems, follows: true },
  ].filter(({ lines }) => lines > 0);
  // Zonder middelen kan een percentage nog wel over de lonen of prijzen op posten gaan.
  if (!resources.length && !outside.length) {
    return <Modal open onClose={closeDialog} title={t('ribbon:home.resourcePrices')} className="resource-price-dialog rp-empty" helpTopic="price-libraries">
      <p className="rp-none">{t('common:noResourcesFound')}</p>
      <div className="modal-footer"><button type="button" className="modal-btn modal-btn-primary" onClick={closeDialog}>{t('common:close')}</button></div>
    </Modal>;
  }
  return <Modal open onClose={closeDialog} title={t('ribbon:home.resourcePrices')} className="resource-price-dialog" helpTopic="price-libraries">
    <div className="rp-body">
      {message && <Banner kind="warn" role="alert" onClose={() => setMessage('')}>{message}</Banner>}
      <div className="rp-tools">
        <input type="search" autoFocus={longList} value={filter} aria-label={t('dialogs:resourcePrices.filter')} placeholder={t('dialogs:resourcePrices.filter')}
          onChange={(e) => { setFilter(e.target.value); setLimit(PAGE); }} />
        <label className="rp-percent">{t('dialogs:resourcePrices.allPrices')}
          <input type="text" inputMode="decimal" placeholder="0" value={percent} aria-invalid={badPct || undefined} onChange={(e) => setPercent(e.target.value)} />%
        </label>
        {wageLines > 0 && <label><input type="checkbox" checked={wages} onChange={(e) => setWages(e.target.checked)} />{t('dialogs:resourcePrices.wages')}</label>}
      </div>

      {shown.length === 0 ? resources.length > 0 && <p className="rp-none">{t('common:noResourcesFound')}</p> : <>
        <table>
          <thead><tr>
            <th className="rp-code">{t('common:code')}</th><th>{t('common:description')}</th><th>{t('common:unit')}</th>
            <th className="num">{t('dialogs:resourcePrices.lines')}</th><th className="num">{t('dialogs:resourcePrices.totalQuantity')}</th>
            <th className="num">{t('common:price')}</th><th className="num">{t('dialogs:resourcePrices.newPrice')}</th><th className="num">{t('common:review.columns.difference')}</th>
          </tr></thead>
          <tbody>{shown.slice(0, limit).map(({ id, code, description, unit, price, quantity, rowIds }, index) => (
            <tr key={id}>
              <td className="rp-code">{code}</td>
              <td className="rp-text" title={description}>{description}</td>
              <td>{formatUnit(unit, t)}</td>
              <td className="num">{rowIds.length}</td>
              <td className="num">{formatNumber(quantity)}</td>
              <td className={newPrice(id, price).trim() ? 'num rp-old' : 'num'}>{showPrice(price)}</td>
              <td className="num">
                <input type="text" inputMode="decimal" className={typed[id]?.trim() ? 'rp-new-price rp-own' : 'rp-new-price'} autoFocus={!longList && index === 0}
                  aria-label={`${t('dialogs:resourcePrices.newPrice')}: ${description || code} (${showPrice(price)})`}
                  aria-invalid={invalid(id) || undefined} title={invalid(id) ? t('common:mobile.invalidNumber') : undefined}
                  placeholder={showPrice(price)} value={newPrice(id, price)} onChange={(e) => { const { value } = e.target; setTyped((old) => ({ ...old, [id]: value })); }}
                  onKeyDown={nextPrice}
                  // Leeg gemaakt: de prijs volgt weer het percentage.
                  onBlur={() => { if (typed[id] !== undefined && !typed[id].trim()) setTyped(({ [id]: _empty, ...rest }) => rest); }} />
              </td>
              <td className={typed[id]?.trim() ? 'num rp-change rp-own' : 'num rp-change'}>{priceChange(id, price)}</td>
            </tr>
          ))}</tbody>
          <tfoot>{outside.map(({ label, lines, follows }) => (
            <tr key={label} className="rp-outside">
              <td className="rp-code" />
              <td colSpan={2}>{label}</td>
              <td className="num">{lines}</td>
              <td colSpan={3} />
              <td className="num rp-change">{follows && factor !== 1 && signedPercent((factor - 1) * 100)}</td>
            </tr>
          ))}<tr>
            <td className="rp-code" />
            <td colSpan={4}>{t('common:totalExclVat')}</td>
            <td className={preview.total === before ? 'num' : 'num rp-old'}>{formatMoneyKeepZero(before, currency)}</td>
            <td className="num rp-new-total">{preview.total !== before && formatMoneyKeepZero(preview.total, currency)}</td>
            <td className="num rp-change">{preview.total !== before && before > 0 && signedPercent(difference / before * 100)}</td>
          </tr></tfoot>
        </table>
        {shown.length > limit && <button type="button" className="rp-more" onClick={() => setLimit((value) => value + PAGE)}>{uiText('revisions.more', 'Show more')}</button>}
      </>}
    </div>

    <div className="modal-footer">
      <div className="rp-foot" role="status">
        {preview.total !== before && <strong>{difference > 0 ? '+' : ''}{formatMoneyKeepZero(difference, currency)}</strong>}
        {hasInvalid ? <span>{t('common:mobile.invalidNumber')}</span>
          : preview.lines > 0 && <span title={schedule.branchesEnabled ? t('dialogs:resourcePrices.variants') : undefined}>{t('dialogs:resourcePrices.changing', { n: preview.lines })}</span>}
      </div>
      <button type="button" className="modal-btn modal-btn-secondary" onClick={closeDialog}>{t('common:cancel')}</button>
      <button type="button" className="modal-btn modal-btn-primary" disabled={!canApply} onClick={() => void apply()}>{t('common:apply')}</button>
    </div>
  </Modal>;
}
