import { useMemo, useState } from 'react';
import i18next from 'i18next';
import { useTranslation } from 'react-i18next';
import Modal from '@/components/common/Modal';
import { mountDialog } from '@/components/common/mountDialog';
import { askTableMapping } from '@/components/backstage/askColumnMapping';
import { detectCodeMapping } from '@/services/importers/genericTabularImporter';
import type { TabularData } from '@/services/importers';
import { downloadWorkbook } from '@/services/export/estimateExcelExporter';
import { fillWorkbook, PRICE_COLUMNS, type FillResult, type PriceColumn } from '@/services/export/fillWorkbook';
import { markupFactor } from '@/services/calculation/markupFactor';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { useAppStore } from '@/state/appStore';
import type { CostItem } from '@/types/costModel';
import { formatCurrency, formatNumber } from '@/utils/formatting';
import type { PickedTable } from './pickTable';
import '../backstage/ColumnMappingDialog.css';
import './TableDialogs.css';

const PAGE = 200;
const STATUS = {
  noPrice: 'fillPrices.status.noPrice',
  otherQuantity: 'fillPrices.status.otherQuantity',
  formulaPrice: 'fillPrices.status.formulaPrice',
  otherDescription: 'fillPrices.status.otherDescription',
  otherUnit: 'fillPrices.status.otherUnit',
  notInEstimate: 'quantityUpdate.status.notInEstimate',
  notInFile: 'quantityUpdate.status.notInList',
} as const;
interface Props { bytes: Uint8Array; table: TabularData; mapping: PriceColumn[]; items: CostItem[]; fileName: string; onClose: () => void }

/** Which prices go into the file of the client, before it is saved (#356). */
export default function FillPricesDialog({ bytes, table, mapping, items, fileName, onClose }: Props) {
  const { t } = useTranslation('dialogs');
  const hasMarkups = useMemo(() => markupFactor(items) !== 1, [items]);
  const [spreadMarkups, setSpread] = useState(true);
  const [limit, setLimit] = useState(PAGE);
  const result = useMemo((): FillResult | Error => {
    try { return fillWorkbook(bytes, table, mapping, items, { spreadMarkups }); } catch (error) { return error instanceof Error ? error : Error(String(error)); }
  }, [bytes, table, mapping, items, spreadMarkups]);
  const failed = result instanceof Error;

  return (
    <Modal open onClose={onClose} title={t('backstage:exportPanel.fillExcel')} className="column-mapping-dialog" helpTopic="export">
      <div className="cmd-body">
        <div className="cmd-intro">
          {failed ? <p className="td-line cmd-warn" role="alert">{result.message}</p> : <>
            <p className="td-line">{t('fillPrices.filled', { number: result.filled })}</p>
            <p className="td-line">{result.fileTotal !== null && <>{t('fillPrices.fileTotal')}: <strong>{formatCurrency(result.fileTotal)}</strong> · </>}{t('common:totalExclVat')}: {formatCurrency(estimateTotals(items).excl)}</p>
          </>}
          {hasMarkups && (
            <label className="td-option">
              <input type="checkbox" checked={spreadMarkups} onChange={(e) => setSpread(e.target.checked)} />
              {t('fillPrices.spread')}
            </label>
          )}
        </div>
        {!failed && result.issues.length > 0 && (
          <div className="cmd-table-wrap">
            <table className="cmd-table td-table">
              <thead>
                <tr>
                  <th>{t('columnMapping.fields.code')}</th>
                  <th>{t('columnMapping.fields.description')}</th>
                  <th>{t('common:workspace.pricing.statusLabel')}</th>
                </tr>
              </thead>
              <tbody>
                {result.issues.slice(0, limit).map((issue, index) => (
                  <tr key={index}>
                    <td>{issue.code}</td>
                    <td title={issue.description}>{issue.description}</td>
                    <td className="td-status">
                      {t(STATUS[issue.status])}
                      {issue.status === 'otherQuantity' && `: ${formatNumber(issue.fileQuantity ?? null)} / ${formatNumber(issue.quantity ?? null)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {result.issues.length > limit && <button type="button" className="cmd-btn" onClick={() => setLimit((n) => n + PAGE)}>{t('common:workspace.revisions.more')}</button>}
          </div>
        )}
        <div className="cmd-footer">
          <span className="cmd-status">{fileName}</span>
          <div className="cmd-actions">
            <button type="button" className="cmd-btn" onClick={onClose}>{t('columnMapping.cancel')}</button>
            <button type="button" className="cmd-btn cmd-btn-primary" disabled={failed || result.filled === 0} onClick={() => { if (!failed) { downloadWorkbook(result.bytes, fileName); onClose(); } }}>{t('common:save')}</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Columns → preview → the same file with prices. */
export async function showFillPrices({ table, fileName, bytes }: PickedTable): Promise<void> {
  const t = i18next.getFixedT(null, 'dialogs');
  const chosen = await askTableMapping<PriceColumn>(table, {
    chooseSheet: true,
    fields: PRICE_COLUMNS.map((field) => ({ field, label: field })),
    initialMapping: (sheet) => detectCodeMapping(sheet.headers, PRICE_COLUMNS),
    requiredFields: ['description', 'unitPrice'],
    introduction: t('backstage:exportPanel.fillExcelDesc'),
    requiredHint: t('columnMapping.linkFirst', { fields: `${t('columnMapping.fields.description')}, ${t('columnMapping.fields.unitPrice')}` }),
  });
  if (!chosen) return;
  const { items, schedule } = useAppStore.getState();
  mountDialog((close) => <FillPricesDialog bytes={bytes} table={chosen.table} mapping={chosen.mapping} items={variantCalculatedItems(items, schedule)} fileName={fileName} onClose={close} />);
}
