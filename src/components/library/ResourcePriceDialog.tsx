import '@/components/common/SafeguardDialogs.css';
import '../panels/panels.css';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { runCommand } from '@/commands/buttons';
import { HelpLink } from '@/components/common/HelpLink';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { formatUnit } from '@/i18n/formatUnit';
import { uiText } from '@/i18n/uiText';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { planResourcePrices, pricedResources, type ResourcePriceChange } from '@/services/pricing/resourcePrices';
import { patchedItems } from '@/state/slices/costItemsSlice';
import { useAppStore } from '@/state/appStore';
import { currencyDigits, formatCurrencyKeepZero, formatDecimals, formatMoneyKeepZero, formatNumber } from '@/utils/formatting';
import { parseNumericInput } from '@/utils/numericInput';
import { Banner } from './Banner';

/** Vanaf zoveel middelen staat er een filterveld. */
const FILTER_FROM = 10;
const PAGE = 100;

/** Getypte prijzen houden tot vier decimalen: kleine materialen kosten soms minder dan een cent. */
const typedPrice = (text: string): number | null => {
  const value = parseNumericInput(text);
  return value === null ? null : Math.round(value * 10000) / 10000;
};

const readList = () => {
  const { items, schedule } = useAppStore.getState();
  return pricedResources(items, schedule);
};

