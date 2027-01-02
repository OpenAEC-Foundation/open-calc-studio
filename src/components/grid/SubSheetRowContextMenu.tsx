import { useEffect, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useMenuKeyboard } from '@/hooks/useMenuKeyboard';
import { useAppStore } from '@/state/appStore';
import { placeMenu } from '@/utils/placeMenu';

const ROW_COLOR_PRESETS: { nameKey: string; value: string | null }[] = [
  { nameKey: 'subsheet.colorNone', value: null },
  { nameKey: 'subsheet.colorAmber', value: '#fff3e0' },
  { nameKey: 'subsheet.colorYellow', value: '#fff9c4' },
  { nameKey: 'subsheet.colorGreen', value: '#e8f5e9' },
  { nameKey: 'subsheet.colorBlue', value: '#e3f2fd' },
  { nameKey: 'subsheet.colorPurple', value: '#f3e5f5' },
  { nameKey: 'subsheet.colorPink', value: '#fce4ec' },
  { nameKey: 'subsheet.colorRed', value: '#ffebee' },
  { nameKey: 'subsheet.colorGray', value: '#eceff1' },
];

interface Props {
  sheetId: string;
  rowIndex: number;
  x: number;
  y: number;
  onClose: () => void;
}

export function SubSheetRowContextMenu({ sheetId, rowIndex, x, y, onClose }: Props) {
  const { t } = useTranslation('grid');
  const setRowColor = useAppStore((s) => s.setSubSheetRowColor);
  const menuRef = useRef<HTMLDivElement>(null);
  const onMenuKeyDown = useMenuKeyboard(menuRef, onClose);
  useLayoutEffect(() => placeMenu(menuRef.current, x, y), [x, y]);
  // Sluit bij een klik ernaast; niet meer zodra de muis eruit gaat, want met het toetsenbord ligt die ergens anders.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) close.current(); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);
  return (
    <div
      ref={menuRef}
      className="subsheet-row-menu"
      role="menu"
      tabIndex={-1}
      aria-label={t('subsheet.rowColor')}
      onKeyDown={onMenuKeyDown}
      style={{ left: x, top: y }}
    >
      <div className="subsheet-row-menu-title">{t('subsheet.rowColor')}</div>
      {ROW_COLOR_PRESETS.map((c) => (
        <button
          key={c.nameKey}
          role="menuitem"
          onClick={() => {
            setRowColor(sheetId, rowIndex, c.value);
            onClose();
          }}
        >
          <span
            className="swatch"
            aria-hidden="true"
            style={{
              background: c.value ?? 'transparent',
              border: '1px solid var(--theme-border, #ccc)',
            }}
          />
          {t(c.nameKey)}
        </button>
      ))}
    </div>
  );
}
