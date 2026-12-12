import i18next from 'i18next';
import { useAppStore } from '@/state/appStore';
import { createDefaultItems } from '@/data/defaultBudget';
import { getHostRoot, getPortalTarget } from '@/lib/hostRoot';
import type { CostItem } from '@/types/costModel';
import { fillTourText } from './tour';
import type { TutorialEstimate, TutorialFinder, TutorialStep } from './tutorial';

/**
 * The steps of the exercises (see `tutorial.ts`). A check reads the estimate,
 * never a click, and "Show me" goes through the store actions the ribbon
 * buttons use, so both stay true when a button moves. A "Show me" also makes
 * whatever an earlier step should have left behind, so it works after the user
 * removed a row, and a later exercise can start from the result of this one.
 */

const store = () => useAppStore.getState();

/** The estimate that is open right now, as the checks see it. */
export function currentEstimate(): TutorialEstimate {
  const state = store();
  return { items: state.items, schedule: state.schedule };
}

/** Where parts of the screen are looked up: the app itself and its dialogs (in an embedded app these live apart). */
export function tutorialRoots(): ParentNode[] {
  const host = getHostRoot();
  const portal = getPortalTarget();
  return host.contains(portal) ? [host] : [host, portal];
}

const find = (selector: string): HTMLElement | null => {
  for (const root of tutorialRoots()) {
    const element = root.querySelector<HTMLElement>(selector);
    if (element) return element;
  }
  return null;
};

const css = (selector: string): TutorialFinder => (root) => root.querySelector(selector);
/** A ribbon button, by its id in the button finder of the help. */
const button = (helpId: string): TutorialFinder => css(`[data-help-id="${helpId}"]`);
/** The row of a cost item in the estimate grid. */
const rowOf = (pick: (estimate: TutorialEstimate) => CostItem | undefined): TutorialFinder => (root, estimate) => {
  const id = pick(estimate)?.id;
  return id ? [...root.querySelectorAll('[data-grid-item-id]')].find((row) => row.getAttribute('data-grid-item-id') === id) : null;
};

const parentOf = (estimate: TutorialEstimate, item: CostItem) => estimate.items.find((other) => other.id === item.parentId);
const isPost = (item: CostItem | undefined) => item?.rowType === 'begrotingspost' || item?.rowType === 'bewakingspost';

const chapterOf = (estimate: TutorialEstimate) => estimate.items.find((item) => item.rowType === 'chapter');
const itemOf = (estimate: TutorialEstimate) =>
  estimate.items.find((item) => item.rowType === 'begrotingspost' && parentOf(estimate, item)?.rowType === 'chapter');
const lineOf = (estimate: TutorialEstimate) =>
  estimate.items.find((item) => item.rowType === 'regel' && isPost(parentOf(estimate, item)));
const pricedLineOf = (estimate: TutorialEstimate) =>
  estimate.items.find((item) => item.rowType === 'regel' && (item.quantity ?? 0) > 0 && item.total > 0);

/** One undo step for what "Show me" is about to do, named like the button would name it. */
const undoable = (label: string) => store().pushHistory(store().items, label);
const common = (key: string) => String(i18next.t(key, { ns: 'common' }));

function ensureChapter(examples: Record<string, string>): string {
  const found = chapterOf(currentEstimate());
  if (found) return found.id;
  const id = store().addChapter(null);
  store().updateItem(id, 'description', examples.chapter);
  return id;
}

function ensureItem(examples: Record<string, string>): string {
  const found = itemOf(currentEstimate());
  if (found) return found.id;
  const id = store().addItem(ensureChapter(examples));
  store().updateItem(id, 'description', examples.item);
  return id;
}

function ensureLine(examples: Record<string, string>): string {
  const found = lineOf(currentEstimate());
  if (found) return found.id;
  const id = store().addRegel(ensureItem(examples));
  store().updateItem(id, 'description', examples.line);
  return id;
}

/** The example of the cards: 3.6 m³ of concrete at 120 per m³. */
const EXAMPLE_QUANTITY = 3.6;
const EXAMPLE_PRICE = 120;

