import React from 'react';
import { useTranslation } from 'react-i18next';
import type { CostItem, GridColumn } from '@/types/costModel';
import { useAppStore } from '@/state/appStore';
import { useMoney } from '@/hooks/useMoney';
import { contractSummary } from '@/services/execution/contractChanges';
import { estimateTotals } from '@/services/grid/estimateTotals';

export const GridTotals = React.memo(function GridTotals({ items, columns, widths }: { items: CostItem[]; columns: GridColumn[]; widths: number[] }) {
  const { t } = useTranslation();
  const money = useMoney({ keepZero: true });
  const expanded = useAppStore(s => !!s.settings.gridTotalsExpanded);
  const updateSettings = useAppStore(s => s.updateSettings);
  const setActiveContentTab = useAppStore(s => s.setActiveContentTab);
  const detailsId = React.useId();
  const totals = estimateTotals(items);
  const finalLabel = totals.hasVat ? t('totalInclVat') : t('totalExclVat');
  const schedule = useAppStore(s => s.schedule);
  // With a contract and extra or omitted work: what was agreed is what the estimate comes to, and the calculation stands under it.
  const agreed = React.useMemo(() => contractSummary(items, schedule), [items, schedule.execution, schedule.contract]); // eslint-disable-line react-hooks/exhaustive-deps
  const heading = agreed ? { label: t('execution.contractSumAfter'), amount: agreed.after } : { label: finalLabel, amount: totals.incl };
  const agreedRows = expanded && agreed ? [
    { key: 'contract', label: t('contractSumExclVat'), amount: agreed.contract },
    ...(agreed.extra !== 0 ? [{ key: 'extra', label: t('execution.moreWork'), amount: agreed.extra }] : []),
    ...(agreed.omitted !== 0 ? [{ key: 'omitted', label: t('execution.lessWork'), amount: agreed.omitted }] : []),
  ] : [];
  const rows = expanded ? [
    { key: 'direct', label: t('costPriceDirect'), amount: totals.direct },
    { key: 'markups', label: t('report:staart.title'), amount: totals.markups },
    { key: 'rounding', label: t('rounding'), amount: totals.rounding },
    { key: 'excl', label: t('totalExclVat'), amount: totals.excl },
    ...(totals.hasVat ? [{ key: 'vat', label: t('report:staart.totalVat'), amount: totals.vat }] : []),
  ] : [];
  return <div className="grid-totals" onKeyDown={event => { if (!event.ctrlKey && !event.metaKey && !['F1', 'Escape'].includes(event.key)) event.stopPropagation(); }} style={{ width: widths.reduce((sum, width) => sum + width, 0), minWidth: '100%' }}>
    <div className="grid-total-row" style={{ height: 24 }}>
      {columns.map((column, index) => <div key={column.key}
        className={`grid-total-cell${widths[index] === 0 ? ' is-hidden' : ''}`}
        style={{ width: widths[index], textAlign: column.align }}>
        {column.key === 'description' && <button type="button" className={`grid-total-toggle${expanded ? '' : ' is-collapsed'}`}
          aria-expanded={expanded} aria-controls={detailsId} onClick={() => updateSettings({ gridTotalsExpanded: !expanded })}>
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><polyline points="2,3 5,7 8,3" /></svg>
          {heading.label}
        </button>}
        {column.key === 'total' && <span title={money(heading.amount)} className="grid-total-amount">{money(heading.amount)}</span>}
      </div>)}
    </div>
    {rows.length > 0 && <div id={detailsId} className="grid-total-details">
      {agreedRows.map(row => <div className="grid-total-detail" key={row.key} data-total={row.key}><span>{row.label}</span><span>{money(row.amount)}</span></div>)}
      {agreed && <div className="grid-total-detail" data-total="after"><strong>{heading.label}</strong><strong>{money(agreed.after)}</strong></div>}
      {agreed && Math.abs(agreed.pending) >= 0.005 && <div className="grid-total-detail" data-total="pending"><span>{t('execution.orderPending', { number: t('execution.moreWork') })}</span><span>{money(agreed.pending)}</span></div>}
      {agreed && <div className="grid-total-gap" />}
      {rows.map(row => <div className="grid-total-detail" key={row.key} data-total={row.key}>
        <span>{row.key === 'markups'
          ? <button type="button" onClick={() => setActiveContentTab('urenstaart')}>{row.label}</button>
          : row.label}</span>
        <span title={money(row.amount)}>{money(row.amount)}</span>
      </div>)}
      {totals.hasVat && <div className="grid-total-detail" data-total="incl"><strong>{finalLabel}</strong><strong>{money(totals.incl)}</strong></div>}
    </div>}
  </div>;
});
