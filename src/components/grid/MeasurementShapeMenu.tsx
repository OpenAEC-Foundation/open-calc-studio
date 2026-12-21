import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { getPortalTarget } from '@/lib/hostRoot';
import { MEASUREMENT_SHAPES, STANDARD_READABLE, type MeasurementShape } from '@/services/measurement/measurementShapes';
import { MeasurementShapeIcon } from './MeasurementShapeIcon';

const EDGE = 8;
/** Breedte van de lijst (zie .measurement-shape-menu), om hem binnen het venster te houden. */
const MENU_WIDTH = 280;

/** De formule in woorden: L, B en H worden de kolomnamen ("π × ø² ÷ 4 × Hoogte"). */
function readableFormula(text: string, names: Record<'L' | 'B' | 'H', string>): string {
  return text.replace(/\b[LBH]\b/g, (m) => names[m as 'L' | 'B' | 'H']);
}

/** Een keuze in de lijst: de gewone regel (`undefined`), een vorm, of een toeslagregel (#198). */
type MenuOption = MeasurementShape | undefined | 'surcharge';
const keyOf = (o: MenuOption): string => (o === 'surcharge' ? 'surcharge' : o?.key ?? 'standard');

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
  /** De regel is een toeslagregel (#198): het knopje toont %. */
  surcharge?: boolean;
  /** "Toeslag %" gekozen. */
  onPickSurcharge?: () => void;
}> = ({ dataKey, shape, warning, showName, onPick, surcharge, onPickSurcharge }) => {
  const { t } = useTranslation();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState<React.CSSProperties | null>(null);
  const options: MenuOption[] = [...(onPickSurcharge ? ['surcharge' as const] : []), undefined, ...MEASUREMENT_SHAPES];
  const current: MenuOption = surcharge ? 'surcharge' : shape;
  const name = (s: MenuOption) => (s === 'surcharge' ? t('grid:measurement.surcharge')
    : s ? t(`grid:measurement.shapes.${s.key}`) : t('grid:measurement.shapeStandard'));
  const columns = { L: t('grid:measurement.length'), B: t('grid:measurement.width'), H: t('grid:measurement.height') };
  const formula = (s: MenuOption) => (s === 'surcharge' ? t('grid:measurement.surchargeFormula')
    : readableFormula(s ? s.readable : STANDARD_READABLE, columns));
  const icon = (s: MenuOption) => (s === 'surcharge'
    ? <span className="measurement-shape-percent" aria-hidden="true">%</span>
    : <MeasurementShapeIcon shape={s?.key ?? 'standard'} />);

  const openMenu = () => {
    setActive(Math.max(0, options.findIndex((o) => keyOf(o) === keyOf(current))));
    setOpen(true);
  };
  const close = (focusButton = true) => {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  };
  const pick = (option: MenuOption) => {
    close();
    if (keyOf(option) === keyOf(current)) return;
    if (option === 'surcharge') onPickSurcharge?.();
    else onPick(option);
  };

  useLayoutEffect(() => {
    if (!open || !buttonRef.current) { setPosition(null); return; }
    const r = buttonRef.current.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - EDGE;
    const above = r.top - EDGE;
    // Binnen het venster houden, ook rechts (smal venster, of rechts-naar-links).
    const left = Math.max(EDGE, Math.min(r.left, window.innerWidth - MENU_WIDTH - EDGE));
    setPosition(below >= 260 || below >= above
      ? { position: 'fixed', left, top: r.bottom + 2, maxHeight: below }
      : { position: 'fixed', left, bottom: window.innerHeight - r.top + 2, maxHeight: above });
  }, [open]);

  // Scrollt het grid of verandert het venster, dan klopt de plek niet meer: sluiten.
  useEffect(() => {
    if (!open) return;
    const onScroll = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) close(false);
    };
    const onResize = () => close(false);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  useEffect(() => {
    // Pas na het plaatsen staat de lijst er (position); dan de focus erin, zodat de toetsen werken.
    if (open && position) menuRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.focus();
  }, [open, active, position]);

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
    // Ctrl+Z en andere sneltoetsen: de lijst dicht; het tabelletje handelt de toets af.
    if (e.ctrlKey || e.metaKey) { close(false); return; }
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

  const label = current ? name(current) : t('grid:measurement.shapeChoose');
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`measurement-shape${current ? ' measurement-shape-set' : ''}${warning ? ' measurement-shape-warn' : ''}`}
        data-ml={dataKey}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t('grid:measurement.shape')}: ${name(current)}`}
        title={[
          current ? `${label}: ${formula(current)}` : '',
          warning ?? '',
          t('grid:measurement.shapeChoose'),
        ].filter(Boolean).join(' · ')}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); openMenu(); } }}
      >
        {icon(current)}
        {current && showName && <span className="measurement-shape-name">{name(current)}</span>}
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
                key={keyOf(option)}
                type="button"
                role="menuitemradio"
                aria-checked={keyOf(option) === keyOf(current)}
                data-index={index}
                tabIndex={index === active ? 0 : -1}
                className={`measurement-shape-option${keyOf(option) === keyOf(current) ? ' measurement-shape-current' : ''}${onPickSurcharge && option === undefined ? ' measurement-shape-option-separated' : ''}`}
                onMouseEnter={() => setActive(index)}
                onClick={() => pick(option)}
              >
                {icon(option)}
                <span className="measurement-shape-option-name">{name(option)}</span>
                <span className="measurement-shape-option-formula">{formula(option)}</span>
                <span className="measurement-shape-option-unit">{option && option !== 'surcharge' ? option.unit : ''}</span>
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
