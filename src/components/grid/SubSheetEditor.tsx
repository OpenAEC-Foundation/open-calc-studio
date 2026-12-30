import { eventInsideHost, toHostCoords } from '@/lib/hostRoot';
import { useState, useRef, useCallback, useEffect, useLayoutEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { sheetRemovalStep } from '@/state/slices/spreadsheetHistorySlice';
import { SubSheetRowContextMenu } from './SubSheetRowContextMenu';
import { focusHeader, headerHasFocus, isHeaderKey, releaseHeader } from './headerFocus';
import { SubSheetBorderPicker } from './SubSheetBorderPicker';
import { colIndexFromLabel, shiftFormulaRefs } from '@/services/spreadsheet/formulaRefs';
import type { CellAlign, CellBorder, CellFormat, SubSheetCell } from '@/types/costModel';
import { cellDecimals, cellDisplayText } from '@/services/spreadsheet/cellDisplay';
import { decimalSeparator } from '@/utils/formatting';
import { placeMenu } from '@/utils/placeMenu';

const COL_WIDTH = 90;
const MIN_COL_WIDTH = 40;
const MAX_AUTOFIT_WIDTH = 400;
const ROW_HEIGHT = 24;
const ROW_HEADER_WIDTH = 40;
const MAX_DECIMALS = 10;

// Colors for formula cell references (like LibreOffice Calc)
const REF_COLORS = ['#e74c3c', '#2980b9', '#27ae60', '#8e44ad', '#e67e22', '#1abc9c'];

function colLabel(index: number): string {
  let label = '';
  let n = index;
  while (n >= 0) {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

/** Celverwijzing naar rijnummer en kolomindex; ook kolommen voorbij Z (AA, AB…). */
function parseRef(ref: string) {
  return {
    row: parseInt(ref.replace(/[A-Z]/gi, '')),
    colIdx: colIndexFromLabel(ref.replace(/\d/g, '')),
  };
}

/** Eén bewerking van een cel: waar de tekst heen gaat en wat er nu staat. */
interface EditSession {
  sheetId: string;
  cell: string;
  value: string;
}

export function SubSheetEditor({ sheetId }: { sheetId: string }) {
  const { t } = useTranslation();
  const currency = useAppStore((s) => s.schedule.currency);
  const sheet = useAppStore((s) => s.subSheets.find((ss) => ss.id === sheetId));
  const setCell = useAppStore((s) => s.setSubSheetCell);
  const setCellValues = useAppStore((s) => s.setSubSheetCellValues);
  const setCells = useAppStore((s) => s.setSubSheetCells);
  const setColumnWidth = useAppStore((s) => s.setSubSheetColumnWidth);
  const setZoom = useAppStore((s) => s.setSubSheetZoomLevel);
  const zoom = sheet?.zoomLevel ?? 1.0;

  const handleWheel = useCallback((e: React.WheelEvent) => {
    if (!e.ctrlKey) return;
    if (!sheet) return;
    e.preventDefault();
    const step = e.deltaY > 0 ? -0.1 : 0.1;
    setZoom(sheet.id, zoom + step);
  }, [sheet, zoom, setZoom]);

  const [activeCell, setActiveCell] = useState<string | null>(null);
  const [selectionEnd, setSelectionEnd] = useState<string | null>(null); // for range selection
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState('');
  // Waar je typt: in de cel zelf of in de formulebalk. De andere plek toont de tekst mee.
  const [editSource, setEditSource] = useState<'cell' | 'bar'>('cell');
  const inputRef = useRef<HTMLInputElement>(null);
  const barRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const targetCell = useAppStore(s => s.sheetTargetCell);
  useEffect(() => {
    if (targetCell?.sheetId === sheetId) {
      setActiveCell(targetCell.cellRef);
      setSelectionEnd(null);
      containerRef.current?.focus();
    }
  }, [targetCell, sheetId]);

  // Het lint toont de opmaak van de selectie (vet aan, getalnotatie, tekstgrootte).
  useEffect(() => {
    useAppStore.setState({
      sheetActiveCell: activeCell ? { sheetId, cellRef: activeCell, endRef: selectionEnd } : null,
    });
  }, [sheetId, activeCell, selectionEnd]);
  useEffect(() => () => { useAppStore.setState({ sheetActiveCell: null }); }, []);

  const [isDragging, setIsDragging] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const ctxMenuRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ctxMenu) placeMenu(ctxMenuRef.current, ctxMenu.x, ctxMenu.y);
  }, [ctxMenu]);
  const [rowMenu, setRowMenu] = useState<{ row: number; x: number; y: number } | null>(null);
  const [borderPicker, setBorderPicker] = useState<{ x: number; y: number; refs: string[] } | null>(null);

  // De lopende bewerking staat ook in een ref: een vertraagde blur legt zo
  // nooit een oude tekst vast, en nooit een bewerking die al is afgesloten
  // (dat gaf een dubbele stap in Ongedaan maken).
  const editRef = useRef<EditSession | null>(null);

  // Toetsenbordfocus terug op het blad, na het hertekenen (het invoerveld is dan weg).
  const focusGrid = useCallback(() => {
    requestAnimationFrame(() => {
      // Is er intussen een nieuwe invoer begonnen (snel doortypen na Enter, of
      // een klik in de formulebalk), dan blijft de cursor in dat invoerveld.
      if (!editRef.current) containerRef.current?.focus();
    });
  }, []);

  // Kolomindex begrenzen op de kolommen van het blad — voorbij die grens
  // (colLabel(-1) = '') raakte de toetsenbordnavigatie zoek tot een muisklik
  // hem herstelde.
  const clampCol = useCallback(
    (i: number) => Math.max(0, Math.min((sheet?.columns ?? 1) - 1, i)),
    [sheet?.columns],
  );
  // Zelfde voor rijen: onder de laatste rij verdween de cursor uit beeld.
  const clampRow = useCallback(
    (r: number) => Math.max(1, Math.min(sheet?.rows ?? 1, r)),
    [sheet?.rows],
  );

  // Grenzen van de selectie, één keer per render.
  const selection = useMemo(() => {
    if (!activeCell) return null;
    const a = parseRef(activeCell);
    const b = selectionEnd ? parseRef(selectionEnd) : a;
    return {
      minCol: Math.min(a.colIdx, b.colIdx),
      maxCol: Math.max(a.colIdx, b.colIdx),
      minRow: Math.min(a.row, b.row),
      maxRow: Math.max(a.row, b.row),
    };
  }, [activeCell, selectionEnd]);

  // Get all cell refs in the current selection range — MUST be before doCopy/doPaste/doCut
  const getSelectedCellRefs = useCallback((): string[] => {
    if (!selection) return [];
    const refs: string[] = [];
    for (let c = selection.minCol; c <= selection.maxCol; c++) {
      for (let r = selection.minRow; r <= selection.maxRow; r++) {
        refs.push(`${colLabel(c)}${r}`);
      }
    }
    return refs;
  }, [selection]);

  // ── Bewerken ──
  const currentSheet = useCallback(
    () => useAppStore.getState().subSheets.find((ss) => ss.id === sheetId),
    [sheetId],
  );

  const beginEdit = useCallback((cell: string, value: string, source: 'cell' | 'bar') => {
    editRef.current = { sheetId, cell, value };
    setEditValue(value);
    setEditSource(source);
    setEditing(true);
  }, [sheetId]);

  const changeEdit = useCallback((value: string) => {
    if (editRef.current) editRef.current.value = value;
    setEditValue(value);
  }, []);

  const commitEdit = useCallback(() => {
    const session = editRef.current;
    if (!session) return;
    editRef.current = null;
    // Niets veranderd (alleen in de cel of de formulebalk geklikt): geen stap
    // in Ongedaan maken en het bestand telt niet als gewijzigd.
    // Het blad van de bewerking, niet het blad dat nu open staat: wisselen
    // van blad tijdens het typen legt de tekst in het juiste blad vast.
    const stored = useAppStore.getState().subSheets
      .find((ss) => ss.id === session.sheetId)?.cells[session.cell]?.value ?? '';
    if (session.value !== stored) setCell(session.sheetId, session.cell, session.value);
    setEditing(false);
  }, [setCell]);

  const cancelEdit = useCallback(() => {
    editRef.current = null;
    setEditing(false);
  }, []);

  // Verlaat de cursor het invoerveld (klik op het lint, een ander venster),
  // dan wordt de invoer vastgelegd. Even wachten: wisselen tussen cel en
  // formulebalk is geen verlaten, en een klik op een cel handelt het zelf af.
  const commitOnBlur = useCallback(() => {
    const session = editRef.current;
    setTimeout(() => {
      if (!session || editRef.current !== session) return;
      const focused = document.activeElement;
      if (focused && (focused === barRef.current || focused === inputRef.current)) return;
      commitEdit();
    }, 100);
  }, [commitEdit]);

  useEffect(() => {
    if (editing && editSource === 'cell') inputRef.current?.focus();
  }, [editing, editSource]);

  // Een ander blad in hetzelfde venster (of het blad is kleiner geworden):
  // lopende invoer hoort bij het vorige blad, en de cursor mag niet buiten
  // het blad blijven staan.
  useEffect(() => {
    if (editRef.current) commitEdit();
    setSelectionEnd(null);
    setActiveCell((ref) => {
      if (!ref) return ref;
      const { colIdx, row } = parseRef(ref);
      return `${colLabel(clampCol(colIdx))}${clampRow(row)}`;
    });
  }, [sheetId, commitEdit, clampCol, clampRow]);

  // ── Selectie in één stap bewerken (één keer Ctrl+Z maakt het ongedaan) ──
  const formatSelection = useCallback((change: (cell: SubSheetCell) => SubSheetCell) => {
    const current = currentSheet();
    const refs = getSelectedCellRefs();
    if (!current || refs.length === 0) return;
    const cells = { ...current.cells };
    for (const ref of refs) cells[ref] = change(cells[ref] ?? { value: '' });
    setCells(sheetId, cells);
  }, [currentSheet, getSelectedCellRefs, sheetId, setCells]);

  // Vet/cursief zoals Excel: is nog niet alles vet, dan wordt alles vet; anders alles uit.
  const toggleFlag = useCallback((flag: 'bold' | 'italic') => {
    const current = currentSheet();
    const refs = getSelectedCellRefs();
    if (!current || refs.length === 0) return;
    const allOn = refs.every((ref) => !!current.cells[ref]?.[flag]);
    formatSelection((cell) => ({ ...cell, [flag]: !allOn }));
  }, [currentSheet, getSelectedCellRefs, formatSelection]);

  const clearSelection = useCallback(() => {
    const current = currentSheet();
    if (!current) return;
    // Alleen cellen waar iets in staat: een lege selectie wissen is geen bewerking.
    const filled = getSelectedCellRefs().filter((ref) => (current.cells[ref]?.value ?? '') !== '');
    if (filled.length === 0) return;
    setCellValues(sheetId, Object.fromEntries(filled.map((ref) => [ref, ''])));
  }, [currentSheet, getSelectedCellRefs, sheetId, setCellValues]);

  // Interne kopieerbuffer: het klembord krijgt de zichtbare wáárden (zodat
  // plakken in Excel/LibreOffice waarden geeft), maar binnen OCS plakken we
  // de onderliggende formules — met relatief meegeschoven celverwijzingen,
  // net als in Excel/LibreOffice. Herkenning via de klembord-vingerafdruk.
  const lastCopyRef = useRef<{ clipText: string; anchor: { colIdx: number; row: number }; raw: string[][] } | null>(null);

  const doCopy = useCallback(() => {
    if (!sheet || !selection) return;
    const rows: string[] = [];
    const raw: string[][] = [];
    for (let r = selection.minRow; r <= selection.maxRow; r++) {
      const cols: string[] = [];
      const rawCols: string[] = [];
      for (let c = selection.minCol; c <= selection.maxCol; c++) {
        const ref = `${colLabel(c)}${r}`;
        const cell = sheet.cells[ref];
        // Getal met het decimaalteken van de app: "1,234" en niet "1.234", dat
        // plakken (en Excel) in NL-notatie als 1234 leest (knownbug 275).
        cols.push(cell?.computed !== undefined
          ? String(cell.computed).replace('.', decimalSeparator())
          : (cell?.value || ''));
        rawCols.push(cell?.value || '');
      }
      rows.push(cols.join('\t'));
      raw.push(rawCols);
    }
    const clipText = rows.join('\n');
    lastCopyRef.current = { clipText, anchor: { colIdx: selection.minCol, row: selection.minRow }, raw };
    navigator.clipboard.writeText(clipText);
  }, [sheet, selection]);

  const doPaste = useCallback(() => {
    if (!activeCell) return;
    navigator.clipboard.readText().then(text => {
      if (!text) return;
      const start = parseRef(activeCell);
      const values: Record<string, string> = {};

      // Interne plak: klembord matcht onze laatste kopie → formules plakken
      // met relatief verschoven verwijzingen (Excel-gedrag).
      const internal = lastCopyRef.current;
      if (internal && internal.clipText === text.replace(/\r/g, '').replace(/\n$/, '')) {
        const dCol = start.colIdx - internal.anchor.colIdx;
        const dRow = start.row - internal.anchor.row;
        for (let r = 0; r < internal.raw.length; r++) {
          for (let c = 0; c < internal.raw[r].length; c++) {
            const rawVal = internal.raw[r][c];
            if (rawVal) values[`${colLabel(start.colIdx + c)}${start.row + r}`] = shiftFormulaRefs(rawVal, dCol, dRow);
          }
        }
      } else {
        // Externe plak (bv. LibreOffice/Excel): blok relatief vanaf de
        // plakpositie neerzetten; formule-teksten blijven ongewijzigd.
        const lines = text.replace(/\r/g, '').split('\n');
        for (let r = 0; r < lines.length; r++) {
          const cols = lines[r].split('\t');
          for (let c = 0; c < cols.length; c++) {
            const val = cols[c].trim();
            if (val) values[`${colLabel(start.colIdx + c)}${start.row + r}`] = val;
          }
        }
      }
      // Het hele blok in één stap, zodat één keer Ctrl+Z het plakken terugdraait.
      if (Object.keys(values).length > 0) setCellValues(sheetId, values);
    });
  }, [activeCell, sheetId, setCellValues]);

  const doCut = useCallback(() => {
    doCopy();
    clearSelection();
  }, [doCopy, clearSelection]);

  // Verwijzingen in de formule die je typt: losse cellen (A1, $B$2) en
  // bereiken (A1:C3). Tekst tussen aanhalingstekens telt niet mee.
  const formulaRefs = useMemo(() => {
    if (!editing || !editValue.startsWith('=')) return [];
    const matches = editValue.slice(1).replace(/"(?:[^"]|"")*"?/g, '')
      .match(/(?<![A-Z0-9_$])\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?(?![A-Z0-9_(])/gi) ?? [];
    return matches.map((m) => {
      const [a, b = a] = m.replace(/\$/g, '').toUpperCase().split(':');
      const start = parseRef(a);
      const end = parseRef(b);
      return {
        minCol: Math.min(start.colIdx, end.colIdx), maxCol: Math.max(start.colIdx, end.colIdx),
        minRow: Math.min(start.row, end.row), maxRow: Math.max(start.row, end.row),
      };
    });
  }, [editing, editValue]);

  // Kleur van een cel die in de formule staat, ook als hij binnen een bereik valt.
  const getRefColor = (cellRef: string): string | null => {
    const { colIdx, row } = parseRef(cellRef);
    const idx = formulaRefs.findIndex((r) => colIdx >= r.minCol && colIdx <= r.maxCol && row >= r.minRow && row <= r.maxRow);
    return idx >= 0 ? REF_COLORS[idx % REF_COLORS.length] : null;
  };

  // Spreadsheet-scoped undo/redo (Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z).
  // Uses capture phase + stopPropagation so the cost-grid's window-level
  // bubble-phase undo handler does not also fire when focus is in the sheet.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!eventInsideHost(e)) return;
      const active = document.activeElement as HTMLElement | null;
      if (!active?.closest('.subsheet-container')) return;

      // Cmd op macOS (knownbug 57); alleen de geschiedenis van dit blad (knownbug 55).
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        e.stopPropagation();
        const state = useAppStore.getState();
        // Is er net een ander blad verwijderd, dan komt dat eerst terug (knownbug 56).
        state.undoSpreadsheet(sheetRemovalStep(state, 'spreadsheetUndo') ?? sheetId);
      } else if (
        (mod && (e.key === 'y' || e.key === 'Y')) ||
        (mod && e.shiftKey && (e.key === 'z' || e.key === 'Z'))
      ) {
        e.preventDefault();
        e.stopPropagation();
        const state = useAppStore.getState();
        state.redoSpreadsheet(sheetRemovalStep(state, 'spreadsheetRedo') ?? sheetId);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [sheetId]);

  // Listen for ribbon formatting actions
  useEffect(() => {
    const handler = (e: Event) => {
      const action = (e as CustomEvent).detail as string;
      if (action === 'bold' || action === 'italic') toggleFlag(action);
      else if (action.startsWith('align-')) {
        const align = action.slice('align-'.length) as CellAlign;
        formatSelection((cell) => ({ ...cell, align }));
      } else if (action.startsWith('format-')) {
        const format = action.slice('format-'.length) as CellFormat;
        formatSelection((cell) => ({ ...cell, format }));
      } else if (action === 'decimals-up') {
        formatSelection((cell) => ({ ...cell, decimals: Math.min(MAX_DECIMALS, cellDecimals(cell, currency) + 1) }));
      } else if (action === 'decimals-down') {
        formatSelection((cell) => ({ ...cell, decimals: Math.max(0, cellDecimals(cell, currency) - 1) }));
      } else if (action.startsWith('fontsize-')) {
        const fontSize = parseInt(action.slice('fontsize-'.length));
        if (Number.isFinite(fontSize)) formatSelection((cell) => ({ ...cell, fontSize }));
      }
    };
    document.addEventListener('spreadsheet-action', handler);
    return () => document.removeEventListener('spreadsheet-action', handler);
  }, [currency, toggleFlag, formatSelection]);

  // Klik of sleep over cellen terwijl je een formule typt: de verwijzing
  // (A1) of het bereik (A1:C3) komt op de plek van de cursor in de formule,
  // zoals in Excel en LibreOffice (#161).
  const refPickRef = useRef<{ anchor: string; prefix: string; suffix: string } | null>(null);

  const placeFormulaRef = useCallback((cellRef: string) => {
    const pick = refPickRef.current;
    if (!pick) return;
    const a = parseRef(pick.anchor);
    const b = parseRef(cellRef);
    const first = `${colLabel(Math.min(a.colIdx, b.colIdx))}${Math.min(a.row, b.row)}`;
    const last = `${colLabel(Math.max(a.colIdx, b.colIdx))}${Math.max(a.row, b.row)}`;
    const ref = first === last ? first : `${first}:${last}`;
    changeEdit(pick.prefix + ref + pick.suffix);
    const input = editSource === 'bar' ? barRef.current : inputRef.current;
    const caret = pick.prefix.length + ref.length;
    requestAnimationFrame(() => input?.setSelectionRange(caret, caret));
  }, [changeEdit, editSource]);

  const startFormulaRefPick = useCallback((cellRef: string) => {
    const input = editSource === 'bar' ? barRef.current : inputRef.current;
    const value = editRef.current?.value ?? editValue;
    // Zonder bekende cursor: achteraan. Nooit vóór het '='-teken.
    const start = Math.max(1, Math.min(input?.selectionStart ?? value.length, value.length));
    const end = Math.max(start, Math.min(input?.selectionEnd ?? start, value.length));
    const before = value.slice(0, start);
    const suffix = value.slice(end);
    // Staat er al een getal, verwijzing of ')' vóór de cursor, dan optellen;
    // na een operator, '(' of ':' komt de verwijzing er direct achter.
    const prefix = /[\w$)]$/.test(before.trimEnd()) ? `${before}+` : before;
    refPickRef.current = { anchor: cellRef, prefix, suffix };
    placeFormulaRef(cellRef);
  }, [editSource, editValue, placeFormulaRef]);

  const moveTo = useCallback((colIdx: number, row: number) => {
    setActiveCell(`${colLabel(clampCol(colIdx))}${clampRow(row)}`);
    setSelectionEnd(null);
  }, [clampCol, clampRow]);

  // Koppen selecteren een hele kolom of rij; daarbij hoort niet naar het
  // einde van de selectie te schuiven.
  const skipScrollRef = useRef(false);
  const selectRange = useCallback((from: string, to: string) => {
    if (editRef.current) commitEdit();
    // Alleen als de selectie echt verandert; anders bleef de vlag staan en
    // schoof het beeld bij de volgende pijltjestoets niet mee.
    if (from !== activeCell || to !== selectionEnd) skipScrollRef.current = true;
    setActiveCell(from);
    setSelectionEnd(to);
    focusGrid();
  }, [commitEdit, focusGrid, activeCell, selectionEnd]);

  // De cursor in beeld houden bij lopen met de pijltjes, Enter en Tab. Zelf
  // uitgerekend (geen scrollIntoView): de vaste koppen bedekken de rand, en
  // in een ingebedde pagina mag de pagina eromheen niet meeschuiven.
  useEffect(() => {
    if (skipScrollRef.current) { skipScrollRef.current = false; return; }
    const target = selectionEnd ?? activeCell;
    const wrap = wrapperRef.current;
    if (!target || !wrap) return;
    const el = wrap.querySelector<HTMLElement>(`[data-ref="${target}"]`);
    const corner = wrap.querySelector<HTMLElement>('.subsheet-corner');
    if (!el || !corner) return;
    const w = wrap.getBoundingClientRect();
    const c = el.getBoundingClientRect();
    const head = corner.getBoundingClientRect();
    const top = w.top + head.height;
    const bottom = w.top + wrap.clientHeight;
    if (c.top < top) wrap.scrollTop -= top - c.top;
    else if (c.bottom > bottom) wrap.scrollTop += c.bottom - bottom;
    const rtl = getComputedStyle(wrap).direction === 'rtl';
    const left = rtl ? w.left + (w.width - wrap.clientWidth) : w.left + head.width;
    const right = rtl ? w.right - head.width : w.left + wrap.clientWidth;
    if (c.left < left) wrap.scrollLeft -= left - c.left;
    else if (c.right > right) wrap.scrollLeft += c.right - right;
  }, [activeCell, selectionEnd]);

  const rowHeaderAt = (row: number) => wrapperRef.current?.querySelector<HTMLElement>(`[data-row-header="${row}"]`);
  const openRowMenu = (el: HTMLElement, row: number, x: number, y: number) => {
    const box = headerHasFocus(el) ? el.getBoundingClientRect() : null;
    setRowMenu({ row: row - 1, ...(box ? toHostCoords(box.left, box.bottom) : toHostCoords(x, y)) });
  };
  const handleRowHeaderKeyDown = (e: React.KeyboardEvent<HTMLElement>, row: number) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'F1') return;
    if (!isHeaderKey(e.key)) { containerRef.current?.focus(); return; }
    // De toetsen zijn voor de rijkop, niet voor de cel ernaast.
    e.stopPropagation();
    const go = (next: number) => { e.preventDefault(); moveTo(0, next); focusHeader(rowHeaderAt(clampRow(next))); };
    if (e.shiftKey && e.key === 'F10') { e.preventDefault(); openRowMenu(e.currentTarget, row, 0, 0); }
    else if (e.key === 'ArrowUp') go(row - 1);
    else if (e.key === 'ArrowDown') go(row + 1);
    else if (e.key === 'ArrowRight' || e.key === 'Escape') { e.preventDefault(); containerRef.current?.focus(); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectRange(`A${row}`, `${lastCol}${row}`); }
  };

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (!activeCell) return;
    const mod = e.ctrlKey || e.metaKey;

    // Ctrl+B / Ctrl+I: vet en cursief op alle geselecteerde cellen
    if (mod && e.key === 'b') { e.preventDefault(); toggleFlag('bold'); return; }
    if (mod && e.key === 'i') { e.preventDefault(); toggleFlag('italic'); return; }

    const { colIdx, row } = parseRef(activeCell);

    if (editing) {
      // Tijdens het typen horen Ctrl+C/V/X bij de tekst in het invoerveld,
      // niet bij de cellen; alleen deze toetsen sluiten de invoer af.
      if (e.key === 'Enter') {
        e.preventDefault();
        commitEdit();
        moveTo(colIdx, row + (e.shiftKey ? -1 : 1));
        focusGrid();
      } else if (e.key === 'Escape') {
        cancelEdit();
        focusGrid();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        commitEdit();
        moveTo(colIdx + (e.shiftKey ? -1 : 1), row);
        focusGrid();
      } else if (mod && ['n', 's', 'o', 'p'].includes(e.key.toLowerCase())) {
        // Nieuw, opslaan, openen en afdrukken lezen het blad meteen: niet wachten op het verlaten van het vak.
        commitEdit();
        focusGrid();
      }
      return;
    }

    if (mod && e.key === 'c') { e.preventDefault(); doCopy(); return; }
    if (mod && e.key === 'v') { e.preventDefault(); doPaste(); return; }
    if (mod && e.key === 'x') { e.preventDefault(); doCut(); return; }

    // Not editing — navigate or start editing
    const end = selectionEnd ? parseRef(selectionEnd) : { colIdx, row };
    const step = (dCol: number, dRow: number) => {
      e.preventDefault();
      if (e.shiftKey) setSelectionEnd(`${colLabel(clampCol(end.colIdx + dCol))}${clampRow(end.row + dRow)}`);
      else moveTo(colIdx + dCol, row + dRow);
    };

    // Pijl links in de eerste kolom gaat naar de rijkop, met daar het menu van de rij (knownbug 200).
    if (e.key === 'ArrowLeft' && !e.shiftKey && !mod && !e.altKey && !selectionEnd && colIdx === 0
      && focusHeader(rowHeaderAt(row))) { e.preventDefault(); return; }

    switch (e.key) {
      case 'ArrowUp': step(0, -1); break;
      case 'ArrowDown': step(0, 1); break;
      case 'ArrowLeft': step(-1, 0); break;
      case 'ArrowRight': step(1, 0); break;
      case 'Enter':
        e.preventDefault();
        moveTo(colIdx, row + (e.shiftKey ? -1 : 1));
        break;
      case 'Tab':
        e.preventDefault();
        moveTo(colIdx + (e.shiftKey ? -1 : 1), row);
        break;
      case 'Home':
        e.preventDefault();
        moveTo(0, mod ? 1 : row);
        break;
      case 'Delete':
      case 'Backspace':
        clearSelection();
        break;
      case 'F2':
        beginEdit(activeCell, sheet?.cells[activeCell]?.value || '', 'cell');
        break;
      default:
        // Start typing to edit — prevent default so char isn't doubled
        if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
          e.preventDefault();
          beginEdit(activeCell, e.key, 'cell');
        }
    }
  }, [activeCell, editing, selectionEnd, sheet, clampCol, clampRow, moveTo, focusGrid,
    commitEdit, cancelEdit, beginEdit, clearSelection, doCopy, doPaste, doCut, toggleFlag]);

  // ── Kolombreedte ──
  // Tijdens het slepen alleen op het scherm; bij loslaten één keer in het
  // blad (één stap in Ongedaan maken).
  const [resizing, setResizing] = useState<{ col: string; width: number } | null>(null);
  const colWidth = (index: number) => {
    const col = colLabel(index);
    return resizing?.col === col ? resizing.width : sheet?.columnWidths?.[col] ?? COL_WIDTH;
  };

  const startResize = (e: React.MouseEvent, index: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const col = colLabel(index);
    const startWidth = colWidth(index);
    const startX = e.clientX;
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    let width = startWidth;
    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startX) / zoom;
      width = Math.max(MIN_COL_WIDTH, Math.round(startWidth + (rtl ? -dx : dx)));
      setResizing({ col, width });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setResizing(null);
      if (width !== startWidth) setColumnWidth(sheetId, col, width);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Dubbelklik op de kolomrand: zo breed als de langste tekst in de kolom.
  const autoFitColumn = (index: number) => {
    const values = wrapperRef.current?.querySelectorAll<HTMLElement>(`td[data-col="${index}"] .subsheet-cell-value`);
    if (!values) return;
    let width = MIN_COL_WIDTH;
    const range = document.createRange();
    values.forEach((el) => {
      if (!el.textContent) return;
      // Past de tekst niet, dan zegt scrollWidth hoe breed hij is. Past hij
      // wel, dan is scrollWidth de breedte van de cel: de tekst zelf meten,
      // anders werd een te brede kolom nooit smaller.
      let text = el.scrollWidth;
      if (text <= el.clientWidth) {
        range.selectNodeContents(el);
        text = Math.ceil((range.getBoundingClientRect?.().width ?? 0) / zoom);
      }
      width = Math.max(width, text + 10);
    });
    width = Math.min(MAX_AUTOFIT_WIDTH, width);
    if (width !== colWidth(index)) setColumnWidth(sheetId, colLabel(index), width);
  };

  if (!sheet) {
    return <div className="subsheet-empty">{t('sheetNotFound')}</div>;
  }

  const lastCol = colLabel(clampCol(sheet.columns - 1));
  const columnIndexes = Array.from({ length: sheet.columns }, (_, i) => i);
  const tableWidth = ROW_HEADER_WIDTH + columnIndexes.reduce((sum, i) => sum + colWidth(i), 0);
  const activeRaw = activeCell ? (sheet.cells[activeCell]?.value || '') : '';

  return (
    <div
      ref={containerRef}
      className="subsheet-container"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onMouseUp={() => setIsDragging(false)}
      onMouseLeave={() => setIsDragging(false)}
      onContextMenu={(e) => {
        e.preventDefault();
        setCtxMenu(toHostCoords(e.clientX, e.clientY));
      }}
      onClick={() => ctxMenu && setCtxMenu(null)}
    >
      {/* Formula bar */}
      <div className="subsheet-formula-bar">
        <span className="subsheet-cell-ref">{activeCell || ''}</span>
        <span className="subsheet-formula-sep" />
        <input
          ref={barRef}
          className="subsheet-formula-input"
          value={editing ? editValue : activeRaw}
          onChange={(e) => {
            if (!activeCell) return;
            if (editing) changeEdit(e.target.value);
            else beginEdit(activeCell, e.target.value, 'bar');
          }}
          onFocus={() => {
            if (!activeCell) return;
            // Enter, Escape en Tab lopen via de toetsafhandeling van het blad.
            if (editing) setEditSource('bar');
            else beginEdit(activeCell, activeRaw, 'bar');
          }}
          onBlur={commitOnBlur}
          placeholder={t('grid:subsheet.formulaPlaceholder')}
          disabled={!activeCell}
        />
      </div>

      <div
        ref={wrapperRef}
        className="subsheet-grid-wrapper"
        onWheel={handleWheel}
        style={{ ['--sheet-scale' as any]: zoom }}
      >
        <table className={`subsheet-grid${resizing ? ' resizing' : ''}`} style={{ width: tableWidth }}>
          <colgroup>
            <col style={{ width: ROW_HEADER_WIDTH }} />
            {columnIndexes.map((i) => <col key={i} style={{ width: colWidth(i) }} />)}
          </colgroup>
          <thead>
            <tr>
              <th
                className="subsheet-corner"
                onMouseDown={(e) => {
                  if (e.button === 0) selectRange('A1', `${lastCol}${sheet.rows}`);
                }}
              />
              {columnIndexes.map((i) => {
                const inSelection = !!selection && i >= selection.minCol && i <= selection.maxCol;
                return (
                  <th
                    key={i}
                    className={`subsheet-col-header${inSelection ? ' in-selection' : ''}`}
                    onMouseDown={(e) => {
                      if (e.button === 0) selectRange(`${colLabel(i)}1`, `${colLabel(i)}${sheet.rows}`);
                    }}
                  >
                    {colLabel(i)}
                    <span
                      className={`subsheet-col-resize${resizing?.col === colLabel(i) ? ' dragging' : ''}`}
                      onMouseDown={(e) => startResize(e, i)}
                      onDoubleClick={(e) => { e.stopPropagation(); autoFitColumn(i); }}
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: sheet.rows }, (_, rowIdx) => {
              const rowNum = rowIdx + 1;
              const rowBg = sheet.rowColors?.[rowIdx];
              const rowInSelection = !!selection && rowNum >= selection.minRow && rowNum <= selection.maxRow;
              return (
                <tr key={rowNum} style={rowBg ? { background: rowBg } : undefined}>
                  <td
                    data-row-header={rowNum}
                    className={`subsheet-row-header${rowInSelection ? ' in-selection' : ''}`}
                    style={rowBg && !rowInSelection ? { background: rowBg } : undefined}
                    onMouseDown={(e) => {
                      if (e.button === 0) selectRange(`A${rowNum}`, `${lastCol}${rowNum}`);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      openRowMenu(e.currentTarget, rowNum, e.clientX, e.clientY);
                    }}
                    onKeyDown={(e) => handleRowHeaderKeyDown(e, rowNum)}
                    onBlur={(e) => { if (!rowMenu) releaseHeader(e.currentTarget); }}
                  >{rowNum}</td>
                  {columnIndexes.map((colIdx) => {
                    const cellRef = `${colLabel(colIdx)}${rowNum}`;
                    const cell = sheet.cells[cellRef];
                    const isActive = activeCell === cellRef;
                    const isSelected = rowInSelection && colIdx >= selection!.minCol && colIdx <= selection!.maxCol;
                    const isEditing = isActive && editing;
                    const refColor = getRefColor(cellRef);
                    // Typ je in de formulebalk, dan toont de cel de tekst mee.
                    const pickingRef = editing && editValue.startsWith('=') && !isActive;

                    // Display: show computed value or raw value with formatting
                    const display = cellDisplayText(cell, currency);
                    // Determine default alignment based on format/content
                    const isNumericFormat =
                      cell?.format === 'currency' ||
                      cell?.format === 'percentage' ||
                      cell?.format === 'number' ||
                      (cell?.format !== 'text' && cell?.computed !== undefined) ||
                      (!cell?.format && cell?.value !== undefined && cell.value !== '' && !cell.value.startsWith('=') && !isNaN(Number(cell.value.replace(',', '.'))));
                    const defaultAlign: 'right' | undefined = isNumericFormat ? 'right' : undefined;
                    const resolvedAlign = cell?.align ?? defaultAlign;
                    const borderStyleStr = (b?: CellBorder) =>
                      b && b.style !== 'none' ? `${b.width}px ${b.style} ${b.color}` : undefined;
                    const cellBorders = cell?.borders;
                    const cellStyle: React.CSSProperties = {
                      height: ROW_HEIGHT,
                      ...(resolvedAlign ? { textAlign: resolvedAlign } : {}),
                      ...(rowBg && !isActive && !isSelected ? { background: rowBg } : {}),
                      ...(refColor ? { outline: `2px solid ${refColor}`, outlineOffset: '-1px', zIndex: 1, background: `${refColor}15` } : {}),
                      ...(borderStyleStr(cellBorders?.top) ? { borderTop: borderStyleStr(cellBorders?.top) } : {}),
                      ...(borderStyleStr(cellBorders?.right) ? { borderRight: borderStyleStr(cellBorders?.right) } : {}),
                      ...(borderStyleStr(cellBorders?.bottom) ? { borderBottom: borderStyleStr(cellBorders?.bottom) } : {}),
                      ...(borderStyleStr(cellBorders?.left) ? { borderLeft: borderStyleStr(cellBorders?.left) } : {}),
                    };

                    return (
                      <td
                        key={cellRef}
                        data-ref={cellRef}
                        data-col={colIdx}
                        className={`subsheet-cell${isActive ? ' active' : ''}${isSelected && !isActive ? ' selected' : ''}${cell?.value?.startsWith('=') ? ' formula' : ''}${refColor ? ' formula-ref' : ''}`}
                        style={cellStyle}
                        onMouseDown={(e) => {
                          if (e.button === 2) {
                            // Rechtsklik buiten de selectie: het menu gaat over de cel waar je op klikt.
                            if (!editing && !isSelected) { setActiveCell(cellRef); setSelectionEnd(null); }
                            return;
                          }
                          if (e.button !== 0) return;
                          if (pickingRef) {
                            // Formule: de cursor blijft in het invoerveld, de klik voegt de verwijzing in.
                            e.preventDefault();
                            setIsDragging(false);
                            startFormulaRefPick(cellRef);
                            return;
                          }
                          if (editing) {
                            if (isActive) return;
                            // Klik op een andere cel: invoer vastleggen en daarheen gaan.
                            commitEdit();
                          }
                          if (e.shiftKey && activeCell) {
                            setSelectionEnd(cellRef);
                          } else {
                            setActiveCell(cellRef);
                            setSelectionEnd(null);
                            setIsDragging(true);
                          }
                          focusGrid();
                        }}
                        onMouseEnter={(e) => {
                          // Een formule-verwijzing kiezen gaat voor het slepen van een selectie.
                          if (pickingRef && refPickRef.current && (e.buttons & 1)) {
                            placeFormulaRef(cellRef);
                          } else if (isDragging) {
                            setSelectionEnd(cellRef);
                          }
                        }}
                        onMouseUp={() => {
                          setIsDragging(false);
                        }}
                        onDoubleClick={() => {
                          if (editing) return;
                          setActiveCell(cellRef);
                          beginEdit(cellRef, cell?.value || '', 'cell');
                        }}
                      >
                        {isEditing && editSource === 'cell' ? (
                          <input
                            ref={inputRef}
                            className="subsheet-cell-input"
                            value={editValue}
                            onChange={(e) => changeEdit(e.target.value)}
                            onBlur={commitOnBlur}
                          />
                        ) : (
                          <span className="subsheet-cell-value" style={{
                            ...(cell?.bold ? { fontWeight: 700 } : {}),
                            ...(cell?.italic ? { fontStyle: 'italic' } : {}),
                            ...(cell?.fontSize ? { fontSize: cell.fontSize } : {}),
                          }}>{isEditing ? editValue : display}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {ctxMenu && (
        <div
          ref={ctxMenuRef}
          className="subsheet-context-menu"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
        >
          <button onClick={() => { doCut(); setCtxMenu(null); }}>{t('grid:subsheet.cut')}</button>
          <button onClick={() => { doCopy(); setCtxMenu(null); }}>{t('grid:subsheet.copy')}</button>
          <button onClick={() => { doPaste(); setCtxMenu(null); }}>{t('grid:subsheet.paste')}</button>
          <div className="subsheet-ctx-sep" />
          <button onClick={() => { toggleFlag('bold'); setCtxMenu(null); }}>{t('grid:subsheet.bold')}</button>
          <button onClick={() => { clearSelection(); setCtxMenu(null); }}>{t('grid:subsheet.clear')}</button>
          <div className="subsheet-ctx-sep" />
          <button onClick={() => {
            const refs = getSelectedCellRefs();
            if (refs.length === 0) { setCtxMenu(null); return; }
            setBorderPicker({ x: ctxMenu.x, y: ctxMenu.y, refs });
            setCtxMenu(null);
          }}>{t('grid:subsheet.bordersEllipsis')}</button>
        </div>
      )}
      {borderPicker && (
        <SubSheetBorderPicker
          sheetId={sheetId}
          cellRefs={borderPicker.refs}
          x={borderPicker.x}
          y={borderPicker.y}
          onClose={() => setBorderPicker(null)}
        />
      )}
      {rowMenu && (
        <SubSheetRowContextMenu
          sheetId={sheet.id}
          rowIndex={rowMenu.row}
          x={rowMenu.x}
          y={rowMenu.y}
          onClose={() => setRowMenu(null)}
        />
      )}
    </div>
  );
}
