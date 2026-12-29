import { uiText } from '@/i18n/uiText';
import { toHostCoords } from '@/lib/hostRoot';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMenuKeyboard } from '@/hooks/useMenuKeyboard';
import { useAssistantOn } from '@/hooks/useOwnAssistant';
import { useAppStore } from '@/state/appStore';
import { askDeleteSheet } from './deleteSheet';
import './SubSheetEditor.css';

export function SpreadsheetReturnBar() {
  const { t } = useTranslation('grid');
  const setActiveContentTab = useAppStore((s) => s.setActiveContentTab);
  const setActiveSubSheet = useAppStore((s) => s.setActiveSubSheet);

  return (
    <div className="subsheet-return-bar">
      <button type="button" className="subsheet-return-button" onClick={() => {
        setActiveSubSheet(null);
        setActiveContentTab('grid');
      }}>
        ← {t('subsheet.backToBudget')}
      </button>
    </div>
  );
}

export function SubSheetTabBar({ sheetsOnly = false }: { sheetsOnly?: boolean }) {
  const { t } = useTranslation();
  const subSheets = useAppStore((s) => s.subSheets);
  const activeSubSheetId = useAppStore((s) => s.activeSubSheetId);
  const activeContentTab = useAppStore((s) => s.activeContentTab);
  const assistantOn = useAssistantOn();
  const setActiveContentTab = useAppStore((s) => s.setActiveContentTab);
  const setActiveSubSheet = useAppStore((s) => s.setActiveSubSheet);
  const addSubSheet = useAppStore((s) => s.addSubSheet);
  const renameSubSheet = useAppStore((s) => s.renameSubSheet);

  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const onMenuKeyDown = useMenuKeyboard(menuRef, () => setMenu(null), !!menu);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('blur', close);
    };
  }, [menu]);

  const budgetActive = activeContentTab === 'grid';

  /** Navigate to a non-spreadsheet content view (clears active sub-sheet). */
  const goTo = (tab: 'wizard' | 'grid' | 'promptBudget' | 'urenstaart' | 'rapport' | 'ifc' | 'pdf' | 'viewer3d') => {
    setActiveSubSheet(null);
    setActiveContentTab(tab);
  };

  const handleAdd = () => {
    const id = addSubSheet();
    setActiveContentTab('spreadsheet');
    setActiveSubSheet(id);
  };

  const handleSheetClick = (id: string) => {
    setActiveSubSheet(id);
    setActiveContentTab('spreadsheet');
  };

  const handleRename = (id: string) => {
    const sheet = subSheets.find((ss) => ss.id === id);
    const name = window.prompt(t('grid:subsheet.renamePrompt'), sheet?.name ?? '');
    if (name && name.trim()) renameSubSheet(id, name.trim());
    setMenu(null);
  };

  const handleDelete = (id: string) => {
    setMenu(null);
    askDeleteSheet(id);
  };

  return (
    <div className="subsheet-tab-bar">
      {/* Vaste navigatie: Data | Uren & Staart | Rapport | (bladen) | IFC */}
      <button
        className={`subsheet-tab subsheet-tab-main${budgetActive ? ' active' : ''}`}
        onClick={() => goTo('grid')}
      >
        {t('wpcalc.tabData')}
      </button>
      {!sheetsOnly && <>
      <button className={`subsheet-tab subsheet-tab-main${activeContentTab === 'wizard' ? ' active' : ''}`} onClick={() => goTo('wizard')}>{t('wizardUI.shortTitle')}</button>
      {assistantOn && <button className={`subsheet-tab subsheet-tab-main${activeContentTab === 'promptBudget' ? ' active' : ''}`} onClick={() => goTo('promptBudget')}>{uiText('prompt.title', 'Prompt & Estimate')}</button>}
      <button
        className={`subsheet-tab subsheet-tab-main${activeContentTab === 'urenstaart' ? ' active' : ''}`}
        onClick={() => goTo('urenstaart')}
      >
        {t('wpcalc.tabHoursTail')}
      </button>
      <button
        className={`subsheet-tab subsheet-tab-main${activeContentTab === 'rapport' ? ' active' : ''}`}
        onClick={() => goTo('rapport')}
      >
        {t('wpcalc.tabReport')}
      </button>

      <button className={`subsheet-tab subsheet-tab-main${activeContentTab === 'viewer3d' ? ' active' : ''}`} onClick={() => goTo('viewer3d')}>{uiText('ifc.tab', '3D & Estimate')}</button>
      {/* Spreadsheet: one tab per sub-sheet (or a starter tab when none exist) */}
      <button className={`subsheet-tab subsheet-tab-main${activeContentTab === 'pdf' ? ' active' : ''}`} onClick={() => goTo('pdf')}>{uiText('pdf.tab', 'PDF & measurements')}</button>
      </>}
      {subSheets.length === 0 && (
        <button
          className={`subsheet-tab subsheet-tab-main${activeContentTab === 'spreadsheet' ? ' active' : ''}`}
          onClick={handleAdd}
        >
          {t('ribbon:tabs.spreadsheet')}
        </button>
      )}
      {subSheets.map((ss) => {
        const isActive = activeContentTab === 'spreadsheet' && activeSubSheetId === ss.id;
        return (
          <button
            key={ss.id}
            className={`subsheet-tab${isActive ? ' active' : ''}`}
            onClick={() => handleSheetClick(ss.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ id: ss.id, ...toHostCoords(e.clientX, e.clientY) });
            }}
          >
            <span>{ss.name}</span>
          </button>
        );
      })}

      {/* + button */}
      <button
        className="subsheet-tab-add"
        onClick={handleAdd}
        title={t('addNewSubsheet')}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5">
          <line x1="6" y1="2" x2="6" y2="10" />
          <line x1="2" y1="6" x2="10" y2="6" />
        </svg>
      </button>

      {!sheetsOnly && <button
        className={`subsheet-tab subsheet-tab-main${activeContentTab === 'ifc' ? ' active' : ''}`}
        onClick={() => goTo('ifc')}
      >
        IFC
      </button>}

      {menu && (
        <div
          ref={menuRef}
          className="subsheet-context-menu subsheet-tab-menu"
          role="menu"
          tabIndex={-1}
          aria-label={subSheets.find((ss) => ss.id === menu.id)?.name}
          onKeyDown={onMenuKeyDown}
          style={{ left: menu.x, top: menu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button role="menuitem" onClick={() => handleRename(menu.id)}>{t('grid:subsheet.rename')}</button>
          <button role="menuitem" onClick={() => handleDelete(menu.id)}>{t('grid:subsheet.delete')}</button>
        </div>
      )}
    </div>
  );
}
