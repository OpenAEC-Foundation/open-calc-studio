import React, { useEffect, useLayoutEffect, useRef, useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { runCommand } from '@/commands/buttons';
import { useAppStore, useAppStoreFields } from '@/state/appStore';
import { copyItemsToExcel } from '@/services/clipboard/excelClipboard';
import { isFooterRow } from '@/services/grid/gridRows';
import { variantItems } from '@/services/grid/variantScope';
import { canHaveMeasurementLines, hasMeasurementLines } from '@/services/measurement/measurementLines';
import { MEASUREMENT_VIEWS } from './MeasurementLinesBlock';
import { measurementClip } from '@/services/measurement/measurementClipboard';
import { pasteMeasurementClip } from '@/services/measurement/measurementPaste';
import { reducedRateUnavailable } from '@/services/project/projectCountry';
import { countryName } from '@/utils/countries';
import { assignBranch } from '@/services/grid/branchAssignment';
import { variantPath } from '@/services/grid/variantNames';
import { formatNumberForEdit } from '@/utils/formatting';
import { confirmThen } from '@/utils/confirmDialog';
import { useMenuKeyboard } from '@/hooks/useMenuKeyboard';
import { makeContractWork, orderChoice, orderForItem } from '@/components/execution/orderActions';

interface Props {
  x: number;
  y: number;
  rowIndex: number;
  itemId?: string;
  onClose: () => void;
  onExcelLink?: (item: import('@/types/costModel').CostItem) => void;
  onQuantityLink?: (item: import('@/types/costModel').CostItem) => void;
  onSaveRecipe?: (item: import('@/types/costModel').CostItem) => void;
}

export const GridContextMenu: React.FC<Props> = ({ x, y, rowIndex, itemId, onClose, onExcelLink, onQuantityLink, onSaveRecipe }) => {
  const { t, i18n } = useTranslation();
  const menuRef = useRef<HTMLDivElement>(null);
  const {
    items,
    clipboardItems,
    getGridRows,
    getSelectedRowIndices,
    gridView,
  } = useAppStoreFields(
    'items', 'clipboardItems', 'getGridRows', 'getSelectedRowIndices', 'gridView',
    // Voor getGridRows() en getSelectedRowIndices() hieronder.
    'schedule', 'activeRow', 'selectionStart', 'selectionEnd',
  );

  // De gerenderde rijenlijst (incl. footers) — selectie-indices zijn
  // grid-indices en moeten op DEZE lijst gemapt worden.
  const visibleItems = getGridRows();
  // Use itemId for reliable lookup
  const item = itemId ? items.find(i => i.id === itemId) ?? visibleItems[rowIndex] : visibleItems[rowIndex];
  const selectedIndices = getSelectedRowIndices();

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  // Keep the menu inside the window and below the title bar (which sits on
  // top of everything): open downwards; with no room below, open upwards when
  // that fits; otherwise slide it up just enough to end at the bottom edge.
  // Scroll it when the window is lower than the menu itself. Layout effect,
  // so it never paints off-screen first.
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const margin = 8;
    el.style.maxHeight = '';
    el.style.overflowY = '';
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const titleBar = document.querySelector('.titlebar')?.getBoundingClientRect();
    const minTop = (titleBar && titleBar.bottom > 0 ? titleBar.bottom : 0) + margin;
    const maxBottom = vh - margin;
    let left = x + rect.width > vw - margin ? x - rect.width : x;
    left = Math.max(margin, Math.min(left, vw - rect.width - margin));
    let top: number;
    if (rect.height > maxBottom - minTop) {
      top = minTop;
      el.style.maxHeight = `${maxBottom - minTop}px`;
      el.style.overflowY = 'auto';
    } else if (y + rect.height <= maxBottom) {
      top = y;
    } else if (y - rect.height >= minTop) {
      top = y - rect.height;
    } else {
      top = maxBottom - rect.height;
    }
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }, [x, y]);

  const onMenuKeyDown = useMenuKeyboard(menuRef, onClose);
  const schedule = useAppStore(s => s.schedule);

  if (!item) return null;

  const selectedItems = selectedIndices
    .filter((i) => i >= 0 && i < visibleItems.length)
    .map((i) => visibleItems[i])
    .filter((it) => !isFooterRow(it.id));
  const hasMultipleSelected = selectedItems.length > 1;

  // Een subtotaalrij (UI-2) is geen echte rij: daar valt niets te verwijderen of te verplaatsen.
  const isFooter = isFooterRow(item.id);
  /** De rijen waar het menu over gaat: de selectie, of alleen deze rij. */
  const targets = hasMultipleSelected ? selectedItems : isFooter ? [] : [item];
  const ids = targets.map((it) => it.id);
  /** Eén opdracht (#236) en het menu dicht. */
  const run = (id: string, params: unknown, label: string) => { void runCommand(id, params, label); onClose(); };

  const runOnRows = (id: string, label: string) => { if (ids.length) run(id, { ids }, label); else onClose(); };

  // Een nieuwe regel komt in het hoofdstuk zelf, anders naast deze rij. Een post
  // op het hoogste niveau krijgt hem erin: een regel hoort daar niet los. Bij een subtotaal komt hij achteraan in het hoofdstuk.
  // In een andere rij op het hoogste niveau (tekst, witregel) past niets: daarnaast komt een post. De staart heeft zijn eigen plek.
  const insertsInside = item.rowType === 'chapter' || (!item.parentId && (item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost'));
  const insertParentId = insertsInside ? item.id : item.parentId;
  const canInsert = !!insertParentId || !item.rowType.startsWith('staart_');
  const newRow = insertParentId ? { rows: [{ kind: 'resource' }], parentId: insertParentId } : { rows: [{ kind: 'item' }] };

  const handleInsertAbove = () => {
    // In een hoofdstuk: als eerste kind. Anders direct boven deze rij (knownbug 31).
    const first = insertsInside ? items.find((i) => i.parentId === item.id && !i.rowType.startsWith('staart_')) : isFooter ? undefined : item;
    run('row.add', { ...newRow, ...(first ? { beforeId: first.id } : {}) }, t('insertRowAbove'));
  };
  const handleInsertBelow = () => run('row.add', { ...newRow, ...(insertsInside || isFooter ? {} : { afterId: item.id }) }, t('insertRowBelow'));

  const handleDelete = () => runOnRows('row.remove', t('delete'));

  const handleCopy = () => {
    // Also put TSV on system clipboard for Excel paste
    copyItemsToExcel(targets);
    runOnRows('edit.copy', t('copy'));
  };

  const handleCopyToExcel = () => {
    copyItemsToExcel(targets);
    onClose();
  };

  const handlePaste = () => run('edit.paste', {}, t('paste'));
  const handleIndent = () => runOnRows('row.indent', t('indent'));
  const handleOutdent = () => runOnRows('row.outdent', t('outdent'));

  const deleteLabel = hasMultipleSelected
    ? t('deleteRows', { count: selectedItems.length })
    : t('delete');
  const copyLabel = hasMultipleSelected
    ? t('copyRows', { count: selectedItems.length })
    : t('copy');

  // Excel link: available for rows that have a quantity field
  const hasQuantity = ['begrotingspost', 'bewakingspost', 'regel', 'tekstregel'].includes(item.rowType);
  const hasExcelLink = !!item.excelLink;

  // Een koppeling vervangt de meetregels (#96): eerst vragen.
  const startLink = (open: typeof onExcelLink) => confirmThen(
    !!item.measurementLines?.length && t('grid:measurement.linkReplacesConfirm'),
    () => { open?.(item); onClose(); },
    onClose,
  );

  const handleExcelLink = () => startLink(onExcelLink);

  const handleRemoveExcelLink = () => run('quantity.unlink', { rowId: item.id }, t('grid:contextMenu.removeExcelLink'));

  const handleQuantityLink = () => startLink(onQuantityLink);

  const handleRemoveQuantityLink = () => run('quantity.unlink', { rowId: item.id }, t('grid:contextMenu.removeQuantityLink'));

  const hasQuantityLink = !!item.quantityLink;

  // Meetregels (#96). De eerste regel krijgt de hoeveelheid die er al stond
  // als aantal, zodat het totaal niet verspringt. Een gekoppelde hoeveelheid
  // (Excel, PDF, IFC) verliest die koppeling: eerst vragen.
  const measurementsHere = MEASUREMENT_VIEWS.has(gridView) && canHaveMeasurementLines(item);
  const handleAddMeasurementLines = () => confirmThen(!!(item.excelLink || item.quantityLink) && t('grid:measurement.dropLinkConfirm'), () => {
    const qty = item.quantity ?? 0;
    run('row.setMeasurementLines', { id: item.id, lines: [qty !== 0 ? { count: qty } : {}] }, t('grid:undo.measurementLines'));
    if (item.isCollapsed) void runCommand('row.setCollapsed', { id: item.id, on: false });
  }, onClose);
  const handleRemoveMeasurementLines = () => confirmThen(t('grid:measurement.removeConfirm'),
    () => run('row.setMeasurementLines', { id: item.id, lines: [] }, t('grid:undo.measurementLines')));

  // Een post met regels bewaren als eigen recept (#233); regels mogen ook onder een bewakingspost staan.
  const canSaveRecipe = !!onSaveRecipe && !hasMultipleSelected && item.rowType === 'begrotingspost' && (() => {
    const active = variantItems(items, schedule);
    const parents = new Set([item.id, ...active.filter((row) => row.parentId === item.id).map((row) => row.id)]);
    return active.some((line) => line.rowType === 'regel' && !!line.parentId && parents.has(line.parentId));
  })();

  // Gekopieerde meetregels (#161) achteraan bij deze post.
  const handlePasteMeasurementLines = () => {
    onClose();
    confirmThen(!!(item.excelLink || item.quantityLink) && t('grid:measurement.dropLinkConfirm'),
      () => { pasteMeasurementClip(item.id, t('grid:measurement.pasteLinesUndo')); });
  };

  // Btw-tarief per onderdeel: hoofdstukken, posten en regels. Kinderen erven
  // het tarief van hun ouder (default hoog).
  const canSetBtw = ['chapter', 'begrotingspost', 'bewakingspost', 'regel'].includes(item.rowType);
  const handleSetBtwTarief = (vatRate: 'high' | 'low' | null) => run('row.setMany', {
    rows: targets.filter((it) => ['chapter', 'begrotingspost', 'bewakingspost', 'regel'].includes(it.rowType)).map((it) => ({ id: it.id, values: { vatRate } })),
  }, t('grid:undo.vatRate'));
  const btwCheck = (v: 'hoog' | 'laag' | null) => ((item.btwTarief ?? null) === v ? '✓ ' : ' ');

  // Chapters for "Move to chapter" submenu
  const chapters = useMemo(() =>
    items.filter(i => i.rowType === 'chapter' && i.parentId === null && i.id !== item.parentId),
    [items, item.parentId]
  );
  const [showMoveSubmenu, setShowMoveSubmenu] = useState(false);
  // Het submenu opent met de focus op zijn eerste item, als de focus in het menu staat.
  useEffect(() => {
    const root = menuRef.current;
    if (showMoveSubmenu && root?.contains(document.activeElement)) root.querySelector<HTMLElement>('.grid-context-submenu [role="menuitem"]')?.focus();
  }, [showMoveSubmenu]);
  const canMove = item.rowType !== 'chapter' && chapters.length > 0;

  const handleMoveToChapter = (chapterId: string) => {
    // Alle geselecteerde rijen, achteraan in het hoofdstuk (knownbug 35).
    // Hoofdstukken gaan niet mee (zoals canMove): anders wordt een heel
    // hoofdstuk een subhoofdstuk van het doel.
    const moving = targets.filter((it) => it.rowType !== 'chapter').map((it) => it.id);
    if (!moving.length) { onClose(); return; }
    run('row.move', { ids: moving, targetId: chapterId, position: 'last' }, t('grid:undo.moveToChapter'));
  };

  // No reduced rate for construction in the estimate's country (#115): marking a row low has no effect.
  const noReducedRate = reducedRateUnavailable(useAppStore.getState().schedule, items, i18n.language);
  const noReducedRateText = noReducedRate
    ? t('grid:staart.noReducedRate', { country: countryName(noReducedRate.country, i18n.language), name: noReducedRate.name, rate: formatNumberForEdit(noReducedRate.rate) })
    : undefined;

  // Variation orders of the execution (#46): a row that came after the contract as extra work, or back to a line like any other; work of the contract dropped.
  const choice = hasMultipleSelected ? null : orderChoice(item.id);

  const menuItems = [
    { label: t('insertRowAbove'), action: handleInsertAbove, disabled: !canInsert },
    { label: t('insertRowBelow'), action: handleInsertBelow, disabled: !canInsert },
    { label: '-' },
    { label: deleteLabel, action: handleDelete },
    { label: '-' },
    { label: copyLabel, action: handleCopy, shortcut: 'Ctrl+C' },
    { label: t('grid:contextMenu.copyToExcel'), action: handleCopyToExcel },
    { label: t('paste'), action: handlePaste, disabled: clipboardItems.length === 0, shortcut: 'Ctrl+V' },
    ...(canSaveRecipe ? [
      { label: '-' },
      { label: `${t('dialogs:saveRecipe.title')}…`, action: () => { onSaveRecipe?.(item); onClose(); } },
    ] : []),
    { label: '-' },
    { label: t('indent'), action: handleIndent },
    { label: t('outdent'), action: handleOutdent },
    ...(canMove ? [
      { label: '-' },
      { label: t('grid:contextMenu.moveTo'), action: () => setShowMoveSubmenu(!showMoveSubmenu), hasSubmenu: true },
    ] : []),
    ...(hasQuantity && onExcelLink ? [
      { label: '-' },
      { label: t('grid:contextMenu.linkToExcel'), action: handleExcelLink },
      ...(hasExcelLink ? [{ label: t('grid:contextMenu.removeExcelLink'), action: handleRemoveExcelLink }] : []),
    ] : []),
    ...(hasQuantity && onQuantityLink ? [
      { label: '-' },
      { label: t('grid:contextMenu.linkQuantity'), action: handleQuantityLink },
      ...(hasQuantityLink ? [{ label: t('grid:contextMenu.removeQuantityLink'), action: handleRemoveQuantityLink }] : []),
    ] : []),
    ...(measurementsHere ? [
      { label: '-' },
      hasMeasurementLines(item)
        ? { label: t('grid:measurement.removeLines'), action: handleRemoveMeasurementLines }
        : { label: t('grid:measurement.addLines'), action: handleAddMeasurementLines },
      ...(measurementClip() ? [{ label: t('grid:measurement.pasteLines'), action: handlePasteMeasurementLines }] : []),
    ] : []),
    ...(choice ? [
      { label: '-' },
      choice === 'new' || choice === 'contract'
        ? { label: t(choice === 'new' ? 'execution.rowAsExtra' : 'execution.dropRow'), action: () => { orderForItem(item.id, choice === 'contract'); onClose(); } }
        : { label: t('execution.makeContractWork'), action: () => { onClose(); makeContractWork(item.id); }, disabled: choice.locked, title: choice.locked ? t('execution.makeContractWorkLocked') : undefined },
    ] : []),
    ...(canSetBtw ? [
      { label: '-' },
      { label: `${btwCheck(null)}${t('grid:contextMenu.vatInherit')}`, action: () => handleSetBtwTarief(null) },
      { label: `${btwCheck('hoog')}${t('grid:contextMenu.vatHigh')}`, action: () => handleSetBtwTarief('high') },
      { label: `${btwCheck('laag')}${t('grid:contextMenu.vatLow')}`, action: () => handleSetBtwTarief('low'), disabled: !!noReducedRate, title: noReducedRateText },
    ] : []),
  ];

  return (
    <div
      ref={menuRef}
      className="grid-context-menu"
      role="menu"
      tabIndex={-1}
      aria-label={[item.code || item.nr, item.description].filter(Boolean).join(' ') || undefined}
      style={{ left: x, top: y }}
      onKeyDown={(e) => {
        // In het submenu sluit Escape (of de pijl terug) eerst alleen het submenu.
        const inSub = (e.target as HTMLElement).closest('.grid-context-submenu');
        const back = getComputedStyle(e.currentTarget).direction === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
        if (inSub && (e.key === 'Escape' || e.key === back)) {
          e.preventDefault();
          e.stopPropagation();
          setShowMoveSubmenu(false);
          menuRef.current?.querySelector<HTMLElement>('[aria-haspopup="menu"]')?.focus();
          return;
        }
        onMenuKeyDown(e);
      }}
    >
      {schedule.branchesEnabled && !isFooterRow(item.id) && !item.rowType.startsWith('staart_') && (
        <label className="grid-branch-assignment">
          <span>{t('branches.assign')}</span>
          <select aria-label={t('branches.assign')} value="" onKeyDown={event => { if (!event.ctrlKey && !event.metaKey && !['F1', 'Escape'].includes(event.key)) event.stopPropagation(); }}
            onChange={event => {
              const ids = selectedItems.some(selected => selected.id === item.id)
                ? selectedItems.map(selected => selected.id) : [item.id];
              run('variant.assignRows', { variantId: event.target.value, rowIds: ids }, t('branches.assign'));
            }}>
            <option value="" disabled>{t('grid:columns.branch')}</option>
            {(schedule.branches ?? []).map((branch, _index, branches) => {
              const ids = selectedItems.some(selected => selected.id === item.id)
                ? selectedItems.map(selected => selected.id) : [item.id];
              let disabled = false;
              try { assignBranch(items, schedule, ids, branch.id); } catch { disabled = true; }
              const name = variantPath(branches, branch);
              return <option key={branch.id} value={branch.id} disabled={disabled} title={name}>{name}</option>;
            })}
          </select>
        </label>
      )}
      {menuItems.map((mi, i) =>
        mi.label === '-' ? (
          <div key={i} className="grid-context-menu-separator" role="separator" />
        ) : (
          <button
            key={i}
            className={`grid-context-menu-item${(mi as any).hasSubmenu ? ' has-submenu' : ''}`}
            role="menuitem"
            aria-haspopup={(mi as any).hasSubmenu ? 'menu' : undefined}
            aria-expanded={(mi as any).hasSubmenu ? showMoveSubmenu : undefined}
            disabled={mi.disabled}
            title={(mi as { title?: string }).title}
            onClick={mi.action}
          >
            <span>{mi.label}</span>
            {mi.shortcut && <span className="grid-context-menu-shortcut">{mi.shortcut}</span>}
            {(mi as any).hasSubmenu && <span className="grid-context-menu-shortcut grid-context-menu-arrow" aria-hidden="true">▸</span>}
          </button>
        )
      )}
      {showMoveSubmenu && (
        <div className="grid-context-submenu" role="menu" aria-label={t('grid:contextMenu.moveTo')} style={{ insetInlineStart: '100%', top: 0, position: 'absolute' }}>
          {chapters.map(ch => (
            <button
              key={ch.id}
              className="grid-context-menu-item"
              role="menuitem"
              onClick={() => handleMoveToChapter(ch.id)}
            >
              <span>{ch.code ? `${ch.code}. ` : ''}{ch.description}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
