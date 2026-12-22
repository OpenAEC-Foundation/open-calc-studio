import React, { useState, useCallback, useId, useRef, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { ExcelLink } from '../../types/costModel';
import {
  parseExcelFile,
  parseExcelFileFromPath,
  cellRef,
  colIndexToLetter,
  pickerCellValue,
  pickerCellIssue,
  type ExcelPickerSheet,
  type PickerCellIssue,
} from '../../services/excel/excelLinkService';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import './Modal.css';
import './ExcelCellPicker.css';

interface ExcelCellPickerProps {
  open: boolean;
  initialLink?: ExcelLink | null;
  onSelect: (link: ExcelLink, value: number | null) => void;
  onCancel: () => void;
}

export default function ExcelCellPicker({ open, initialLink, onSelect, onCancel }: ExcelCellPickerProps) {
  const { t } = useTranslation('dialogs');
  const [filePath, setFilePath] = useState(initialLink?.filePath || '');
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [sheets, setSheets] = useState<Record<string, ExcelPickerSheet>>({});
  const [activeSheet, setActiveSheet] = useState(initialLink?.sheet || '');
  const [selectedCell, setSelectedCell] = useState(initialLink?.cell || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  // Tab blijft in de dialoog, Escape annuleert, de focus gaat terug naar waar hij vandaan kwam.
  useDialogFocus(dialogRef, open, onCancel);

  // The value is always read from the loaded sheet at the selected address, so
  // it can never carry over from a previous item (knownbugs 67).
  const selectedValue = useMemo(
    () => pickerCellValue(sheets[activeSheet], selectedCell),
    [sheets, activeSheet, selectedCell],
  );
  // Why the selected cell has no value: an Excel error or a formula never calculated (#88).
  const selectedIssue = useMemo(
    () => pickerCellIssue(sheets[activeSheet], selectedCell),
    [sheets, activeSheet, selectedCell],
  );
  const issueText = (issue: PickerCellIssue) => issue.kind === 'error'
    ? t('excelPicker.cellError', { error: issue.text })
    : t('excelPicker.cellNoCachedValue');

  // Guards against a slow file load from a previous open landing in this one.
  const loadSeq = useRef(0);

  const loadFromPath = async (path: string, preferredSheet?: string) => {
    const seq = ++loadSeq.current;
    setLoading(true);
    setError(null);
    try {
      const result = await parseExcelFileFromPath(path);
      if (seq !== loadSeq.current) return;
      if (!result) {
        setError(t('excelPicker.cannotReadFile'));
        return;
      }
      setSheetNames(result.sheetNames);
      setSheets(result.sheets);
      if (result.sheetNames.length > 0) {
        const sheet = preferredSheet && result.sheetNames.includes(preferredSheet)
          ? preferredSheet
          : result.sheetNames[0];
        setActiveSheet(sheet);
      }
    } catch (e) {
      if (seq === loadSeq.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  };

  // Reset all state each time the modal opens; the component stays mounted
  // between items, so nothing from the previous item may survive.
  const linkKey = initialLink ? `${initialLink.filePath}|${initialLink.sheet}|${initialLink.cell}` : '';
  useEffect(() => {
    if (!open) return;
    loadSeq.current++;
    setSheetNames([]);
    setSheets({});
    setError(null);
    setLoading(false);
    if (initialLink) {
      setFilePath(initialLink.filePath);
      setActiveSheet(initialLink.sheet);
      setSelectedCell(initialLink.cell);
      // Auto-load if we have a path
      void loadFromPath(initialLink.filePath, initialLink.sheet);
    } else {
      setFilePath('');
      setActiveSheet('');
      setSelectedCell('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only on open or a different link
  }, [open, linkKey]);

  const handleFileSelect = useCallback(async () => {
    // Try Tauri dialog first
    try {
      if ((window as any).__TAURI_INTERNALS__) {
        const dialog = await import('@tauri-apps/plugin-dialog');
        const selected = await dialog.open({
          filters: [{ name: 'Excel', extensions: ['xlsx', 'xls', 'ods', 'csv'] }],
          multiple: false,
        });
        if (selected && typeof selected === 'string') {
          setFilePath(selected);
          await loadFromPath(selected);
          return;
        }
      }
    } catch { /* fallback to browser file input */ }

    // Browser fallback
    fileInputRef.current?.click();
  }, []);

  const handleBrowserFile = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const seq = ++loadSeq.current;
    setFilePath(file.name);
    setLoading(true);
    setError(null);
    try {
      const result = await parseExcelFile(file);
      if (seq !== loadSeq.current) return;
      setSheetNames(result.sheetNames);
      setSheets(result.sheets);
      if (result.sheetNames.length > 0) {
        setActiveSheet(result.sheetNames[0]);
      }
    } catch (err) {
      if (seq === loadSeq.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, []);

  /** rowIdx/colIdx index the sheet data; the origin makes them real addresses (knownbugs 79). */
  const handleCellClick = useCallback((rowIdx: number, colIdx: number) => {
    const origin = sheets[activeSheet]?.origin ?? { row: 0, col: 0 };
    setSelectedCell(cellRef(rowIdx + origin.row, colIdx + origin.col));
  }, [activeSheet, sheets]);

  const handleConfirm = useCallback(() => {
    if (!activeSheet || !selectedCell) return;
    onSelect({ filePath, sheet: activeSheet, cell: selectedCell }, selectedValue);
  }, [filePath, activeSheet, selectedCell, selectedValue, onSelect]);

  if (!open) return null;

  const currentData = sheets[activeSheet]?.data || [];
  const origin = sheets[activeSheet]?.origin ?? { row: 0, col: 0 };
  const maxCols = currentData.reduce((max, row) => Math.max(max, row?.length || 0), 0);
  // Limit display to first 200 rows and 50 columns for performance
  const displayRows = currentData.slice(0, 200);
  const displayCols = Math.min(maxCols, 50);
  // Eén cel is de tabstop: de gekozen cel, of de eerste als er (in beeld) nog geen gekozen is.
  const selectedShown = displayRows.some((_, ri) => Array.from({ length: displayCols }).some((_, ci) => cellRef(ri + origin.row, ci + origin.col) === selectedCell));

  /** Pijltjes lopen door de cellen en kiezen de cel waar je op staat; Enter of spatie kiest ook. */
  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLTableElement>) => {
    const cell = (e.target as HTMLElement).closest<HTMLElement>('td[data-r]');
    if (!cell) return;
    const r = Number(cell.dataset.r), c = Number(cell.dataset.c);
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleCellClick(r, c); return; }
    const side = getComputedStyle(e.currentTarget).direction === 'rtl' ? -1 : 1;
    const step = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -side], ArrowRight: [0, side] } as Record<string, number[]>)[e.key];
    if (!step) return;
    e.preventDefault();
    const next = e.currentTarget.querySelector<HTMLElement>(`td[data-r="${r + step[0]}"][data-c="${c + step[1]}"]`);
    if (!next) return;
    next.focus();
    handleCellClick(r + step[0], c + step[1]);
  };

  return (
    <div className="modal-overlay modal-open">
      <div ref={dialogRef} tabIndex={-1} className="modal-dialog modal-dialog-open excel-picker-dialog" data-help-topic="spreadsheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-header">
          <span className="modal-title" id={titleId}>{t('excelPicker.title')}</span>
          <button className="modal-close" aria-label={t('common:close')} onClick={onCancel}>×</button>
        </div>

        <div className="excel-picker-toolbar">
          <button className="excel-picker-browse" onClick={handleFileSelect}>
            {t('excelPicker.chooseFile')}
          </button>
          <span className="excel-picker-path" title={filePath}>
            {filePath ? filePath.split(/[/\\]/).pop() : t('excelPicker.noFileSelected')}
          </span>
          {selectedCell && (
            <span className="excel-picker-ref">
              {activeSheet}!{selectedCell}
              {selectedValue !== null && ` = ${selectedValue}`}
            </span>
          )}
          {selectedCell && selectedIssue && (
            <span className="excel-picker-issue" role="status">{issueText(selectedIssue)}</span>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.ods,.csv"
            style={{ display: 'none' }}
            onChange={handleBrowserFile}
          />
        </div>

        <div className="excel-picker-body">
          {loading && (
            <div className="excel-picker-loading">
              <div className="progress-modal-spinner" />
              <span>{t('excelPicker.loadingFile')}</span>
            </div>
          )}
          {error && <div className="excel-picker-error">{error}</div>}
          {!loading && sheetNames.length > 0 && (
            <div className="excel-picker-grid-wrapper" ref={gridRef}>
              <table className="excel-picker-grid" role="grid" aria-label={activeSheet} onKeyDown={handleGridKeyDown}>
                <thead>
                  <tr>
                    <th className="excel-picker-corner"></th>
                    {Array.from({ length: displayCols }, (_, i) => (
                      <th key={i} className="excel-picker-col-header">
                        {colIndexToLetter(i + origin.col)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {displayRows.map((row, ri) => (
                    <tr key={ri}>
                      <td className="excel-picker-row-header">{ri + origin.row + 1}</td>
                      {Array.from({ length: displayCols }, (_, ci) => {
                        const ref = cellRef(ri + origin.row, ci + origin.col);
                        const isSelected = ref === selectedCell;
                        const val = row?.[ci];
                        const issue = sheets[activeSheet]?.issues?.[ref];
                        // An error shows its text (#REF!), a formula without a result "=?",
                        // never the error code or placeholder 0 behind it (#88).
                        const shown = issue ? (issue.kind === 'error' ? issue.text : '=?') : val;
                        return (
                          <td
                            key={ci}
                            className={`excel-picker-cell${isSelected ? ' selected' : ''}${issue ? ' issue' : typeof val === 'number' ? ' numeric' : ''}`}
                            title={issue ? issueText(issue) : undefined}
                            data-r={ri}
                            data-c={ci}
                            tabIndex={isSelected || (!selectedShown && ri === 0 && ci === 0) ? 0 : -1}
                            aria-selected={isSelected}
                            aria-label={`${ref}${shown !== null && shown !== undefined && shown !== '' ? ` ${String(shown)}` : ''}`}
                            onClick={() => handleCellClick(ri, ci)}
                          >
                            {shown !== null && shown !== undefined ? String(shown) : ''}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {sheetNames.length > 1 && (
          <div className="excel-picker-sheets">
            {sheetNames.map(name => (
              <button
                key={name}
                className={`excel-picker-sheet-tab${name === activeSheet ? ' active' : ''}`}
                aria-pressed={name === activeSheet}
                onClick={() => { setActiveSheet(name); setSelectedCell(''); }}
              >
                {name}
              </button>
            ))}
          </div>
        )}

        <div className="modal-footer">
          <button className="modal-btn modal-btn-secondary" onClick={onCancel}>
            {t('excelPicker.cancel')}
          </button>
          <button
            className="modal-btn modal-btn-primary"
            onClick={handleConfirm}
            disabled={!selectedCell || !activeSheet}
          >
            {t('excelPicker.select')}
          </button>
        </div>
      </div>
    </div>
  );
}
