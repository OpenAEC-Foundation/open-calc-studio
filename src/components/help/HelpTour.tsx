import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { getHostRoot, getPortalTarget } from '@/lib/hostRoot';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { useAppStore } from '@/state/appStore';
import { requestRibbonTab } from '@/components/ribbon/ribbonCommands';
import { renderInline } from '@/components/welcome/renderMarkdown';
import { revealInScrollAreas } from '@/help/commands';
import { TOUR_STEPS, fillTourText, tourLabels, type TourStep } from '@/help/tour';
import { tourTexts } from '@/help/tourTexts';
import './HelpTour.css';

interface HelpTourProps {
  onClose: () => void;
  /** Opens the sample estimate; used when the tour starts while no estimate is open. */
  onLoadSample?: () => Promise<void>;
}

export interface Box { top: number; left: number; width: number; height: number }

/** Frames to wait for the estimate grid after opening the sample or switching view. */
const MAX_WAIT_FRAMES = 90;
const GAP = 12;

const nextFrame = (callback: () => void) =>
  typeof requestAnimationFrame === 'function' ? requestAnimationFrame(callback) : setTimeout(callback, 16);

/** The first target of the step that is on screen right now. */
function findTarget(step: TourStep): HTMLElement | null {
  const root = getHostRoot();
  for (const find of step.targets ?? []) {
    const element = find(root);
    if (!(element instanceof HTMLElement)) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return element;
  }
  return null;
}

/**
 * Where the card goes: below the pointed-out part, else above it, else beside
 * it; when the part fills the screen (the estimate grid), over its lower edge.
 * Without a part, the middle of the window. Always fully inside the window.
 */
export function placeCard(box: Box | null, card: { width: number; height: number }, view: { width: number; height: number }): { top: number; left: number } {
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
  const maxLeft = view.width - card.width - GAP;
  const maxTop = view.height - card.height - GAP;
  if (!box) return { top: clamp((view.height - card.height) / 2, GAP, maxTop), left: clamp((view.width - card.width) / 2, GAP, maxLeft) };
  const centredLeft = clamp(box.left + box.width / 2 - card.width / 2, GAP, maxLeft);
  const centredTop = clamp(box.top + box.height / 2 - card.height / 2, GAP, maxTop);
  const below = box.top + box.height + GAP;
  if (below <= maxTop) return { top: below, left: centredLeft };
  const above = box.top - GAP - card.height;
  if (above >= GAP) return { top: above, left: centredLeft };
  const after = box.left + box.width + GAP;
  if (after <= maxLeft) return { top: centredTop, left: after };
  const before = box.left - GAP - card.width;
  if (before >= GAP) return { top: centredTop, left: before };
  return { top: clamp(box.top + box.height - card.height - 2 * GAP, GAP, maxTop), left: centredLeft };
}

const sameBox = (a: Box | null, b: Box | null) =>
  a === b || (!!a && !!b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height);

/**
 * The tour: a card that walks along the parts of the screen, one at a time,
 * with the rest of the app dimmed. Started from the help page. It only shows
 * and explains; the one thing it may do is open the sample estimate when no
 * estimate is open, and bring the estimate view and the Budget tab to the front
 * (the view you were in comes back when the tour ends).
 */
