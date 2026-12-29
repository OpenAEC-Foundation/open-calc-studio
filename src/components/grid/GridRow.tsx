import React from 'react';
import { useTranslation } from 'react-i18next';
import { GridCell } from './GridCell';
import { columnFieldKey } from './gridConstants';
import type { CellView } from './useCellView';
import type { CostItem, GridColumn } from '@/types/costModel';

export type DropPosition = 'before' | 'after' | 'inside';

const colToField = columnFieldKey;

interface Props {
  item: CostItem;
  /** Voorvoegsel voor de id van de actieve cel, waar het grid met aria-activedescendant naar wijst. */
  gridId?: string;
  rowIndex: number;
  activeRow: number;
  activeCol: number;
  isSelected: boolean;
  /** Gewijzigd sinds wijzigingen-bijhouden aan staat → krijgt een kleurmarkering. */
  isChanged?: boolean;
  /** Markeringsmodus: 'row' = hele regel kleuren, 'cell' = alleen gewijzigde cellen. */
  changeMode?: 'row' | 'cell';
  /** Komma-gescheiden veldnamen die gewijzigd zijn (voor cel-modus). */
  changedFields?: string;
  hideTotal: boolean;
  /** Heeft deze rij onderliggende rijen? Bepaalt of de chevron klikbaar is. */
  hasChildren?: boolean;
  isChapterFooter?: boolean;
  rowHeight: number;
  columns: GridColumn[];
  columnWidths: number[];
  resourceTotals?: Record<string, number>;
  cellView: CellView;
  cellSelectionMinRow?: number;
  cellSelectionMaxRow?: number;
  cellSelectionMinCol?: number;
  cellSelectionMaxCol?: number;
  dropHintPosition?: DropPosition | null;
  isDragging?: boolean;
  onCellClick: (row: number, col: number, shiftKey: boolean) => void;
  onCellDoubleClick: (row: number, col: number) => void;
  onCellMouseDown: (row: number, col: number, shiftKey: boolean) => void;
  onCellMouseEnter: (row: number, col: number) => void;
  onToggleCollapse: (id: string) => void;
  onAddRow: (rowIndex: number) => void;
  /** Pointer-gebaseerd rij-slepen (HTML5 DnD werkt niet in Tauri-webviews). */
  onPointerDownRow?: (e: React.PointerEvent, rowIndex: number, itemId: string) => void;
}

// Wat van de actieve cel, de celselectie en de uitsplitsing op déze rij te zien
// is. Zo tekenen bij een andere cel alleen de rijen die er iets van merken.
const activeColIn = (p: Props): number => (p.rowIndex === p.activeRow ? p.activeCol : -1);

const selectedColsIn = (p: Props): string =>
  p.cellSelectionMinRow != null && p.cellSelectionMaxRow != null
    && p.rowIndex >= p.cellSelectionMinRow && p.rowIndex <= p.cellSelectionMaxRow
    ? `${p.cellSelectionMinCol}:${p.cellSelectionMaxCol}` : '';

function sameTotals(a: Record<string, number> | undefined, b: Record<string, number> | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(b);
  return Object.keys(a).length === keys.length && keys.every((key) => Object.is(a[key], b[key]));
}

