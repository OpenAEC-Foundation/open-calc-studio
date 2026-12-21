import i18next from 'i18next';
import { useAppStore } from '@/state/appStore';
import { createDefaultItems } from '@/data/defaultBudget';
import { getHostRoot, getPortalTarget } from '@/lib/hostRoot';
import type { CostItem, RowType } from '@/types/costModel';
import { fillTourText } from './tour';
import type { TutorialEstimate, TutorialExamples, TutorialFinder, TutorialStep } from './tutorial';

/**
 * The steps of the exercises (see `tutorial.ts`). A check reads the estimate,
 * never a click, and "Show me" goes through the store actions the ribbon
 * buttons use, so both stay true when a button moves. A step is a short list
 * of tasks, each with its own check. A check is strict: it wants the words and
 * numbers of the job.
 * A "Show me" also makes whatever an earlier step should have left behind, so
 * it works after the user removed a row, and a later exercise can start from
 * the result of this one.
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

/** Words are compared the way a person reads them: capitals and extra spaces do not matter. */
const plain = (text: string | null | undefined) => (text ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
const sameWords = (text: string | null | undefined, wanted: string) => plain(text) === plain(wanted);
const sameNumber = (value: number | null | undefined, wanted: number) => typeof value === 'number' && Math.abs(value - wanted) < 0.005;

/** The example of the cards: a floor of 24 m² (6 × 4 m), 15 cm thick, so 3.6 m³ of concrete at 120 per m³. */
const EXAMPLE_AREA = 24;
const EXAMPLE_AREA_UNIT = 'm²';
const EXAMPLE_TYPE = 'materiaal';
const EXAMPLE_QUANTITY = 3.6;
const EXAMPLE_UNIT = 'm³';
const EXAMPLE_PRICE = 120;
const EXAMPLE_AMOUNT = EXAMPLE_QUANTITY * EXAMPLE_PRICE;

/**
 * How far the job is: the chapter, the item in it and the line under that.
 * Each is the row with the right name; while that is not there yet, the first
 * row in its place, so a card can point at the row that still needs its name.
 */
interface Progress {
  chapter?: CostItem;
  chapterNamed: boolean;
  item?: CostItem;
  itemNamed: boolean;
  line?: CostItem;
  lineNamed: boolean;
}

function progress(estimate: TutorialEstimate, examples: TutorialExamples): Progress {
  const pick = (rows: readonly CostItem[], name: string) => {
    const named = rows.find((row) => sameWords(row.description, name));
    return { row: named ?? rows[0], named: !!named };
  };
  const under = (parent: CostItem | undefined, rowType: RowType) =>
    parent ? estimate.items.filter((row) => row.parentId === parent.id && row.rowType === rowType) : [];

  const chapter = pick(estimate.items.filter((row) => row.rowType === 'chapter'), examples.chapter);
  const item = pick(under(chapter.row, 'begrotingspost'), examples.item);
  const line = pick(under(item.row, 'regel'), examples.line);
  const itemNamed = chapter.named && item.named;
  return {
    chapter: chapter.row, chapterNamed: chapter.named,
    item: item.row, itemNamed,
    line: line.row, lineNamed: itemNamed && line.named,
  };
}

/** The item of the job, once it has its name. */
const jobItem = (estimate: TutorialEstimate, examples: TutorialExamples) => {
  const job = progress(estimate, examples);
  return job.itemNamed ? job.item : undefined;
};
/** The calculation line of the job, once it has its name. */
const jobLine = (estimate: TutorialEstimate, examples: TutorialExamples) => {
  const job = progress(estimate, examples);
  return job.lineNamed ? job.line : undefined;
};
const projectNamed = ({ schedule }: TutorialEstimate, examples: TutorialExamples) => sameWords(schedule.projectName, examples.project);
const clientNamed = ({ schedule }: TutorialEstimate, examples: TutorialExamples) => sameWords(schedule.client, examples.client);

const css = (selector: string): TutorialFinder => (root) => root.querySelector(selector);
/** A ribbon button, by its id in the button finder of the help. */
const button = (helpId: string): TutorialFinder => css(`[data-help-id="${helpId}"]`);
/** One cell of the row of a cost item, by its column; the cell is what you click or type in. */
const cellOf = (pick: (progress: Progress) => CostItem | undefined, column: string): TutorialFinder => (root, estimate, examples) => {
  const row = rowOf(pick)(root, estimate, examples);
  return row?.querySelector(`[data-col="${column}"]`) ?? null;
};
/** The row that is selected right now (the row the ribbon buttons work on). */
const selected = () => store().activeItemId;
/** The row of a cost item in the estimate grid. */
const rowOf = (pick: (progress: Progress) => CostItem | undefined): TutorialFinder => (root, estimate, examples) => {
  const id = pick(progress(estimate, examples))?.id;
  return id ? [...root.querySelectorAll('[data-grid-item-id]')].find((row) => row.getAttribute('data-grid-item-id') === id) : null;
};

/** One undo step for what "Show me" is about to do, named like the button would name it. */
const undoable = (label: string) => store().pushHistory(store().items, label);
const common = (key: string) => String(i18next.t(key, { ns: 'common' }));

/** Makes the row when it is not there and gives it the name of the job; a row with another name is renamed. */
function ensureChapter(examples: TutorialExamples): string {
  const { chapter, chapterNamed } = progress(currentEstimate(), examples);
  if (chapter && chapterNamed) return chapter.id;
  const id = chapter?.id ?? store().addChapter(null);
  store().updateItem(id, 'description', examples.chapter);
  return id;
}

/** The item of the job, with its name and its area (the floor is 24 m²). */
function ensureItem(examples: TutorialExamples): string {
  const chapterId = ensureChapter(examples);
  const { item, itemNamed } = progress(currentEstimate(), examples);
  const id = item?.id ?? store().addItem(chapterId);
  if (!item || !itemNamed) store().updateItem(id, 'description', examples.item);
  const now = currentEstimate().items.find((row) => row.id === id);
  if (!sameNumber(now?.quantity, EXAMPLE_AREA)) store().updateItem(id, 'quantity', EXAMPLE_AREA);
  if (now?.unit !== EXAMPLE_AREA_UNIT) store().updateItem(id, 'unit', EXAMPLE_AREA_UNIT);
  return id;
}

function ensureLine(examples: TutorialExamples): string {
  const itemId = ensureItem(examples);
  const { line, lineNamed } = progress(currentEstimate(), examples);
  if (line && lineNamed) return line.id;
  const id = line?.id ?? store().addRegel(itemId);
  store().updateItem(id, 'description', examples.line);
  return id;
}

const FIRST_ESTIMATE: readonly TutorialStep[] = [
  // The job, and how an exercise works; the work starts on the next card.
  { id: 'intro', view: 'grid' },
  {
    id: 'project',
    ribbonTab: 'home',
    view: 'grid',
    targets: [css('.project-data-dialog'), button('home.projectData')],
    result: [css('.project-data-dialog'), button('home.projectData')],
    tasks: [
      // Opening the window leaves nothing in the estimate; with both fields right it must have been open.
      { id: 'open', done: (estimate, examples) => !!find('.project-data-dialog') || (projectNamed(estimate, examples) && clientNamed(estimate, examples)) },
      { id: 'name', done: projectNamed },
      { id: 'client', done: clientNamed },
    ],
    show: (examples) => {
      if (!find('.project-data-dialog')) find('[data-help-id="home.projectData"]')?.click();
      const state = store();
      state.setSchedule({ projectName: examples.project, client: examples.client });
      state.updateDocument(state.activeDocumentId, { isModified: true });
    },
    leave: () => find('.project-data-dialog .modal-close-btn')?.click(),
  },
  {
    id: 'chapter',
    ribbonTab: 'home',
    view: 'grid',
    // The button; once there is a chapter, the row that still needs its name.
    targets: [rowOf((job) => job.chapter), button('home.chapter')],
    result: [rowOf((job) => job.chapter)],
    tasks: [
      { id: 'add', targets: [button('home.chapter')], done: (estimate, examples) => !!progress(estimate, examples).chapter },
      { id: 'name', targets: [cellOf((job) => job.chapter, 'description')], done: (estimate, examples) => progress(estimate, examples).chapterNamed },
    ],
    show: (examples) => {
      undoable(common('newChapter'));
      store().revealItem(ensureChapter(examples));
    },
  },
  {
    id: 'item',
    ribbonTab: 'home',
    view: 'grid',
    targets: [rowOf((job) => job.item), button('home.budgetPost')],
    result: [rowOf((job) => job.item)],
    tasks: [
      // The button puts the item under the row that is selected, so first the chapter.
      {
        id: 'select',
        targets: [cellOf((job) => job.chapter, 'description')],
        done: (estimate, examples) => { const job = progress(estimate, examples); return job.chapterNamed && (!!job.item || selected() === job.chapter?.id); },
      },
      { id: 'add', targets: [button('home.budgetPost')], done: (estimate, examples) => { const job = progress(estimate, examples); return job.chapterNamed && !!job.item; } },
      { id: 'name', targets: [cellOf((job) => job.item, 'description')], done: (estimate, examples) => progress(estimate, examples).itemNamed },
      // The floor is measured in m²; a new item starts as pieces.
      { id: 'quantity', targets: [cellOf((job) => job.item, 'quantity')], done: (estimate, examples) => sameNumber(jobItem(estimate, examples)?.quantity, EXAMPLE_AREA) },
      { id: 'unit', targets: [cellOf((job) => job.item, 'unit')], done: (estimate, examples) => jobItem(estimate, examples)?.unit === EXAMPLE_AREA_UNIT },
    ],
    show: (examples) => {
      undoable(common('newBudgetPost'));
      store().revealItem(ensureItem(examples));
    },
  },
  {
    id: 'line',
    ribbonTab: 'home',
    view: 'grid',
    targets: [rowOf((job) => job.line), button('home.calculationRule')],
    result: [rowOf((job) => job.line)],
    tasks: [
      {
        id: 'select',
        targets: [cellOf((job) => job.item, 'description')],
        done: (estimate, examples) => { const job = progress(estimate, examples); return job.itemNamed && (!!job.line || selected() === job.item?.id); },
      },
      { id: 'add', targets: [button('home.calculationRule')], done: (estimate, examples) => { const job = progress(estimate, examples); return job.itemNamed && !!job.line; } },
      { id: 'name', targets: [cellOf((job) => job.line, 'description')], done: (estimate, examples) => progress(estimate, examples).lineNamed },
    ],
    show: (examples) => {
      undoable(common('newCalculationRule'));
      store().revealItem(ensureLine(examples));
    },
  },
  {
    id: 'values',
    view: 'grid',
    targets: [rowOf((job) => job.line), css('.cost-grid')],
    result: [rowOf((job) => job.line)],
    tasks: [
      { id: 'line', repair: true, done: (estimate, examples) => !!jobLine(estimate, examples) },
      // In the order of the columns: Cost type, Count, Unit, Price.
      { id: 'type', targets: [cellOf((job) => job.line, 'resourceType')], done: (estimate, examples) => jobLine(estimate, examples)?.resourceType === EXAMPLE_TYPE },
      { id: 'quantity', targets: [cellOf((job) => job.line, 'quantity')], done: (estimate, examples) => sameNumber(jobLine(estimate, examples)?.quantity, EXAMPLE_QUANTITY) },
      { id: 'unit', targets: [cellOf((job) => job.line, 'unit')], done: (estimate, examples) => jobLine(estimate, examples)?.unit === EXAMPLE_UNIT },
      // The amount, not a price field: it is what the row shows, whichever column the price was typed in.
      { id: 'price', targets: [cellOf((job) => job.line, 'normUnitPrice')], done: (estimate, examples) => sameNumber(jobLine(estimate, examples)?.total, EXAMPLE_AMOUNT) },
    ],
    show: (examples) => {
      undoable(String(i18next.t('tutorialShow', { ns: 'help' })));
      const id = ensureLine(examples);
      const state = store();
      state.updateItem(id, 'resourceType', EXAMPLE_TYPE);
      state.updateItem(id, 'quantity', EXAMPLE_QUANTITY);
      state.updateItem(id, 'unit', EXAMPLE_UNIT);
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
    costType: t('grid', 'columns.resourceType'),
    material: t('dialogs', 'resourceTypes.materiaal'),
    next: t('help', 'tourNext'),
    show: t('help', 'tutorialShow'),
  };
}

/** Fill the `{name}` and `{exName}` places of an exercise text; an unknown name stays as written. */
export function fillTutorialText(text: string, examples: TutorialExamples): string {
  const filled: Record<string, string> = tutorialLabels();
  for (const [name, value] of Object.entries(examples)) filled[`ex${name[0].toUpperCase()}${name.slice(1)}`] = value;
  return fillTourText(text, filled);
}
