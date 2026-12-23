import i18next from 'i18next';
import { runCommand } from '@/commands/buttons';
import { computeResourceTotals } from '@/services/grid/resourceTotals';
import { cellClipboardText, tsvCell, writeClipboardText } from '@/services/clipboard/excelClipboard';
import { isFooterRow } from '@/services/grid/gridRows';
import { needsResourceTotals } from '@/services/grid/cellValue';
import { getScopedPostHours } from '@/services/grid/postHours';
import { readCell, writeCells, type CellValue, type TransferContext } from '@/services/grid/cellTransfer';
import { variantItems } from '@/services/grid/variantScope';
import { useAppStore } from '@/state/appStore';
import { confirmThen } from '@/utils/confirmDialog';
import type { CostItem, GridColumn } from '@/types/costModel';
import { getColumnsForView, hiddenByQuantityToggle, isColumnHidden } from './gridConstants';

/**
 * Toetsen die over cellen en rijen gaan, los van de cel-editor (#278): een blok
 * cellen kopiëren en plakken, doorvoeren (Ctrl+D) en een rij verplaatsen
 * (Alt+pijl). Alles leest de stand van dat moment en is één stap in Ongedaan
 * maken.
 */

const store = () => useAppStore.getState();

/**
 * Een gesleept blok van meer dan één cel. Elke muisklik zet een bereik van één
 * cel; dat blijft alleen staan waar de klik niet doorkomt (de inklap-chevron)
 * en telt dus niet als keuze, net als bij knippen (useKeyboardShortcuts).
 */
function draggedRange() {
  const { cellSelectionStart: start, cellSelectionEnd: end } = store();
  if (!start || !end || (start.row === end.row && start.col === end.col)) return null;
  return {
    minRow: Math.min(start.row, end.row), maxRow: Math.max(start.row, end.row),
    minCol: Math.min(start.col, end.col), maxCol: Math.max(start.col, end.col),
  };
}

/** De kolommen zoals het grid ze telt, en welke daarvan je ziet. */
function gridColumns() {
  const { gridView, schedule, showHoeveelheid, showSoort, hiddenColumns } = store();
  const columns = getColumnsForView(gridView, !!schedule.branchesEnabled);
  const shown = (col: GridColumn | undefined) => !!col
    && !hiddenByQuantityToggle(col.key, gridView, showHoeveelheid, showSoort)
    && !isColumnHidden(hiddenColumns, gridView, col.key, schedule.country);
  return { columns, shown };
}

const between = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

/** De gekozen rijen: van het gesleepte blok, anders de geselecteerde rijen. */
function selectedRows(): number[] {
  const range = draggedRange();
  return range ? between(range.minRow, range.maxRow) : store().getSelectedRowIndices();
}

/** Schrijft de cellen in één stap; vraagt eerst als daarmee meetregels vervallen. */
function write(rows: { item: CostItem; cells: { column: GridColumn; value: CellValue | undefined }[] }[], label: string): void {
  const { gridView, schedule } = store();
  const results = rows.map(({ item, cells }) => writeCells(item, cells, { gridView, schedule }));
  const patches = results.flatMap((r) => r.patches);
  if (patches.length === 0) return;
  confirmThen(results.some((r) => r.dropsMeasurementLines) && i18next.t('grid:measurement.replaceConfirm'), () => {
    store().pushHistory(store().items, label);
    store().updateItems(patches);
  });
}

/**
 * Het gekozen blok cellen kopiëren: als tekst voor een ander programma, en als
 * waarden om in het grid te plakken. False als er geen blok gekozen is.
 */
export function copyCellRange(): boolean {
  const range = draggedRange();
  if (!range) return false;
  const { items, schedule, gridView, getGridRows } = store();
  const all = gridColumns();
  const { minCol, maxCol } = range;
  const columns = between(minCol, maxCol).map((c) => all.columns[c]).filter(all.shown);
  const rows = between(range.minRow, range.maxRow)
    .map((r) => getGridRows()[r]).filter((it) => it && !isFooterRow(it.id));
  if (rows.length === 0 || columns.length === 0) return true;

  const ctx: TransferContext = {
    gridView, schedule,
    postHours: getScopedPostHours(items, schedule),
    resourceTotals: needsResourceTotals(all.columns, minCol, maxCol) ? computeResourceTotals(variantItems(items, schedule)) : undefined,
  };
  const text = rows.map((item) => columns.map((col) => tsvCell(cellClipboardText(item, col, ctx))).join('\t')).join('\n');
  void writeClipboardText(text);
  // In plaats van eerder gekopieerde rijen: het laatst gekopieerde telt.
  useAppStore.setState({
    clipboardCells: { text, rows: rows.map((item) => columns.map((col) => readCell(item, col, ctx))) },
    clipboardItems: [], clipboardMode: null, clipboardSourceDocumentId: null,
  });
  return true;
}

