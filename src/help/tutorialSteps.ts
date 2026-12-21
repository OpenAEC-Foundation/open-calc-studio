import i18next from 'i18next';
import { useAppStore } from '@/state/appStore';
import { createDefaultItems } from '@/data/defaultBudget';
import { getHostRoot, getPortalTarget } from '@/lib/hostRoot';
import type { CostItem, MeasurementLine, ResourceLibraryItem, RowType } from '@/types/costModel';
import { newMeasurementLine } from '@/services/measurement/measurementLines';
import { effectiveTarieven } from '@/services/calculation/calculator';
import { perUnitNorm } from '@/services/grid/perUnit';
import { formatUnit } from '@/i18n/formatUnit';
import { chooseProjectCountry, projectCountryOf } from '@/services/project/projectCountry';
import { countryName } from '@/utils/countries';
import { fillTourText } from './tour';
import type { TutorialEstimate, TutorialExamples, TutorialFinder, TutorialStep, TutorialTask } from './tutorial';
import { tutorialText } from './tutorialTexts';
import { requestRibbonTab } from '@/components/ribbon/ribbonCommands';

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

/** The country of the job: Mrs Jansen lives in the Netherlands, so 21 % VAT and euros. */
const PRACTICE_COUNTRY = 'NL';
/** Chooses the country as the project window does, without its questions (the practice estimate has nothing of its own to keep). */
/** What the app holds for an estimate without a country (APP_DEFAULTS in countryPlan). */
const NO_COUNTRY_TAX = { currency: 'EUR', high: 21, low: 9 } as const;
const setPracticeCountry = () => {
  // Choosing a country also makes it the one new estimates start with: not for the practice country.
  const lastCountry = store().settings?.lastCountry;
  chooseProjectCountry(PRACTICE_COUNTRY, () => true, () => true);
  if (store().settings?.lastCountry !== lastCountry) store().updateSettings({ lastCountry });
};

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

