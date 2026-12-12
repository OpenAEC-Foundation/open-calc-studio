import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { getPortalTarget } from '@/lib/hostRoot';
import { useAppStore } from '@/state/appStore';
import type { ContentTab } from '@/state/slices/uiSlice';
import { requestRibbonTab } from '@/components/ribbon/ribbonCommands';
import { renderInline } from '@/components/welcome/renderMarkdown';
import { revealInScrollAreas } from '@/help/commands';
import { TUTORIALS, type TutorialEstimate, type TutorialStep } from '@/help/tutorial';
import { fillTutorialText, openPracticeEstimate, tutorialRoots, tutorialSteps } from '@/help/tutorialSteps';
import { tutorialText } from '@/help/tutorialTexts';
import { placeCard, type Box } from './HelpTour';
import './HelpTour.css';
import './HelpTutorial.css';

interface HelpTutorialProps {
  /** Id of the exercise (see `TUTORIALS`). */
  id: string;
  onClose: () => void;
}

/** A row or a dialog appears a moment after the action; look for the part this often (ms). */
const FOLLOW_MS = 250;
/** "Show me" first lights up the button, then does the step, so you see what leads to what (ms). */
export const SHOW_MS = 450;
const EDGE = 24;

/** The first of these parts that is on screen right now. */
function findPart(finders: TutorialStep['targets'], estimate: TutorialEstimate): HTMLElement | null {
  for (const find of finders ?? []) {
    for (const root of tutorialRoots()) {
      const element = find(root, estimate);
      if (!(element instanceof HTMLElement)) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return element;
    }
  }
  return null;
}

const sameBox = (a: Box | null, b: Box | null) =>
  a === b || (!!a && !!b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height);

function showView(tab: ContentTab): void {
  const state = useAppStore.getState();
  if (state.activeContentTab === tab && !state.activeSubSheetId) return;
  state.setActiveSubSheet(null);
  state.setActiveContentTab(tab);
}

/**
 * An exercise: a card that gives one task at a time while you do the work
 * yourself in a practice estimate. Unlike the tour it does not cover the app:
 * you click the ribbon and type in the estimate, and a ring shows which part
 * the task is about. The card moves on only when the estimate shows the task
 * is done, by you or by "Show me", which does it for you.
 */