/** De prijs van een middel één keer wijzigen voor de hele begroting (#292). */
export function ResourcePriceDialog() {
  const { t } = useTranslation();
  const items = useAppStore((s) => s.items);
  const schedule = useAppStore((s) => s.schedule);
  const documentId = useAppStore((s) => s.activeDocumentId);
  const closeDialog = useAppStore((s) => s.closeDialog);
  const [openedFor] = useState(documentId);
  // De lijst zoals hij getoond is: Toepassen wijzigt alleen regels die nog zo zijn.
  const [{ resources, wageLines }, setList] = useState(readList);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [message, setMessage] = useState('');
  const dialog = useRef<HTMLElement>(null);
  useDialogFocus(dialog, true, closeDialog);

  // Een assistent kan een andere begroting naar voren halen; deze lijst hoort daar niet bij.
  useEffect(() => { if (documentId !== openedFor) closeDialog(); }, [documentId, openedFor, closeDialog]);

  const currency = schedule.currency;
  const showPrice = (price: number | null) => price === null ? '—' : formatDecimals(price, currencyDigits(currency), 6) || formatCurrencyKeepZero(0, currency);
  const invalid = (id: string) => !!typed[id]?.trim() && typedPrice(typed[id]) === null;

  const changes = useMemo<ResourcePriceChange[]>(() => resources.flatMap(({ id, price, rowIds }) => {
    const next = typedPrice(typed[id] ?? '');
    return next === null || next === price ? [] : [{ id, price: next, rowIds }];
  }), [resources, typed]);
  const hasInvalid = resources.some(({ id }) => invalid(id));

  // Alle bedragen opnieuw rekenen duurt bij een grote begroting langer dan een toetsaanslag.
  const previewed = useDeferredValue(changes);
  const before = useMemo(() => estimateTotals(variantCalculatedItems(items, schedule)).excl, [items, schedule]);
  const preview = useMemo(() => {
    const { patches } = planResourcePrices(items, schedule, previewed);
    const next = patches.length ? patchedItems({ items, schedule }, patches) : null;
    return { lines: patches.length, total: next ? estimateTotals(variantCalculatedItems(next, schedule)).excl : before };
  }, [items, schedule, previewed, before]);
  const difference = preview.total - before;

  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = resources.filter(({ code, description }) => {
    const text = `${code} ${description}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });

  async function apply() {
    const now = useAppStore.getState();
    if (now.activeDocumentId !== openedFor || !changes.length || hasInvalid) return;
    const { patches, skippedRowIds } = planResourcePrices(now.items, now.schedule, changes);
    if (patches.length && await runCommand('resourcePrice.set', { changes }, t('ribbon:home.resourcePrices')) === undefined) return;
    if (!skippedRowIds.length) { closeDialog(); return; }
    setList(readList());
    setTyped({});
    setMessage(t('dialogs:resourcePrices.skipped', { changed: patches.length, skipped: skippedRowIds.length }));
  }

  const showFilter = resources.length > FILTER_FROM;
  const closeText = uiText('close', 'Close');
  return <div className="resource-picker-overlay"><section ref={dialog} tabIndex={-1} className="resource-picker safeguard-dialog price-update-dialog resource-price-dialog" data-help-topic="price-libraries" role="dialog" aria-modal="true" aria-labelledby="resource-price-title">
    <div className="resource-picker-header">
      <h2 id="resource-price-title">{t('ribbon:home.resourcePrices')}</h2>
      <HelpLink topicId="price-libraries" />
      <button type="button" className="resource-picker-close" aria-label={closeText} title={closeText} onClick={closeDialog}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M12.78 4.28a.75.75 0 00-1.06-1.06L8 6.94 4.28 3.22a.75.75 0 00-1.06 1.06L6.94 8l-3.72 3.72a.75.75 0 101.06 1.06L8 9.06l3.72 3.72a.75.75 0 101.06-1.06L9.06 8l3.72-3.72z" /></svg>
      </button>
    </div>

    <div className="pu-body">
      {message && <Banner kind="warn" role="alert" onClose={() => setMessage('')}>{message}</Banner>}
      <p className="pu-intro">{t('dialogs:resourcePrices.intro')}</p>
      {schedule.branchesEnabled && <p className="pu-intro">{t('dialogs:resourcePrices.variants')}</p>}
      {showFilter && <input type="search" autoFocus value={filter} aria-label={t('dialogs:resourcePrices.filter')} placeholder={t('dialogs:resourcePrices.filter')}
        onChange={(e) => { setFilter(e.target.value); setLimit(PAGE); }} />}

      {shown.length === 0 ? <p className="pu-intro">{t('common:noResourcesFound')}</p> : <div className="pu-table-wrap">
        <table className="pu-table">
          <thead><tr>
            <th>{t('common:code')}</th><th>{t('common:description')}</th><th>{t('common:unit')}</th>
            <th className="num">{t('dialogs:resourcePrices.lines')}</th><th className="num">{t('dialogs:resourcePrices.totalQuantity')}</th>
            <th className="num">{t('common:price')}</th><th className="num">{t('dialogs:resourcePrices.newPrice')}</th>
          </tr></thead>
          <tbody>{shown.slice(0, limit).map(({ id, code, description, unit, price, quantity, rowIds }, index) => (
            <tr key={id}>
              <td>{code}</td>
              <td title={description}>{description}</td>
              <td>{formatUnit(unit, t)}</td>
              <td className="num">{rowIds.length}</td>
              <td className="num">{formatNumber(quantity)}</td>
              <td className="num">{showPrice(price)}</td>
              <td className="num">
                <input type="text" inputMode="decimal" className="rp-new-price" autoFocus={!showFilter && index === 0}
                  aria-label={`${t('dialogs:resourcePrices.newPrice')}: ${description || code} (${showPrice(price)})`}
                  aria-invalid={invalid(id) || undefined} title={invalid(id) ? t('common:mobile.invalidNumber') : undefined}
                  value={typed[id] ?? ''} onChange={(e) => { const { value } = e.target; setTyped((old) => ({ ...old, [id]: value })); }} />
              </td>
            </tr>
          ))}</tbody>
        </table>
        {shown.length > limit && <button type="button" className="rp-link-btn pu-more" onClick={() => setLimit((value) => value + PAGE)}>{uiText('revisions.more', 'Show more')}</button>}
      </div>}
      {wageLines > 0 && <p className="pu-intro">{t('dialogs:resourcePrices.wageLines', { n: wageLines })}</p>}
    </div>

    <div className="resource-picker-footer">
      <div className="rp-footer-info" role="status">
        <div className="rp-total">{t('common:totalExclVat')}: {formatMoneyKeepZero(before, currency)}{preview.lines > 0 && <>
          {' '}<span className="pu-arrow" aria-hidden="true">→</span>{' '}
          <strong>{formatMoneyKeepZero(preview.total, currency)}</strong> ({difference > 0 ? '+' : ''}{formatMoneyKeepZero(difference, currency)})
        </>}</div>
        {hasInvalid ? <div>{t('common:mobile.invalidNumber')}</div>
          : preview.lines > 0 && <div>{t('dialogs:resourcePrices.changing', { n: preview.lines })}</div>}
      </div>
      <button type="button" className="resource-picker-add-btn" disabled={!changes.length || hasInvalid} onClick={() => void apply()}>{t('common:apply')}</button>
    </div>
  </section></div>;
}
