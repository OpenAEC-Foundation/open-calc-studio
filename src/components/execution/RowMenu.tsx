import React, { useEffect, useRef } from 'react';
import { useMenuKeyboard } from '@/hooks/useMenuKeyboard';
import '@/components/grid/grid.css';

export interface RowMenuItem { label: string; disabled?: boolean; onClick: () => void }

/** The menu of a row of the term table, at the place of the pointer. It closes on a click elsewhere, on Escape and when the table moves. */
export const RowMenu: React.FC<{ x: number; y: number; label: string; items: RowMenuItem[]; onClose: () => void }> = ({ x, y, label, items, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  const onKeyDown = useMenuKeyboard(ref, onClose);
  useEffect(() => {
    const away = (event: Event) => { if (!ref.current?.contains(event.target as Node)) onClose(); };
    document.addEventListener('mousedown', away);
    document.addEventListener('scroll', away, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('blur', onClose);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('scroll', away, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);
  // Near the edge the menu stays in the window.
  const left = Math.max(0, Math.min(x, window.innerWidth - 240));
  const top = Math.max(0, Math.min(y, window.innerHeight - items.length * 26 - 16));
  return (
    <div ref={ref} className="grid-context-menu" role="menu" tabIndex={-1} aria-label={label} style={{ left, top }} onKeyDown={onKeyDown} onContextMenu={(e) => e.preventDefault()}>
      {items.map(item => (
        <button key={item.label} type="button" role="menuitem" className="grid-context-menu-item" disabled={item.disabled} onClick={() => { onClose(); item.onClick(); }}>{item.label}</button>
      ))}
    </div>
  );
};
