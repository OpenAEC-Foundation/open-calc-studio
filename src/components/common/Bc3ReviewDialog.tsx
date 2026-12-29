import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useTranslation } from 'react-i18next';
import Modal from './Modal';
import { describeImportWarnings } from './ImportWarningsDialog';
import { getPortalTarget } from '@/lib/hostRoot';
import { getKostprijs, recalculateItems } from '@/services/calculation/calculator';
import type { Bc3ReviewData, ImportWarningCode } from '@/services/importers/types';
import { isStagartRowType, type CostItem, type CostSchedule } from '@/types/costModel';
import { formatCurrencyKeepZero, safeCurrency } from '@/utils/formatting';
import './Bc3ReviewDialog.css';

/** Rows per page in the comparison table; a large BC3 file has thousands of items. */
const PAGE_SIZE = 50;

/** What the importers hand over; loose, so both import result types (services and extensions) fit. */
export interface ReviewResult {
  schedule: Partial<CostSchedule>;
  items: CostItem[];
  warnings?: string[];
  warningCodes?: ImportWarningCode[];
  format?: string;
  bc3Review?: Bc3ReviewData;
}

/** Difference rounded to cents; null when one side is missing or the amounts are not comparable. */
function difference(source: number | null, current: number, comparable: boolean): number | null {
  return source === null || !comparable ? null : Math.round((current - source) * 100) / 100 || 0;
}

