import React from 'react';
import { useTranslation } from 'react-i18next';
import { ExtraWorkIcon } from '@/components/execution/ExtraWorkIcon';
import { Field } from '@/components/execution/Field';
import { commitExecution, storedExecution } from '@/components/execution/orderActions';
import { parseAmount } from '@/components/execution/parseAmount';
import { useMoney } from '@/hooks/useMoney';
import { withLineQuantity, type OrderLine } from '@/services/execution/orderLines';
import { setVariations } from '@/services/execution/variations';
import { useAppStore } from '@/state/appStore';
import type { CostItem, GridColumn } from '@/types/costModel';
import { formatCurrency, formatDecimals, formatNumber } from '@/utils/formatting';
import { formatUnit } from '@/i18n/formatUnit';
import { ROW_HEIGHT } from './gridConstants';
import { APP_SHORTCUTS } from './MeasurementLinesBlock';

/**
 * Extra or omitted work under the row of the estimate it is about (#46), in
 * the columns of the estimate: more of a post with its quantity, dropped work
 * with a minus. Its quantity can be filled in here; everything else about it
 * is in the execution, one click on the icon away.
 */
export const OrderLineRows: React.FC<{ line: OrderLine; depth: number; columns: GridColumn[]; widths: number[]; items: CostItem[] }> = ({ line, depth, columns, widths, items }) => {
  const { t } = useTranslation();
  const money = useMoney({ keepZero: true });
  const currency = useAppStore(s => s.schedule.currency);
  const kind = t(line.less ? 'execution.lessWork' : 'execution.moreWork');
  const name = line.description || kind;
  const label = [line.number, name].filter(Boolean).join(' ');
  const waiting = t('execution.notAgreedYet');
  // The estimate counts direct costs; the client pays with the markups on it.
  const amounts = `${t('wpcalc.directCosts')}: ${money(line.total)}\n${t('client')}: ${money(line.amount)}`;
  const hint = `${kind} ${line.number}${line.agreed ? '' : `, ${waiting}`}\n${amounts}`;
  const sign = (line.quantity ?? 0) > 0 ? '+' : '';
  const typed = line.quantity === undefined ? '' : `${sign}${formatDecimals(line.quantity, 0, 6) || '0'}`;
  /** As the quantities of the rows around it. */
  const size = line.quantity ? `${sign}${formatNumber(line.quantity)}` : typed;
  const hasCode = columns.some((column, index) => column.key === 'code' && widths[index] !== 0);
  const quantityKey = columns.some(column => column.key === 'quantity') ? 'quantity' : 'hoeveelheid';
  const priceKey = columns.some(column => column.key === 'kostenEd') ? 'kostenEd' : 'unitPrice';
  const setQuantity = (text: string): boolean => {
    const quantity = text.trim() ? parseAmount(text.replace(/^\s*\+/, '')) : undefined;
    if (quantity === null) return false;
    // Omitted work takes off, whether you type the minus or not.
    const next = withLineQuantity(items, useAppStore.getState().schedule, line.id, quantity === undefined ? undefined : line.less ? Math.abs(quantity) : quantity);
    if (!next) return false;
    commitExecution(setVariations(storedExecution(), next));
    return true;
  };
  const content = (key: string): React.ReactNode => {
    switch (key) {
      case 'code': return line.number;
      case 'description': return (
        <>
          <button type="button" className="grid-extra-work" title={hint} aria-label={`${label}: ${t('shell.execution', { defaultValue: 'Execution' })}`}
            onClick={() => useAppStore.getState().setActiveContentTab('uitvoering')}><ExtraWorkIcon less={line.less} /></button>
          <span className="grid-order-name" title={hint}>{hasCode ? name : label}</span>
          {!line.agreed && <span className="grid-order-status">{waiting}</span>}
        </>
      );
      case quantityKey: return line.ofPost && !line.settled
        ? <Field className="measurement-input grid-order-quantity" value={typed} display={size} placeholder="0" keepText label={`${t('grid:columns.quantity')}: ${label}`} onCommit={setQuantity} />
        : size;
      case 'hoeveelheid': return size;
      case 'unit': return line.unit && formatUnit(line.unit, t);
      case priceKey: return line.price === undefined ? '' : formatCurrency(line.price, currency);
      case 'total': return formatCurrency(line.total, currency);
      default: return '';
    }
  };
  return (
    <div className={`grid-order-line${line.agreed ? '' : ' is-waiting'}`} data-order-line={line.id} role="row"
      style={{ height: ROW_HEIGHT, boxSizing: 'border-box', width: widths.reduce((sum, width) => sum + width, 0) }}
      onContextMenu={event => { event.stopPropagation(); if (!(event.target instanceof HTMLInputElement)) event.preventDefault(); }} onPaste={event => event.stopPropagation()}
      onKeyDown={event => {
        // The keys are for the field: with Ctrl too, or Ctrl+Delete empties a cell of the estimate. Those of the app go on.
        const ctrl = event.ctrlKey || event.metaKey;
        if (event.key !== 'F1' && !(ctrl && APP_SHORTCUTS.has(event.key.toLowerCase()))) event.stopPropagation();
      }}>
      {columns.map((column, index) => (
        <div key={column.key} role="gridcell" aria-colindex={index + 1} aria-hidden={widths[index] === 0 || undefined}
          title={column.key === priceKey || column.key === 'total' ? amounts : undefined}
          className={`grid-cell${column.align === 'left' ? '' : ` align-${column.align}`}${widths[index] === 0 ? ' is-hidden' : ''}`}
          style={{ width: widths[index], boxSizing: 'border-box', ...(column.key === 'description' && widths[index] !== 0 ? { paddingLeft: (depth + 1) * 16 + 4 } : {}) }}>
          {widths[index] === 0 ? '' : content(column.key)}
        </div>
      ))}
    </div>
  );
};
