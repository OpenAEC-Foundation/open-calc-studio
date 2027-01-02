import { eventInsideHost, toHostCoords } from '@/lib/hostRoot';
import React, { useCallback, useId, useRef, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './grid.css';
import { GridHeader } from './GridHeader';
import { focusHeader } from './headerFocus';
import { GridRow } from './GridRow';
import { GridCellEditor } from './GridCellEditor';
import { GridContextMenu } from './GridContextMenu';
import FindReplaceDialog from './FindReplaceDialog';
import SaveRecipeDialog from '@/components/recipes/SaveRecipeDialog';
import { useFindRequest } from './findRequest';
import { useGridVirtualizer } from './useGridVirtualizer';
import { useGridNavigation } from './useGridNavigation';
import { useGridEditing } from './useGridEditing';
import { useCellView } from './useCellView';
import { useAppStore, useAppStoreFields } from '@/state/appStore';
import { uiText } from '@/i18n/uiText';
import { ROW_HEIGHT, columnFill, columnWidthKey, getColumnWidth, getColumnsForView, hiddenByQuantityToggle, isCellEditable, isColumnHidden, isHoursColumn } from './gridConstants';
import { GridTotals } from './GridTotals';
import { OrderLineRows } from './OrderLineRows';
import { orderLines, placeOrderLines } from '@/services/execution/orderLines';
import { gridShortcut, isCopiedBlock, pasteCells } from './gridCellActions';
import { GridSumBar } from './GridSumBar';
import { isFooterRow, computeParentIds } from '@/services/grid/gridRows';
import { computeResourceTotals } from '@/services/grid/resourceTotals';
import { computeHideTotalSet } from '@/services/grid/hideTotal';
import { isItemChangedSince, changedFieldsSince } from '@/services/history/itemHistory';
import type { CostItem, ExcelLink, Branch } from '@/types/costModel';

// Stable empty-array references for Zustand selectors — without these,
// `s.schedule.branches ?? []` returns a fresh array each render which
// triggers infinite re-render loops via useSyncExternalStore.
const EMPTY_BRANCHES: Branch[] = [];
import ExcelCellPicker from '@/components/common/ExcelCellPicker';
import { QuantityPicker } from '@/components/common/QuantityPicker';
import { applyQuantityLink } from '@/services/quantity/quantitySourceActions';
import { CodePickerModal } from './CodePickerModal';
import type { CodeEntry } from '@/data/codeLibrary';
import { useVariantItems } from '@/hooks/useVariantItems';
import { useStableCallback } from '@/hooks/useStableCallback';
import { useEditingMeasurementPost } from './measurementEditing';
import { MeasurementLinesBlock, MEASUREMENT_TRAILING, MEASUREMENT_VIEWS, measurementBlockHeight, measurementMinWidth } from './MeasurementLinesBlock';
import { hasMeasurementLines } from '@/services/measurement/measurementLines';
import TariefChoiceDialog from './TariefChoiceDialog';
import { convertToHourLine, hourLineChange, withHourLineEdit } from './hourLineChoice';
import { confirmThen } from '@/utils/confirmDialog';

const HEADER_HEIGHT = ROW_HEIGHT * 2;

export const CostGrid: React.FC = () => {
  const { t, i18n } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  /** Voorvoegsel voor de id van de actieve cel (aria-activedescendant); er kunnen twee grids naast elkaar staan. */
  const gridId = useId();
  // Zichtbare breedte van de grid (zonder panelen ernaast), voor het meetregel-tabelletje.
  const [containerWidth, setContainerWidth] = useState(0);
  const {
    items,
    activeRow,
    activeCol,
    isEditing,
    selectionStart,
    selectionEnd,
    cellSelectionStart,
    cellSelectionEnd,
    setCellSelection,
    showHoeveelheid,
    showSoort,
    gridZoom,
    setGridZoom,
    setScrollTop,
    setViewportHeight,
    setActiveCell,
    setActiveCellExtend,
    startEditing,
    toggleCollapse,
    addItem,
    pushHistory,
  } = useAppStoreFields(
    'items', 'activeRow', 'activeCol', 'isEditing', 'selectionStart', 'selectionEnd',
    'cellSelectionStart', 'cellSelectionEnd', 'setCellSelection', 'showHoeveelheid', 'showSoort',
    'gridZoom', 'setGridZoom', 'setScrollTop', 'setViewportHeight', 'setActiveCell',
    'setActiveCellExtend', 'startEditing', 'toggleCollapse', 'addItem', 'pushHistory',
  );

  const moveItems = useAppStore((s) => s.moveItems);
  const getSelectedRowIndices = useAppStore((s) => s.getSelectedRowIndices);
  const selectedColumns = useAppStore((s) => s.selectedColumns);
  const clearSelectedColumns = useAppStore((s) => s.clearSelectedColumns);

  // Track whether mouse is being dragged for cell selection
  const isDraggingRef = useRef(false);

  const gridView = useAppStore((s) => s.gridView);
  const columnWidths = useAppStore((s) => s.columnWidths);
  const cellView = useCellView();

  const branchesEnabled = useAppStore(s => s.schedule.branchesEnabled ?? false);
  // i18n.language in de deps: bij taalwissel opnieuw oplossen zodat
  // kolomlabels/-tooltips in de nieuwe taal doorsijpelen naar de rijen.
  const columns = useMemo(() => getColumnsForView(gridView, branchesEnabled), [gridView, branchesEnabled, i18n.language]);
  const changeTrackingSince = useAppStore(s => s.schedule.changeTrackingSince);
  const changeDisplayMode = useAppStore(s => s.schedule.changeDisplayMode ?? 'row');

  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; rowIndex: number; itemId?: string } | null>(null);
  const [newOrderLine, setNewOrderLine] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<{ rowId: string; pos: 'before' | 'after' | 'inside' } | null>(null);
  const [draggingIds, setDraggingIds] = useState<Set<string>>(new Set());
  const [excelPickerItem, setExcelPickerItem] = useState<CostItem | null>(null);
  const [quantityLinkItem, setQuantityLinkItem] = useState<CostItem | null>(null);
  const [saveRecipeItem, setSaveRecipeItem] = useState<CostItem | null>(null);
  const [codePickerItem, setCodePickerItem] = useState<CostItem | null>(null);

  const activeBranchId = useAppStore(s => s.schedule.activeBranchId);
  const allBranches = useAppStore(s => s.schedule.branches ?? EMPTY_BRANCHES);
  const getGridRows = useAppStore(s => s.getGridRows);
  // Totalen over alleen de gekozen variant, net als de rijen (knownbug 264).
  const scopedItems = useVariantItems();
  const activeDocumentId = useAppStore(s => s.activeDocumentId);
  // DE gerenderde rijenlijst — gedeeld met alle index-consumers (paneel,
  // plakken, sneltoetsen, zoeken) via dezelfde store-selector, zodat
  // rij-indices overal hetzelfde item aanwijzen.
  const { visibleItems, chapterFooterIds } = useMemo(() => {
    const rows = getGridRows();
    return {
      visibleItems: rows,
      chapterFooterIds: new Set<string>(rows.filter(r => isFooterRow(r.id)).map(r => r.id)),
    };
  }, [items, getGridRows, gridView, branchesEnabled, activeBranchId, allBranches]);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const underPointer = (e.target as HTMLElement).closest('[data-row-index]');
      // Via het toetsenbord (Shift+F10, de menutoets) ligt er geen rij onder de
      // muis: dan geldt de actieve rij, en opent het menu bij de actieve cel.
      const byKeyboard = !underPointer && e.button !== 2;
      const target = underPointer ?? (byKeyboard ? containerRef.current?.querySelector(`[data-row-index="${activeRow}"]`) : null);
      if (!target) return;
      const rowIndex = parseInt(target.getAttribute('data-row-index')!, 10);
      if (isNaN(rowIndex) || rowIndex < 0 || rowIndex >= visibleItems.length) return;
      const clickedItemForCtx = visibleItems[rowIndex];
      if (selectionStart != null && selectionEnd != null) {
        const min = Math.min(selectionStart, selectionEnd);
        const max = Math.max(selectionStart, selectionEnd);
        if (rowIndex < min || rowIndex > max) {
          setActiveCell(rowIndex, activeCol, clickedItemForCtx?.id);
        }
      } else {
        setActiveCell(rowIndex, activeCol, clickedItemForCtx?.id);
      }
      // Correct for CSS zoom: clientX/Y are in viewport coords, but the menu
      // is rendered inside the zoomed container, so divide by zoom factor
      const zoomFactor = gridZoom / 100;
      // Store the item ID alongside rowIndex — id-lookup is robuust, ook al
      // delen CostGrid en GridContextMenu inmiddels dezelfde getGridRows-lijst.
      const clickedItem = visibleItems[rowIndex];
      if (!clickedItem) return;
      const anchor = byKeyboard ? (target.querySelector('.grid-cell.active') ?? target).getBoundingClientRect() : null;
      const hc = anchor ? toHostCoords(anchor.left, anchor.bottom) : toHostCoords(e.clientX, e.clientY);
      setContextMenu({ x: hc.x / zoomFactor, y: hc.y / zoomFactor, rowIndex, itemId: clickedItem.id });
    },
    [visibleItems, setActiveCell, activeRow, activeCol, selectionStart, selectionEnd, gridZoom]
  );

  // Effective column widths: hide 'hoeveelheid' column when toggle is off,
  // and hide any column the user has hidden via the column header menu.
  const hiddenColumns = useAppStore((s) => s.hiddenColumns);
  const country = useAppStore((s) => s.schedule.country);
  const ownColumnWidths = useMemo(() => {
    return columns.map((col) => {
      if (hiddenByQuantityToggle(col.key, gridView, showHoeveelheid, showSoort)) return 0;
      if (isColumnHidden(hiddenColumns, gridView, col.key, country)) return 0;
      return getColumnWidth(columnWidths, gridView, col);
    });
  }, [columns, columnWidths, showHoeveelheid, showSoort, hiddenColumns, gridView, country]);
  // The columns share the room left in the pane. While a column is being
  // dragged the others stay as they were, so the edge follows the mouse.
  const freeFill = useMemo(
    () => columnFill(columns, ownColumnWidths, columnWidths, gridView, containerWidth),
    [columns, ownColumnWidths, columnWidths, gridView, containerWidth],
  );
  const [heldFill, setHeldFill] = useState<number[] | null>(null);
  const fill = heldFill ?? freeFill;
  const effectiveColumnWidths = useMemo(
    () => ownColumnWidths.map((width, i) => (
      columnWidths[columnWidthKey(gridView, columns[i].key)] !== undefined ? width : width + (fill[i] ?? 0)
    )),
    [ownColumnWidths, columns, columnWidths, gridView, fill],
  );

  // Compute resource totals (only in wpcalc view)
  const resourceTotalsMap = useMemo(() => {
    if (gridView !== 'wpcalc') return null;
    return computeResourceTotals(scopedItems);
  }, [gridView, scopedItems]);

  // Meetregels (#96) staan in UI-1 als tabelletje direct onder de post; de
  // rij is dan hoger, de cellen zelf blijven op de gewone hoogte.
  const showsMeasurements = useCallback((item: CostItem | undefined): boolean =>
    !!item && MEASUREMENT_VIEWS.has(gridView) && !item.isCollapsed && hasMeasurementLines(item),
  [gridView]);

  // Extra and omitted work (#46) stands under the row it is about, as lines that are no rows of the estimate.
  const execution = useAppStore(s => s.schedule.execution);
  const contract = useAppStore(s => s.schedule.contract);
  const orderLinesAfter = useMemo(() => placeOrderLines(visibleItems, orderLines(scopedItems, { execution, contract })), [visibleItems, scopedItems, execution, contract]);

  const getRowHeight = useCallback((index: number) => {
    const item = visibleItems[index];
    const main = getMainRowHeight(index) + (orderLinesAfter.get(item?.id)?.length ?? 0) * ROW_HEIGHT;
    return showsMeasurements(item) ? main + measurementBlockHeight(item) : main;
    // getMainRowHeight leest visibleItems, gridView, columns en de breedtes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleItems, showsMeasurements, orderLinesAfter, gridView, columns, effectiveColumnWidths]);

  function getMainRowHeight(index: number): number {
    const item = visibleItems[index];
    if (item?.rowType === 'witregel') {
      const lineCount = Math.max(1, (item.description.match(/\n/g) || []).length + 1);
      return Math.max(ROW_HEIGHT, lineCount * ROW_HEIGHT);
    }
    // Tekstregels: terugloop — schat het aantal regels op basis van de
    // beschikbare omschrijvingsbreedte en laat de rij meegroeien.
    if (item?.rowType === 'tekstregel' && item.description) {
      const descIdx = columns.findIndex(c => c.key === 'description');
      const descW = (effectiveColumnWidths[descIdx] ?? 300) - (item.depth * 16 + 4) - 10;
      const charsPerLine = Math.max(10, Math.floor(descW / 5.8));
      const lines = Math.min(8, Math.max(1, Math.ceil(item.description.length / charsPerLine)));
      if (lines > 1) return 10 + lines * 13;
    }
    // In wpcalc view, chapters get 8px top spacing (except the first)
    if (gridView === 'wpcalc' && item?.rowType === 'chapter' && !item.parentId && index > 0) {
      return ROW_HEIGHT + 8;
    }
    return ROW_HEIGHT;
  }

  const { startIndex, endIndex, totalHeight, offsetY, rowOffsets } = useGridVirtualizer(
    visibleItems.length,
    getRowHeight,
  );
  const { handleKeyDown } = useGridNavigation(visibleItems.length, visibleItems);
  const { commitEdit } = useGridEditing();

  // Typen in een lege begroting maakt een rij en vult die: samen één stap (#278).
  const typedRowStep = useRef<ReturnType<typeof useAppStore.getState>['undoStack'][number] | null>(null);
  useEffect(() => { if (!isEditing) typedRowStep.current = null; }, [isEditing]);
  const commitCell = useCallback((item: CostItem, colIndex: number, value: string) => {
    commitEdit(item, colIndex, value);
    const added = typedRowStep.current;
    const { undoStack } = useAppStore.getState();
    if (added && undoStack[undoStack.length - 2] === added) useAppStore.setState({ undoStack: undoStack.slice(0, -1) });
    typedRowStep.current = null;
  }, [commitEdit]);

  // Compute normalized cell selection bounds
  const cellSelBounds = useMemo(() => {
    if (!cellSelectionStart || !cellSelectionEnd) return null;
    return {
      minRow: Math.min(cellSelectionStart.row, cellSelectionEnd.row),
      maxRow: Math.max(cellSelectionStart.row, cellSelectionEnd.row),
      minCol: Math.min(cellSelectionStart.col, cellSelectionEnd.col),
      maxCol: Math.max(cellSelectionStart.col, cellSelectionEnd.col),
    };
  }, [cellSelectionStart, cellSelectionEnd]);

  const selectedRowSet = useMemo(() => {
    const set = new Set<number>();
    if (selectionStart != null && selectionEnd != null) {
      const min = Math.min(selectionStart, selectionEnd);
      const max = Math.max(selectionStart, selectionEnd);
      for (let i = min; i <= max; i++) {
        set.add(i);
      }
    }
    return set;
  }, [selectionStart, selectionEnd]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportHeight(entry.contentRect.height - HEADER_HEIGHT);
        setContainerWidth(entry.contentRect.width);
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
    // Observing again after a zoom measures the pane anew: the grid then holds more or fewer pixels.
  }, [setViewportHeight, ROW_HEIGHT, gridZoom]);

  // Ctrl+scroll zoom (non-passive for preventDefault)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY > 0 ? -5 : 5;
        setGridZoom(gridZoom + delta);
      }
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, [gridZoom, setGridZoom]);

  // A new line of extra work comes into view with the focus in its quantity. It can stand under many rows of the post.
  useEffect(() => {
    const container = containerRef.current;
    if (!newOrderLine || !container) return;
    const index = visibleItems.findIndex(item => orderLinesAfter.get(item.id)?.some(line => line.id === newOrderLine));
    const field = container.querySelector<HTMLElement>(`[data-order-line="${newOrderLine}"] input`);
    if (index >= 0 && !field && (index < startIndex || index > endIndex)) { container.scrollTop = Math.max(0, rowOffsets[index] - HEADER_HEIGHT); setScrollTop(container.scrollTop); return; }
    setNewOrderLine(null);
    // After the menu gave the focus back to the table.
    requestAnimationFrame(() => { field?.scrollIntoView?.({ block: 'nearest' }); field?.focus(); });
  }, [newOrderLine, visibleItems, orderLinesAfter, rowOffsets, startIndex, endIndex, setScrollTop]);

  // Auto-scroll to keep active row visible
  useEffect(() => {
    const container = containerRef.current;
    if (!container || isEditing) return;
    const currentScroll = container.scrollTop;
    const rowTop = rowOffsets[activeRow] ?? activeRow * ROW_HEIGHT;
    // Alleen de rij zelf, niet de meetregels eronder (#96): anders schuift
    // een post met een lang tabelletje uit beeld bij het naar beneden gaan.
    const rowBottom = rowTop + getMainRowHeight(activeRow);
    const visibleTop = currentScroll + HEADER_HEIGHT;
    const visibleBottom = currentScroll + container.clientHeight;
    if (rowTop < visibleTop) {
      container.scrollTop = Math.max(0, rowTop - HEADER_HEIGHT);
    } else if (rowBottom > visibleBottom) {
      container.scrollTop = rowBottom - container.clientHeight + HEADER_HEIGHT;
    }
  }, [activeRow, isEditing]);

  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      setScrollTop((e.target as HTMLDivElement).scrollTop);
    },
    [setScrollTop]
  );

  // Ctrl+scroll-zoom loopt uitsluitend via de native non-passive listener
  // hierboven — een tweede React onWheel-handler vuurde dubbel per tik.


  // De rijen krijgen vaste handlers (useStableCallback): een rij die niet
  // verandert, tekent niet opnieuw en werkt toch altijd op de laatste stand.
  const handleCellClick = useStableCallback(
    (row: number, col: number, shiftKey: boolean) => {
      // Footerrijen: alleen de uren-cel (hoeveelheid) is interactief — klik
      // opent direct de cel-editor (uren hoofdstuk naar rato).
      const item = visibleItems[row];
      if (item?.id.startsWith('footer:')) {
        if (isHoursColumn(columns[col]?.key ?? '') && !shiftKey) {
          setActiveCell(row, col, item.id);
          requestAnimationFrame(() => startEditing());
        }
        return;
      }

      if (shiftKey) {
        setActiveCellExtend(row, col);
      } else {
        setActiveCell(row, col, item?.id);
        const colDef = columns[col];
        if (colDef?.editable && item && isCellEditable(colDef.key, item.rowType, gridView)) {
          requestAnimationFrame(() => startEditing());
        }
      }
    }
  );

  const updateItem = useAppStore((s) => s.updateItem);

  // Map resource column keys to resourceType values
  const RESOURCE_COL_MAP: Record<string, string> = {
    materiaalTotal: 'materiaal',
    arbeidTotal: 'arbeid',
    materieelTotal: 'materieel',
    stelpostTotal: 'overig',
    onderaannemingTotal: 'onderaannemer',
  };

  const handleCellDoubleClick = useStableCallback(
    (row: number, col: number) => {
      const item = visibleItems[row];
      setActiveCell(row, col, item?.id);
      const colDef = columns[col];
      if (!item) return;
      // Footerrijen: alleen de uren-cel start een edit
      if (item.id.startsWith('footer:')) {
        if (isHoursColumn(colDef?.key ?? '')) startEditing();
        return;
      }

      // Nr-kolom: dubbelklik opent de coderingskiezer (STABU / NL-SfB) i.p.v.
      // tekstinvoer, zodat je een standaardcode kunt kiezen of er zelf één toevoegt.
      if (colDef?.key === 'rowNumber' && item.rowType !== 'witregel') {
        setCodePickerItem(item);
        return;
      }

      // In wpcalc view: double-click on resource column sets resourceType
      if (gridView === 'wpcalc' && item.rowType === 'regel' && RESOURCE_COL_MAP[colDef.key]) {
        // Wordt het arbeid in uren met een uurloon: zelfde vraag als bij typen (#173).
        const resourceType = RESOURCE_COL_MAP[colDef.key];
        const hourLine = hourLineChange(item, withHourLineEdit(item, 'resource-select', resourceType), useAppStore.getState().schedule);
        confirmThen(hourLine.question, () => {
          pushHistory(items, t('changeResourceType'));
          updateItem(item.id, 'resourceType', resourceType);
          if (hourLine.convert) convertToHourLine(item.id);
        });
        return;
      }

      if (colDef?.editable && item && isCellEditable(colDef.key, item.rowType, gridView)) {
        startEditing();
      }
    }
  );

  const handleCellMouseDown = useStableCallback(
    (row: number, col: number, shiftKey: boolean) => {
      const item = visibleItems[row];
      if (item?.id.startsWith('footer:')) return;
      // In het grid klikken heft een kolomselectie op — anders blijft de
      // koprij oplichten terwijl je allang ergens anders werkt.
      if (selectedColumns.length > 0) clearSelectedColumns();
      if (shiftKey && cellSelectionStart) {
        // Extend from existing start
        setCellSelection(cellSelectionStart, { row, col });
      } else if (shiftKey) {
        // Shift+klik zonder celbereik breidt de RIJselectie uit (handleCellClick).
        // Hier geen bereik van één cel maken: dan kopieerde Ctrl+C alleen die
        // ene cel in plaats van de geselecteerde regels (knownbug 26).
        isDraggingRef.current = false;
        return;
      } else {
        setCellSelection({ row, col }, { row, col });
      }
      isDraggingRef.current = true;
    }
  );

  const handleCellMouseEnter = useStableCallback(
    (row: number, col: number) => {
      if (!isDraggingRef.current || !cellSelectionStart) return;
      setCellSelection(cellSelectionStart, { row, col });
    }
  );

  // Global mouseup to end drag selection
  useEffect(() => {
    const handleMouseUp = () => {
      isDraggingRef.current = false;
    };
    window.addEventListener('mouseup', handleMouseUp);
    return () => window.removeEventListener('mouseup', handleMouseUp);
  }, []);

  const editorOffsetX = useMemo(() => {
    let x = 0;
    for (let i = 0; i < activeCol; i++) {
      x += effectiveColumnWidths[i];
    }
    return x;
  }, [activeCol, effectiveColumnWidths]);

  const editorWidth = effectiveColumnWidths[activeCol] ?? columns[activeCol]?.width ?? 100;

  const visibleSlice = useMemo(
    () => visibleItems.slice(startIndex, endIndex + 1),
    [visibleItems, startIndex, endIndex]
  );

  // Een post waarin nog getypt wordt en die uit beeld is gescrold, blijft
  // met zijn meetregels staan (#139): anders ging een half getypte formule
  // verloren. Hij staat vóór of ná de zichtbare rijen in dezelfde lijst, met
  // dezelfde sleutel, zodat React het tabelletje (en de focus) houdt.
  const editingMeasurementPost = useEditingMeasurementPost();
  const renderedRows = useMemo(() => {
    const rows = visibleSlice.map((item, i) => ({ item, rowIndex: startIndex + i, pinned: false }));
    if (!editingMeasurementPost) return rows;
    const index = visibleItems.findIndex((i) => i.id === editingMeasurementPost);
    if (index < 0 || (index >= startIndex && index <= endIndex) || !showsMeasurements(visibleItems[index])) return rows;
    const pinned = { item: visibleItems[index], rowIndex: index, pinned: true };
    return index < startIndex ? [pinned, ...rows] : [...rows, pinned];
  }, [visibleSlice, visibleItems, startIndex, endIndex, editingMeasurementPost, showsMeasurements]);

  const itemDepth = useMemo(() => new Map(orderLinesAfter.size > 0 ? visibleItems.map(item => [item.id, item.depth]) : []), [orderLinesAfter, visibleItems]);
  const hideTotalSet = useMemo(() => computeHideTotalSet(items), [items]);
  // Welke rijen hebben daadwerkelijk iets onder zich? Alleen die krijgen een
  // klikbare chevron; lege posten houden de plek vrij zodat de omschrijving
  // niet per rij verspringt.
  // Een post met meetregels heeft in UI-1 ook iets om in te klappen.
  const parentIds = useMemo(() => {
    const ids = computeParentIds(items);
    if (MEASUREMENT_VIEWS.has(gridView)) for (const it of items) if (hasMeasurementLines(it)) ids.add(it.id);
    return ids;
  }, [items, gridView]);

  // Plek van het meetregel-tabelletje: ingesprongen onder de omschrijving.
  const descriptionLeft = useMemo(() => {
    const idx = columns.findIndex(c => c.key === 'description');
    return effectiveColumnWidths.slice(0, Math.max(0, idx)).reduce((s, w) => s + (w ?? 0), 0);
  }, [columns, effectiveColumnWidths]);
  const gridWidth = useMemo(() => effectiveColumnWidths.reduce((s, w) => s + (w ?? 0), 0), [effectiveColumnWidths]);
  // Rechterrand van de kolom met de hoeveelheid van de post: daar komt het
  // totaal van de meetregels onder (#96).
  const quantityRight = useMemo(() => {
    let idx = columns.findIndex(c => c.key === 'hoeveelheid');
    if (idx < 0) idx = columns.findIndex(c => c.key === 'quantity');
    if (idx < 0) return null;
    return effectiveColumnWidths.slice(0, idx + 1).reduce((s, w) => s + (w ?? 0), 0);
  }, [columns, effectiveColumnWidths]);
  /**
   * Breedte van het meetregel-tabelletje: tot onder de hoeveelheid, maar
   * nooit voorbij het zichtbare deel van de grid (een paneel ernaast), en
   * niet smaller dan nodig voor alle kolommen (ook de eigen kolommen, #139).
   */
  const measurementWidth = (indent: number, columnCount: number): number => {
    const anchor = quantityRight != null ? quantityRight + MEASUREMENT_TRAILING : indent + 780;
    const visible = containerWidth > 0 ? containerWidth - 8 : Infinity;
    return Math.max(measurementMinWidth(columnCount), Math.min(anchor, visible, gridWidth) - indent);
  };

  // Zoeken & vervangen (Ctrl+F) — zwevend paneel rechtsboven in het grid
  const [showFindReplace, setShowFindReplace] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!eventInsideHost(e)) return;
      if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        setShowFindReplace(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // De zoekknop in de lint (#190).
  useFindRequest(() => setShowFindReplace(true));

  const insertRegelBelow = useAppStore((s) => s.insertRegelBelow);
  const handleAddRow = useStableCallback(
    (rowIndex: number) => {
      const item = visibleItems[rowIndex];
      if (!item || item.id.startsWith('footer:')) return;
      pushHistory(items, t('addRow'));
      insertRegelBelow(item.id);
    }
  );

  const handleContainerKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (visibleItems.length === 0 && !e.ctrlKey && !e.metaKey) {
        if (e.key === 'Enter' || (e.key.length === 1 && !e.altKey)) {
          e.preventDefault();
          pushHistory(useAppStore.getState().items, t('addRow'));
          const newId = addItem(null);
          // In Omschrijving: kolom 1 is niet in te vullen, daar ging de getypte letter verloren (#278).
          setActiveCell(0, Math.max(0, columns.findIndex((c) => c.key === 'description')), newId);
          if (e.key.length === 1) {
            const { undoStack } = useAppStore.getState();
            typedRowStep.current = undoStack[undoStack.length - 1] ?? null;
            startEditing(e.key);
          }
          return;
        }
      }
      // Shift+F10 en de menutoets openen het contextmenu van de actieve rij.
      if (e.target === e.currentTarget && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) {
        handleContextMenu(e as unknown as React.MouseEvent);
        return;
      }
      // Pijl omhoog op de bovenste rij gaat naar de kolomkop (knownbug 200).
      if (e.target === e.currentTarget && e.key === 'ArrowUp' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && activeRow <= 0) {
        e.preventDefault();
        focusHeader(e.currentTarget.querySelectorAll<HTMLElement>('.grid-header-cell')[activeCol]);
        return;
      }
      handleKeyDown(e);
    },
    [activeRow, activeCol, visibleItems.length, handleKeyDown, handleContextMenu, addItem, setActiveCell, startEditing, pushHistory, columns, t]
  );

  // Alt+pijl en Ctrl+D gelden ook terwijl een cel openstaat, want een klik op
  // een cel opent hem al. Eerst de cel verlaten: dat legt hem vast, net als
  // ergens anders klikken.
  const handleShortcutWhileEditing = useCallback((e: React.KeyboardEvent) => {
    const shortcut = (e.target as HTMLElement).classList.contains('grid-cell-editor') ? gridShortcut(e) : null;
    if (!shortcut) return;
    e.preventDefault();
    e.stopPropagation();
    containerRef.current?.focus({ preventScroll: true });
    shortcut();
  }, []);
  // Een klik op de doelcel opent hem: een gekopieerd blok cellen gaat ook dan over de cellen.
  const handlePasteWhileEditing = useCallback((e: React.ClipboardEvent) => {
    if (!(e.target as HTMLElement).classList.contains('grid-cell-editor') || !isCopiedBlock(e.clipboardData.getData('text/plain'))) return;
    e.preventDefault();
    e.stopPropagation();
    containerRef.current?.focus({ preventScroll: true });
    pasteCells();
  }, []);

  // Drag-and-drop handlers
  // ── Pointer-gebaseerd rij-slepen ──
  // HTML5 drag&drop werkt niet binnen Tauri-webviews zolang de native
  // drag-drop-handler aanstaat (die is nodig om bestanden de app in te
  // slepen). Daarom slepen we rijen zelf met pointer-events via de gutter.
  const dropHintRef = useRef<typeof dropHint>(null);
  useEffect(() => { dropHintRef.current = dropHint; }, [dropHint]);

  const handleRowPointerDown = useStableCallback((e: React.PointerEvent, rowIndex: number, itemId: string) => {
    if (e.button !== 0) return;
    const selIndices = getSelectedRowIndices();
    let ids: string[];
    if (selIndices.includes(rowIndex) && selIndices.length > 1) {
      ids = selIndices
        .map((i) => visibleItems[i]?.id)
        .filter((id): id is string => !!id && !id.startsWith('footer:'));
    } else {
      ids = [itemId];
    }
    const idSet = new Set(ids);
    let started = false;
    const startY = e.clientY;

    const onMove = (ev: PointerEvent) => {
      if (!started) {
        if (Math.abs(ev.clientY - startY) < 4) return; // sleep-drempel
        started = true;
        setDraggingIds(new Set(ids));
      }
      ev.preventDefault();
      const rowEl = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-row-index]') as HTMLElement | null;
      if (!rowEl) { setDropHint(null); return; }
      const idx = Number(rowEl.getAttribute('data-row-index'));
      const target = visibleItems[idx];
      if (!target || target.id.startsWith('footer:') || idSet.has(target.id)) { setDropHint(null); return; }
      const rect = rowEl.getBoundingClientRect();
      const y = ev.clientY - rect.top;
      const h = rect.height;
      const canInside = target.rowType === 'chapter' || target.rowType === 'begrotingspost' || target.rowType === 'bewakingspost';
      let pos: 'before' | 'after' | 'inside';
      if (canInside) pos = y < h / 3 ? 'before' : y > (2 * h) / 3 ? 'after' : 'inside';
      else pos = y < h / 2 ? 'before' : 'after';
      setDropHint((prev) => (prev?.rowId === target.id && prev.pos === pos ? prev : { rowId: target.id, pos }));
      // Auto-scroll bij de randen
      const scrollEl = containerRef.current;
      if (scrollEl) {
        const r = scrollEl.getBoundingClientRect();
        if (ev.clientY - r.top < 40 + HEADER_HEIGHT) scrollEl.scrollTop = Math.max(0, scrollEl.scrollTop - 10);
        else if (r.bottom - ev.clientY < 40) scrollEl.scrollTop += 10;
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const hint = dropHintRef.current;
      setDropHint(null);
      setDraggingIds(new Set());
      if (started && hint) {
        // Alleen een undo-stap als er echt iets verplaatst is (een zet naar
        // dezelfde plek laat de rijen ongemoeid).
        const before = useAppStore.getState().items;
        moveItems(ids, hint.rowId, hint.pos);
        if (useAppStore.getState().items !== before) pushHistory(before, t('grid:undo.moveRow'));
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });

  const closeCodePicker = useCallback(() => setCodePickerItem(null), []);
  const handlePickCode = useStableCallback((entry: CodeEntry) => {
    if (codePickerItem) {
      pushHistory(items, t('grid:undo.pickCode'));
      updateItem(codePickerItem.id, 'code', entry.code);
      // Lege omschrijving aanvullen met de standaard-omschrijving van de code.
      if (!codePickerItem.description.trim() && entry.description) {
        updateItem(codePickerItem.id, 'description', entry.description);
      }
    }
    setCodePickerItem(null);
  });

  const isWpcalcView = gridView === 'wpcalc';
  const showSumBar = useAppStore((s) => s.settings.showSumBar === true);
  // The grid is its own bottom-nav tab now; "Uren & Staart" is a separate
  // content view (UrenStaartView), so the grid always renders here.
  const showGrid = true;

  return (
    <div className={`cost-grid-wrapper${isWpcalcView ? ' grid-view-wpcalc-wrapper' : ''}`}>
      <TariefChoiceDialog />
      <FindReplaceDialog
        open={showFindReplace}
        onClose={() => {
          setShowFindReplace(false);
          // Focus terug naar het grid: anders staat hij op <body> en werken
          // pijltjes en Ctrl+C/X/V pas weer na een klik (knownbug 44).
          requestAnimationFrame(() => containerRef.current?.focus({ preventScroll: true }));
        }}
      />
      <div
        ref={containerRef}
        className={`cost-grid${isWpcalcView ? ' grid-view-wpcalc' : ''}`}
        tabIndex={0}
        role="grid"
        aria-label={uiText('budget', 'Estimate')}
        aria-rowcount={visibleItems.length + 1}
        aria-colcount={columns.length}
        aria-activedescendant={visibleItems[activeRow] ? `${gridId}-active` : undefined}
        onKeyDown={handleContainerKeyDown}
        onKeyDownCapture={handleShortcutWhileEditing}
        onPasteCapture={handlePasteWhileEditing}
        onScroll={handleScroll}
        onContextMenu={handleContextMenu}
        style={{ zoom: gridZoom / 100, display: showGrid ? undefined : 'none' }}
      >
        <GridHeader widths={effectiveColumnWidths} onResizing={(active) => setHeldFill(active ? fill : null)} />
        <div role="presentation" style={{ height: totalHeight, position: 'relative', width: effectiveColumnWidths.reduce((s, w) => s + (w ?? 0), 0) }}>
          <div role="presentation" style={{ transform: `translateY(${offsetY}px)` }}>
            {renderedRows.map(({ item, rowIndex, pinned }) => {
              const block = showsMeasurements(item);
              const indent = descriptionLeft + item.depth * 16 + 22;
              return (
                <React.Fragment key={item.id}>
                {!pinned && <GridRow
                  item={item}
                  gridId={gridId}
                  rowIndex={rowIndex}
                  activeRow={activeRow}
                  activeCol={activeCol}
                  isSelected={selectedRowSet.has(rowIndex)}
                  isChanged={changeTrackingSince ? isItemChangedSince(item, changeTrackingSince) : false}
                  changeMode={changeDisplayMode}
                  changedFields={changeTrackingSince && changeDisplayMode === 'cell'
                    ? [...changedFieldsSince(item, changeTrackingSince)].sort().join(',')
                    : undefined}
                  hideTotal={hideTotalSet.has(item.id)}
                  hasChildren={parentIds.has(item.id)}
                  rowHeight={getMainRowHeight(rowIndex)}
                  columns={columns}
                  columnWidths={effectiveColumnWidths}
                  isChapterFooter={chapterFooterIds.has(item.id)}
                  resourceTotals={
                    chapterFooterIds.has(item.id)
                      ? resourceTotalsMap?.get(item.id.replace('footer:', ''))
                      : resourceTotalsMap?.get(item.id)
                  }
                  cellView={cellView}
                  cellSelectionMinRow={cellSelBounds?.minRow}
                  cellSelectionMaxRow={cellSelBounds?.maxRow}
                  cellSelectionMinCol={cellSelBounds?.minCol}
                  cellSelectionMaxCol={cellSelBounds?.maxCol}
                  dropHintPosition={dropHint?.rowId === item.id ? dropHint.pos : null}
                  isDragging={draggingIds.has(item.id)}
                  onCellClick={handleCellClick}
                  onCellDoubleClick={handleCellDoubleClick}
                  onCellMouseDown={handleCellMouseDown}
                  onCellMouseEnter={handleCellMouseEnter}
                  onToggleCollapse={toggleCollapse}
                  onAddRow={handleAddRow}
                  onPointerDownRow={handleRowPointerDown}
                />}
                {block && (
                  <MeasurementLinesBlock
                    item={item}
                    left={indent}
                    width={measurementWidth(indent, item.measurementColumns?.length ?? 0)}
                    pinnedTop={pinned ? (rowOffsets[rowIndex] ?? 0) + getMainRowHeight(rowIndex) - offsetY : undefined}
                  />
                )}
                {!pinned && orderLinesAfter.get(item.id)?.map(line => <OrderLineRows key={line.id} line={line} depth={itemDepth.get(line.rowId) ?? 0} columns={columns} widths={effectiveColumnWidths} items={scopedItems} />)}
                </React.Fragment>
              );
            })}
          </div>
          {isEditing && visibleItems[activeRow] && (
            <GridCellEditor
              key={`${visibleItems[activeRow].id}:${activeCol}`}
              item={visibleItems[activeRow]}
              colIndex={activeCol}
              style={{
                position: 'absolute',
                top: rowOffsets[activeRow] ?? activeRow * ROW_HEIGHT,
                left: editorOffsetX,
                width: editorWidth,
                height: getMainRowHeight(activeRow),
                zIndex: 10,
              }}
              onCommit={commitCell}
            />
          )}
        </div>
        {/* The key builds the totals anew for each estimate: in the desktop app the open rows kept showing the amounts of the one before (#384). */}
        {visibleItems.length > 0 && <GridTotals key={activeDocumentId} items={scopedItems} columns={columns} widths={effectiveColumnWidths} />}
        {visibleItems.length === 0 && (
          <div className="grid-empty-state">
            {t("addRowHint")}
          </div>
        )}
        {contextMenu && (
          <GridContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            rowIndex={contextMenu.rowIndex}
            itemId={contextMenu.itemId}
            onClose={() => setContextMenu(null)}
            onExcelLink={(item) => { setContextMenu(null); setExcelPickerItem(item); }}
            onQuantityLink={(item) => { setContextMenu(null); setQuantityLinkItem(item); }}
            onSaveRecipe={(item) => { setContextMenu(null); setSaveRecipeItem(item); }}
            onOrderLine={setNewOrderLine}
          />
        )}
      </div>
      {saveRecipeItem && <SaveRecipeDialog post={saveRecipeItem} onClose={() => setSaveRecipeItem(null)} />}
      {showSumBar && <GridSumBar item={visibleItems[activeRow]} />}
      <ExcelCellPicker
        open={!!excelPickerItem}
        initialLink={excelPickerItem?.excelLink}
        onSelect={(link: ExcelLink, value: number | null) => {
          if (excelPickerItem) {
            pushHistory(items, t('grid:undo.excelLink'));
            updateItem(excelPickerItem.id, 'excelLink', link);
            if (value !== null) {
              updateItem(excelPickerItem.id, 'quantity', value);
            }
          }
          setExcelPickerItem(null);
        }}
        onCancel={() => setExcelPickerItem(null)}
      />
      {quantityLinkItem && (
        <QuantityPicker
          onClose={() => setQuantityLinkItem(null)}
          onPick={(link, value) => {
            applyQuantityLink(quantityLinkItem.id, link, value, t('grid:undo.quantityLink'));
            setQuantityLinkItem(null);
          }}
        />
      )}
      <CodePickerModal open={!!codePickerItem} onClose={closeCodePicker} onPick={handlePickCode} />
    </div>
  );
};
