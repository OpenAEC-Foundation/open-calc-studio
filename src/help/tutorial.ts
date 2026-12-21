import type { CostItem, CostSchedule } from '@/types/costModel';
import type { RibbonTabId } from '@/components/ribbon/ribbonCommands';
import type { ContentTab } from '@/state/slices/uiSlice';
import { getHostRoot } from '@/lib/hostRoot';

/**
 * The exercises of the help: you do the work yourself, one step at a time, in
 * a practice estimate. The tour (`tour.ts`) only shows where things are; an
 * exercise teaches how estimating works. Each step has a check that looks at
 * the estimate itself, so it does not matter how you got there (button, key
 * or right-click), and "Show me" does the step for you through the same store
 * actions as the buttons. An exercise is one small job (an extension for Mrs
 * Jansen) and it is strict about it: a step asks for the words and numbers of
 * that job, so everyone ends on the same estimate and no number is a guess.
 * The steps are in `tutorialSteps.ts`, the words in `tutorialTexts.ts`;
 * `HelpTutorial` shows the card.
 */

/** What a check looks at: the rows and the project data of the practice estimate. */
export interface TutorialEstimate {
  items: readonly CostItem[];
  schedule: CostSchedule;
}

/** The words and numbers of the job, in the language of the cards (see `tutorialTexts.ts`). */
export type TutorialExamples = Record<string, string>;

/** Finds a part of the screen; gets the estimate and the job so it can find a row by what is in it. */
export type TutorialFinder = (root: ParentNode, estimate: TutorialEstimate, examples: TutorialExamples) => Element | null | undefined;

/** One thing to do in a step: a point on the card, with the check that ticks it off. */
export interface TutorialTask {
  /** Name of its text in the texts of the step. */
  id: string;
  /** True once this is in the practice estimate (or, for opening a dialog, on screen). */
  done: (estimate: TutorialEstimate, examples: TutorialExamples) => boolean;
  /** Something an earlier step left that was removed since; only listed while it is missing. */
  repair?: boolean;
  /** The part this point is about (a button, a cell); while it is the open point the ring goes there. */
  targets?: readonly TutorialFinder[];
}

export interface TutorialStep {
  id: string;
  /** The part to point at while the step is still to do; the first one on screen wins. */
  targets?: readonly TutorialFinder[];
  /** The part to point at once the step is done (the new row, the filled-in dialog). */
  result?: readonly TutorialFinder[];
  /** Ribbon tab that must be open for the target to exist. */
  ribbonTab?: RibbonTabId;
  /** View the step happens in; the exercise opens it. */
  view?: ContentTab;
  /**
   * The things to do in this step, in the order the card lists them. Each has
   * its own check, so the card ticks them off one by one; the step is done
   * when all are. Without tasks the step is a card to read.
   */
  tasks?: readonly TutorialTask[];
  /** "Show me": does the step in the practice estimate, with the words and numbers of the job. */
  show?: (examples: TutorialExamples) => void;
  /** Tidies up before the next step (closes the dialog the step was about). */
  leave?: () => void;
}

/** The first task of the step that is still open; null when the step is done or is a card to read. */
export function openTask(step: TutorialStep, estimate: TutorialEstimate, examples: TutorialExamples): string | null {
  return step.tasks?.find((task) => !task.done(estimate, examples))?.id ?? null;
}

export interface TutorialInfo {
  id: string;
  /** Help topic that explains the same thing in writing; its page offers the exercise. */
  topic: string;
  /** Rough time it takes, for the list in the help. */
  minutes: number;
}

/** The exercises in the order the help lists them. */
export const TUTORIALS: readonly TutorialInfo[] = [
  { id: 'first-estimate', topic: 'first-estimate', minutes: 4 },
  { id: 'measurement', topic: 'measurement', minutes: 5 },
  { id: 'library', topic: 'price-libraries', minutes: 4 },
  { id: 'hours', topic: 'hours-and-markups', minutes: 5 },
  { id: 'report', topic: 'reports', minutes: 3 },
];

export function tutorialOfTopic(topicId: string | undefined): TutorialInfo | undefined {
  return TUTORIALS.find((tutorial) => tutorial.topic === topicId);
}

/** An exercise works with the ribbon; a phone layout or a hosted view without one cannot run it. */
export function tutorialsAvailable(): boolean {
  return !!getHostRoot().querySelector('.ribbon-tabs');
}

const TUTORIAL_EVENT = 'ocs:start-help-tutorial';

/** Start an exercise from anywhere (the help page); the app shell listens. */
export function requestTutorial(id: string): void {
  window.dispatchEvent(new CustomEvent(TUTORIAL_EVENT, { detail: id }));
}

/** Subscribe to exercise requests; returns the unsubscribe function. */
export function onTutorialRequest(handler: (id: string) => void): () => void {
  const listener = (event: Event) => {
    const id = (event as CustomEvent<unknown>).detail;
    if (typeof id === 'string') handler(id);
  };
  window.addEventListener(TUTORIAL_EVENT, listener);
  return () => window.removeEventListener(TUTORIAL_EVENT, listener);
}