/** De gekopieerde cellen plakken, met de linkerbovenhoek op het gekozen blok of de actieve cel. */
export function pasteCells(): void {
  const { clipboardCells, activeRow, activeCol, getGridRows } = store();
  if (!clipboardCells) return;
  const { columns, shown } = gridColumns();
  const range = draggedRange();
  const targets = columns.slice(range?.minCol ?? activeCol).filter(shown);
  const rows = getGridRows().slice(range?.minRow ?? activeRow).filter((it) => !isFooterRow(it.id));
  write(clipboardCells.rows.slice(0, rows.length).map((values, r) => ({
    item: rows[r],
    cells: values.slice(0, targets.length).map((value, c) => ({ column: targets[c], value })),
  })), i18next.t('paste'));
}

/**
 * Is dit het blok cellen dat net in het grid gekopieerd is? Dan hoort het over
 * de cellen verdeeld te worden en niet achter elkaar in één open cel.
 */
export function isCopiedBlock(text: string): boolean {
  const clip = store().clipboardCells;
  return !!clip && clip.text === text.replace(/\r\n/g, '\n');
}

/**
 * Doorvoeren: de bovenste gekozen cel naar de cellen eronder, per kolom. Is er
 * één rij gekozen, dan komt de waarde uit de rij erboven, zoals in Excel.
 */
export function fillDown(): void {
  const { gridView, schedule, activeCol, getGridRows } = store();
  const { columns, shown } = gridColumns();
  const range = draggedRange();
  const picked = (range ? between(range.minCol, range.maxCol) : [activeCol]).map((c) => columns[c]).filter((c) => shown(c) && c.editable);
  const gridRows = getGridRows();
  const indices = selectedRows();
  if (indices.length === 1) indices.unshift(indices[0] - 1);
  const rows = indices.map((r) => gridRows[r]).filter((it) => it && !isFooterRow(it.id));
  if (rows.length < 2) return;

  const cells = new Map<string, { column: GridColumn; value: CellValue }[]>();
  for (const column of picked) {
    // Een hoofdstuk boven de regels heeft geen aantal: dan geldt de eerste rij die er een kan hebben.
    const values = rows.map((item) => readCell(item, column, { gridView, schedule }));
    const from = values.findIndex((value) => value !== undefined);
    if (from < 0) continue;
    for (const item of rows.slice(from + 1)) cells.set(item.id, [...(cells.get(item.id) ?? []), { column, value: values[from]! }]);
  }
  write(rows.filter((item) => cells.has(item.id)).map((item) => ({ item, cells: cells.get(item.id)! })), i18next.t('grid:undo.fillDown'));
}

/** De gekozen rijen één plek omhoog of omlaag, binnen hetzelfde hoofdstuk of dezelfde post. */
export function moveSelectedRows(direction: -1 | 1): void {
  const gridRows = store().getGridRows().filter((it) => !isFooterRow(it.id));
  const picked = new Set(selectedRows().map((r) => store().getGridRows()[r]?.id));
  const byId = new Map(store().items.map((it) => [it.id, it]));
  /** Staat er een gekozen rij boven? Dan gaat deze vanzelf mee. */
  const goesAlong = (item: CostItem) => {
    const seen = new Set<string>();
    for (let id = item.parentId; id && !seen.has(id); id = byId.get(id)?.parentId ?? null) { if (picked.has(id)) return true; seen.add(id); }
    return false;
  };
  const movers = gridRows.filter((it) => picked.has(it.id) && !goesAlong(it));
  if (movers.length === 0) return;
  const parentOf = (item: CostItem) => item.parentId ?? null;
  if (movers.some((it) => parentOf(it) !== parentOf(movers[0]))) return;
  const siblings = gridRows.filter((it) => parentOf(it) === parentOf(movers[0]));
  const target = siblings[siblings.indexOf(direction < 0 ? movers[0] : movers[movers.length - 1]) + direction];
  if (!target) return;
  void runCommand('row.move', { ids: movers.map((it) => it.id), targetId: target.id, position: direction < 0 ? 'before' : 'after' },
    i18next.t('grid:undo.moveRow'));
}

type Keys = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

/** De actie bij Alt+pijl omhoog/omlaag en Ctrl+D, anders null. */
export function gridShortcut(e: Keys): (() => void) | null {
  const ctrl = e.ctrlKey || e.metaKey;
  if (e.altKey && !ctrl && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    const direction = e.key === 'ArrowUp' ? -1 : 1;
    return () => moveSelectedRows(direction);
  }
  if (ctrl && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'd') return fillDown;
  return null;
}
