import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useAppStore } from '@/state/appStore';
import { formatCurrency } from '@/utils/formatting';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { formatUnit } from '@/i18n/formatUnit';
import type { CostItem } from '@/types/costModel';

interface SplitGridPaneProps {
  documentId: string;
  onClose: () => void;
}

/** Compute visible items from a flat items array (skip collapsed subtrees) */
function getVisibleFromItems(items: CostItem[]): CostItem[] {
  const collapsedParents = new Set<string>();
  const visible: CostItem[] = [];
  const byId = new Map(items.map((item) => [item.id, item]));

  for (const item of items) {
    let hidden = false;
    let pid = item.parentId;
    while (pid) {
      if (collapsedParents.has(pid)) {
        hidden = true;
        break;
      }
      pid = byId.get(pid)?.parentId ?? null;
    }
    if (!hidden && !item.rowType.startsWith('staart_')) {
      visible.push(item);
    }
    if (item.isCollapsed) {
      collapsedParents.add(item.id);
    }
  }
  return visible;
}

/** Tekent alleen opnieuw als de rij, de valuta of (via `t`) de taal of getalnotatie verandert. */
const SplitRow = React.memo(({ item, currency, t }: { item: CostItem; currency: string | undefined; t: TFunction }) => {
  const isChapter = item.rowType === 'chapter';
  const isBgr = item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost';
  const isRegel = item.rowType === 'regel';
  const isTekst = item.rowType === 'tekstregel' || item.rowType === 'witregel';
  const rowClass = isChapter ? 'split-row-chapter' : isBgr ? 'split-row-bgr' : isTekst ? 'split-row-tekst' : '';

  return (
    <tr className={rowClass}>
      <td className="split-col-nr">{item.nr || ''}</td>
      <td className="split-col-desc" style={{ paddingLeft: (item.depth || 0) * 16 + 4 }}>
        {item.description}
      </td>
      <td className="split-col-qty">
        {isRegel && item.quantity != null ? item.quantity : ''}
      </td>
      <td className="split-col-unit">
        {(isRegel || isBgr) ? formatUnit(item.unit, t) : ''}
      </td>
      <td className="split-col-price">
        {isRegel && item.unitPrice ? formatCurrency(item.unitPrice, currency) : ''}
      </td>
      <td className="split-col-total">
        {!isTekst && item.total ? formatCurrency(item.total, currency) : ''}
      </td>
    </tr>
  );
});
SplitRow.displayName = 'SplitRow';

export const SplitGridPane: React.FC<SplitGridPaneProps> = ({ documentId, onClose }) => {
  const { t } = useTranslation();
  const doc = useAppStore((s) => s.documents.find((d) => d.id === documentId));

  // Is dit het actieve document, dan de stand uit de store; anders de stand die
  // bij het tabblad is bewaard. Zo tekent een ander document niet mee als er in
  // de actieve begroting gewerkt wordt.
  const sourceItems = useAppStore((s) => (s.activeDocumentId === documentId ? s.items : undefined)) ?? doc?.items;
  const schedule = useAppStore((s) => (s.activeDocumentId === documentId ? s.schedule : undefined)) ?? doc?.schedule;
  // Decimalen van de valuta van dít document (JPY 0, EUR 2).
  const currency = schedule?.currency;

  const items = useMemo(
    () => (sourceItems && schedule ? variantCalculatedItems(sourceItems, schedule) : []),
    [sourceItems, schedule],
  );

  const visibleItems = useMemo(() => getVisibleFromItems(items), [items]);

  if (!doc) {
    return (
      <div className="split-pane-empty">
        <p>{t('grid:split.docNotFound')}</p>
        <button className="split-pane-close-btn" onClick={onClose}>{t('close')}</button>
      </div>
    );
  }

  const total = estimateTotals(items).excl;

  return (
    <div className="split-pane">
      <div className="split-pane-header">
        <span className="split-pane-title">{doc.fileName}</span>
        <button className="split-pane-close-btn" onClick={onClose} title={t('close')}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
            <path d="M12.78 4.28a.75.75 0 00-1.06-1.06L8 6.94 4.28 3.22a.75.75 0 00-1.06 1.06L6.94 8l-3.72 3.72a.75.75 0 101.06 1.06L8 9.06l3.72 3.72a.75.75 0 101.06-1.06L9.06 8l3.72-3.72z" />
          </svg>
        </button>
      </div>
      <div className="split-pane-body">
        <table className="split-pane-table">
          <thead>
            <tr>
              <th className="split-col-nr">{t('grid:split.nr')}</th>
              <th className="split-col-desc">{t('description')}</th>
              <th className="split-col-qty">{t('grid:split.quantityShort')}</th>
              <th className="split-col-unit">{t('grid:split.unitShort')}</th>
              <th className="split-col-price">{t('grid:split.unitPriceShort')}</th>
              <th className="split-col-total">{t('total')}</th>
            </tr>
          </thead>
          <tbody>
            {visibleItems.map((item) => <SplitRow key={item.id} item={item} currency={currency} t={t} />)}
          </tbody>
          <tfoot>
            <tr className="split-row-total">
              <td className="split-col-nr"></td>
              <td className="split-col-desc">{t('totalExclVat')}</td>
              <td className="split-col-qty"></td>
              <td className="split-col-unit"></td>
              <td className="split-col-price"></td>
              <td className="split-col-total">{formatCurrency(total, currency)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};
