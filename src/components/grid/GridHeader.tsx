import { getHostRoot, toHostCoords } from '@/lib/hostRoot';
import React, { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ROW_HEIGHT, getColumnWidth, getColumnsForView, hiddenByQuantityToggle, isColumnHidden } from './gridConstants';
import { useAppStore } from '@/state/appStore';
import { ColumnHeaderMenu } from './ColumnHeaderMenu';
import type { GridColumn } from '@/types/costModel';
import { getGridCellDisplayValue } from '@/services/clipboard/excelClipboard';
import { getScopedPostHours } from '@/services/grid/postHours';
import { effectiveTarieven } from '@/services/calculation/calculator';

interface GridHeaderProps {
  /** The widths the rows are drawn with; without them the header works out its own. */
  widths?: number[];
  /** A column edge is picked up (true) or let go (false). */
  onResizing?: (active: boolean) => void;
}

export const GridHeader: React.FC<GridHeaderProps> = ({ widths, onResizing }) => {
  // useTranslation zorgt óók voor een herrender bij taalwissel, zodat
  // getColumnsForView de labels in de nieuwe taal oplost.
  useTranslation('grid');
  const gridView = useAppStore((s) => s.gridView);
  const columnWidths = useAppStore((s) => s.columnWidths);
  const setColumnWidth = useAppStore((s) => s.setColumnWidth);
  const showHoeveelheid = useAppStore((s) => s.showHoeveelheid);
  const showSoort = useAppStore((s) => s.showSoort);
  const hiddenColumns = useAppStore((s) => s.hiddenColumns);
  const country = useAppStore((s) => s.schedule.country);
  const selectedColumns = useAppStore((s) => s.selectedColumns);
  const selectColumn = useAppStore((s) => s.selectColumn);
  const resizing = useRef<{ column: GridColumn; startX: number; startWidth: number } | null>(null);

  const branchesEnabled = useAppStore((s) => s.schedule.branchesEnabled ?? false);
  const columns = getColumnsForView(gridView, branchesEnabled);

  const [menu, setMenu] = useState<{ x: number; y: number; column: GridColumn } | null>(null);

  // A column is collapsed to width 0 when hidden via the menu, or (legacy) the
  // hoeveelheid toggle is off.
  const isHidden = useCallback(
    (col: GridColumn) =>
      hiddenByQuantityToggle(col.key, gridView, showHoeveelheid, showSoort) || isColumnHidden(hiddenColumns, gridView, col.key, country),
    [showHoeveelheid, showSoort, hiddenColumns, gridView, country]
  );

  const widthOf = (col: GridColumn, index: number) => (isHidden(col) ? 0 : widths?.[index] ?? getColumnWidth(columnWidths, gridView, col));

  const handleMouseDown = useCallback(
    (e: React.MouseEvent, index: number) => {
      e.preventDefault();
      const startX = e.clientX;
      const column = columns[index];
      const startWidth = widths?.[index] ?? getColumnWidth(columnWidths, gridView, column);
      resizing.current = { column, startX, startWidth };
      onResizing?.(true);
      const rtl = getComputedStyle(e.currentTarget as HTMLElement).direction === 'rtl';

      const handleMouseMove = (me: MouseEvent) => {
        if (!resizing.current) return;
        // Rechts-naar-links: de greep zit aan de linkerkant van de kolom, dus naar links slepen maakt breder.
        const diff = (me.clientX - resizing.current.startX) * (rtl ? -1 : 1);
        setColumnWidth(resizing.current.column, resizing.current.startWidth + diff);
      };

      const handleMouseUp = () => {
        resizing.current = null;
        onResizing?.(false);
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
        getHostRoot().classList.remove('cursor-col-resizing');
      };

      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      getHostRoot().classList.add('cursor-col-resizing');
    },
    [columnWidths, setColumnWidth, columns, gridView, widths, onResizing]
  );

  /** Dubbelklik op het sleepbalkje: de kolom zo breed als de breedste tekst erin, zoals in Excel. */
  const autoFitColumn = useCallback((index: number) => {
    const col = columns[index];
    const ctx = document.createElement('canvas').getContext('2d');
    if (!col || !ctx) return;
    const sample = getHostRoot().querySelector('.grid-cell') ?? getHostRoot();
    const cs = getComputedStyle(sample);
    const isDesc = col.key === 'description';
    let widest = 0;
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const { items, schedule } = useAppStore.getState();
    const postHours = getScopedPostHours(items, schedule);
    const wpRates = gridView === 'wpcalc' ? effectiveTarieven(schedule) : undefined;
    for (const item of useAppStore.getState().getGridRows()) {
      const text = getGridCellDisplayValue(item, col.key, postHours, wpRates);
      if (!text) continue;
      // Omschrijving: inspringing per niveau plus ruimte voor de inklapknop.
      const indent = isDesc ? (item.depth ?? 0) * 16 + 4 + 18 : 0;
      for (const line of text.split('\n')) widest = Math.max(widest, ctx.measureText(line).width + indent);
    }
    ctx.font = `600 ${cs.fontSize} ${cs.fontFamily}`;
    widest = Math.max(widest, ctx.measureText(col.abbr ? `${col.label} (${col.abbr})` : col.label).width);
    const padding = 4 + 4 + 2; // celopvulling links en rechts, plus de rand
    setColumnWidth(col, Math.min(600, Math.ceil(widest + padding)));
  }, [columns, setColumnWidth, gridView]);

  const zichtbareKeys = columns.filter((c) => !isHidden(c)).map((c) => c.key);

  const handleHeaderClick = useCallback(
    (e: React.MouseEvent, col: GridColumn) => {
      const mode = (e.ctrlKey || e.metaKey) ? 'toggle' : e.shiftKey ? 'range' : 'set';
      selectColumn(col.key, mode, zichtbareKeys);
    },
    [selectColumn, zichtbareKeys]
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, col: GridColumn) => {
      e.preventDefault();
      // Rechtsklik buiten de selectie verplaatst de selectie naar die kolom —
      // zo werkt het menu altijd op wat je op dat moment ziet oplichten.
      if (!selectedColumns.includes(col.key)) {
        selectColumn(col.key, 'set', zichtbareKeys);
      }
      setMenu({ ...toHostCoords(e.clientX, e.clientY), column: col });
    },
    [selectedColumns, selectColumn, zichtbareKeys]
  );

  const headerHeight = ROW_HEIGHT * 2;
  const headerWidth = columns.reduce((s, col, i) => s + widthOf(col, i), 0);
  return (
    <div className="grid-header" role="row" aria-rowindex={1} style={{ height: headerHeight, width: headerWidth, minWidth: headerWidth }}>
      {columns.map((col, i) => {
        const hidden = isHidden(col);
        return (
          <div
            key={col.key}
            className={`grid-header-cell${selectedColumns.includes(col.key) ? ' is-selected' : ''}`}
            role="columnheader"
            aria-colindex={i + 1}
            aria-hidden={hidden || undefined}
            style={{ width: widthOf(col, i), padding: hidden ? 0 : undefined, borderRightWidth: hidden ? 0 : undefined, height: headerHeight, overflow: 'hidden', position: 'relative' }}
            title={col.tooltip}
            onClick={(e) => handleHeaderClick(e, col)}
            onContextMenu={(e) => handleContextMenu(e, col)}
          >
            <span className="grid-header-label">{col.label}</span>
            {col.abbr && <span className="grid-header-abbr">({col.abbr})</span>}
            <div
              className="grid-header-resize"
              aria-hidden="true"
              onMouseDown={(e) => handleMouseDown(e, i)}
              onDoubleClick={(e) => { e.stopPropagation(); autoFitColumn(i); }}
            />
          </div>
        );
      })}
      {menu && (
        <ColumnHeaderMenu
          selectedColumns={selectedColumns}
          x={menu.x}
          y={menu.y}
          column={menu.column}
          columns={columns}
          gridView={gridView}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
};