export default function HelpTour({ onClose, onLoadSample }: HelpTourProps) {
  const { t, i18n } = useTranslation('help');
  const titleId = useId();
  const layerRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [steps, setSteps] = useState<TourStep[] | null>(null);
  const [index, setIndex] = useState(0);
  const [openedSample, setOpenedSample] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);

  // Get the screen ready, then keep the steps whose part is on screen.
  const loadSample = useRef(onLoadSample);
  // The view the user was in, when the tour had to leave it; put back at the end.
  const viewBefore = useRef<{ tab: ReturnType<typeof useAppStore.getState>['activeContentTab']; subSheetId: string | null } | null>(null);
  useEffect(() => {
    let alive = true;
    const prepare = async () => {
      if (useAppStore.getState().documents.length === 0 && loadSample.current) {
        try {
          await loadSample.current();
          if (alive && useAppStore.getState().documents.length > 0) setOpenedSample(true);
        } catch { /* the tour then shows what is on screen without an estimate */ }
      }
      if (!alive) return;
      const state = useAppStore.getState();
      const hasEstimate = state.documents.length > 0;
      if (hasEstimate && state.activeContentTab !== 'grid') {
        viewBefore.current = { tab: state.activeContentTab, subSheetId: state.activeSubSheetId ?? null };
        state.setActiveSubSheet(null);
        state.setActiveContentTab('grid');
      }
      requestRibbonTab('home');
      let frames = 0;
      const settle = () => {
        if (!alive) return;
        if (hasEstimate && !getHostRoot().querySelector('.cost-grid') && ++frames < MAX_WAIT_FRAMES) { nextFrame(settle); return; }
        setSteps(TOUR_STEPS.filter((step) => !step.targets || findTarget(step)));
      };
      nextFrame(settle);
    };
    void prepare();
    return () => { alive = false; };
  }, []);

  const step = steps?.[index];
  const last = !!steps && index === steps.length - 1;

  const measure = useCallback(() => {
    if (!step) return;
    const rect = findTarget(step)?.getBoundingClientRect();
    const next = rect ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height } : null;
    setBox((current) => (sameBox(current, next) ? current : next));
  }, [step]);

  // Point at the part of this step, and follow it when the window changes.
  useLayoutEffect(() => {
    if (!step) return;
    if (step.ribbonTab) requestRibbonTab(step.ribbonTab);
    const target = findTarget(step);
    if (target) revealInScrollAreas(target);
    measure();
    let current = true;
    nextFrame(() => { if (current) measure(); });
    // Once more after a tab switch or a smooth scroll has finished.
    const timer = setTimeout(measure, 350);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      current = false;
      clearTimeout(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [step, measure]);

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card || !step) return;
    const next = placeCard(box, { width: card.offsetWidth, height: card.offsetHeight }, { width: window.innerWidth, height: window.innerHeight });
    setPosition((current) => (current && current.top === next.top && current.left === next.left ? current : next));
  }, [box, step, i18n.language]);

  const finish = useCallback(() => {
    const before = viewBefore.current;
    viewBefore.current = null;
    if (before) {
      const state = useAppStore.getState();
      state.setActiveSubSheet(before.subSheetId);
      state.setActiveContentTab(before.tab);
    }
    onClose();
  }, [onClose]);
  useDialogFocus(layerRef, !!step, finish);

  if (!steps || !step) return null;

  const go = (delta: number) => {
    const next = index + delta;
    if (next < 0) return;
    if (next >= steps.length) { finish(); return; }
    setIndex(next);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const forward = getComputedStyle(event.currentTarget).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    if (event.key === forward) { event.preventDefault(); go(1); }
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); go(-1); }
  };

  const texts = tourTexts(i18n.language || 'en');
  const labels = tourLabels();
  const words = texts[step.id];
  const title = fillTourText(words?.title ?? '', labels);
  const text = fillTourText(words?.text ?? '', labels);

  return createPortal(
    <div className="help-tour" ref={layerRef} role="dialog" aria-modal="true" aria-labelledby={titleId} data-help-topic="welcome" onKeyDown={onKeyDown}>
      {box
        ? <div className="help-tour-hole" style={{ top: box.top - 4, left: box.left - 4, width: box.width + 8, height: box.height + 8 }} />
        : <div className="help-tour-shade" />}
      <div
        className="help-tour-card"
        ref={cardRef}
        style={position ? { top: position.top, left: position.left } : { top: 0, left: 0, visibility: 'hidden' }}
      >
        <button type="button" className="help-tour-close" aria-label={t('close', { ns: 'common' })} title={t('close', { ns: 'common' })} onClick={finish}>&times;</button>
        <div className="help-tour-count">{t('tourStep', { n: index + 1, total: steps.length })}</div>
        <h2 id={titleId} className="help-tour-title">{title}</h2>
        <p className="help-tour-text" aria-live="polite">{renderInline(text)}</p>
        {index === 0 && openedSample && <p className="help-tour-text help-tour-note">{renderInline(fillTourText(texts.sample.text, labels))}</p>}
        <div className="help-tour-actions">
          {index > 0 && <button type="button" className="help-tour-btn" onClick={() => go(-1)}>{t('tourBack')}</button>}
          {/* The key moves focus to the new main button on every step. */}
          <button type="button" key={step.id} className="help-tour-btn help-tour-primary" autoFocus onClick={() => go(1)}>
            {last ? t('tourDone') : t('tourNext')}
          </button>
        </div>
      </div>
    </div>,
    getPortalTarget(),
  );
}