export function Bc3ReviewDialog({ result, fileName, onAnswer }: { result: ReviewResult; fileName: string; onAnswer: (accepted: boolean) => void }) {
  const { t } = useTranslation(['dialogs', 'common']);
  const [open, setOpen] = useState(true);
  const review = result.bc3Review!;
  const schedule = result.schedule;
  const items = useMemo(
    () => recalculateItems(result.items, undefined, schedule.priceRounding, schedule.measurementDecimals),
    [result.items, schedule.priceRounding, schedule.measurementDecimals],
  );
  const currency = safeCurrency(schedule.currency);
  const money = (value: number | null) => value === null ? '—' : formatCurrencyKeepZero(value, currency);
  const total = getKostprijs(items);
  const totalDelta = difference(review.sourceTotal, total, true);
  const warnings = describeImportWarnings(result, t);

  const counts = useMemo(() => ({
    chapters: items.filter((item) => item.rowType === 'chapter').length,
    posts: items.filter((item) => item.rowType === 'begrotingspost').length,
    resources: items.filter((item) => item.rowType === 'regel').length,
    measurements: items.reduce((sum, item) => sum + (item.measurementLines?.length ?? 0), 0),
  }), [items]);
  const markups = items.filter((item) => isStagartRowType(item.rowType) && item.staartPercentage != null);

  const rows = useMemo(() => items
    .filter((item) => item.rowType === 'chapter' || item.rowType === 'begrotingspost')
    .map((item) => {
      const source = review.sourceAmounts[item.id] ?? null;
      // With indirect costs added as a line, the file's item amounts exclude them: only chapters compare.
      const comparable = !review.embeddedIndirect || item.rowType === 'chapter';
      return { item, source, delta: difference(source, item.total, comparable) };
    }), [items, review]);
  const differing = rows.filter((row) => row.delta !== null && row.delta !== 0);
  // Start on the differences when there are any: that is what needs a look.
  const [onlyDifferences, setOnlyDifferences] = useState(differing.length > 0);
  const [page, setPage] = useState(0);
  const visible = onlyDifferences ? differing : rows;
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));

  const answer = (accepted: boolean) => { setOpen(false); onAnswer(accepted); };

  /** A difference says which way it goes: + is more in Calc than in the file. It stands where the minus would, also right to left. */
  const signed = (value: number | null) => value !== null && value > 0 ? money(-value).replace(/[-\u2212]/, '+') : money(value);
  const label = (key: string) => t(`dialogs:bc3Review.${key}`);
  const contents: [string, string | number][] = [
    [label('chapters'), counts.chapters],
    [label('posts'), counts.posts],
    [label('resources'), counts.resources],
    [label('measurementLines'), counts.measurements],
    ...(review.indirectPercent > 0 ? [[label('indirect'), `${review.indirectPercent} %`] as [string, string]] : []),
    ...markups.map((item): [string, string] => [item.description.replace(/:\s*$/, ''), `${item.staartPercentage} %`]),
  ];

  return (
    <Modal open={open} onClose={() => answer(false)} title={label('title')} className="bc3-review-dialog" helpTopic="import">
      <div className="bc3-review-body">
        <p className="bc3-review-file">{fileName}</p>

        {/* The one thing to decide on comes first: does the total agree? */}
        <dl className="bc3-review-totals">
          <div><dt>{label('fileAmount')}</dt><dd>{money(review.sourceTotal)}</dd></div>
          <div><dt>{label('calculatedAmount')}</dt><dd>{money(total)}</dd></div>
          <div className={totalDelta ? 'bc3-review-off' : undefined}><dt>{label('difference')}</dt><dd>{signed(totalDelta)}</dd></div>
        </dl>

        <dl className="bc3-review-summary">
          {contents.map(([name, value], index) => <div key={index}><dt>{name}</dt><dd>{value}</dd></div>)}
        </dl>

        {warnings.length > 0 && (
          // A long list would push the table out of the window: it opens on request.
          <details className="bc3-review-warnings" open={warnings.length <= 2}>
            <summary>{t('dialogs:bc3Review.warnings', { n: warnings.length })}</summary>
            <ul>{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
          </details>
        )}

        {rows.length > 0 && <>
          <div className="bc3-review-bar">
            <label className="bc3-review-filter">
              <input type="checkbox" checked={onlyDifferences} onChange={(event) => { setOnlyDifferences(event.target.checked); setPage(0); }} />
              {t('dialogs:bc3Review.onlyDifferences', { n: differing.length })}
            </label>
            {pageCount > 1 && (
              <div className="bc3-review-pages">
                <button type="button" className="oa-button oa-button--quiet oa-button--compact" disabled={page === 0} onClick={() => setPage(page - 1)}>{label('previous')}</button>
                <span>{t('dialogs:bc3Review.page', { page: page + 1, total: pageCount })}</span>
                <button type="button" className="oa-button oa-button--quiet oa-button--compact" disabled={page + 1 >= pageCount} onClick={() => setPage(page + 1)}>{label('next')}</button>
              </div>
            )}
          </div>
          <div className="bc3-review-table" key={`${onlyDifferences}-${page}`}>
            <table>
              <thead>
                <tr>{['row', 'fileAmount', 'calculatedAmount', 'difference'].map((key) => <th key={key} scope="col">{label(key)}</th>)}</tr>
              </thead>
              <tbody>
                {visible.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(({ item, source, delta }) => (
                  <tr key={item.id} className={item.rowType === 'chapter' ? 'bc3-review-chapter' : undefined}>
                    <th scope="row" style={{ paddingInlineStart: 8 + item.depth * 14 }}><span className="bc3-review-code">{item.code}</span> {item.description}</th>
                    <td>{money(source)}</td>
                    <td>{money(item.total)}</td>
                    <td className={delta ? 'bc3-review-off' : undefined}>{signed(delta)}</td>
                  </tr>
                ))}
                {visible.length === 0 && <tr><td colSpan={4} className="bc3-review-empty">{label('noDifferences')}</td></tr>}
              </tbody>
            </table>
          </div>
        </>}
        <p className="bc3-review-note">
          {t('dialogs:bc3Review.basis', { currency })}
          {review.embeddedIndirect && ` ${t('dialogs:bc3Review.indirectNote', { percent: review.indirectPercent })}`}
        </p>
      </div>
      <div className="bc3-review-footer">
        <button type="button" className="oa-button" onClick={() => answer(false)}>{t('common:cancel')}</button>
        <button type="button" className="oa-button oa-button--primary" autoFocus onClick={() => answer(true)}>{label('import')}</button>
      </div>
    </Modal>
  );
}

/**
 * Shows what a FIEBDC-3 file holds before it becomes an estimate (#161): counts,
 * markups, findings and the file's amounts next to the recalculated ones.
 * Any other import goes through without a question. `false` = the user cancelled.
 */
export function confirmBc3Import(result: ReviewResult, fileName: string): Promise<boolean> {
  if (!result.bc3Review) return Promise.resolve(true);
  return new Promise((resolve) => {
    const el = document.createElement('div');
    getPortalTarget().appendChild(el);
    const root = createRoot(el);
    let done = false;
    root.render(<Bc3ReviewDialog result={result} fileName={fileName} onAnswer={(accepted) => {
      if (done) return;
      done = true;
      resolve(accepted);
      // Clean up after the current render; unmounting inside an event handler makes React warn.
      queueMicrotask(() => { root.unmount(); el.remove(); });
    }} />);
  });
}
