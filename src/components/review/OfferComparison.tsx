import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Modal from '@/components/common/Modal';
import { useAppStore } from '@/state/appStore';
import { useVariantItems } from '@/hooks/useVariantItems';
import { formatUnit } from '@/i18n/formatUnit';
import { formatDecimals, formatMoneyKeepZero } from '@/utils/formatting';
import type { EstimateOffer } from '@/types/costModel';
import type { ImportResult } from '@/services/importers/types';
import type { TargetField } from '@/services/importers/genericTabularImporter';
import { loadWorkbookReader } from '@/services/importers/loadWorkbookReader';
import { compareOffers, offerComparisonTable, offerLinesFromItems, type OfferCellStatus } from '@/services/review/offerComparison';
import { downloadTable, type TableFormat } from '@/services/export/downloadTable';
import './OfferComparison.css';

const EMPTY: EstimateOffer[] = [];
const PAGE = 100;
/** Estimate files Calc can read; spreadsheets get the column dialog. */
const ACCEPT = '.bc3,.xlsx,.xls,.csv,.x81,.x82,.x83,.x84,.x86,.onlv,.xml,.xpwe,.xc4,.cuf,.rsx,.ifcx';

/** An offer file as estimate rows. A spreadsheet first asks which column is which. Null: cancelled. */
async function readOfferFile(file: File, mappingIntro: string, requiredHint: string, asking: (on: boolean) => void): Promise<ImportResult | null> {
  const data = await file.arrayBuffer();
  const calculator = await import('@/services/calculation/calculator');
  let result: ImportResult;
  if (/\.(xlsx|xls|csv)$/i.test(file.name)) {
    const { decodeCsvText, parseCsv, buildFromMapping } = await import('@/services/importers/genericTabularImporter');
    const table = /\.csv$/i.test(file.name) ? parseCsv(decodeCsvText(data), file.name) : (await loadWorkbookReader()).parseXlsxTabular(data, file.name);
    const { askColumnMapping } = await import('@/components/backstage/askColumnMapping');
    asking(true);
    const mapping = await askColumnMapping<TargetField>(table, { requiredFields: ['code'], introduction: mappingIntro, requiredHint }).finally(() => asking(false));
    if (!mapping) return null;
    result = buildFromMapping(table, mapping, { formulaValuesReviewed: true });
  } else {
    result = await (await import('@/lib/importers')).importBudget(data, file.name);
  }
  return { ...result, items: calculator.recalculateItems(result.items, calculator.effectiveTarieven(result.schedule), result.schedule?.priceRounding, result.schedule?.measurementDecimals) };
}

/**
 * Offers from subcontractors or suppliers next to the estimate (#161, idea and
 * first version by Juan). Every offer is priced on the estimate quantities;
 * one offer can be marked as chosen. The table can be saved as Excel or CSV.
 */
