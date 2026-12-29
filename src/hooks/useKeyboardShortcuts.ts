import { useEffect, useRef } from 'react';
import i18next from 'i18next';
import { useAppStore } from '@/state/appStore';
import { addRowAtCursor, redoHere, runCommand, undoHere } from '@/commands/buttons';
import { useFileOperations } from './useFileOperations';
import { copyItemsToExcel } from '@/services/clipboard/excelClipboard';
import { selectedGridItems } from '@/services/grid/selectedItems';
import { eventInsideHost } from '@/lib/hostRoot';
import { requestHelp } from '@/help/helpNavigation';
import { contextTopicId } from '@/help/contextTopic';

/** Get the selected items (multi-select or single active row).
 *  Selectie-indices zijn grid-rij-indices — vertalen via de gerenderde
 *  rijenlijst (getGridRows), anders slaan kopiëren/knippen/verwijderen
 *  de verkeerde items aan zodra er footerrijen in het grid staan. */
function getSelectedItems() {
  const state = useAppStore.getState();
  const gridRows = state.getGridRows();
  const indices = state.getSelectedRowIndices();
  return selectedGridItems(gridRows, indices);
}

/** Te knippen regels: een gesleept celbereik telt als de regels die het
 *  beslaat. Na slepen blijft activeRow de eerder actieve regel (er volgt geen
 *  click), dus zonder dit knipte Ctrl+X die regel (knownbug 30).
 *  Alleen een echt gesleept bereik (meer dan één cel) telt: elke mousedown
 *  zet een bereik van één cel, en waar de click daarna niet doorkomt (de
 *  inklap-chevron stopt hem) blijft dat staan. Dan knipte Ctrl+X dat
 *  hoofdstuk met alles eronder in plaats van de actieve regel. */
function getItemsToCut() {
  const state = useAppStore.getState();
  const { cellSelectionStart: start, cellSelectionEnd: end } = state;
  if (!start || !end) return getSelectedItems();
  if (start.row === end.row && start.col === end.col) return getSelectedItems();
  const indices: number[] = [];
  for (let row = Math.min(start.row, end.row); row <= Math.max(start.row, end.row); row++) indices.push(row);
  return selectedGridItems(state.getGridRows(), indices);
}

/** Wat nog in een open vak staat vastleggen, zoals bij een klik ernaast: anders
 *  mist opslaan, afdrukken of een nieuwe begroting die tekst. Een waarde die
 *  het vak weigert, verandert ook hier niets. */
function commitOpenInput(target: Element | null) {
  const field = target?.closest<HTMLElement>('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]');
  if (!field) return;
  const grid = field.closest<HTMLElement>('.cost-grid');
  field.blur();
  // Daarna verder typen in hetzelfde vak, of met de pijltjes door het grid als
  // het vak weg is. Pas na het tekenen: eerder kreeg het vak zijn oude waarde terug.
  requestAnimationFrame(() => {
    const active = document.activeElement;
    if (active && active !== document.body) return;
    (field.isConnected ? field : grid?.isConnected ? grid : null)?.focus({ preventScroll: true });
  });
}

