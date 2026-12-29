import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import Modal from '@/components/common/Modal';
import { askColumnMapping } from '@/components/backstage/askColumnMapping';
import { mountDialog } from '@/components/common/mountDialog';
import { formatUnit } from '@/i18n/formatUnit';
import { autoDetectMapping } from '@/services/importers';
import {
  applyQuantityUpdate, proposeQuantityUpdate, QUANTITY_COLUMNS, quantityRows,
  type QuantityColumn, type QuantityUpdatePlan, type QuantityUpdateStatus,
} from '@/services/quantity/quantityUpdate';
import { formatCurrency, formatNumber } from '@/utils/formatting';
import i18next from 'i18next';
import { pickTable } from './pickTable';
import '../backstage/ColumnMappingDialog.css';
import './TableDialogs.css';

const STATUSES: QuantityUpdateStatus[] = ['changed', 'otherUnit', 'duplicate', 'noQuantity', 'linked', 'notInEstimate', 'notInList', 'unchanged'];
const PAGE = 200;
const statusKey = (status: QuantityUpdateStatus) => (status === 'changed' || status === 'unchanged' ? `common:workspace.pricing.status.${status}` : `quantityUpdate.status.${status}`);

interface Props { plan: QuantityUpdatePlan & { proposalId: string }; onClose: () => void }

/** What a list with codes changes in the open estimate, before anything does (#355). */
export default function QuantityUpdateDialog({ plan, onClose }: Props) {
  const { t } = useTranslation('dialogs');
  const changed = plan.rows.filter((row) => row.status === 'changed').map((row) => row.itemId!);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(changed));
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const listed = STATUSES.filter((status) => status !== 'unchanged').flatMap((status) => plan.rows.filter((row) => row.status === status));
  const counts = STATUSES.map((status) => [status, plan.rows.filter((row) => row.status === status).length] as const).filter(([, n]) => n > 0);
  const toggle = (id: string, on: boolean) => setSelected((before) => { const next = new Set(before); if (on) next.add(id); else next.delete(id); return next; });
  const quantity = (value: number | null) => (value === null ? '—' : formatNumber(value));

  const apply = () => {
    try { applyQuantityUpdate(plan.proposalId, [...selected]); onClose(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <Modal open onClose={onClose} title={t('backstage:importPanel.quantities')} className="column-mapping-dialog" helpTopic="import">
      <div className="cmd-body">
        <div className="cmd-intro">
          <p className="td-line">{counts.map(([status, n]) => `${t(statusKey(status))}: ${n}`).join(' · ')}</p>
          <p className="td-line">{t('common:totalExclVat')}: {formatCurrency(plan.beforeTotal)} → <strong>{formatCurrency(plan.afterTotal)}</strong></p>
          {plan.withoutCode > 0 && <p className="td-line">{t('quantityUpdate.withoutCode', { number: plan.withoutCode })}</p>}
        </div>
        <div className="cmd-table-wrap">
          <table className="cmd-table td-table">
            <thead>
              <tr>
                <th aria-label={t('common:workspace.pricing.select')} />
                <th>{t('columnMapping.fields.code')}</th>
                <th>{t('columnMapping.fields.description')}</th>
                <th>{t('columnMapping.fields.unit')}</th>
                <th className="td-num">{t('common:workspace.pricing.old')}</th>
                <th className="td-num">{t('common:workspace.pricing.new')}</th>
                <th>{t('common:workspace.pricing.statusLabel')}</th>
              </tr>
            </thead>
            <tbody>
              {listed.slice(0, limit).map((row, index) => (
                <tr key={row.itemId ?? `list-${index}`}>
                  <td>{row.status === 'changed' && (
                    <input type="checkbox" aria-label={`${row.code} ${row.description}`} checked={selected.has(row.itemId!)} onChange={(e) => toggle(row.itemId!, e.target.checked)} />
                  )}</td>
                  <td>{row.code}</td>
                  <td title={row.description}>{row.description}</td>
                  <td>{formatUnit(row.unit, t)}</td>
                  <td className="td-num">{quantity(row.before)}</td>
                  <td className="td-num">{quantity(row.after)}</td>
                  <td className="td-status">
                    {t(statusKey(row.status))}{row.listUnit ? `: ${row.listUnit}` : ''}
                    {row.ownLineQuantities && <div className="td-note">{t('quantityUpdate.ownLines')}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {listed.length > limit && <button type="button" className="cmd-btn" onClick={() => setLimit((n) => n + PAGE)}>{t('common:workspace.revisions.more')}</button>}
        </div>
        <div className="cmd-footer">
          <span className="cmd-status">{error && <span className="cmd-warn" role="alert">{error}</span>}</span>
          <div className="cmd-actions">
            <button type="button" className="cmd-btn" onClick={onClose}>{t('columnMapping.cancel')}</button>
            <button type="button" className="cmd-btn cmd-btn-primary" disabled={selected.size === 0} onClick={apply}>{t('common:apply')} ({selected.size})</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** File → columns → preview → apply. */
export function updateQuantitiesFromFile(): Promise<void> {
  const t = i18next.getFixedT(null, 'dialogs');
  return pickTable(['xlsx', 'xls', 'csv'], async ({ table }) => {
    const known: readonly string[] = QUANTITY_COLUMNS;
    const mapping = await askColumnMapping<QuantityColumn>(table, {
      fields: QUANTITY_COLUMNS.map((field) => ({ field, label: field })),
      initialMapping: autoDetectMapping(table.headers).map((field) => (known.includes(field) ? field : 'ignore') as QuantityColumn),
      requiredFields: ['code', 'quantity'],
      introduction: t('backstage:importPanel.quantitiesDesc'),
      requiredHint: t('columnMapping.linkFirst', { fields: `${t('columnMapping.fields.code')}, ${t('columnMapping.fields.quantity')}` }),
    });
    if (!mapping) return;
    const { rows, headers } = quantityRows(table, mapping);
    const plan = proposeQuantityUpdate(rows, headers);
    mountDialog((close) => <QuantityUpdateDialog plan={plan} onClose={close} />);
  });
}
