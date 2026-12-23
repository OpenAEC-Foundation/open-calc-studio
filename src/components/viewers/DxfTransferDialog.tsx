/** Put a DXF amount (#161) into an estimate row: as a new measurement line or as the row's quantity. */
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Modal from '@/components/common/Modal';
import '@/components/common/ExcelCellPicker.css'; // shared .modal-footer / .modal-btn styles
import { useAppStore } from '@/state/appStore';
import { uiText } from '@/i18n/uiText';
import { confirmThen } from '@/utils/confirmDialog';
import { formatDecimals } from '@/utils/formatting';
import type { PdfPoint } from '@/types/pdfWorkspace';
import { toMeters, type DxfMeasureKind } from '@/services/measurement/dxfGeometry';
import { applyDxfAmount, dxfTargetRows, type DxfTransferMode } from '@/services/measurement/dxfTransfer';
import './PdfLinkPicker.css';

/** What is selected or measured: amounts in drawing units. */
export interface DxfResult {
  label: string;
  kind: DxfMeasureKind;
  amounts: Partial<Record<DxfMeasureKind, number>>;
  /** Points of a hand measurement, drawing units. */
  points?: PdfPoint[];
}

const KINDS: DxfMeasureKind[] = ['length', 'area', 'count'];

export function kindName(kind: DxfMeasureKind): string {
  return kind === 'length' ? uiText('pdf.length', 'Length') : kind === 'area' ? uiText('pdf.area', 'Area') : uiText('dxf.count', 'Count');
}

export function DxfTransferDialog({ result, fileName, metersPerUnit, onClose }: { result: DxfResult; fileName: string; metersPerUnit: number | null; onClose: () => void }) {
  useTranslation();
  const items = useAppStore(s => s.items);
  const activeItemId = useAppStore(s => s.activeItemId);
  const available = KINDS.filter(kind => result.amounts[kind] !== undefined);
  const [kind, setKind] = useState<DxfMeasureKind>(available.includes(result.kind) ? result.kind : available[0] ?? 'count');
  const [mode, setMode] = useState<DxfTransferMode>('line');
  const [query, setQuery] = useState('');
  const rows = useMemo(() => dxfTargetRows(items), [items]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? rows.filter(item => [item.code, item.nr, item.description].some(text => (text ?? '').toLowerCase().includes(q))) : rows;
  }, [rows, query]);
  const [chosenId, setChosenId] = useState<string | null>(() => rows.find(item => item.id === activeItemId)?.id ?? null);
  const chosen = visible.find(item => item.id === chosenId);
  const listId = useId();

  const needsUnit = kind !== 'count' && metersPerUnit === null;
  const amount = toMeters(result.amounts[kind] ?? 0, kind, metersPerUnit);
  const unit = kind === 'count' ? uiText('dxf.pieces', 'pcs') : kind === 'area' ? 'm²' : 'm';
  const shown = `${formatDecimals(amount, kind === 'count' ? 0 : 3) || '0'} ${unit}`;
  const description = `${fileName} · ${result.label}`;

  function transfer() {
    if (!chosen || needsUnit) return;
    const replaces = mode === 'quantity' && !!chosen.measurementLines?.length;
    confirmThen(replaces && uiText('dxf.replaceLines', 'This row has measurement lines. Replace them with this quantity?'), () => {
      if (applyDxfAmount(chosen.id, amount, kind, description, mode, uiText('dxf.undo', 'Add DXF amount'))) onClose();
    });
  }

  return <Modal open onClose={onClose} title={uiText('dxf.toRow', 'Add to estimate row…')} className="pdf-link-dialog dxf-transfer-dialog" helpTopic="pdf">
    <div className="pdf-link-measurement">
      <span className="pdf-link-measurement-label" title={description}>{description}</span>
      <strong className="pdf-link-measurement-value" dir="ltr">{needsUnit ? '—' : shown}</strong>
    </div>
    {available.length > 1 && <fieldset className="dxf-transfer-choice">
      <legend>{uiText('dxf.what', 'Amount')}</legend>
      {available.map(option => <label key={option}><input type="radio" name="dxf-kind" checked={kind === option} onChange={() => setKind(option)} />{kindName(option)}</label>)}
    </fieldset>}
    <fieldset className="dxf-transfer-choice">
      <legend>{uiText('dxf.how', 'Add as')}</legend>
      <label><input type="radio" name="dxf-mode" checked={mode === 'line'} onChange={() => setMode('line')} />{uiText('dxf.asLine', 'New measurement line')}</label>
      <label><input type="radio" name="dxf-mode" checked={mode === 'quantity'} onChange={() => setMode('quantity')} />{uiText('dxf.asQuantity', 'Quantity of the row (replaces it)')}</label>
    </fieldset>
    {needsUnit && <p className="pdf-link-hint" role="alert">{uiText('dxf.unitNeeded', 'Choose the drawing unit to get metres.')}</p>}
    <div className="pdf-link-search">
      <input type="search" autoFocus value={query} onChange={e => setQuery(e.target.value)}
        aria-label={uiText('pdf.linkSearch', 'Search by code or description')} placeholder={uiText('pdf.linkSearch', 'Search by code or description')} aria-controls={listId} />
    </div>
    <ul id={listId} role="listbox" className="pdf-link-list" aria-label={uiText('pdf.linkRows', 'Estimate rows')}>
      {visible.map(item => <li key={item.id} role="option" aria-selected={item.id === chosen?.id}
        className={`pdf-link-option pdf-link-option--post${item.id === chosen?.id ? ' pdf-link-option--active' : ''}`}
        style={{ paddingInlineStart: 10 + Math.min(item.depth, 5) * 12 }} onClick={() => setChosenId(item.id)}>
        <span className="pdf-link-code">{item.code || item.nr}</span>
        <span className="pdf-link-text"><span className="pdf-link-desc" title={item.description}>{item.description || '—'}</span></span>
        <span className="pdf-link-qty">{item.quantity == null ? '' : `${formatDecimals(item.quantity, 0, 3) || '0'} ${item.unit ?? ''}`.trim()}</span>
      </li>)}
    </ul>
    {!visible.length && <p className="pdf-link-empty" role="status">{rows.length ? uiText('pdf.linkNoMatch', 'No estimate rows match your search.') : uiText('pdf.linkNoRows', 'This estimate has no rows that can take a quantity yet.')}</p>}
    <div className="modal-footer">
      <button type="button" className="modal-btn modal-btn-secondary" onClick={onClose}>{uiText('cancel', 'Cancel')}</button>
      <button type="button" className="modal-btn modal-btn-primary" disabled={!chosen || needsUnit} onClick={transfer}>{uiText('dxf.addConfirm', 'Add')}</button>
    </div>
  </Modal>;
}