export function OfferComparison({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const items = useVariantItems();
  const currency = useAppStore(s => s.schedule.currency);
  const offers = useAppStore(s => s.schedule.offers ?? EMPTY);
  const documentId = useAppStore(s => s.activeDocumentId);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // The column dialog is a dialog of its own; this one steps aside meanwhile.
  const [asking, setAsking] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const fileInput = useRef<HTMLInputElement>(null);
  const result = useMemo(() => compareOffers(items, offers), [items, offers]);
  const money = (value: number | null) => value === null ? '—' : formatMoneyKeepZero(value, currency);
  const statusText = (status: Exclude<OfferCellStatus, 'ok'>) => t(`review.offers.status.${status}`);

  function save(next: EstimateOffer[]) {
    const state = useAppStore.getState();
    if (state.activeDocumentId !== documentId) return;
    state.setSchedule({ offers: next.length ? next : undefined });
    if (documentId) state.updateDocument(documentId, { isModified: true });
  }

  async function add(file: File | undefined) {
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      const read = await readOfferFile(file, t('review.offers.mappingIntro'), t('review.offers.mappingRequired'), setAsking);
      if (!read) return;
      const lines = offerLinesFromItems(read.items);
      if (!lines.length) { setError(t('review.offers.noLines', { file: file.name })); return; }
      save([...(useAppStore.getState().schedule.offers ?? []), { id: crypto.randomUUID(), name: file.name, lines }]);
    } catch (cause) {
      if ((cause as Error)?.name === 'ImportCancelledError') return;
      setError(t('review.offers.readFailed', { error: (cause as Error)?.message ?? String(cause) }));
    } finally {
      setBusy(false);
    }
  }

  function choose(id: string) {
    save(offers.map(offer => ({ ...offer, chosen: offer.id === id && !offer.chosen ? true : undefined })));
  }

  async function download(format: TableFormat) {
    setError('');
    const rows = offerComparisonTable(result, offers, {
      path: t('review.offers.columns.chapter'), code: t('review.offers.columns.code'), description: t('review.columns.description'),
      unit: t('review.offers.columns.unit'), quantity: t('review.offers.columns.quantity'), estimate: t('review.columns.estimate'),
      offeredQuantity: t('review.offers.columns.offeredQuantity'), price: t('review.offers.columns.unitPrice'),
      amount: t('review.offers.columns.amount'), total: t('review.offers.total'), status: statusText,
    });
    try { await downloadTable(t('review.offers.title'), rows, format); }
    catch (cause) { setError(t('review.offers.downloadFailed', { error: (cause as Error)?.message ?? String(cause) })); }
  }

  const shown = result.rows.slice(0, limit);
  return <Modal open={!asking} onClose={onClose} title={t('review.offers.title')} className="offer-dialog">
    <div className="offer-body">
      <p className="offer-intro">{t('review.offers.intro')}</p>
      <div className="offer-toolbar">
        <button type="button" className="oa-button oa-button--primary" disabled={busy} onClick={() => fileInput.current?.click()}>{t('review.offers.add')}</button>
        <input ref={fileInput} type="file" hidden accept={ACCEPT} aria-label={t('review.offers.add')}
          onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void add(file); }} />
        <span className="offer-toolbar-gap" />
        <button type="button" className="oa-button" disabled={!offers.length} onClick={() => void download('xlsx')}>{t('review.offers.downloadExcel')}</button>
        <button type="button" className="oa-button" disabled={!offers.length} onClick={() => void download('csv')}>{t('review.offers.downloadCsv')}</button>
      </div>
      {busy && <p className="offer-note" role="status">{t('review.offers.reading')}</p>}
      {error && <p className="offer-error" role="alert">{error}</p>}

      {!offers.length ? <p className="offer-empty">{t('review.offers.empty')}</p> : <div className="offer-table-wrap">
        <table className="oa-table offer-table" aria-label={t('review.offers.title')}>
          <thead><tr>
            <th scope="col">{t('review.offers.columns.item')}</th>
            <th scope="col" className="offer-num">{t('review.offers.columns.quantity')}</th>
            <th scope="col" className="offer-num">{t('review.columns.estimate')}</th>
            {offers.map(offer => <th key={offer.id} scope="col" className="offer-num offer-head">
              <span className="offer-name" title={offer.name}>{offer.name}</span>
              <span className="offer-head-actions">
                <button type="button" className="oa-button oa-button--quiet oa-button--compact" aria-pressed={!!offer.chosen} onClick={() => choose(offer.id)}>
                  {offer.chosen ? t('review.offers.chosen') : t('review.offers.choose')}</button>
                <button type="button" className="oa-button oa-button--quiet oa-button--compact" aria-label={t('review.offers.remove', { name: offer.name })} title={t('review.offers.remove', { name: offer.name })}
                  onClick={() => save(offers.filter(candidate => candidate.id !== offer.id))}>×</button>
              </span>
            </th>)}
          </tr></thead>
          <tbody>{shown.map(row => <tr key={row.item.id}>
            <th scope="row" className="offer-item" title={row.path}><span className="oa-number">{row.item.code}</span> {row.item.description}</th>
            <td className="offer-num oa-number">{formatDecimals(row.item.quantity, 0, 3) || '0'} {formatUnit(row.item.unit, t)}</td>
            <td className="offer-num oa-number">{money(row.estimate)}</td>
            {row.cells.map((cell, index) => <td key={offers[index].id} className={`offer-num oa-number${offers[index].chosen ? ' offer-chosen' : ''}`}>
              {cell.status === 'ok' ? <>{money(cell.amount)}<small>{money(cell.line?.price ?? null)} / {formatUnit(row.item.unit, t)}</small></>
                : <span className="offer-exception">{statusText(cell.status)}</span>}
            </td>)}
          </tr>)}</tbody>
          <tfoot><tr>
            <th scope="row" colSpan={2}>{t('review.offers.total')}</th>
            <td className="offer-num oa-number">{money(result.estimateTotal)}</td>
            {result.totals.map((total, index) => <td key={offers[index].id} className={`offer-num oa-number${offers[index].chosen ? ' offer-chosen' : ''}`}>
              {money(total.amount)}
              {total.exceptions > 0 ? <small className="offer-exception">{t('review.offers.notPriced', { count: total.exceptions })}</small>
                : index === result.lowest && offers.length > 1 ? <small>{t('review.offers.lowest')}</small> : null}
            </td>)}
          </tr></tfoot>
        </table>
        {result.rows.length > limit && <div className="offer-more"><button type="button" className="oa-button oa-button--quiet" onClick={() => setLimit(value => value + PAGE)}>{t('review.showMore', { count: result.rows.length - limit })}</button></div>}
      </div>}
    </div>
  </Modal>;
}
