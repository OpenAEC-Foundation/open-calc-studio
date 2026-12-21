import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { getPortalTarget } from '@/lib/hostRoot';
import { useAppStore } from '@/state/appStore';
import type { ContentTab } from '@/state/slices/uiSlice';
import { requestRibbonTab } from '@/components/ribbon/ribbonCommands';
import { renderInline } from '@/components/welcome/renderMarkdown';
import { revealInScrollAreas } from '@/help/commands';
import { TUTORIALS, onTutorialRequest, openTask, requestTutorial, type TutorialEstimate, type TutorialExamples, type TutorialStep } from '@/help/tutorial';
import { addPracticeLibrary, fillTutorialText, inDesktopApp, openPracticeEstimate, prepareTutorial, tutorialRoots, tutorialSteps } from '@/help/tutorialSteps';
import { tutorialText } from '@/help/tutorialTexts';
import { pageBox, pageScale, type Box } from './HelpTour';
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
/** A click on Next that cannot go on yet shows the hint for this long (ms). */
export const NUDGE_MS = 3000;
const EDGE = 24;
const NO_EXAMPLES: TutorialExamples = {};

/** The first of these parts that is on screen right now. */
function findPart(finders: TutorialStep['targets'], estimate: TutorialEstimate, examples: TutorialExamples): HTMLElement | null {
  for (const find of finders ?? []) {
    for (const root of tutorialRoots()) {
      const element = find(root, estimate, examples);
      if (!(element instanceof HTMLElement)) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return element;
    }
  }
  return null;
}

/**
 * The part of an element you can see: a row of the estimate is wider than the
 * grid it scrolls in, and a ring around all of it would run off the screen and
 * over the panels beside the grid. Null when nothing of it is in view.
 */
function visiblePart(element: HTMLElement): { top: number; left: number; width: number; height: number } | null {
  const rect = element.getBoundingClientRect();
  let { top, left, right, bottom } = rect;
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if ((style.overflowX || 'visible') === 'visible' && (style.overflowY || 'visible') === 'visible') continue;
    const frame = parent.getBoundingClientRect();
    if (!frame.width || !frame.height) continue;
    top = Math.max(top, frame.top); left = Math.max(left, frame.left);
    right = Math.min(right, frame.right); bottom = Math.min(bottom, frame.bottom);
  }
  top = Math.max(top, 0); left = Math.max(left, 0);
  right = Math.min(right, window.innerWidth); bottom = Math.min(bottom, window.innerHeight);
  return right > left && bottom > top ? { top, left, width: right - left, height: bottom - top } : null;
}

/**
 * The fixed place of the card: the lower corner (left in a right-to-left
 * language). When the part the step points at lies under that place, the card
 * goes just above the part instead, if it fits there.
 */
export function cornerPlace(card: { width: number; height: number }, view: { width: number; height: number }, rtl: boolean, part: Box | null): { top: number; left: number } {
  const left = rtl ? EDGE : Math.max(EDGE, view.width - card.width - EDGE);
  const top = Math.max(EDGE, view.height - card.height - EDGE);
  const covers = !!part && part.left < left + card.width && part.left + part.width > left
    && part.top < top + card.height && part.top + part.height > top;
  if (covers && part.top - 8 - card.height >= EDGE) return { top: part.top - 8 - card.height, left };
  return { top, left };
}

/** A place for the card that keeps all of it inside the window. */
function keepInView(place: { top: number; left: number }, card: { width: number; height: number }, view: { width: number; height: number }): { top: number; left: number } {
  return {
    top: Math.max(0, Math.min(place.top, view.height - card.height)),
    left: Math.max(0, Math.min(place.left, view.width - card.width)),
  };
}

const sameBox = (a: Box | null, b: Box | null) =>
  a === b || (!!a && !!b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height);

function showView(tab: ContentTab): void {
  const state = useAppStore.getState();
  if (state.activeContentTab === tab && !state.activeSubSheetId) return;
  state.setActiveSubSheet(null);
  state.setActiveContentTab(tab);
}

const estimateNow = (): TutorialEstimate => ({ items: useAppStore.getState().items, schedule: useAppStore.getState().schedule });

/**
 * An exercise: a card that gives one task at a time while you do the work
 * yourself in a practice estimate. Unlike the tour it does not cover the app:
 * you click the ribbon and type in the estimate, and a ring shows which part
 * the task is about. A step is a few points to do; the card ticks each one off
 * when the estimate shows it, and moves on only when all are done, by you or
 * by "Show me", which does the step for you. Until then the Next button says,
 * when you point at it or click it, which point comes next. The card can be
 * dragged by its heading when it is in the way.
 */
