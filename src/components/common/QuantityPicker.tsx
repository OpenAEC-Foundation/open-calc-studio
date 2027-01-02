/**
 * Modal to pick a quantity value from another tab:
 * - Spreadsheet cell (e.g. Blad 1!A5)
 * - PDF measurement (length/area/count, or the sum of lengths or areas)
 * - IFC element quantity (volume/area/length/count)
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import type { QuantityLink } from '@/types/costModel';
import { formatUnit } from '@/i18n/formatUnit';
import { pdfLinkUnit } from '@/services/quantity/quantityOrigin';

interface Props {
  onPick: (link: QuantityLink, value: number) => void;
  onClose: () => void;
}

export function QuantityPicker({ onPick, onClose }: Props) {
  const { t } = useTranslation('dialogs');
  const subSheets = useAppStore(s => s.subSheets);
  const pdfMeasurements = useAppStore(s => s.pdfMeasurements);
  const ifcQuantities = useAppStore(s => s.ifcQuantities);

  const [tab, setTab] = useState<'spreadsheet' | 'pdf' | 'ifc'>('spreadsheet');
  const [selectedSheet, setSelectedSheet] = useState<string>(subSheets[0]?.id ?? '');
  const [cellRef, setCellRef] = useState<string>('');

  const activeSheet = subSheets.find(s => s.id === selectedSheet);

  const pickSpreadsheet = () => {
    if (!activeSheet || !cellRef) return;
    const ref = cellRef.trim().toUpperCase();
    const cell = activeSheet.cells[ref];
    const value = cell?.computed ?? (cell?.value.trim() ? Number(cell.value) : NaN);
    if (!cell || !/^[A-Z]+[1-9]\d*$/.test(ref) || !Number.isFinite(value)) { alert(t('quantityPicker.cellNotNumeric')); return; }
    onPick({ source: 'spreadsheet', sheetId: selectedSheet, cellRef: ref }, value);
    onClose();
  };

  const pickPdf = (m: typeof pdfMeasurements[0]) => {
    onPick({ source: 'pdf', measurementId: m.id, kind: m.type }, m.value);
    onClose();
  };

  const pickPdfSum = (kind: 'length' | 'area') => {
    if (!pdfMeasurements.some(measurement => measurement.type === kind)) return;
    const total = pdfMeasurements
      .filter(m => m.type === kind)
      .reduce((s, m) => s + m.value, 0);
    onPick({ source: 'pdf', measurementId: '__sum__', kind: kind === 'length' ? 'sum-length' : 'sum-area' }, total);
    onClose();
  };

  const pickIfc = (q: typeof ifcQuantities[0], kind: 'volume' | 'area' | 'length' | 'count') => {
    const value = q[kind] ?? 0;
    onPick({ source: 'ifc', fragmentId: q.fragmentId, quantity: kind }, value);
    onClose();
  };

  const overlayStyle: React.CSSProperties = {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 'var(--layer-title-bar)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  };
  const modalStyle: React.CSSProperties = {
    background: 'var(--theme-bg)', borderRadius: 8, width: 520, maxHeight: '80vh',
    overflow: 'hidden', display: 'flex', flexDirection: 'column',
    boxShadow: '0 8px 32px rgba(0,0,0,0.3)',
  };
  const tabBtnStyle = (active: boolean): React.CSSProperties => ({
    flex: 1, padding: '10px 12px', fontSize: 12, fontWeight: active ? 600 : 400,
    background: active ? 'var(--theme-bg)' : 'var(--theme-surface)',
    color: active ? 'var(--theme-text)' : 'var(--theme-text-muted)',
    border: 'none', borderBottom: active ? '2px solid var(--theme-accent)' : '2px solid transparent',
    cursor: 'pointer',
  });

  return (
    <div style={overlayStyle} onClick={onClose}>
      <div style={modalStyle} onClick={e => e.stopPropagation()}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--theme-border)', fontWeight: 600 }}>
          🔗 {t('quantityPicker.title')}
        </div>
        <div style={{ display: 'flex', borderBottom: '1px solid var(--theme-border)' }}>
          <button style={tabBtnStyle(tab === 'spreadsheet')} onClick={() => setTab('spreadsheet')}>📊 {t('quantityPicker.tabSpreadsheet')}</button>
          <button style={tabBtnStyle(tab === 'pdf')} onClick={() => setTab('pdf')}>📄 {t('quantityPicker.tabPdf')}</button>
          <button style={tabBtnStyle(tab === 'ifc')} onClick={() => setTab('ifc')}>🏗️ {t('quantityPicker.tabIfc')}</button>
        </div>
        <div style={{ flex: 1, overflow: 'auto', padding: 16, fontSize: 12 }}>
          {tab === 'spreadsheet' && (
            <>
              {subSheets.length === 0 ? (
                <div style={{ color: 'var(--theme-text-muted)' }}>{t('quantityPicker.noSheets')}</div>
              ) : (
                <>
                  <div style={{ marginBottom: 12 }}>
                    <div style={{ fontSize: 11, color: 'var(--theme-text-muted)', marginBottom: 4 }}>{t('quantityPicker.sheet')}</div>
                    <select
                      value={selectedSheet}
                      onChange={e => setSelectedSheet(e.target.value)}
                      style={{ width: '100%', padding: 6, fontSize: 12, background: 'var(--theme-surface)', color: 'var(--theme-text)', border: '1px solid var(--theme-border)', borderRadius: 4 }}
                    >
                      {subSheets.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </div>
                  <div style={{ marginBottom: 12 }}>
                    <div style={{ fontSize: 11, color: 'var(--theme-text-muted)', marginBottom: 4 }}>{t('quantityPicker.cellReference')}</div>
                    <input
                      value={cellRef}
                      onChange={e => setCellRef(e.target.value)}
                      placeholder="A1"
                      style={{ width: '100%', padding: 6, fontSize: 12, background: 'var(--theme-surface)', color: 'var(--theme-text)', border: '1px solid var(--theme-border)', borderRadius: 4 }}
                      autoFocus
                    />
                  </div>
                  {cellRef && activeSheet && (
                    <div style={{ padding: 8, background: 'var(--theme-surface)', borderRadius: 4, marginBottom: 12 }}>
                      {t('quantityPicker.value')}: <b>{(() => {
                        const cell = activeSheet.cells[cellRef.toUpperCase()];
                        return cell?.computed ?? cell?.value ?? t('quantityPicker.empty');
                      })()}</b>
                    </div>
                  )}
                  <button
                    onClick={pickSpreadsheet}
                    disabled={!cellRef}
                    style={{ padding: '8px 16px', background: 'var(--theme-accent)', color: 'var(--theme-accent-text)', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}
                  >{t('quantityPicker.linkCell')}</button>
                </>
              )}
            </>
          )}
          {tab === 'pdf' && (
            <>
              {pdfMeasurements.length === 0 ? (
                <div style={{ color: 'var(--theme-text-muted)' }}>{t('quantityPicker.noPdfMeasurements')}</div>
              ) : (
                <>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                    <button
                      disabled={!pdfMeasurements.some(m => m.type === 'length')} onClick={() => pickPdfSum('length')}
                      style={{ flex: 1, padding: '8px', background: 'var(--theme-surface)', border: '1px solid var(--theme-border)', borderRadius: 4, cursor: 'pointer', fontSize: 12, color: 'var(--theme-text)' }}
                    >{t('quantityPicker.sumLengths')}</button>
                    <button
                      disabled={!pdfMeasurements.some(m => m.type === 'area')} onClick={() => pickPdfSum('area')}
                      style={{ flex: 1, padding: '8px', background: 'var(--theme-surface)', border: '1px solid var(--theme-border)', borderRadius: 4, cursor: 'pointer', fontSize: 12, color: 'var(--theme-text)' }}
                    >{t('quantityPicker.sumAreas')}</button>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--theme-text-muted)', marginBottom: 6 }}>{t('quantityPicker.individualMeasurements')}</div>
                  {pdfMeasurements.map(m => (
                    <div
                      key={m.id}
                      onClick={() => pickPdf(m)}
                      style={{
                        padding: 8, border: '1px solid var(--theme-border)', borderRadius: 4,
                        marginBottom: 4, cursor: 'pointer', display: 'flex', justifyContent: 'space-between',
                        background: 'var(--theme-surface)',
                      }}
                    >
                      <span>{m.type === 'length' ? '📏' : m.type === 'area' ? '⬛' : '🔢'} {m.label}</span>
                      <b>{m.value.toFixed(m.type === 'count' ? 0 : 2)} {formatUnit(pdfLinkUnit(m.type))}</b>
                    </div>
                  ))}
                </>
              )}
            </>
          )}
          {tab === 'ifc' && (
            <>
              {ifcQuantities.length === 0 ? (
                <div style={{ color: 'var(--theme-text-muted)' }}>{t('quantityPicker.noIfcElements')}</div>
              ) : (
                ifcQuantities.map(q => (
                  <div key={q.fragmentId} style={{ padding: 8, border: '1px solid var(--theme-border)', borderRadius: 4, marginBottom: 4, background: 'var(--theme-surface)' }}>
                    <div style={{ fontWeight: 600, marginBottom: 4 }}>{q.label}</div>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {(['volume', 'area', 'length', 'count'] as const).map(k => (
                        q[k] != null && (
                          <button
                            key={k}
                            onClick={() => pickIfc(q, k)}
                            style={{ padding: '4px 8px', fontSize: 11, background: 'var(--theme-accent)', color: 'var(--theme-accent-text)', border: 'none', borderRadius: 3, cursor: 'pointer' }}
                          >{k}: {q[k]?.toFixed(2)}</button>
                        )
                      ))}
                    </div>
                  </div>
                ))
              )}
            </>
          )}
        </div>
        <div style={{ padding: 12, borderTop: '1px solid var(--theme-border)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button
            onClick={onClose}
            style={{ padding: '6px 14px', background: 'var(--theme-surface)', border: '1px solid var(--theme-border)', color: 'var(--theme-text)', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}
          >{t('quantityPicker.cancel')}</button>
        </div>
      </div>
    </div>
  );
}