export default function HelpTutorial({ id, onClose }: HelpTutorialProps) {
  const { t, i18n } = useTranslation('help');
  const titleId = useId();
  const cardRef = useRef<HTMLElement>(null);
  const steps = tutorialSteps(id);
  const words = tutorialText(id, i18n.language || 'en');

  const [index, setIndex] = useState(0);
  const [practiceId, setPracticeId] = useState<string | null>(null);
  const [showing, setShowing] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const [inDialog, setInDialog] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);

  const items = useAppStore((s) => s.items);
  const schedule = useAppStore((s) => s.schedule);
  const activeDocumentId = useAppStore((s) => s.activeDocumentId);
  const practiceOpen = useAppStore((s) => !!practiceId && s.documents.some((doc) => doc.id === practiceId));

  // Open the practice estimate, once (React runs this effect twice in development).
  const started = useRef<{ practice: string; before: string } | null>(null);
  useEffect(() => {
    if (!started.current) {
      const before = useAppStore.getState().activeDocumentId;
      started.current = { practice: openPracticeEstimate(), before };
    }
    setPracticeId(started.current.practice);
  }, []);

  const step = steps[index] as TutorialStep | undefined;
  const last = index === steps.length - 1;
  const inPractice = !!practiceId && activeDocumentId === practiceId;
  // A check only counts in the practice estimate: another estimate that happens
  // to have a chapter must not tick the task off.
  const done = !!step && inPractice && (step.done ? step.done({ items, schedule }) : true);

  const ended = useRef(false);
  const end = useCallback((completed: boolean) => {
    ended.current = true;
    const state = useAppStore.getState();
    if (completed) {
      const before = state.settings.tutorialsDone ?? [];
      if (!before.includes(id)) state.updateSettings({ tutorialsDone: [...before, id] });
    }
    // A practice estimate in which nothing was done is not worth keeping.
    const practice = started.current;
    const doc = practice && state.documents.find((d) => d.id === practice.practice);
    if (practice && doc && !doc.isModified) {
      state.removeDocument(practice.practice);
      const after = useAppStore.getState();
      if (after.documents.some((d) => d.id === practice.before)) after.setActiveDocument(practice.before);
    }
    onClose();
  }, [id, onClose]);

  // The practice estimate was closed: the exercise has nothing to work in.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (practiceOpen) wasOpen.current = true;
    else if (wasOpen.current && !ended.current) { ended.current = true; onClose(); }
  }, [practiceOpen, onClose]);

  // Bring the view and the ribbon tab of the step to the front when it starts.
  useEffect(() => {
    if (!step || !inPractice) return;
    if (step.view) showView(step.view);
    if (step.ribbonTab) requestRibbonTab(step.ribbonTab);
    // Only when the step starts, so you can look around while you work on it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, practiceId]);

  // Point at the part of the task, or at its result once it is done, and
  // follow it: a new row and a dialog appear a moment after the action.
  const measure = useCallback(() => {
    if (!step || !inPractice) { setBox(null); setInDialog(false); return; }
    const estimate = { items: useAppStore.getState().items, schedule: useAppStore.getState().schedule };
    const stepDone = step.done ? step.done(estimate) : false;
    const target = (stepDone ? findPart(step.result, estimate) : null) ?? findPart(step.targets, estimate);
    const rect = target?.getBoundingClientRect();
    const next = rect ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height } : null;
    setBox((current) => (sameBox(current, next) ? current : next));
    setInDialog(!!target?.closest('.modal-dialog'));
  }, [step, inPractice]);

  useLayoutEffect(() => {
    if (!step) return;
    const target = findPart(step.targets, { items: useAppStore.getState().items, schedule: useAppStore.getState().schedule });
    if (target) revealInScrollAreas(target);
    measure();
    const follow = setInterval(measure, FOLLOW_MS);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      clearInterval(follow);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [step, measure]);
  // A change in the estimate may be the step getting done: look again at once.
  useLayoutEffect(() => { measure(); }, [items, schedule, measure]);

  // Next to the part; in the corner when the part is a dialog (the card would
  // sit on its fields) or when there is no part to stand next to.
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card || !step) return;
    const size = { width: card.offsetWidth, height: card.offsetHeight };
    const view = { width: window.innerWidth, height: window.innerHeight };
    const rtl = getComputedStyle(card).direction === 'rtl';
    const corner = {
      top: Math.max(EDGE, view.height - size.height - EDGE),
      left: rtl ? EDGE : Math.max(EDGE, view.width - size.width - EDGE),
    };
    const next = box && !inDialog ? placeCard(box, size, view) : corner;
    setPosition((current) => (current && current.top === next.top && current.left === next.left ? current : next));
  }, [box, inDialog, step, done, showing, i18n.language]);

  const showTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (showTimer.current) clearTimeout(showTimer.current); }, []);

  if (!step || !words || !practiceId || !practiceOpen) return null;

  const examples = words.examples;
  const text = words.steps[step.id];
  const fill = (value: string | undefined) => fillTutorialText(value ?? '', examples);

  const showMe = () => {
    if (!step.show || showing || done) return;
    // Back to where the step happens, in case you looked around: the button
    // that is about to light up must be on screen.
    if (step.view) showView(step.view);
    if (step.ribbonTab) requestRibbonTab(step.ribbonTab);
    setShowing(true);
    showTimer.current = setTimeout(() => {
      showTimer.current = null;
      // Never in another estimate than the practice one.
      if (useAppStore.getState().activeDocumentId === practiceId) step.show?.(examples);
      setShowing(false);
    }, SHOW_MS);
  };
  const next = () => {
    if (!done) return;
    step.leave?.();
    if (last) end(true);
    else setIndex(index + 1);
  };

  return createPortal(
    <>
      {box && inPractice && (
        <div
          className={`help-tutorial-ring${showing ? ' help-tutorial-ring--press' : ''}`}
          style={{ top: box.top - 4, left: box.left - 4, width: box.width + 8, height: box.height + 8 }}
        />
      )}
      <section
        className="help-tour-card help-tutorial-card"
        ref={cardRef}
        aria-labelledby={titleId}
        data-help-topic={TUTORIALS.find((tutorial) => tutorial.id === id)?.topic}
        style={position ? { top: position.top, left: position.left } : { top: 0, left: 0, visibility: 'hidden' }}
      >
        <div className="help-tour-count">{words.title} · {t('tourStep', { n: index + 1, total: steps.length })}</div>
        <h2 id={titleId} className="help-tour-title">{fill(text?.title)}</h2>
        {inPractice ? (
          <>
            {fill(text?.text).split(/\n{2,}/).map((paragraph, n) => (
              <p key={n} className="help-tour-text">{renderInline(paragraph)}</p>
            ))}
            {step.done && (
              <p className={`help-tutorial-state${done ? ' help-tutorial-state--done' : ''}`} role="status">
                {done ? renderInline(`✓ ${fill(text?.done)}`) : t('tutorialTodo')}
              </p>
            )}
            <div className="help-tour-actions help-tutorial-actions">
              {!last && <button type="button" className="help-tutorial-stop" onClick={() => end(false)}>{t('tutorialStop')}</button>}
              {step.show && (
                <button type="button" className="help-tour-btn" disabled={done || showing} onClick={showMe}>{t('tutorialShow')}</button>
              )}
              <button type="button" className="help-tour-btn help-tour-primary" disabled={!done} onClick={next}>
                {last ? t('tourDone') : t('tourNext')}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="help-tour-text">{t('tutorialElsewhere')}</p>
            <div className="help-tour-actions help-tutorial-actions">
              <button type="button" className="help-tutorial-stop" onClick={() => end(false)}>{t('tutorialStop')}</button>
              <button type="button" className="help-tour-btn help-tour-primary" onClick={() => useAppStore.getState().setActiveDocument(practiceId)}>
                {t('tutorialBack')}
              </button>
            </div>
          </>
        )}
      </section>
    </>,
    getPortalTarget(),
  );
}