/** `onOpenSettings`: Ctrl+, opent de voorkeuren, zoals het menu Bestand belooft (knownbug 39). */
export function useKeyboardShortcuts(options: { onOpenSettings?: () => void } = {}) {
  const openSettings = useRef(options.onOpenSettings);
  openSettings.current = options.onOpenSettings;
  const { newFile, saveFile, saveFileAs, openFile } = useFileOperations();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!eventInsideHost(e)) return;
      const ctrl = e.ctrlKey || e.metaKey;
      // Bij de toets lezen en niet volgen: App draagt deze hook en tekende
      // anders bij elke celwissel en elke bewerking opnieuw.
      const { isEditing, activeItemId, clipboardItems } = useAppStore.getState();
      if (e.defaultPrevented) return;
      const target = e.target instanceof Element ? e.target : null;
      // F1 opens help for the place you are in; it also works inside dialogs.
      if (e.key === 'F1' && !ctrl && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        requestHelp(contextTopicId(target));
        return;
      }
      const isInInput = !!target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]');
      const inDialog = !!target?.closest('[role="dialog"], [role="alertdialog"], .modal-dialog, .backstage-overlay');
      const inGrid = !!target?.closest('.cost-grid-wrapper') && ['grid', 'viewer3d'].includes(useAppStore.getState().activeContentTab);
      // Ctrl+P prints the chosen report wherever the cursor is, also in a dialog.
      // Left to the browser it prints the screen (#207). Same route as the print
      // button in the ribbon: with the report options (quantities, company details, paper).
      if (ctrl && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        commitOpenInput(target);
        import('../services/report/reportOutput').then(({ outputCurrentReport }) => outputCurrentReport('print')).catch(error => alert(String(error)));
        return;
      }
      // Text editors own undo and clipboard; dialogs own their keyboard scope.
      if (inDialog || (isInInput && ctrl && ['z', 'y'].includes(e.key.toLowerCase()))) return;

      // Letters hoofdletterongevoelig: met Caps Lock aan is e.key 'Z' (knownbug 24).
      // Shift telt wel: Ctrl+Shift+S is Opslaan als, Ctrl+Shift+Z is opnieuw.
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const letter = (k: string) => ctrl && !e.shiftKey && !e.altKey && key === k;

      // Staat er een rekenblad open, dan gaan Ctrl+Z en Ctrl+Y over dat blad,
      // ook als de cursor op het lint staat — gelijk aan de knoppen in de titelbalk.
      if (letter('z')) {
        e.preventDefault();
        undoHere();
      } else if (letter('y') || (ctrl && e.shiftKey && !e.altKey && key === 'z')) {
        e.preventDefault();
        redoHere();
      } else if (letter('n')) {
        e.preventDefault();
        commitOpenInput(target);
        newFile();
      } else if (ctrl && e.shiftKey && key === 's') {
        e.preventDefault();
        commitOpenInput(target);
        void saveFileAs();
      } else if (letter('s')) {
        e.preventDefault();
        commitOpenInput(target);
        void saveFile();
      } else if (letter('o')) {
        e.preventDefault();
        commitOpenInput(target);
        void openFile();
      } else if (letter('c')) {
        if (isEditing || isInInput || !inGrid) return;
        e.preventDefault();
        const selected = getSelectedItems();
        if (selected.length > 0) {
          void runCommand('edit.copy', { ids: selected.map((item) => item.id) });
          // Also put TSV on system clipboard for Excel paste
          copyItemsToExcel(selected);
        }
      } else if (letter('x')) {
        if (isEditing || isInInput || !inGrid) return;
        e.preventDefault();
        const selected = getItemsToCut();
        if (selected.length > 0) void runCommand('edit.cut', { ids: selected.map((item) => item.id) });
      } else if (letter('v')) {
        if (isEditing || isInInput || !inGrid) return;
        e.preventDefault();
        if (clipboardItems.length > 0) void runCommand('edit.paste');
      } else if (ctrl && (e.key === '+' || e.key === '=')) {
        // App-brede zoom, zoals Ctrl+= in een browser
        e.preventDefault();
        void runCommand('view.zoomIn');
      } else if (ctrl && (e.key === '-' || e.key === '_')) {
        e.preventDefault();
        void runCommand('view.zoomOut');
      } else if (ctrl && e.key === '0') {
        e.preventDefault();
        void runCommand('view.setZoom', { zoom: 100 });
      } else if (ctrl && !e.altKey && e.key === ',' && openSettings.current) {
        e.preventDefault();
        openSettings.current();
      } else if (ctrl && e.key === 'Enter' && inGrid && !isInInput) {
        e.preventDefault();
        addRowAtCursor('resource', activeItemId, i18next.t('history.newRow'));
      }
      // Geen Delete hier: het grid handelt die toets zelf af (cellen leegmaken,
      // useGridNavigation). Een tak die hier regels verwijderde kwam in het grid
      // nooit aan de beurt en greep alleen nog in een venster binnen het grid
      // (de hoeveelheidskiezer), waar hij ongevraagd regels weghaalde.
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [newFile, saveFile, saveFileAs, openFile]);
}
