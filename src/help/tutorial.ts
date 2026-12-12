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
 * actions as the buttons. The steps are in `tutorialSteps.ts`, the words in
 * `tutorialTexts.ts`; `HelpTutorial` shows the card.
 */

/** What a check looks at: the rows and the project data of the practice estimate. */
export interface TutorialEstimate {
  items: readonly CostItem[];
  schedule: CostSchedule;
}

/** Finds a part of the screen; gets the estimate so it can find a row by its id. */
export type TutorialFinder = (root: ParentNode, estimate: TutorialEstimate) => Element | null | undefined;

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
  /** True once the result is in the estimate. Without a check the step is a card to read. */
  done?: (estimate: TutorialEstimate) => boolean;
  /** "Show me": does the step in the practice estimate, with the example words of the texts. */
  show?: (examples: Record<string, string>) => void;
  /** Tidies up before the next step (closes the dialog the step was about). */
  leave?: () => void;
  /** Where the card goes: next to the part (default) or in the corner, clear of a dialog. */
  card?: 'corner';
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
