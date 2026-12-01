import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { getPortalTarget } from '@/lib/hostRoot';
import { MEASUREMENT_SHAPES, STANDARD_READABLE, type MeasurementShape } from '@/services/measurement/measurementShapes';
import { MeasurementShapeIcon } from './MeasurementShapeIcon';

const EDGE = 8;

/** De formule in woorden: L, B en H worden de kolomnamen ("π × ø² ÷ 4 × Hoogte"). */
function readableFormula(text: string, names: Record<'L' | 'B' | 'H', string>): string {
  return text.replace(/\b[LBH]\b/g, (m) => names[m as 'L' | 'B' | 'H']);
}

/**
 * Knopje vóór de omschrijving van een meetregel (#132): toont de vorm van de
 * regel en opent een lijst om er een te kiezen. "Standaard" is de gewone
 * regel (aantal × lengte × breedte × hoogte). Pijltjes, Enter en Esc werken
 * zoals in een menu; de lijst staat in een portal zodat het grid hem niet
 * afknipt.
 */
export const MeasurementShapeMenu: React.FC<{
  dataKey: string;
  shape: MeasurementShape | undefined;
  /** Eenheid klopt waarschijnlijk niet met de post: het icoon wordt oranje, met deze uitleg. */
  warning: string | undefined;
  /** Naam van de vorm naast het icoon (op de eerste regel van een reeks met dezelfde vorm). */
  showName: boolean;
  onPick: (shape: MeasurementShape | undefined) => void;
}> = ({ dataKey, shape, warning, showName, onPick }) => {
  const { t } = useTranslation();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState<React.CSSProperties | null>(null);
  const options: (MeasurementShape | undefined)[] = [undefined, ...MEASUREMENT_SHAPES];
  const name = (s: MeasurementShape | undefined) => (s ? t(`grid:measurement.shapes.${s.key}`) : t('grid:measurement.shapeStandard'));
  const columns = { L: t('grid:measurement.length'), B: t('grid:measurement.width'), H: t('grid:measurement.height') };
  const formula = (s: MeasurementShape | undefined) => readableFormula(s ? s.readable : STANDARD_READABLE, columns);

  const openMenu = () => {
    setActive(Math.max(0, options.findIndex((o) => o?.key === shape?.key)));
    setOpen(true);
  };
  const close = (focusButton = true) => {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  };
  const pick = (option: MeasurementShape | undefined) => {
    close();
    if (option?.key !== shape?.key) onPick(option);
  };

  useLayoutEffect(() => {
    if (!open || !buttonRef.current) { setPosition(null); return; }
    const r = buttonRef.current.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - EDGE;
    const above = r.top - EDGE;
    setPosition(below >= 260 || below >= above
      ? { position: 'fixed', left: r.left, top: r.bottom + 2, maxHeight: below }
      : { position: 'fixed', left: r.left, bottom: window.innerHeight - r.top + 2, maxHeight: above });
  }, [open]);

  useEffect(() => {
    if (open) menuRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.focus();
  }, [open, active]);

  // Klik buiten de lijst sluit hem, zonder de focus terug te zetten.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) close(false);
    };
    window.addEventListener('mousedown', onDown, true);
    return () => window.removeEventListener('mousedown', onDown, true);
  }, [open]);

  const onMenuKey = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (step) {
      e.preventDefault();
      setActive((i) => (i + step + options.length) % options.length);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      setActive(e.key === 'Home' ? 0 : options.length - 1);
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      close();
    }
  };

  const label = shape ? name(shape) : t('grid:measurement.shapeChoose');
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`measurement-shape${shape ? ' measurement-shape-set' : ''}${warning ? ' measurement-shape-warn' : ''}`}
        data-ml={dataKey}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t('grid:measurement.shape')}: ${shape ? name(shape) : name(undefined)}`}
        title={[
          shape ? `${label}: ${formula(shape)}` : '',
          warning ?? '',
          t('grid:measurement.shapeChoose'),
        ].filter(Boolean).join(' · ')}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); openMenu(); } }}
      >
        <MeasurementShapeIcon shape={shape?.key ?? 'standard'} />
        {shape && showName && <span className="measurement-shape-name">{name(shape)}</span>}
      </button>
      {open && position && createPortal(
        <div
          ref={menuRef}
          className="measurement-shape-menu"
          role="menu"
          aria-label={t('grid:measurement.shapeChoose')}
          style={position}
          onKeyDown={onMenuKey}
        >
          {options.map((option, index) => {
            return (
              <button
                key={option?.key ?? 'standard'}
                type="button"
                role="menuitemradio"
                aria-checked={option?.key === shape?.key}
                data-index={index}
                tabIndex={index === active ? 0 : -1}
                className={`measurement-shape-option${option?.key === shape?.key ? ' measurement-shape-current' : ''}`}
                onMouseEnter={() => setActive(index)}
                onClick={() => pick(option)}
              >
                <MeasurementShapeIcon shape={option?.key ?? 'standard'} />
                <span className="measurement-shape-option-name">{name(option)}</span>
                <span className="measurement-shape-option-formula">{formula(option)}</span>
                <span className="measurement-shape-option-unit">{option?.unit ?? ''}</span>
              </button>
            );
          })}
          <div className="measurement-shape-menu-note">
            {t('grid:measurement.shapeNote', { length: t('grid:measurement.length') })}
          </div>
        </div>,
        getPortalTarget(),
      )}
    </>
  );
};