export const GridRow: React.FC<Props> = React.memo(
  ({ item, gridId, rowIndex, activeRow, activeCol, isSelected, isChanged, changeMode, changedFields, hideTotal, hasChildren, isChapterFooter, rowHeight, columns, columnWidths, resourceTotals, cellView, cellSelectionMinRow, cellSelectionMaxRow, cellSelectionMinCol, cellSelectionMaxCol, dropHintPosition, isDragging, onCellClick, onCellDoubleClick, onCellMouseDown, onCellMouseEnter, onToggleCollapse, onAddRow, onPointerDownRow }) => {
    const { t } = useTranslation();
    const isActiveRow = rowIndex === activeRow;
    // Cel-modus: alleen de gewijzigde cellen kleuren; rij-modus: de hele regel.
    const cellMode = changeMode === 'cell';
    const changedSet = cellMode && changedFields ? new Set(changedFields.split(',')) : null;

    const rowWidth = columnWidths.reduce((s, w, i) => s + (w ?? columns[i]?.width ?? 0), 0);
    let className = 'grid-row';
    if (isChapterFooter) className += ' chapter-footer';
    else if (item.rowType === 'chapter') className += ' chapter';
    else if (item.rowType === 'bewakingspost') className += ' bewakingspost';
    else if (item.rowType === 'regel') className += ' regel';
    else if (item.rowType === 'tekstregel') className += ' tekstregel';
    else if (item.rowType === 'witregel') className += ' witregel';
    if (isActiveRow) className += ' grid-row-active';
    if (isSelected) className += ' grid-row-selected';
    if (isChanged && !cellMode) className += ' grid-row-changed';
    if (isDragging) className += ' dragging';
    if (dropHintPosition === 'before') className += ' drop-before';
    else if (dropHintPosition === 'after') className += ' drop-after';
    else if (dropHintPosition === 'inside') className += ' drop-inside';

    const canDrag = !isChapterFooter && !item.id.startsWith('footer:');

    return (
      <div
        className={className}
        data-row-index={rowIndex}
        data-grid-item-id={item.id}
        role="row"
        aria-rowindex={rowIndex + 2}
        aria-selected={isSelected || undefined}
        style={{ height: rowHeight, position: 'relative', width: rowWidth, minWidth: rowWidth }}
      >
        {canDrag && onPointerDownRow && (
          <div
            className="grid-row-drag-handle"
            aria-hidden="true"
            onPointerDown={(e) => onPointerDownRow(e, rowIndex, item.id)}
            onClick={(e) => { e.stopPropagation(); onCellClick(rowIndex, 0, e.shiftKey); }}
            title={t('grid:row.dragHandleTitle')}
          >
            {(item.rowType === 'chapter' || item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost') && (
              <span
                className="grid-row-collapse-left"
                title={item.isCollapsed ? t('grid:expand') : t('grid:collapse')}
                onClick={(e) => { e.stopPropagation(); onToggleCollapse(item.id); }}
              >
                {item.isCollapsed ? '▸' : '▾'}
              </span>
            )}
          </div>
        )}
        {columns.map((col, colIndex) => {
          const isCellInSelection = cellSelectionMinRow != null && cellSelectionMaxRow != null &&
            cellSelectionMinCol != null && cellSelectionMaxCol != null &&
            rowIndex >= cellSelectionMinRow && rowIndex <= cellSelectionMaxRow &&
            colIndex >= cellSelectionMinCol && colIndex <= cellSelectionMaxCol;
          return (
            <div
              key={col.key}
              role="gridcell"
              aria-colindex={colIndex + 1}
              aria-hidden={(columnWidths[colIndex] ?? col.width) === 0 || undefined}
              id={gridId && isActiveRow && colIndex === activeCol ? `${gridId}-active` : undefined}
              aria-selected={(isActiveRow && colIndex === activeCol) || isCellInSelection || undefined}
              onClick={(e) => onCellClick(rowIndex, colIndex, e.shiftKey)}
              onDoubleClick={() => onCellDoubleClick(rowIndex, colIndex)}
              onMouseDown={(e) => { if (e.button === 0) onCellMouseDown(rowIndex, colIndex, e.shiftKey); }}
              onMouseEnter={() => onCellMouseEnter(rowIndex, colIndex)}
              style={{ cursor: 'default', width: columnWidths[colIndex] ?? col.width, flexShrink: 0, display: 'flex' }}
            >
              <GridCell
                item={item}
                column={col}
                colWidth={columnWidths[colIndex] ?? col.width}
                rowIndex={rowIndex}
                isActive={isActiveRow && colIndex === activeCol}
                isCellSelected={isCellInSelection}
                hideTotal={hideTotal}
                hasChildren={hasChildren}
                isChapterFooter={isChapterFooter}
                resourceTotals={resourceTotals}
                cellView={cellView}
                isChangedCell={!!changedSet?.has(colToField(col.key))}
                onToggleCollapse={col.key === 'description' ? () => onToggleCollapse(item.id) : undefined}
              />
            </div>
          );
        })}
        {canDrag && (
          <button
            className="grid-row-add-btn"
            title={t('addRow')}
            aria-label={t('addRow')}
            onClick={(e) => { e.stopPropagation(); onAddRow(rowIndex); }}
          >+</button>
        )}
      </div>
    );
  },
  (prev, next) =>
    prev.item === next.item &&
    prev.gridId === next.gridId &&
    prev.rowIndex === next.rowIndex &&
    activeColIn(prev) === activeColIn(next) &&
    prev.isSelected === next.isSelected &&
    prev.isChanged === next.isChanged &&
    prev.changeMode === next.changeMode &&
    prev.changedFields === next.changedFields &&
    prev.hideTotal === next.hideTotal &&
    prev.hasChildren === next.hasChildren &&
    prev.isChapterFooter === next.isChapterFooter &&
    prev.rowHeight === next.rowHeight &&
    prev.columns === next.columns &&
    prev.columnWidths === next.columnWidths &&
    sameTotals(prev.resourceTotals, next.resourceTotals) &&
    prev.cellView === next.cellView &&
    selectedColsIn(prev) === selectedColsIn(next) &&
    prev.dropHintPosition === next.dropHintPosition &&
    prev.isDragging === next.isDragging &&
    prev.onCellClick === next.onCellClick &&
    prev.onCellDoubleClick === next.onCellDoubleClick &&
    prev.onCellMouseDown === next.onCellMouseDown &&
    prev.onCellMouseEnter === next.onCellMouseEnter &&
    prev.onToggleCollapse === next.onToggleCollapse &&
    prev.onAddRow === next.onAddRow &&
    prev.onPointerDownRow === next.onPointerDownRow
);

GridRow.displayName = 'GridRow';