const FIRST_ESTIMATE: readonly TutorialStep[] = [
  {
    id: 'project',
    ribbonTab: 'home',
    view: 'grid',
    targets: [css('.project-data-dialog'), button('home.projectData')],
    result: [css('.project-data-dialog'), button('home.projectData')],
    done: ({ schedule }) => !!schedule.projectName?.trim() && !!schedule.client?.trim(),
    show: (examples) => {
      if (!find('.project-data-dialog')) find('[data-help-id="home.projectData"]')?.click();
      const state = store();
      state.setSchedule({
        projectName: state.schedule.projectName?.trim() || examples.project,
        client: state.schedule.client?.trim() || examples.client,
      });
      state.updateDocument(state.activeDocumentId, { isModified: true });
    },
    leave: () => find('.project-data-dialog .modal-close-btn')?.click(),
  },
  {
    id: 'chapter',
    ribbonTab: 'home',
    view: 'grid',
    targets: [button('home.chapter')],
    result: [rowOf(chapterOf)],
    done: (estimate) => !!chapterOf(estimate),
    show: (examples) => {
      undoable(common('newChapter'));
      store().revealItem(ensureChapter(examples));
    },
  },
  {
    id: 'item',
    ribbonTab: 'home',
    view: 'grid',
    targets: [button('home.budgetPost')],
    result: [rowOf(itemOf)],
    done: (estimate) => !!itemOf(estimate),
    show: (examples) => {
      undoable(common('newBudgetPost'));
      store().revealItem(ensureItem(examples));
    },
  },
  {
    id: 'line',
    ribbonTab: 'home',
    view: 'grid',
    targets: [button('home.calculationRule')],
    result: [rowOf(lineOf)],
    done: (estimate) => !!lineOf(estimate),
    show: (examples) => {
      undoable(common('newCalculationRule'));
      store().revealItem(ensureLine(examples));
    },
  },
  {
    id: 'values',
    view: 'grid',
    targets: [rowOf(lineOf), css('.cost-grid')],
    result: [rowOf(pricedLineOf)],
    done: (estimate) => !!pricedLineOf(estimate),
    show: (examples) => {
      undoable(String(i18next.t('tutorialShow', { ns: 'help' })));
      const id = ensureLine(examples);
      const state = store();
      state.updateItem(id, 'quantity', EXAMPLE_QUANTITY);
      state.updateItem(id, 'unit', 'm³');
      state.updateItem(id, 'normUnitPrice', EXAMPLE_PRICE);
      state.revealItem(id);
    },
  },
  { id: 'total', view: 'grid', targets: [css('.grid-totals')] },
];

const STEPS: Record<string, readonly TutorialStep[]> = {
  'first-estimate': FIRST_ESTIMATE,
};

/** The steps of an exercise; empty for an unknown id. */
export function tutorialSteps(id: string): readonly TutorialStep[] {
  return STEPS[id] ?? [];
}

/**
 * Opens a fresh practice estimate next to whatever is open and returns its id.
 * It is a new estimate like File › New makes one: empty, with the usual markups.
 */
export function openPracticeEstimate(): string {
  const id = crypto.randomUUID();
  const base = String(i18next.t('tutorialEstimate', { ns: 'help' }));
  const taken = new Set(store().documents.map((doc) => doc.fileName));
  let fileName = base;
  for (let n = 2; taken.has(fileName); n++) fileName = `${base} ${n}`;
  store().addDocument({ id, filePath: null, fileName, isModified: false, items: createDefaultItems() });
  return id;
}

/**
 * Names the exercise texts use, as the app shows them in the current UI
 * language (`{chapter}` becomes the label of the Chapter button, and so on),
 * so a card stays in step with the screen, also when its text is English.
 */
export function tutorialLabels(): Record<string, string> {
  const t = (ns: string, key: string) => String(i18next.t(key, { ns }));
  return {
    home: t('ribbon', 'tabs.home'),
    projectData: t('ribbon', 'home.projectData'),
    chapter: t('ribbon', 'home.chapter'),
    item: t('ribbon', 'home.budgetPost'),
    line: t('ribbon', 'home.calculationRule'),
    projectName: t('common', 'projectName'),
    client: t('common', 'client'),
    quantity: t('grid', 'columns.quantity'),
    unit: t('grid', 'columns.unit'),
    price: t('grid', 'columns.price'),
    next: t('help', 'tourNext'),
  };
}

/** Fill the `{name}` and `{exName}` places of an exercise text; an unknown name stays as written. */
export function fillTutorialText(text: string, examples: Record<string, string>): string {
  const filled: Record<string, string> = tutorialLabels();
  for (const [name, value] of Object.entries(examples)) filled[`ex${name[0].toUpperCase()}${name.slice(1)}`] = value;
  return fillTourText(text, filled);
}