export default function HelpTutorial({ id, onClose }: HelpTutorialProps) {
  const { t, i18n } = useTranslation('help');
  const titleId = useId();
  const hintId = useId();
  const cardRef = useRef<HTMLElement>(null);
  const steps = tutorialSteps(id);
  const words = tutorialText(id, i18n.language || 'en');
  const examples = words?.examples ?? NO_EXAMPLES;

  const [index, setIndex] = useState(0);
  const [practiceId, setPracticeId] = useState<string | null>(null);
  const [showing, setShowing] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const [inDialog, setInDialog] = useState(false);
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  // Where you dragged the card; it stays there for the rest of the exercise.
  const [moved, setMoved] = useState<{ top: number; left: number } | null>(null);
  const [nudge, setNudge] = useState(false);
  // After Next the pointer is still on the button of the new step; its hint
  // waits until the pointer has left the button once.
  const [quiet, setQuiet] = useState(false);
  // Which tasks were done at the last look at the screen. A task can be about
  // the screen (a dialog that is open), which no change in the estimate
  // announces; a change here draws the card again.
  const [, setSeen] = useState('');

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
      // A later exercise goes on from the result of the ones before it.
      prepareTutorial(id, i18n.language || 'en');
    }
    setPracticeId(started.current.practice);
  }, []);
  // Choosing the Netherlands in the practice estimate also makes it the country new estimates start with.
  // That is put back at once (not at the end: the app may be closed halfway), and only for a choice made
  // in the practice estimate: a country chosen in your own estimate meanwhile stays.
  useEffect(() => {
    let reverting = false;
    return useAppStore.subscribe((state, previous) => {
      const before = previous.settings?.lastCountry;
      if (reverting || state.settings?.lastCountry === before || state.activeDocumentId !== started.current?.practice) return;
      reverting = true;
      try { state.updateSettings({ lastCountry: before }); } finally { reverting = false; }
    });
  }, []);
  // The practice library of an exercise is only there while it runs.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => addPracticeLibrary(id, i18n.language || 'en'), [id]);

  const step = steps[index] as TutorialStep | undefined;
  const last = index === steps.length - 1;
  // On the last card, the tutorial after this one can start at once.
  const following = TUTORIALS[TUTORIALS.findIndex((tutorial) => tutorial.id === id) + 1];
  const followingTitle = following ? tutorialText(following.id, i18n.language || 'en')?.title : undefined;
  const inPractice = !!practiceId && activeDocumentId === practiceId;
  // A check only counts in the practice estimate: another estimate that happens
  // to have the same chapter must not tick the task off.
  const tasks = (step?.tasks ?? []).map((task) => ({ id: task.id, repair: !!task.repair, done: inPractice && task.done({ items, schedule }, examples) }));
  const missing = tasks.find((task) => !task.done)?.id ?? null;
  const done = !!step && inPractice && missing === null;

  const ended = useRef(false);
  /** Closes the practice estimate; you go back to the estimate of before only when you were in the practice one. */
  const removePractice = useCallback((onlyUntouched: boolean) => {
    const practice = started.current;
    const state = useAppStore.getState();
    const doc = practice && state.documents.find((d) => d.id === practice.practice);
    if (!practice || !doc || (onlyUntouched && doc.isModified)) return;
    const wasActive = state.activeDocumentId === practice.practice;
    state.removeDocument(practice.practice);
    const after = useAppStore.getState();
    if (wasActive && after.documents.some((d) => d.id === practice.before)) after.setActiveDocument(practice.before);
  }, []);
  const end = useCallback((completed: boolean) => {
    ended.current = true;
    const state = useAppStore.getState();
    if (completed) {
      const before = state.settings.tutorialsDone ?? [];
      if (!before.includes(id)) state.updateSettings({ tutorialsDone: [...before, id] });
    }
    // A practice estimate in which nothing was done is not worth keeping, when you stop halfway. After the
    // last card it stays: the report tutorial changes nothing in the estimate, and its report is still on screen.
    if (!completed) removePractice(true);
    onClose();
  }, [id, onClose, removePractice]);
  // Another tutorial is started while this one runs (from the help): it takes over, and this one's
  // practice estimate goes when nothing was done in it.
  useEffect(() => onTutorialRequest((next) => {
    if (next === id || ended.current) return;
    ended.current = true;
    removePractice(true);
  }), [id, removePractice]);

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
  // follow it: a new row and a dialog appear a moment after the action. The
  // place is corrected for the interface zoom (see `pageScale`).
  const measure = useCallback(() => {
    const zoom = pageScale(cardRef.current);
    setScale(zoom);
    if (!step || !inPractice) { setBox(null); setInDialog(false); return; }
    const estimate = estimateNow();
    setSeen((step.tasks ?? []).map((task) => (task.done(estimate, examples) ? '1' : '0')).join(''));
    const stepDone = !!step.tasks && openTask(step, estimate, examples) === null;
    // The part of the open point first (the cell to type in), else the part of the step.
    const open = stepDone ? undefined : step.tasks?.find((task) => !task.done(estimate, examples));
    const target = (stepDone ? findPart(step.result, estimate, examples) : null)
      ?? findPart(open?.targets, estimate, examples) ?? findPart(step.targets, estimate, examples);
    const rect = target ? visiblePart(target) : null;
    const next = rect ? pageBox(rect, zoom) : null;
    setBox((current) => (sameBox(current, next) ? current : next));
    setInDialog(!!target?.closest('.modal-dialog'));
  }, [step, inPractice, examples]);

  useLayoutEffect(() => {
    if (!step) return;
    const target = findPart(step.targets, estimateNow(), examples);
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
  }, [step, measure, examples]);
  // A change in the estimate may be the step getting done: look again at once.
  useLayoutEffect(() => { measure(); }, [items, schedule, measure]);

  // One place for every card: the lower corner, so it does not hop around and
  // your eye knows where to look. Only when it would cover the part the step is
  // about (the total at the bottom), it moves up just above that part.
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card || !step) return;
    const size = { width: card.offsetWidth, height: card.offsetHeight };
    const view = { width: window.innerWidth / scale, height: window.innerHeight / scale };
    const rtl = getComputedStyle(card).direction === 'rtl';
    // The corner sits above the bars at the bottom (the sheet tabs and the status bar), not over them.
    const floor = [...document.querySelectorAll<HTMLElement>('.subsheet-tab-bar, .status-bar')]
      .map((bar) => bar.getBoundingClientRect())
      .filter((rect) => rect.height > 0 && rect.top > window.innerHeight / 2)
      .reduce((top, rect) => Math.min(top, rect.top / scale), view.height);
    const next = cornerPlace(size, { width: view.width, height: floor }, rtl, box && !inDialog ? box : null);
    setPosition((current) => (current && current.top === next.top && current.left === next.left ? current : next));
    // A dragged card keeps its place, but never ends up outside the window (a taller card, a smaller window).
    setMoved((current) => {
      if (!current) return current;
      const kept = keepInView(current, size, view);
      return kept.top === current.top && kept.left === current.left ? current : kept;
    });
  }, [box, inDialog, scale, step, done, showing, tasks.length, i18n.language]);

  // Dragging: by the heading, so the text of the card can still be selected.
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const dragStart = (event: ReactPointerEvent<HTMLElement>) => {
    const card = cardRef.current;
    if (event.button !== 0 || !card) return;
    const rect = card.getBoundingClientRect();
    drag.current = { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  };
  const dragMove = (event: ReactPointerEvent<HTMLElement>) => {
    const card = cardRef.current;
    if (!drag.current || !card) return;
    const zoom = pageScale(card);
    setMoved(keepInView(
      { top: (event.clientY - drag.current.dy) / zoom, left: (event.clientX - drag.current.dx) / zoom },
      { width: card.offsetWidth, height: card.offsetHeight },
      { width: window.innerWidth / zoom, height: window.innerHeight / zoom },
    ));
  };
  const dragEnd = () => { drag.current = null; };

  const showTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nudgeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (showTimer.current) clearTimeout(showTimer.current);
    if (nudgeTimer.current) clearTimeout(nudgeTimer.current);
  }, []);
  // The hint of a click belongs to the step and the state it was about.
  useEffect(() => { setNudge(false); }, [index, missing]);
  useEffect(() => { setQuiet(index > 0); }, [index]);

  if (!step || !words || !practiceId || !practiceOpen) return null;

  const text = words.steps[step.id];
  const fill = (value: string | undefined) => fillTutorialText(value ?? '', examples);
  const hint = inPractice && missing ? fill(text?.tasks?.[missing]) : '';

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
    if (!done) {
      // Not yet: say why, also where pointing at a button shows nothing (touch).
      setNudge(true);
      if (nudgeTimer.current) clearTimeout(nudgeTimer.current);
      nudgeTimer.current = setTimeout(() => { nudgeTimer.current = null; setNudge(false); }, NUDGE_MS);
      return;
    }
    step.leave?.();
    if (last) end(true);
    else setIndex(index + 1);
  };
  // This one counts as done; the next one opens its own practice estimate.
  const startFollowing = () => {
    if (!following || !done) return;
    step.leave?.();
    end(true);
    // The next tutorial builds this result again in its own practice estimate: no pile of practice tabs.
    removePractice(false);
    requestTutorial(following.id);
  };
  // Back to the card before: its points stay ticked off when they are still done.
  const back = () => { setNudge(false); setQuiet(false); setIndex(index - 1); };
  // The cross stops the exercise; on the last card there is nothing left to do, so it counts as done.
  const close = () => end(last && done);
  // A row or cell of the grid is a thin strip between other rows: the ring hugs it and tints it, instead of reaching into the rows around it.
  const thin = !!box && box.height <= 32;
  const padX = thin ? 2 : 4;
  const padY = thin ? 1 : 4;

  return createPortal(
    <>
      {box && inPractice && (
        <div
          className={`help-tutorial-ring${thin ? ' help-tutorial-ring--line' : ''}${showing ? ' help-tutorial-ring--press' : ''}`}
          style={{ top: box.top - padY, left: box.left - padX, width: box.width + 2 * padX, height: box.height + 2 * padY }}
        />
      )}
      <section
        className="help-tour-card help-tutorial-card"
        ref={cardRef}
        aria-labelledby={titleId}
        data-help-topic={TUTORIALS.find((tutorial) => tutorial.id === id)?.topic}
        style={position ? { top: (moved ?? position).top, left: (moved ?? position).left } : { top: 0, left: 0, visibility: 'hidden' }}
      >
        <button type="button" className="help-tour-close" aria-label={t('tutorialStop')} title={t('tutorialStop')} onClick={close}>&times;</button>
        {/* The heading is the handle to drag the card by; a double click puts the card back. */}
        <div
          className="help-tutorial-handle"
          onPointerDown={dragStart}
          onPointerMove={dragMove}
          onPointerUp={dragEnd}
          onPointerCancel={dragEnd}
          onDoubleClick={() => setMoved(null)}
        >
          <div className="help-tour-count">{words.title} · {t('tourStep', { n: index + 1, total: steps.length })}</div>
          <h2 id={titleId} className="help-tour-title">{fill(text?.title)}</h2>
        </div>
        {inPractice ? (
          <>
            {fill(!inDesktopApp() && text?.web ? text.web : text?.text).split(/\n{2,}/).map((paragraph, n) => (
              <p key={n} className="help-tour-text">{renderInline(paragraph)}</p>
            ))}
            {tasks.length > 0 && (
              <ul className="help-tutorial-tasks">
                {/* A repair is only worth a line while there is something to repair. */}
                {tasks.filter((task) => !(task.repair && task.done)).map((task) => (
                  <li key={task.id} className={`help-tutorial-task${task.done ? ' help-tutorial-task--done' : ''}`} data-done={task.done || undefined}>
                    <span className="help-tutorial-mark" aria-hidden="true">{task.done ? '✓' : '–'}</span>
                    <span>{renderInline(fill(text?.tasks?.[task.id]))}</span>
                  </li>
                ))}
              </ul>
            )}
            {tasks.length > 0 && done && text?.done && (
              <p className="help-tutorial-state" role="status">{renderInline(fill(text.done))}</p>
            )}
            <div className="help-tour-actions help-tutorial-actions">
              {index > 0 && (
                // Only an arrow, so it takes as little room as possible; the name is for the pointer and screen readers.
                <button type="button" className="help-tutorial-back" onClick={back} aria-label={t('tourBack')} title={t('tourBack')}>‹</button>
              )}
              {step.show && (
                <button type="button" className="help-tour-btn" disabled={done || showing} onClick={showMe}>{t('tutorialShow')}</button>
              )}
              {last && done && following && (
                <button type="button" className="help-tour-btn" title={followingTitle} onClick={startFollowing}>{t('tutorialNext')}</button>
              )}
              {/* Not `disabled`: the button must take the pointer and the keyboard, so it can say what is missing. */}
              <span className={`help-tutorial-next${quiet ? ' help-tutorial-next--quiet' : ''}`} onPointerLeave={() => setQuiet(false)}>
                <button
                  type="button"
                  className="help-tour-btn help-tour-primary"
                  aria-disabled={!done || undefined}
                  aria-describedby={hint ? hintId : undefined}
                  onClick={next}
                >
                  {last ? t('tourDone') : t('tourNext')}
                </button>
                {hint && (
                  <span id={hintId} role="tooltip" className={`help-tutorial-hint${nudge ? ' help-tutorial-hint--show' : ''}`}>
                    {renderInline(hint)}
                  </span>
                )}
              </span>
            </div>
          </>
        ) : (
          <>
            <p className="help-tour-text">{t('tutorialElsewhere')}</p>
            <div className="help-tour-actions help-tutorial-actions">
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
