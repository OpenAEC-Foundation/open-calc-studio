import { Fragment, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import type { BudgetReviewIssue, ReviewCode, ReviewFilter } from '@/services/review/budgetReview';
import { useBudgetReview } from './useBudgetReview';
import { OfferComparison } from './OfferComparison';
import { getQuantityOrigin } from '@/services/quantity/quantityOrigin';
import { uiText } from '@/i18n/uiText';
import './ReviewCenter.css';
import { getNumberLocale } from '@/utils/formatting';

const categories: ReviewFilter[] = ['all', 'price', 'source', 'unit'];

type IssueSource = NonNullable<BudgetReviewIssue['source']>;
const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;
/** De bron in gewone woorden: "Blad · cel" in plaats van "Blad!Cel", en van een bestand alleen de naam. */
function sourceName(source: IssueSource): string {
  if (source.source !== 'spreadsheet' && source.source !== 'excel') return source.label;
  const at = source.label.lastIndexOf('!');
  const cell = at < 0 ? source.label : `${source.label.slice(0, at)} · ${source.label.slice(at + 1)}`;
  const file = source.source === 'excel' ? fileName(source.sources[0]?.name ?? '') : '';
  return [file, cell].filter(Boolean).join(' · ');
}
/** Soort bron, naam en (bij een tekening of model) het bestand en de pagina. */
function sourceLine(source: IssueSource): string {
  const parts = [uiText(`origin.kind.${source.source}`, source.source), sourceName(source)];
  if (source.source === 'pdf' || source.source === 'ifc') {
    const first = source.sources[0];
    if (source.sources.length > 1) parts.push(uiText('origin.sources', 'Sources ({{count}})', { count: source.sources.length }));
    else if (first) parts.push(fileName(first.name), first.page ? uiText('origin.page', 'Page {{page}}', { page: first.page }) : '');
  }
  return parts.filter(Boolean).join(' · ');
}

/** Meldingen van dezelfde soort onder één kop, in de volgorde waarin ze binnenkomen (fouten eerst). */
function groupByCode(issues: BudgetReviewIssue[]) {
  const groups = new Map<ReviewCode, BudgetReviewIssue[]>();
  for (const issue of issues) {
    const list = groups.get(issue.code);
    if (list) list.push(issue); else groups.set(issue.code, [issue]);
  }
  return [...groups.entries()].map(([code, list]) => ({ code, issues: list }));
}

export function ReviewCenter({ onOpenItem }: { onOpenItem?: (itemId: string) => void } = {}) {
  const { t, i18n } = useTranslation();
  const report = useBudgetReview();
  const schedule = useAppStore(s => s.schedule), subSheets = useAppStore(s => s.subSheets), ifcQuantities = useAppStore(s => s.ifcQuantities);
  const filter = useAppStore(s => s.reviewFilter), selected = useAppStore(s => s.reviewIssueId);
  const items = useAppStore(s => s.items), documentId = useAppStore(s => s.activeDocumentId);
  const [error, setError] = useState(''), [limit, setLimit] = useState(100), [offersOpen, setOffersOpen] = useState(false);
  const filtered = report.issues.filter(issue => filter === 'all' || issue.category === filter);
  const issue = filtered.find(issue => issue.id === selected) ?? filtered[0];
  const item = items.find(item => item.id === issue?.itemId);
  useEffect(() => { setLimit(100); setError(''); }, [documentId, filter]);
  const locale = `${getNumberLocale()}-u-nu-latn`;
  const number = (value: number | null | undefined, digits = 6) => value == null || !Number.isFinite(value) ? '—' : value.toLocaleString(locale, { maximumFractionDigits: digits });
  const amount = (value: number | null | undefined, unit?: string) => value == null || !Number.isFinite(value) ? '—' : `${number(value, 3)}${unit ? ` ${unit}` : ''}`;
  /** Bronwaarde alleen waar de bron echt iets levert; bij een ontbrekende bron of
   * ongecontroleerde Excel is het de bewaarde hoeveelheid, en dat zou een vals verschil 0 geven.
   * Een rekenbladcel heeft geen eenheid: die telt in de eenheid van de regel. */
  const sourceAmount = (entry: BudgetReviewIssue) => entry.source && (entry.code === 'different-quantity' || entry.code === 'unit-mismatch' || entry.code === 'unverified-source')
    ? amount(entry.source.value, entry.source.unit || entry.unit) : '—';
  /** Alleen een verschil als de bron afwijkt en beide kanten dezelfde eenheid hebben: geen stille omrekening. */
  const difference = (entry: BudgetReviewIssue) => {
    const source = entry.source;
    if (entry.code !== 'different-quantity' || !source || entry.quantity == null || source.value == null || !Number.isFinite(source.value) || (source.unit && source.unit !== entry.unit)) return '—';
    const diff = source.value - entry.quantity;
    if (Math.abs(diff) < 1e-9) return '0';
    return `${diff > 0 ? '+' : '−'}${number(Math.abs(diff), 3)}`;
  };
  function select(entry: BudgetReviewIssue) { useAppStore.getState().setReviewIssue(entry.id); setError(''); }
  function openItem() {
    if (!issue) return;
    try { useAppStore.getState().openReviewItem(issue.itemId); onOpenItem?.(issue.itemId); }
    catch (error) { setError((error as Error).message); }
  }
  const shown = filtered.slice(0, limit);
  // Alleen voor de gekozen melding: de formule en het moment van koppelen staan niet in het rapport.
  const origin = issue?.source && item ? getQuantityOrigin(item, { schedule, subSheets, ifcQuantities, items }) : null;
  const formula = origin && origin.formula !== origin.label && (origin.source === 'ifc' || origin.formula.startsWith('=') || origin.label.startsWith('Σ')) ? origin.formula : '';
  const captured = origin?.captured?.capturedAt && (issue?.code === 'different-quantity' || issue?.code === 'missing-source') ? origin.captured : null;
  return <section className="review-center" aria-label={t('review.title')}>
    <div className="review-page">
      <header className="review-heading">
        <h2 className="review-title">{t('review.title')}</h2>
        <div className="review-actions">
          <button type="button" className="review-link" onClick={() => useAppStore.getState().openDialog('priceUpdates')}>{t('workspace.pricing.updates')}</button>
          <button type="button" className="review-link" onClick={() => useAppStore.getState().openDialog('revisions')}>{t('workspace.revisions.title')}</button>
          <button type="button" className="review-link" onClick={() => setOffersOpen(true)}>{t('review.offers.title')}</button>
        </div>
      </header>

      <div className="oa-panel review-figures">
        <div className="review-filters" role="group" aria-label={t('review.filterLabel')}>
          {categories.map(category => <button key={category} type="button" className="review-figure" aria-pressed={filter === category} onClick={() => useAppStore.getState().setReviewFilter(category)}>
            <span className="review-figure-label">{t(`review.filters.${category}`)}</span><span className="review-figure-value">{report.counts[category]}</span>
          </button>)}
        </div>
        <div className="review-figure" role="status" title={t('review.summary', { count: report.counts.all, rows: report.rowCount, affected: report.affectedRows })}>
          <span className="review-figure-label">{t('review.affected')}</span>
          <span className="review-figure-value">{number(report.affectedRows)} <span className="review-figure-of">{t('review.ofRows', { rows: number(report.rowCount) })}</span></span>
        </div>
      </div>

      {filtered.length === 0 ? <div className="oa-panel review-empty-panel"><p className="review-empty" role="status">{t(report.counts.all ? 'review.emptyFilter' : 'review.empty')}</p></div> : <div className="review-content">
        <div className="oa-panel review-list">
          <table className="oa-table review-table" aria-label={t('review.issueList')}>
            <colgroup><col className="review-col-row" /><col /><col className="review-col-amount" /><col className="review-col-amount" /><col className="review-col-diff" /></colgroup>
            <thead><tr>
              <th scope="col">{t('review.columns.row')}</th><th scope="col">{t('review.columns.description')}</th>
              <th scope="col" className="review-num">{t('review.columns.estimate')}</th><th scope="col" className="review-num">{t('review.columns.source')}</th><th scope="col" className="review-num review-col-diff">{t('review.columns.difference')}</th>
            </tr></thead>
            <tbody>
              {groupByCode(shown).map(group => <Fragment key={group.code}>
                <tr className="review-group"><th scope="rowgroup" colSpan={5}>
                  <span className={`review-severity review-severity-${group.issues[0].severity}`}>{t(`review.severity.${group.issues[0].severity}`)}</span>
                  <span className="review-group-sep"> · </span>{t(`review.messages.${group.code}.title`)} <span className="review-group-count">({filtered.filter(entry => entry.code === group.code).length})</span>
                </th></tr>
                {group.issues.map(entry => <tr key={entry.id} aria-selected={issue?.id === entry.id} onClick={() => select(entry)}>
                  <td><button type="button" className="review-issue oa-number" aria-pressed={issue?.id === entry.id} aria-label={`${t(`review.messages.${entry.code}.title`)}: ${entry.number || '—'} ${entry.description}`} onClick={event => { event.stopPropagation(); select(entry); }}>{entry.number || '—'}</button></td>
                  <td className="review-description"><span>{entry.description || t('noDescription')}</span>{entry.source && sourceName(entry.source) && <small>{sourceName(entry.source)}</small>}</td>
                  {([['estimate', amount(entry.quantity, entry.unit)], ['source', sourceAmount(entry)], ['difference', difference(entry)]] as const).map(([column, value]) =>
                    <td key={column} className={`review-num oa-number${column === 'difference' ? ' review-col-diff' : ''}`} data-label={t(`review.columns.${column}`)} data-empty={value === '—' || undefined}>{value}</td>)}
                </tr>)}
              </Fragment>)}
            </tbody>
          </table>
          {filtered.length > limit && <div className="review-more"><button type="button" className="oa-button oa-button--quiet" onClick={() => setLimit(value => value + 100)}>{t('review.showMore', { count: filtered.length - limit })}</button></div>}
        </div>

        {issue && item && <section className="oa-panel review-detail" aria-label={t('review.details')}>
          <div className="review-detail-header"><h3 className="review-panel-title">{t(`review.messages.${issue.code}.title`)}</h3></div>
          <p className="review-explain">{t(`review.messages.${issue.code}.detail`)}</p>
          <dl className="review-props">
            <div><dt>{t('review.row')}</dt><dd>{issue.number || '—'} · {issue.description || t('noDescription')}</dd></div>
            {issue.source && <div><dt>{t('review.columns.source')}</dt><dd title={issue.source.sources[0]?.name}>{sourceLine(issue.source)}</dd></div>}
            {formula && <div><dt>{uiText('origin.formula', 'Calculation / reference')}</dt><dd className="review-formula">{formula}</dd></div>}
          </dl>
          {captured && <p className="review-note">{uiText('origin.captured', 'Linked on {{date}} · source value {{value}} {{unit}}', { date: new Date(captured.capturedAt!).toLocaleDateString(i18n.language || 'en'), value: number(captured.value), unit: captured.unit || item.unit })}</p>}
          <button type="button" className="oa-button oa-button--primary" onClick={openItem}>{t('review.showRow', { number: issue.number || '—' })}</button>
          {error && <p role="alert">{error}</p>}
        </section>}
      </div>}
    </div>
    {offersOpen && <OfferComparison onClose={() => setOffersOpen(false)} />}
  </section>;
}

/** `onBack`: voor een weergave met eigen tabbladen (mobiel), die niet reageert
 * als `activeContentTab` al 'review' is (knownbug 205). */
export function ReviewReturnBar({ onBack }: { onBack?: () => void } = {}) {
  const { t } = useTranslation();
  const id = useAppStore(s => s.reviewReturnItemId), item = useAppStore(s => s.items.find(item => item.id === s.reviewReturnItemId));
  if (!id || !item) return null;
  return <div className="review-return-bar"><span>{t('review.selected', { number: item.nr || item.code || '—' })}</span><button type="button" className="oa-button oa-button--quiet oa-button--compact" onClick={() => { const state = useAppStore.getState(); state.setActiveSubSheet(null); state.setActiveContentTab('review'); onBack?.(); }}>{t('review.back')}</button></div>;
}
