/**
 * The Area tool with a choice of shape (#161): click the corners one by one, or two opposite
 * corners of a rectangle. A split button: the tool itself measures with the last chosen shape,
 * the small arrow next to it opens the shape menu.
 */
import { useEffect, useRef, useState } from 'react';
import { uiText } from '@/i18n/uiText';

export type AreaShape = 'polygon' | 'rectangle';

const PATHS: Record<AreaShape, string> = {
  polygon: 'M2.5 12.5 4 3.5l8.5 1 1 8z',
  rectangle: 'M2.5 3.5h11v9h-11z',
};

function ShapeIcon({ shape }: { shape: AreaShape }) {
  return <svg className="pdf-ws-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d={PATHS[shape]} /></svg>;
}

export function AreaToolMenu({ label, shape, active, disabled, onSelect }: {
  label: string;
  /** The shape the tool measures with (the last one chosen). */
  shape: AreaShape;
  /** The Area tool is on. */
  active: boolean;
  disabled?: boolean;
  onSelect: (shape: AreaShape) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const options: { shape: AreaShape; label: string }[] = [
    { shape: 'polygon', label: uiText('pdf.shape.polygon', 'Polygon (click each corner)') },
    { shape: 'rectangle', label: uiText('pdf.shape.rectangle', 'Rectangle (two opposite corners)') },
  ];
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [open]);
  const shapeLabel = options.find(option => option.shape === shape)!.label;
  const menuLabel = uiText('pdf.shape.areaShape', 'Area shape');
  return <span ref={root} className="pdf-ws-area-menu" onKeyDown={event => {
    if (!open || event.key !== 'Escape') return;
    event.stopPropagation(); setOpen(false);
    root.current?.querySelector<HTMLButtonElement>('.pdf-ws-area-caret')?.focus();
  }}>
    <button type="button" className="pdf-ws-segment" disabled={disabled} aria-pressed={active}
      aria-label={label} title={`${label}: ${shapeLabel}`} onClick={() => onSelect(shape)}>
      <ShapeIcon shape={shape} /><span className="pdf-ws-label">{label}</span>
    </button>
    <button type="button" className="pdf-ws-segment pdf-ws-area-caret" disabled={disabled} aria-haspopup="menu" aria-expanded={open}
      aria-label={menuLabel} title={menuLabel} onClick={() => setOpen(value => !value)}>
      <svg className="pdf-ws-icon pdf-ws-caret" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4.5 6.5 8 10l3.5-3.5" /></svg>
    </button>
    {open && <span className="pdf-ws-area-options" role="menu" aria-label={menuLabel}>
      {options.map(option => <button key={option.shape} type="button" role="menuitemradio" aria-checked={shape === option.shape}
        className="pdf-ws-area-option" onClick={() => {
          setOpen(false); onSelect(option.shape);
          root.current?.querySelector<HTMLButtonElement>('.pdf-ws-segment')?.focus();
        }}>
        <ShapeIcon shape={option.shape} />{option.label}
      </button>)}
    </span>}
  </span>;
}