/** The desktop app (Tauri) has the report preview; the browser does not. */
export const inDesktopApp = (): boolean => !!(window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;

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
      // The country sets the VAT (and the currency): 21 % in the Netherlands.
      { id: 'country', done: (estimate) => projectCountryOf(estimate.schedule) === PRACTICE_COUNTRY },
    ],
    show: (examples) => {
      if (!find('.project-data-dialog')) find('[data-help-id="home.projectData"]')?.click();
      const state = store();
      state.setSchedule({ projectName: examples.project, client: examples.client });
      setPracticeCountry();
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

/* ---------- Exercise 2: measuring the walls ---------- */

/** The walls of the extension: 6 m at the back, two sides of 4 m, 2.5 m high, less a sliding door of 3 × 2 m: 29 m². */
const WALLS = [
  { key: 'back', count: 1, length: 6, height: 2.5 },
  { key: 'sides', count: 2, length: 4, height: 2.5 },
  { key: 'door', count: -1, length: 3, height: 2 },
] as const;
type WallKey = typeof WALLS[number]['key'];
const WALL_AREA = 29;
const WALL_UNIT = 'm²';
const BRICK_PRICE = 45;

interface WallProgress {
  chapter?: CostItem;
  chapterNamed: boolean;
  post?: CostItem;
  postNamed: boolean;
  /** The measurement lines of the post, in order. */
  lines: readonly MeasurementLine[];
  line?: CostItem;
  lineNamed: boolean;
}

function walls(estimate: TutorialEstimate, examples: TutorialExamples): WallProgress {
  const pick = (rows: readonly CostItem[], name: string) => {
    const named = rows.find((row) => sameWords(row.description, name));
    return { row: named ?? rows[0], named: !!named };
  };
  const under = (parent: CostItem | undefined, rowType: RowType) =>
    parent ? estimate.items.filter((row) => row.parentId === parent.id && row.rowType === rowType) : [];
  // The chapter of the floor is the first exercise; any other chapter can become the walls.
  const floor = examples.floor ?? tutorialText('first-estimate', 'en')!.examples.chapter;
  const chapter = pick(estimate.items.filter((row) => row.rowType === 'chapter' && !sameWords(row.description, floor)), examples.chapter);
  const post = pick(under(chapter.row, 'begrotingspost'), examples.post);
  const postNamed = chapter.named && post.named;
  const line = pick(under(post.row, 'regel'), examples.line);
  return {
    chapter: chapter.row, chapterNamed: chapter.named,
    post: post.row, postNamed,
    lines: postNamed ? post.row?.measurementLines ?? [] : [],
    line: line.row, lineNamed: postNamed && line.named,
  };
}

/** The measurement line of a wall: the one with its name, else the one in its place. */
function wallLine(job: WallProgress, examples: TutorialExamples, key: WallKey): MeasurementLine | undefined {
  const index = WALLS.findIndex((wall) => wall.key === key);
  const others = WALLS.filter((wall) => wall.key !== key).map((wall) => examples[wall.key]);
  return job.lines.find((line) => sameWords(line.description, examples[key]))
    ?? job.lines.filter((line) => !others.some((name) => sameWords(line.description, name)))[index - WALLS.slice(0, index).filter((wall) => job.lines.some((line) => sameWords(line.description, examples[wall.key]))).length];
}

/** The fields of a wall that are not right yet, in the order of the columns. */
function wrongFields(line: MeasurementLine | undefined, key: WallKey): string[] {
  const wall = WALLS.find((each) => each.key === key)!;
  if (!line) return ['count', 'length', 'height'];
  // A formula for the whole line, or a subtotal, is not a wall: Show me makes it plain again.
  if (line.expression || line.subtotal || (line.extra && Object.keys(line.extra).length)) return ['count'];
  return [
    !sameNumber(line.count, wall.count) && 'count',
    !sameNumber(line.length, wall.length) && 'length',
    line.width !== null && line.width !== undefined && 'width',
    !sameNumber(line.height, wall.height) && 'height',
  ].filter(Boolean) as string[];
}

/** A cell of the measurement table of the walls post. */
const measurementCell = (key: WallKey, field: (line: MeasurementLine | undefined) => string | undefined): TutorialFinder => (root, estimate, examples) => {
  const job = walls(estimate, examples);
  const line = wallLine(job, examples, key);
  const name = field(line);
  return job.post && line && name ? root.querySelector(`[data-ml="${job.post.id}:${line.id}:${name}"]`) : null;
};
const addLineButton: TutorialFinder = (root, estimate, examples) => {
  const post = walls(estimate, examples).post;
  return post ? root.querySelector(`[data-measurement-post="${post.id}"] .measurement-add`) : null;
};
const wallCell = (pick: (job: WallProgress) => CostItem | undefined, column: string): TutorialFinder => (root, estimate, examples) => {
  const id = pick(walls(estimate, examples))?.id;
  const row = id ? [...root.querySelectorAll('[data-grid-item-id]')].find((el) => el.getAttribute('data-grid-item-id') === id) : null;
  return row?.querySelector(`[data-col="${column}"]`) ?? null;
};
const wallRow = (pick: (job: WallProgress) => CostItem | undefined): TutorialFinder => (root, estimate, examples) => {
  const id = pick(walls(estimate, examples))?.id;
  return id ? [...root.querySelectorAll('[data-grid-item-id]')].find((el) => el.getAttribute('data-grid-item-id') === id) : null;
};

function ensureWallsChapter(examples: TutorialExamples): string {
  const { chapter, chapterNamed } = walls(currentEstimate(), examples);
  if (chapter && chapterNamed) return chapter.id;
  const id = chapter?.id ?? store().addChapter(null);
  store().updateItem(id, 'description', examples.chapter);
  return id;
}

function ensureWallsPost(examples: TutorialExamples): string {
  const chapterId = ensureWallsChapter(examples);
  const { post, postNamed } = walls(currentEstimate(), examples);
  const id = post?.id ?? store().addItem(chapterId);
  if (!post || !postNamed) store().updateItem(id, 'description', examples.post);
  if (currentEstimate().items.find((row) => row.id === id)?.unit !== WALL_UNIT) store().updateItem(id, 'unit', WALL_UNIT);
  return id;
}

/**
 * The measurement lines up to and including `upTo`, as the cards ask for them.
 * Each is made plain (no formula, shape or subtotal, which would change what
 * it adds up to) and keeps its place; a wall of a later card that you already
 * typed stays. Anything else goes, so the lines add up to what the cards say.
 */
function ensureWalls(examples: TutorialExamples, upTo: WallKey | null): string {
  const postId = ensureWallsPost(examples);
  const job = walls(currentEstimate(), examples);
  const count = upTo ? WALLS.findIndex((wall) => wall.key === upTo) + 1 : 0;
  const wanted = WALLS.slice(0, count).map((wall): MeasurementLine => ({
    id: wallLine(job, examples, wall.key)?.id ?? newMeasurementLine().id,
    description: examples[wall.key], count: wall.count, length: wall.length, width: null, height: wall.height,
  }));
  const later = WALLS.slice(count)
    .map((wall) => job.lines.find((line) => sameWords(line.description, examples[wall.key])))
    .filter((line): line is MeasurementLine => !!line && !wanted.some((each) => each.id === line.id));
  // Meetregel makes the first, still empty line.
  const lines = wanted.length ? [...wanted, ...later] : job.lines.length ? [...job.lines] : [newMeasurementLine()];
  const post = currentEstimate().items.find((row) => row.id === postId);
  store().setMeasurementLines(postId, lines, post?.measurementColumns?.length ? [] : undefined);
  return postId;
}

function ensureWallLine(examples: TutorialExamples): string {
  const postId = ensureWalls(examples, 'door');
  const { line, lineNamed } = walls(currentEstimate(), examples);
  if (line && lineNamed) return line.id;
  const id = line?.id ?? store().addRegel(postId);
  store().updateItem(id, 'description', examples.line);
  return id;
}

const wallTasks = (key: WallKey, first: boolean): TutorialTask[] => {
  const index = WALLS.findIndex((wall) => wall.key === key);
  return [
    ...(first ? [] : [{
      id: 'add',
      targets: [addLineButton],
      done: (estimate: TutorialEstimate, examples: TutorialExamples) => walls(estimate, examples).lines.length > index,
    }]),
    {
      id: 'name',
      targets: [measurementCell(key, () => 'description')],
      done: (estimate: TutorialEstimate, examples: TutorialExamples) => walls(estimate, examples).lines.some((line) => sameWords(line.description, examples[key])),
    },
    {
      id: 'sizes',
      targets: [measurementCell(key, (line) => wrongFields(line, key)[0])],
      done: (estimate: TutorialEstimate, examples: TutorialExamples) => {
        const line = walls(estimate, examples).lines.find((each) => sameWords(each.description, examples[key]));
        return !!line && wrongFields(line, key).length === 0;
      },
    },
  ];
};

const MEASUREMENT: readonly TutorialStep[] = [
  { id: 'intro', view: 'grid' },
  {
    id: 'post',
    ribbonTab: 'home',
    view: 'grid',
    targets: [button('home.chapter')],
    result: [wallRow((job) => job.post)],
    tasks: [
      { id: 'add', targets: [button('home.chapter')], done: (estimate, examples) => !!walls(estimate, examples).chapter },
      { id: 'chapter', targets: [wallCell((job) => job.chapter, 'description')], done: (estimate, examples) => walls(estimate, examples).chapterNamed },
      {
        id: 'select',
        targets: [wallCell((job) => job.chapter, 'description')],
        done: (estimate, examples) => { const job = walls(estimate, examples); return job.chapterNamed && (!!job.post || selected() === job.chapter?.id); },
      },
      { id: 'item', targets: [button('home.budgetPost')], done: (estimate, examples) => { const job = walls(estimate, examples); return job.chapterNamed && !!job.post; } },
      { id: 'name', targets: [wallCell((job) => job.post, 'description')], done: (estimate, examples) => walls(estimate, examples).postNamed },
      { id: 'unit', targets: [wallCell((job) => job.post, 'unit')], done: (estimate, examples) => { const job = walls(estimate, examples); return job.postNamed && job.post?.unit === WALL_UNIT; } },
    ],
    show: (examples) => {
      undoable(common('newBudgetPost'));
      store().revealItem(ensureWallsPost(examples));
    },
  },
  {
    id: 'start',
    ribbonTab: 'home',
    view: 'grid',
    targets: [button('home.measurementLine')],
    result: [css('[data-measurement-post]')],
    tasks: [
      {
        id: 'select',
        targets: [wallCell((job) => job.post, 'description')],
        done: (estimate, examples) => { const job = walls(estimate, examples); return job.postNamed && (job.lines.length > 0 || selected() === job.post?.id); },
      },
      { id: 'add', targets: [button('home.measurementLine')], done: (estimate, examples) => walls(estimate, examples).lines.length > 0 },
    ],
    show: (examples) => {
      undoable(String(i18next.t('tutorialShow', { ns: 'help' })));
      store().revealItem(ensureWalls(examples, null));
    },
  },
  ...WALLS.map((wall, index): TutorialStep => ({
    id: wall.key,
    view: 'grid',
    targets: [index === 0 ? css('[data-measurement-post]') : addLineButton],
    result: [css('[data-measurement-post]')],
    tasks: wallTasks(wall.key, index === 0),
    show: (examples) => {
      undoable(String(i18next.t('tutorialShow', { ns: 'help' })));
      store().revealItem(ensureWalls(examples, wall.key));
    },
    // After the last wall the lines fold in: the item shows the 29 m² they add up to.
    leave: index === WALLS.length - 1 ? () => {
      const post = walls(currentEstimate(), tutorialText('measurement', i18next.language || 'en')!.examples).post;
      if (post?.measurementLines?.length && !post.measurementLinesCollapsed) store().toggleMeasurementLines(post.id);
    } : undefined,
  })),
  {
    id: 'line',
    ribbonTab: 'home',
    view: 'grid',
    targets: [button('home.calculationRule')],
    result: [wallRow((job) => job.line)],
    tasks: [
      // The sum of the lines: an extra line with a number in it would make it something else.
      { id: 'sum', repair: true, done: (estimate, examples) => { const job = walls(estimate, examples); return job.postNamed && sameNumber(job.post?.quantity, WALL_AREA); } },
      {
        id: 'select',
        targets: [wallCell((job) => job.post, 'description')],
        done: (estimate, examples) => { const job = walls(estimate, examples); return job.postNamed && (!!job.line || selected() === job.post?.id); },
      },
      { id: 'add', targets: [button('home.calculationRule')], done: (estimate, examples) => { const job = walls(estimate, examples); return job.postNamed && !!job.line; } },
      { id: 'name', targets: [wallCell((job) => job.line, 'description')], done: (estimate, examples) => walls(estimate, examples).lineNamed },
    ],
    show: (examples) => {
      undoable(common('newCalculationRule'));
      store().revealItem(ensureWallLine(examples));
    },
  },
  {
    id: 'values',
    view: 'grid',
    targets: [wallRow((job) => job.line)],
    result: [wallRow((job) => job.line)],
    tasks: (() => {
      const named = (estimate: TutorialEstimate, examples: TutorialExamples) => { const job = walls(estimate, examples); return job.lineNamed ? job.line : undefined; };
      return [
        { id: 'line', repair: true, done: (estimate, examples) => !!named(estimate, examples) },
        { id: 'type', targets: [wallCell((job) => job.line, 'resourceType')], done: (estimate, examples) => named(estimate, examples)?.resourceType === EXAMPLE_TYPE },
        { id: 'quantity', targets: [wallCell((job) => job.line, 'quantity')], done: (estimate, examples) => sameNumber(named(estimate, examples)?.quantity, WALL_AREA) },
        { id: 'unit', targets: [wallCell((job) => job.line, 'unit')], done: (estimate, examples) => named(estimate, examples)?.unit === WALL_UNIT },
        { id: 'price', targets: [wallCell((job) => job.line, 'normUnitPrice')], done: (estimate, examples) => sameNumber(named(estimate, examples)?.total, WALL_AREA * BRICK_PRICE) },
      ] as TutorialTask[];
    })(),
    show: (examples) => {
      undoable(String(i18next.t('tutorialShow', { ns: 'help' })));
      const id = ensureWallLine(examples);
      const state = store();
      state.updateItem(id, 'resourceType', EXAMPLE_TYPE);
      state.updateItem(id, 'quantity', WALL_AREA);
      state.updateItem(id, 'unit', WALL_UNIT);
      state.updateItem(id, 'normUnitPrice', BRICK_PRICE);
      state.revealItem(id);
    },
  },
  { id: 'total', view: 'grid', targets: [wallRow((job) => job.post)] },
];

/* ---------- Exercise 3: from the price library ---------- */

/**
 * A small practice library: only in the list while an exercise runs (see
 * `addPracticeLibrary`), with real prices, so a line from it is complete.
 * The names are in the language of the cards (`examples.article` and
 * `examples.others`, separated by `|`).
 */
const PRACTICE_PREFIX = 'practice-';
const DOOR_ARTICLE = `${PRACTICE_PREFIX}door`;
const DOOR_PRICE = 2450;
const DOOR_UNIT = 'st';
const PRACTICE_OTHERS = [
  { price: 640, unit: 'st' }, { price: 1150, unit: 'st' }, { price: 4800, unit: 'st' },
] as const;

function practiceLibrary(examples: TutorialExamples): ResourceLibraryItem[] {
  const others = (examples.others ?? '').split('|');
  const item = (n: number, description: string, price: number, unit: string): ResourceLibraryItem => ({
    id: n === 0 ? DOOR_ARTICLE : `${PRACTICE_PREFIX}${n}`, code: `PRACTICE.0${n + 1}`, description,
    unit: unit as ResourceLibraryItem['unit'], resourceType: 'materiaal', defaultUnitPrice: price, category: examples.category,
    catalogueId: 'practice', catalogueVersion: '1', source: examples.category,
  });
  return [item(0, examples.article, DOOR_PRICE, DOOR_UNIT), ...PRACTICE_OTHERS.map((other, n) => item(n + 1, others[n] ?? '', other.price, other.unit))];
}

/** Puts the practice library in the list for an exercise that needs it; gives the way to take it out again. */
export function addPracticeLibrary(id: string, language: string): () => void {
  const words = tutorialText(id, language);
  if (!words?.examples.article) return () => {};
  const state = store();
  state.setResourceLibrary([...practiceLibrary(words.examples), ...state.resourceLibrary.filter((item) => !item.id.startsWith(PRACTICE_PREFIX))]);
  return () => store().setResourceLibrary(store().resourceLibrary.filter((item) => !item.id.startsWith(PRACTICE_PREFIX)));
}

interface DoorProgress {
  chapter?: CostItem;
  chapterNamed: boolean;
  post?: CostItem;
  postNamed: boolean;
  /** The line under the door item that came from the practice library. */
  line?: CostItem;
}

/** The door item in the walls chapter: the one with its name, else the first item there that is not the brickwork. */
function door(estimate: TutorialEstimate, examples: TutorialExamples): DoorProgress {
  const job = walls(estimate, wallExamples(examples));
  const posts = job.chapterNamed ? estimate.items.filter((row) => row.parentId === job.chapter?.id && row.rowType === 'begrotingspost' && !sameWords(row.description, examples.post)) : [];
  const named = posts.find((row) => sameWords(row.description, examples.door));
  const post = named ?? posts[0];
  const line = named ? estimate.items.find((row) => row.parentId === post?.id && row.rowType === 'regel' && row.resourceLibraryId === DOOR_ARTICLE) : undefined;
  return { chapter: job.chapter, chapterNamed: job.chapterNamed, post, postNamed: !!named, line };
}
const doorCell = (pick: (job: DoorProgress) => CostItem | undefined, column: string): TutorialFinder => (root, estimate, examples) => {
  const id = pick(door(estimate, examples))?.id;
  const row = id ? [...root.querySelectorAll('[data-grid-item-id]')].find((el) => el.getAttribute('data-grid-item-id') === id) : null;
  return row?.querySelector(`[data-col="${column}"]`) ?? null;
};
const doorRow = (pick: (job: DoorProgress) => CostItem | undefined): TutorialFinder => (root, estimate, examples) => {
  const id = pick(door(estimate, examples))?.id;
  return id ? [...root.querySelectorAll('[data-grid-item-id]')].find((el) => el.getAttribute('data-grid-item-id') === id) : null;
};

function ensureDoorPost(examples: TutorialExamples): string {
  ensureWallsDone(examples);
  const { chapter, post, postNamed } = door(currentEstimate(), examples);
  const id = post?.id ?? store().addItem(chapter!.id);
  const state = store();
  if (!postNamed) state.updateItem(id, 'description', examples.door);
  const now = () => currentEstimate().items.find((row) => row.id === id)!;
  if (!sameNumber(now().quantity, 1)) state.updateItem(id, 'quantity', 1);
  if (now().unit !== DOOR_UNIT) state.updateItem(id, 'unit', DOOR_UNIT);
  return id;
}

/** The door line as the library makes it (see ResourcePicker.handleSelect). */
function ensureDoorLine(examples: TutorialExamples): string {
  const postId = ensureDoorPost(examples);
  const existing = door(currentEstimate(), examples).line;
  if (existing) return existing.id;
  const article = practiceLibrary(examples)[0];
  const state = store();
  const id = state.addRegel(postId);
  state.updateItem(id, 'code', article.code);
  state.updateItem(id, 'description', article.description);
  state.updateItem(id, 'unit', article.unit);
  state.updateItem(id, 'resourceType', article.resourceType);
  state.updateItem(id, 'resourceLibraryId', article.id);
  state.updateItem(id, 'tariefGroep', null);
  state.updateItem(id, 'laborPrice', null);
  state.updateItem(id, 'normUnitPrice', DOOR_PRICE);
  state.updateItem(id, 'normQuantity', 1);
  state.updateItem(id, 'normFactor', 1);
  if (!sameNumber(currentEstimate().items.find((row) => row.id === id)?.quantity, 1)) state.updateItem(id, 'quantity', 1);
  return id;
}

const doorPostDone = (estimate: TutorialEstimate, examples: TutorialExamples) => {
  const job = door(estimate, examples);
  return job.postNamed && sameNumber(job.post?.quantity, 1) && job.post?.unit === DOOR_UNIT;
};

const LIBRARY: readonly TutorialStep[] = [
  { id: 'intro', view: 'grid' },
  {
    id: 'post',
    ribbonTab: 'home',
    view: 'grid',
    targets: [button('home.budgetPost')],
    result: [doorRow((job) => job.post)],
    tasks: [
      {
        id: 'select',
        targets: [doorCell((job) => job.chapter, 'description')],
        done: (estimate, examples) => { const job = door(estimate, examples); return job.chapterNamed && (!!job.post || selected() === job.chapter?.id); },
      },
      { id: 'add', targets: [button('home.budgetPost')], done: (estimate, examples) => !!door(estimate, examples).post },
      { id: 'name', targets: [doorCell((job) => job.post, 'description')], done: (estimate, examples) => door(estimate, examples).postNamed },
      { id: 'quantity', targets: [doorCell((job) => job.post, 'quantity')], done: (estimate, examples) => { const job = door(estimate, examples); return job.postNamed && sameNumber(job.post?.quantity, 1); } },
      { id: 'unit', targets: [doorCell((job) => job.post, 'unit')], done: (estimate, examples) => { const job = door(estimate, examples); return job.postNamed && job.post?.unit === DOOR_UNIT; } },
    ],
    show: (examples) => {
      undoable(common('newBudgetPost'));
      store().revealItem(ensureDoorPost(examples));
    },
  },
  {
    id: 'pick',
    ribbonTab: 'home',
    view: 'grid',
    targets: [button('home.priceLibrary')],
    result: [doorRow((job) => job.line)],
    tasks: [
      { id: 'post', repair: true, done: (estimate, examples) => doorPostDone(estimate, examples) },
      {
        id: 'select',
        targets: [doorCell((job) => job.post, 'description')],
        done: (estimate, examples) => { const job = door(estimate, examples); return !!job.line || store().resourcePickerOpen || (job.postNamed && selected() === job.post?.id); },
      },
      { id: 'open', targets: [button('home.priceLibrary')], done: (estimate, examples) => !!door(estimate, examples).line || store().resourcePickerOpen },
      { id: 'pick', targets: [css(`[data-resource-id="${DOOR_ARTICLE}"]`), css('.resource-picker-search input')], done: (estimate, examples) => !!door(estimate, examples).line },
      { id: 'quantity', targets: [doorCell((job) => job.line, 'quantity')], done: (estimate, examples) => sameNumber(door(estimate, examples).line?.total, DOOR_PRICE) },
    ],
    show: (examples) => {
      undoable(String(i18next.t('dialogs:undo.addResource')));
      store().closeResourcePicker();
      store().revealItem(ensureDoorLine(examples));
    },
  },
  { id: 'total', view: 'grid', targets: [doorRow((job) => job.post)] },
];

/* ---------- Exercise 4: hours and markups ---------- */

/** The bricklayer: 0.8 hours per m² of wall, at 55 an hour, and markups of 8 % overheads and 5 % profit. */
const HOURS_PER_M2 = 0.8;
const HOUR_RATE = 55;
const HOUR_GROUP = 'A';
const LABOUR_TYPE = 'arbeid';
/** Fitting the sliding door: 4 hours, typed as hours (unit uur), so the app puts the line in group A. */
const FITTING_HOURS = 4;
const HOUR_UNIT = 'uur';
const OVERHEAD = { rowType: 'staart_abk', percentage: 8 } as const;
const PROFIT = { rowType: 'staart_winst', percentage: 5 } as const;
/** Mrs Jansen is a private client: her price includes VAT, 21 % on building work. */
const VAT = { rowType: 'staart_btw', percentage: 21 } as const;

/** The examples of exercise 2, in the language of the cards: the walls this exercise goes on from. */
const wallExamples = (examples: TutorialExamples): TutorialExamples => ({
  floor: examples.floor, chapter: examples.chapter, post: examples.post, line: examples.bricks,
  ...Object.fromEntries(WALLS.map((wall) => [wall.key, examples[wall.key] ?? ''])),
});

interface LabourProgress {
  post?: CostItem;
  postNamed: boolean;
  line?: CostItem;
  lineNamed: boolean;
}

/** The labour line under the walls item: the one with its name, else the first line that is not the bricks. */
function labour(estimate: TutorialEstimate, examples: TutorialExamples): LabourProgress {
  const job = walls(estimate, wallExamples(examples));
  const rows = job.postNamed ? estimate.items.filter((row) => row.parentId === job.post?.id && row.rowType === 'regel' && !sameWords(row.description, examples.bricks)) : [];
  const named = rows.find((row) => sameWords(row.description, examples.line));
  return { post: job.post, postNamed: job.postNamed, line: named ?? rows[0], lineNamed: !!named };
}
const labourCell = (pick: (job: LabourProgress) => CostItem | undefined, column: string): TutorialFinder => (root, estimate, examples) => {
  const id = pick(labour(estimate, examples))?.id;
  const row = id ? [...root.querySelectorAll('[data-grid-item-id]')].find((el) => el.getAttribute('data-grid-item-id') === id) : null;
  return row?.querySelector(`[data-col="${column}"]`) ?? null;
};
const labourRow: TutorialFinder = (root, estimate, examples) => {
  const id = labour(estimate, examples).line?.id;
  return id ? [...root.querySelectorAll('[data-grid-item-id]')].find((el) => el.getAttribute('data-grid-item-id') === id) : null;
};
const markupOf = (estimate: TutorialEstimate, rowType: string) => estimate.items.find((row) => row.rowType === rowType);
const rateOf = (estimate: TutorialEstimate, group: string) => effectiveTarieven(estimate.schedule)[group];
const inView = (tab: string) => store().activeContentTab === tab;

/** The walls of exercise 2, with their bricks line; gives the walls item. */
function ensureWallsDone(examples: TutorialExamples): string {
  const wall = wallExamples(examples);
  ensureWallLine(wall);
  return walls(currentEstimate(), wall).post!.id;
}

/** The line of the bricklayer, right in every field; what you typed right stays. */
function ensureLabourLine(examples: TutorialExamples): string {
  const postId = ensureWallsDone(examples);
  const { line, lineNamed } = labour(currentEstimate(), examples);
  const id = line?.id ?? store().addRegel(postId);
  const state = store();
  if (!line || !lineNamed) state.updateItem(id, 'description', examples.line);
  const now = () => currentEstimate().items.find((row) => row.id === id)!;
  if (now().resourceType !== LABOUR_TYPE) state.updateItem(id, 'resourceType', LABOUR_TYPE);
  if (!sameNumber(now().quantity, WALL_AREA)) state.updateItem(id, 'quantity', WALL_AREA);
  if (now().unit !== WALL_UNIT) state.updateItem(id, 'unit', WALL_UNIT);
  if (!sameNumber(perUnitNorm(now()), HOURS_PER_M2)) { state.updateItem(id, 'normFactor', 1); state.updateItem(id, 'normQuantity', HOURS_PER_M2); }
  if (now().tariefGroep !== HOUR_GROUP || now().labourRate != null) { state.updateItem(id, 'labourRate', null); state.updateItem(id, 'tariefGroep', HOUR_GROUP); }
  return id;
}

/** The fitting line under the door item: the one with its name, else the first line there that is not from the library. */
function fitting(estimate: TutorialEstimate, examples: TutorialExamples): { post?: CostItem; postNamed: boolean; line?: CostItem; lineNamed: boolean } {
  const job = door(estimate, examples);
  const rows = job.postNamed ? estimate.items.filter((row) => row.parentId === job.post?.id && row.rowType === 'regel' && row.resourceLibraryId !== DOOR_ARTICLE) : [];
  const named = rows.find((row) => sameWords(row.description, examples.fitting));
  return { post: job.post, postNamed: job.postNamed, line: named ?? rows[0], lineNamed: !!named };
}
const fittingCell = (pick: (job: ReturnType<typeof fitting>) => CostItem | undefined, column: string): TutorialFinder => (root, estimate, examples) => {
  const id = pick(fitting(estimate, examples))?.id;
  const row = id ? [...root.querySelectorAll('[data-grid-item-id]')].find((el) => el.getAttribute('data-grid-item-id') === id) : null;
  return row?.querySelector(`[data-col="${column}"]`) ?? null;
};
const fittingRow: TutorialFinder = (root, estimate, examples) => {
  const id = fitting(estimate, examples).line?.id;
  return id ? [...root.querySelectorAll('[data-grid-item-id]')].find((el) => el.getAttribute('data-grid-item-id') === id) : null;
};
/** Hours at the group rate: group A, no own wage, one hour per hour (else the card's 27.2 × 55 is not what the line costs). */
const fittingRateRight = (line: CostItem) => line.tariefGroep === HOUR_GROUP && line.labourRate == null && sameNumber(perUnitNorm(line), 1);

const fittingDone = (estimate: TutorialEstimate, examples: TutorialExamples) => {
  const { line, lineNamed } = fitting(estimate, examples);
  return !!line && lineNamed && line.resourceType === LABOUR_TYPE && sameNumber(line.quantity, FITTING_HOURS) && line.unit === HOUR_UNIT
    && fittingRateRight(line);
};

/** The fitting line, right in every field; the app gives a labour line in hours group A and a norm of 1 itself. */
function ensureFittingLine(examples: TutorialExamples): string {
  ensureDoorLine({ ...examples, door: examples.door });
  const { post, line, lineNamed } = fitting(currentEstimate(), examples);
  const id = line?.id ?? store().addRegel(post!.id);
  const state = store();
  if (!lineNamed) state.updateItem(id, 'description', examples.fitting);
  const now = () => currentEstimate().items.find((row) => row.id === id)!;
  if (now().resourceType !== LABOUR_TYPE) state.updateItem(id, 'resourceType', LABOUR_TYPE);
  if (now().unit !== HOUR_UNIT) state.updateItem(id, 'unit', HOUR_UNIT);
  if (!sameNumber(now().quantity, FITTING_HOURS)) state.updateItem(id, 'quantity', FITTING_HOURS);
  if (!sameNumber(perUnitNorm(now()), 1)) { state.updateItem(id, 'normFactor', 1); state.updateItem(id, 'normQuantity', 1); }
  if (now().tariefGroep !== HOUR_GROUP || now().labourRate != null) { state.updateItem(id, 'labourRate', null); state.updateItem(id, 'tariefGroep', HOUR_GROUP); }
  return id;
}

const labourDone = (estimate: TutorialEstimate, examples: TutorialExamples) => {
  const { line, lineNamed } = labour(estimate, examples);
  return !!line && lineNamed && line.resourceType === LABOUR_TYPE && sameNumber(line.quantity, WALL_AREA)
    && line.unit === WALL_UNIT && sameNumber(perUnitNorm(line), HOURS_PER_M2) && line.tariefGroep === HOUR_GROUP && line.labourRate == null;
};

const HOURS: readonly TutorialStep[] = [
  { id: 'intro', view: 'grid' },
  {
    id: 'line',
    ribbonTab: 'home',
    view: 'grid',
    targets: [button('home.calculationRule')],
    result: [labourRow],
    tasks: [
      {
        id: 'select',
        targets: [labourCell((job) => job.post, 'description')],
        done: (estimate, examples) => { const job = labour(estimate, examples); return job.postNamed && (!!job.line || selected() === job.post?.id); },
      },
      { id: 'add', targets: [button('home.calculationRule')], done: (estimate, examples) => !!labour(estimate, examples).line },
      { id: 'name', targets: [labourCell((job) => job.line, 'description')], done: (estimate, examples) => labour(estimate, examples).lineNamed },
    ],
    show: (examples) => {
      undoable(common('newCalculationRule'));
      const postId = ensureWallsDone(examples);
      const { line, lineNamed } = labour(currentEstimate(), examples);
      const id = line?.id ?? store().addRegel(postId);
      if (!lineNamed) store().updateItem(id, 'description', examples.line);
      store().revealItem(id);
    },
  },
  {
    id: 'values',
    view: 'grid',
    targets: [labourRow],
    result: [labourRow],
    tasks: (() => {
      const named = (estimate: TutorialEstimate, examples: TutorialExamples) => { const job = labour(estimate, examples); return job.lineNamed ? job.line : undefined; };
      return [
        { id: 'line', repair: true, done: (estimate, examples) => !!named(estimate, examples) },
        { id: 'type', targets: [labourCell((job) => job.line, 'resourceType')], done: (estimate, examples) => named(estimate, examples)?.resourceType === LABOUR_TYPE },
        { id: 'quantity', targets: [labourCell((job) => job.line, 'quantity')], done: (estimate, examples) => sameNumber(named(estimate, examples)?.quantity, WALL_AREA) },
        { id: 'unit', targets: [labourCell((job) => job.line, 'unit')], done: (estimate, examples) => named(estimate, examples)?.unit === WALL_UNIT },
        { id: 'perUnit', targets: [labourCell((job) => job.line, 'productienorm')], done: (estimate, examples) => { const line = named(estimate, examples); return !!line && sameNumber(perUnitNorm(line), HOURS_PER_M2); } },
        { id: 'group', targets: [labourCell((job) => job.line, 'tarief')], done: (estimate, examples) => { const line = named(estimate, examples); return line?.tariefGroep === HOUR_GROUP && line.labourRate == null; } },
      ] as TutorialTask[];
    })(),
    show: (examples) => {
      undoable(String(i18next.t('tutorialShow', { ns: 'help' })));
      store().revealItem(ensureLabourLine(examples));
    },
  },
  {
    id: 'fitting',
    ribbonTab: 'home',
    view: 'grid',
    targets: [button('home.calculationRule')],
    result: [fittingRow],
    tasks: (() => {
      const named = (estimate: TutorialEstimate, examples: TutorialExamples) => { const job = fitting(estimate, examples); return job.lineNamed ? job.line : undefined; };
      return [
        {
          id: 'select',
          targets: [fittingCell((job) => job.post, 'description')],
          done: (estimate, examples) => { const job = fitting(estimate, examples); return job.postNamed && (!!job.line || selected() === job.post?.id); },
        },
        { id: 'add', targets: [button('home.calculationRule')], done: (estimate, examples) => !!fitting(estimate, examples).line },
        { id: 'name', targets: [fittingCell((job) => job.line, 'description')], done: (estimate, examples) => fitting(estimate, examples).lineNamed },
        { id: 'type', targets: [fittingCell((job) => job.line, 'resourceType')], done: (estimate, examples) => named(estimate, examples)?.resourceType === LABOUR_TYPE },
        { id: 'unit', targets: [fittingCell((job) => job.line, 'unit')], done: (estimate, examples) => named(estimate, examples)?.unit === HOUR_UNIT },
        { id: 'quantity', targets: [fittingCell((job) => job.line, 'quantity')], done: (estimate, examples) => sameNumber(named(estimate, examples)?.quantity, FITTING_HOURS) },
        // The app chooses group A itself for a labour line in hours; only when it did not, choose it.
        { id: 'group', targets: [fittingCell((job) => job.line, 'tarief')], done: (estimate, examples) => { const line = named(estimate, examples); return !!line && fittingRateRight(line); } },
      ] as TutorialTask[];
    })(),
    show: (examples) => {
      undoable(String(i18next.t('tutorialShow', { ns: 'help' })));
      store().revealItem(ensureFittingLine(examples));
    },
  },
  {
    id: 'rate',
    targets: [css('[data-help-id="nav.hours"]')],
    // Done: the whole row of group A, where hours × rate = amount stand side by side.
    result: [(root) => root.querySelector(`[data-rate-group="${HOUR_GROUP}"]`)?.closest('tr')],
    tasks: [
      { id: 'line', repair: true, done: (estimate, examples) => labourDone(estimate, examples) && fittingDone(estimate, examples) },
      { id: 'open', targets: [css('[data-help-id="nav.hours"]')], done: (estimate) => sameNumber(rateOf(estimate, HOUR_GROUP), HOUR_RATE) || inView('urenstaart') },
      { id: 'rate', targets: [css(`[data-rate-group="${HOUR_GROUP}"]`)], done: (estimate) => sameNumber(rateOf(estimate, HOUR_GROUP), HOUR_RATE) },
    ],
    show: (examples) => {
      undoable(String(i18next.t('tutorialShow', { ns: 'help' })));
      ensureLabourLine(examples);
      ensureFittingLine(examples);
      store().updateTarieven({ ...effectiveTarieven(store().schedule), [HOUR_GROUP]: HOUR_RATE });
      store().setActiveContentTab('urenstaart');
    },
  },
  {
    id: 'markups',
    view: 'urenstaart',
    targets: [css(`[data-markup="${OVERHEAD.rowType}"]`)],
    result: [css('.hm-markup-table')],
    tasks: [
      { id: 'overhead', targets: [css(`[data-markup="${OVERHEAD.rowType}"]`)], done: (estimate) => sameNumber(markupOf(estimate, OVERHEAD.rowType)?.staartPercentage, OVERHEAD.percentage) },
      { id: 'profit', targets: [css(`[data-markup="${PROFIT.rowType}"]`)], done: (estimate) => sameNumber(markupOf(estimate, PROFIT.rowType)?.staartPercentage, PROFIT.percentage) },
    ],
    show: () => {
      undoable(String(i18next.t('tutorialShow', { ns: 'help' })));
      for (const markup of [OVERHEAD, PROFIT]) {
        const row = markupOf(currentEstimate(), markup.rowType);
        if (row) store().updateItem(row.id, 'staartPercentage', markup.percentage);
      }
    },
  },
  // A card to read: the VAT came with the country, here is where it sits and what it is calculated over.
  { id: 'vat', view: 'urenstaart', targets: [(root) => root.querySelector(`[data-markup="${VAT.rowType}"]`)?.closest('tr')] },
  { id: 'total', view: 'urenstaart', targets: [css('.hm-markup-table')] },
];

/* ---------- Exercise 5: the quotation ---------- */

/** The report for the client: the contract sum (Hoofdaanneming), with only the chapter totals. */
const CLIENT_REPORT = 'hoofdaanneming';

const REPORT: readonly TutorialStep[] = [
  { id: 'intro', view: 'grid' },
  {
    id: 'open',
    ribbonTab: 'rapportage',
    targets: [css('[data-help-id="nav.report"]')],
    result: [css('.report-toolbar')],
    tasks: [
      { id: 'view', targets: [css('[data-help-id="nav.report"]')], done: () => inView('rapport') },
      { id: 'report', targets: [button(`reports.${CLIENT_REPORT}`)], done: () => store().reportView === CLIENT_REPORT },
    ],
    show: () => {
      store().setActiveContentTab('rapport');
      store().setReportView(CLIENT_REPORT);
      requestRibbonTab('rapportage');
    },
  },
  // The print button of the preview only works in the desktop app; in the browser the card names File → Print instead.
  { id: 'total', view: 'rapport', targets: [(root) => (inDesktopApp() ? root.querySelector('.report-print-btn') : null)] },
];

/**
 * What an exercise starts from: the result of the exercises before it, made
 * without asking, so you can start any exercise. The practice estimate then
 * counts as untouched: stopping right away removes it again.
 */
const PREPARE: Record<string, (language: string) => void> = {
  measurement: (language) => {
    const first = tutorialText('first-estimate', language)!.examples;
    const state = store();
    setPracticeCountry();
    // Measurement lines are not in the tender view (Inschrijfstaat).
    // (The views of MEASUREMENT_VIEWS in MeasurementLinesBlock, not imported: that pulls in the grid.)
    if (!['st', 'wpcalc', 'simple'].includes(state.gridView)) state.setGridView('wpcalc');
    state.setSchedule({ projectName: first.project, client: first.client });
    const id = ensureLine(first);
    state.updateItem(id, 'resourceType', EXAMPLE_TYPE);
    state.updateItem(id, 'quantity', EXAMPLE_QUANTITY);
    state.updateItem(id, 'unit', EXAMPLE_UNIT);
    state.updateItem(id, 'normUnitPrice', EXAMPLE_PRICE);
  },
  library: (language) => {
    PREPARE.measurement(language);
    const examples = tutorialText('library', language)!.examples;
    const state = store();
    const id = ensureWallLine(wallExamples(examples));
    state.updateItem(id, 'resourceType', EXAMPLE_TYPE);
    state.updateItem(id, 'quantity', WALL_AREA);
    state.updateItem(id, 'unit', WALL_UNIT);
    state.updateItem(id, 'normUnitPrice', BRICK_PRICE);
    // The measurement lines folded in, as exercise 2 leaves them.
    const post = walls(currentEstimate(), wallExamples(examples)).post;
    if (post && !post.measurementLinesCollapsed) state.toggleMeasurementLines(post.id);
  },
  hours: (language) => {
    PREPARE.library(language);
    ensureDoorLine(tutorialText('library', language)!.examples);
  },
  report: (language) => {
    PREPARE.hours(language);
    const examples = tutorialText('hours', language)!.examples;
    ensureLabourLine(examples);
    ensureFittingLine(examples);
    const state = store();
    state.updateTarieven({ ...effectiveTarieven(state.schedule), [HOUR_GROUP]: HOUR_RATE });
    for (const markup of [OVERHEAD, PROFIT, VAT]) {
      const row = markupOf(currentEstimate(), markup.rowType);
      if (row) state.updateItem(row.id, 'staartPercentage', markup.percentage);
    }
  },
};

/** Puts the result of the earlier exercises in the practice estimate that was just opened. */
export function prepareTutorial(id: string, language: string): void {
  const prepare = PREPARE[id];
  if (!prepare) return;
  prepare(language);
  // What was built is the starting point: undo does not take it apart (the country choice pushed a step).
  useAppStore.setState({ undoStack: [], redoStack: [] });
  const state = store();
  state.updateDocument(state.activeDocumentId, { isModified: false });
}

const STEPS: Record<string, readonly TutorialStep[]> = {
  'first-estimate': FIRST_ESTIMATE,
  measurement: MEASUREMENT,
  library: LIBRARY,
  hours: HOURS,
  report: REPORT,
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
  // The markups start at 0, so the total at the bottom is what the cards add up plus VAT; a later exercise sets them.
  // (After addDocument: a new estimate gets the rates and currency of the country chosen last there.)
  // No country yet: the first exercise chooses it. The VAT and currency go back to what the app holds for
  // an estimate without a country (21 % / 9 %, euro). Otherwise the VAT of the last country (6 % in Belgium,
  // 10 % in Spain) counts as changed by hand, and choosing the Netherlands asks whether to replace it.
  store().setItems(store().items.map((item) => {
    if (item.rowType === 'staart_btw') return { ...item, staartPercentage: NO_COUNTRY_TAX.high };
    if (item.rowType === 'staart_btw_laag') return { ...item, staartPercentage: NO_COUNTRY_TAX.low };
    return item.rowType.startsWith('staart_') && item.quantity !== null ? { ...item, quantity: 0, staartPercentage: 0 } : item;
  }));
  store().setSchedule({ country: undefined, currency: NO_COUNTRY_TAX.currency });
  store().updateDocument(id, { isModified: false });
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
    measurementLine: t('ribbon', 'home.measurementLine'),
    addLine: t('grid', 'measurement.addLine'),
    count: t('grid', 'measurement.count'),
    length: t('grid', 'measurement.length'),
    width: t('grid', 'measurement.width'),
    height: t('grid', 'measurement.height'),
    material: t('dialogs', 'resourceTypes.materiaal'),
    labour: t('dialogs', 'resourceTypes.arbeid'),
    perUnit: t('grid', 'columns.perUnit'),
    hourlyWage: t('grid', 'columns.tarief'),
    // The rate of group A as it is now in the open estimate (64 in a new one), as the app writes amounts.
    rateA: new Intl.NumberFormat(i18next.language || 'en', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(effectiveTarieven(store().schedule).A ?? 0),
    hoursView: t('common', 'workspace.shell.hours'),
    country: t('common', 'projectInfo.country'),
    netherlands: countryName(PRACTICE_COUNTRY, i18next.language || 'en'),
    hourUnit: formatUnit('uur'),
    file: t('backstage', 'file'),
    filePrint: t('backstage', 'print'),
    pieceUnit: formatUnit(DOOR_UNIT),
    // (The Dutch label has a soft hyphen for the ribbon: not on a card.)
    reportsView: t('common', 'workspace.shell.report'),
    reportsTab: t('ribbon', 'tabs.rapportage'),
    clientReport: t('ribbon', 'rapportage.viewHoofdaanneming'),
    print: t('common', 'print'),
    priceLibrary: t('common', 'workspace.pricing.library').replace(/\u00AD/g, ''),
    rate: t('common', 'wpcalc.headerRate'),
    group: t('common', 'wpcalc.headerGroup'),
    overhead: t('common', 'workspace.defaults.generalOverhead').replace(/:\s*$/, ''),
    profit: t('common', 'workspace.defaults.profit').replace(/:\s*$/, ''),
    // The VAT row as the estimate names it (its country's tax name).
    vat: (store().items.find((row) => row.rowType === 'staart_btw')?.description ?? '').replace(/\s*:\s*$/, ''),
    vatLow: (store().items.find((row) => row.rowType === 'staart_btw_laag')?.description ?? '').replace(/\s*:\s*$/, ''),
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
