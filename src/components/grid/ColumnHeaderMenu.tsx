import React, { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { GridColumn } from '@/types/costModel';
import { useAppStore } from '@/state/appStore';
import type { GridView } from '@/state/slices/uiSlice';
import { columnWidthKey, hiddenByQuantityToggle, isColumnHideable, isColumnHidden } from './gridConstants';
import { columnHelpTarget } from '@/help/columnHelp';
import { requestHelp } from '@/help/helpNavigation';
import { useMenuKeyboard } from '@/hooks/useMenuKeyboard';

interface Props {
  x: number;
  y: number;
  /** The column that was right-clicked (used for the "Verberg kolom" action). */
  column: GridColumn;
  /** All columns of the current view (for the toggle checkbox list). */
  columns: GridColumn[];
  /** Aangeklikte kolomselectie; verbergen werkt op alle geselecteerde kolommen. */
  selectedColumns?: string[];
  gridView: string;
  onClose: () => void;
}

export const ColumnHeaderMenu: React.FC<Props> = ({ x, y, column, columns, selectedColumns = [], gridView, onClose }) => {
  const { t } = useTranslation('grid');
  const menuRef = useRef<HTMLDivElement>(null);
  const onMenuKeyDown = useMenuKeyboard(menuRef, onClose);
  const groupId = useId();
  const hiddenColumns = useAppStore((s) => s.hiddenColumns);
  const country = useAppStore((s) => s.schedule.country);
  const setColumnHidden = useAppStore((s) => s.setColumnHidden);
  const showAllColumns = useAppStore((s) => s.showAllColumns);
  const resetColumnWidths = useAppStore((s) => s.resetColumnWidths);
  const anyResized = useAppStore((s) => Object.keys(s.columnWidths).some((key) => key.startsWith(columnWidthKey(gridView, ''))));
  // De lintknop Hoeveelheid verbergt dezelfde kolom langs een andere weg; het menu toont en herstelt beide.
  const showHoeveelheid = useAppStore((s) => s.showHoeveelheid);
  const toggleHoeveelheid = useAppStore((s) => s.toggleHoeveelheid);
  const showSoort = useAppStore((s) => s.showSoort);
  const toggleSoort = useAppStore((s) => s.toggleSoort);
  const viaRibbon = (key: string) => hiddenByQuantityToggle(key, gridView as GridView, showHoeveelheid, showSoort);
  const showViaRibbon = (key: string) => (key === 'resourceType' ? toggleSoort() : toggleHoeveelheid());
  const isHidden = (key: string) => isColumnHidden(hiddenColumns, gridView, key, country) || viaRibbon(key);
  const show = (key: string) => {
    if (viaRibbon(key)) showViaRibbon(key);
    if (isColumnHidden(hiddenColumns, gridView, key, country)) setColumnHidden(gridView, key, false);
  };

  // Close on outside click / Escape
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose();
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

  // Keep menu within the viewport
  useEffect(() => {
    if (!menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    if (rect.right > window.innerWidth) menuRef.current.style.left = `${x - rect.width}px`;
    if (rect.bottom > window.innerHeight) menuRef.current.style.top = `${y - rect.height}px`;
  }, [x, y]);

  // Columns the user is allowed to toggle
  const toggleable = columns.filter((c) => isColumnHideable(c.key));
  const anyHidden = toggleable.some((c) => isHidden(c.key));

  // Verbergen werkt op de kolomselectie; is er niets geselecteerd, dan op de
  // aangeklikte kolom. Structurele kolommen (bv. omschrijving) blijven staan.
  const teVerbergen = (selectedColumns.length > 0 ? selectedColumns : [column.key])
    .filter((k) => isColumnHideable(k));
  const meervoud = teVerbergen.length > 1;
  const label = meervoud
    ? t('columnMenu.hideColumns', { count: teVerbergen.length })
    : t('columnMenu.hideColumn', { name: columns.find((c) => c.key === teVerbergen[0])?.label ?? column.label });

  return (
    <div ref={menuRef} className="grid-context-menu column-header-menu" role="menu" tabIndex={-1} aria-label={column.label} style={{ left: x, top: y }} onKeyDown={onMenuKeyDown}>
      <button
        className="grid-context-menu-item"
        role="menuitem"
        onClick={() => {
          const target = columnHelpTarget(column.key, gridView);
          requestHelp(target.topicId, { section: target.section, term: column.label });
          onClose();
        }}
      >
        <span>{t('columnMenu.explain', { name: column.label })}</span>
      </button>

      <div className="grid-context-menu-separator" />

      <button
        className="grid-context-menu-item"
        role="menuitem"
        disabled={teVerbergen.length === 0}
        title={teVerbergen.length === 0 ? t('columnMenu.cannotHide') : undefined}
        onClick={() => {
          if (teVerbergen.length === 0) return;
          for (const key of teVerbergen) setColumnHidden(gridView, key, true);
          onClose();
        }}
      >
        <span>{label}</span>
      </button>

      <div className="grid-context-menu-separator" />

      <div className="column-header-menu-section-title" id={groupId}>{t('columnMenu.showHide')}</div>
      <div className="column-header-menu-list" role="group" aria-labelledby={groupId}>
        {toggleable.map((c) => {
          const hidden = isHidden(c.key);
          return (
            <label key={c.key} className="column-header-menu-check">
              <input
                type="checkbox"
                role="menuitemcheckbox"
                aria-checked={!hidden}
                checked={!hidden}
                onChange={() => (hidden ? show(c.key) : setColumnHidden(gridView, c.key, true))}
              />
              <span>{c.label}</span>
            </label>
          );
        })}
      </div>

      <div className="grid-context-menu-separator" />

      <button
        className="grid-context-menu-item"
        role="menuitem"
        disabled={!anyHidden}
        onClick={() => {
          showAllColumns(gridView);
          for (const c of columns) if (viaRibbon(c.key)) showViaRibbon(c.key);
          onClose();
        }}
      >
        <span>{t('columnMenu.showAll')}</span>
      </button>
      <button
        className="grid-context-menu-item"
        role="menuitem"
        disabled={!anyResized}
        onClick={() => { resetColumnWidths(gridView); onClose(); }}
      >
        <span>{t('columnMenu.resetWidths')}</span>
      </button>
    </div>
  );
};
