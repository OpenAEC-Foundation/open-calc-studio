import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HelpTutorial, { NUDGE_MS, SHOW_MS, cornerPlace } from '@/components/help/HelpTutorial';
import HelpPanel from '@/components/backstage/HelpPanel';
import { loadHelpContent } from '@/help/preload';
import { TUTORIALS, onTutorialRequest, openTask, requestTutorial, tutorialOfTopic } from '@/help/tutorial';
import { addPracticeLibrary, currentEstimate, fillTutorialText, openPracticeEstimate, prepareTutorial, tutorialLabels, tutorialSteps } from '@/help/tutorialSteps';
import { TUTORIAL_LANGUAGES, tutorialText } from '@/help/tutorialTexts';
import { useAppStore } from '@/state/appStore';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { chooseProjectCountry } from '@/services/project/projectCountry';
import i18next from '@/i18n/config';

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
let node: HTMLDivElement, root: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  document.querySelectorAll('.ribbon-tabs, [data-help-id], .project-data-dialog').forEach((el) => el.remove());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const card = () => document.querySelector<HTMLElement>('.help-tutorial-card');
const title = () => card()?.querySelector('.help-tour-title')?.textContent;
const button = (label: string) => [...(card()?.querySelectorAll('button') ?? [])].find((el) => el.textContent === label) as HTMLButtonElement;
const click = (label: string) => act(async () => button(label).click());
const state = () => card()?.querySelector('.help-tutorial-state')?.textContent;
/** Next waits for the result: it can be reached, to say what is missing, but does nothing yet. */
const nextOff = () => button('Next').getAttribute('aria-disabled') === 'true';
const hint = () => card()?.querySelector('.help-tutorial-hint')?.textContent;
const cross = () => card()!.querySelector<HTMLButtonElement>('.help-tour-close')!;
/** The points of the step: a dash while open, a tick once done. */
const points = () => [...(card()?.querySelectorAll<HTMLElement>('.help-tutorial-task') ?? [])].map((el) => el.textContent);
/** The window of the first step, as far as the exercise looks at it: that it is open. */
const openProjectWindow = () => { const el = document.createElement('div'); el.className = 'project-data-dialog'; document.body.append(el); return el; };
/** "Show me", and the moment the app takes before it does the step. */
const showMe = async () => { await click('Show me'); await wait(SHOW_MS + 60); };

const FIRST = 'first-estimate';
const examplesOf = (language: string) => tutorialText(FIRST, language)!.examples;

describe('exercise texts', () => {
  it('every step has its words in English and Dutch, and every name in them can be filled in', async () => {
    expect(TUTORIAL_LANGUAGES).toEqual(['en', 'nl']);
    for (const language of TUTORIAL_LANGUAGES) {
      await i18next.changeLanguage(language);
      for (const tutorial of TUTORIALS) {
        const words = tutorialText(tutorial.id, language)!;
        expect(words.title, language).toBeTruthy();
        expect(words.summary, language).toBeTruthy();
        const steps = tutorialSteps(tutorial.id);
        expect(Object.keys(words.steps), language).toEqual(steps.map((step) => step.id));
        for (const step of steps) {
          const text = words.steps[step.id];
          expect(text.title, `${language}/${step.id}`).toBeTruthy();
          expect(text.text, `${language}/${step.id}`).toBeTruthy();
          // A step with tasks has a point for each; a card to read has no points and no closing line.
          if (!step.tasks) expect(text.done, `${language}/${step.id}`).toBeUndefined();
          expect(Object.keys(text.tasks ?? {}), `${language}/${step.id}`).toEqual((step.tasks ?? []).map((task) => task.id));
          // The app checks for the words of the job, so a card never offers them as a mere example.
          for (const value of [text.text, ...Object.values(text.tasks ?? {})]) expect(value, `${language}/${step.id}`).not.toMatch(/for example|bijvoorbeeld/i);
          // Short: the story is on the first card, a step is one sentence and its points.
          if (step.tasks) expect(text.text.length, `${language}/${step.id}`).toBeLessThanOrEqual(90);
          for (const value of [text.title, text.text, text.web ?? '', text.done ?? '', ...Object.values(text.tasks ?? {})]) {
            expect(fillTutorialText(value, words.examples), `${language}/${step.id}`).not.toMatch(/\{\w+\}/);
          }
        }
      }
    }
  });

  it('names the buttons as the app shows them', async () => {
    await i18next.changeLanguage('nl');
    expect(tutorialLabels()).toMatchObject({ home: 'Begroting', chapter: 'Hoofdstuk', projectData: 'Projectgegevens', quantity: 'Aantal', price: 'Prijs' });
    const chapter = tutorialText(FIRST, 'nl')!.steps.chapter.tasks!;
    expect(fillTutorialText(chapter.add, examplesOf('nl'))).toBe('Klik op **Hoofdstuk**.');
    expect(fillTutorialText(chapter.name, examplesOf('nl'))).toBe('Typ `Vloer` als omschrijving.');
  });

  it('another language gets the English words with its own button names', async () => {
    await i18next.changeLanguage('de');
    expect(tutorialText(FIRST, 'de')).toBe(tutorialText(FIRST, 'en'));
    expect(tutorialLabels().chapter).toBe(i18next.t('home.chapter', { ns: 'ribbon' }));
  });

  it('every exercise belongs to a help topic and has steps', () => {
    for (const tutorial of TUTORIALS) {
      expect(tutorialSteps(tutorial.id).length, tutorial.id).toBeGreaterThan(2);
      expect(tutorialOfTopic(tutorial.topic)).toBe(tutorial);
    }
    expect(tutorialSteps('unknown')).toEqual([]);
    expect(tutorialOfTopic('shortcuts')).toBeUndefined();
  });
});

describe('the steps of "Your first estimate"', () => {
  const steps = tutorialSteps(FIRST);
  const checked = steps.filter((step) => step.tasks);
  const byId = Object.fromEntries(steps.map((step) => [step.id, step]));
  const en = examplesOf('en');
  /** The first point of the step that is still open. */
  const missing = (id: string) => openTask(byId[id], currentEstimate(), en);

  it('a fresh practice estimate has nothing done, and it is a new estimate next to what was open', () => {
    s().addDocument({ id: 'own', fileName: 'Own work' });
    const id = openPracticeEstimate();
    expect(s().activeDocumentId).toBe(id);
    expect(s().documents.map((doc) => doc.fileName)).toEqual(['Own work', 'Practice estimate']);
    expect(s().documents.find((doc) => doc.id === id)?.isModified).toBe(false);
    // The usual markups are there, as in every new estimate; no chapter yet.
    expect(s().items.some((item) => item.rowType.startsWith('staart_'))).toBe(true);
    // Every step has something left to do, and a card to read has not.
    for (const step of checked) expect(missing(step.id), step.id).not.toBeNull();
    expect(openTask(byId.intro, currentEstimate(), en)).toBeNull();
    // A second one gets its own name.
    openPracticeEstimate();
    expect(s().documents.slice(-1)[0]?.fileName).toBe('Practice estimate 2');
  });

  it('a later tutorial keeps the country new estimates start with, and undo does not take its start apart', () => {
    s().updateSettings({ lastCountry: 'BE' });
    openPracticeEstimate();
    prepareTutorial('hours', 'en');
    expect(currentEstimate().schedule.country).toBe('NL');
    expect(s().settings.lastCountry).toBe('BE');
    expect(s().undoStack).toHaveLength(0);
  });

  it('after an estimate in another country, choosing the Netherlands still asks nothing', () => {
    // A new estimate starts in the country chosen last: Belgium has 6 % low VAT, Spain 10 %, Britain pounds.
    for (const last of ['BE', 'ES', 'MX', 'GB']) {
      s().updateSettings({ lastCountry: last });
      openPracticeEstimate();
      expect(currentEstimate().schedule.country, last).toBeUndefined();
      expect(currentEstimate().schedule.currency, last).toBe('EUR');
      const ask = vi.spyOn(window, 'confirm');
      chooseProjectCountry('NL');
      expect(ask, last).not.toHaveBeenCalled();
      const vat = (row: string) => s().items.find((item) => item.rowType === row)?.staartPercentage;
      expect([vat('staart_btw'), vat('staart_btw_laag')], last).toEqual([21, 9]);
      ask.mockRestore();
    }
  });

  it('has the markup rows the cards name, also when new estimates start in Spain or Mexico', () => {
    const hours = tutorialSteps('hours');
    const words = tutorialText('hours', 'en')!.examples;
    for (const last of ['ES', 'MX']) {
      s().updateSettings({ lastCountry: last });
      openPracticeEstimate();
      prepareTutorial('hours', 'en');
      // Every step of the hours tutorial can be done: "Show me" finds the overhead and profit rows.
      for (const step of hours.filter((each) => each.show)) {
        step.show!(words);
        expect(openTask(step, currentEstimate(), words), `${last}/${step.id}`).toBeNull();
      }
      const vat = s().items.find((item) => item.rowType === 'staart_btw')!;
      expect(estimateTotals(s().items).excl + vat.total, last).toBeCloseTo(7797.87, 2);
      expect(s().settings.lastCountry, last).toBe(last);
    }
  });

  it('"Show me" does each step so that the app sees it, one undo step at a time', () => {
    openPracticeEstimate();
    for (const [n, step] of checked.entries()) {
      expect(missing(step.id), `${step.id} before`).not.toBeNull();
      step.show!(en);
      expect(missing(step.id), `${step.id} after`).toBeNull();
      // What was done before stays done.
      for (const earlier of checked.slice(0, n)) expect(missing(earlier.id), `${earlier.id} after ${step.id}`).toBeNull();
    }
    const { items, schedule } = currentEstimate();
    expect(schedule).toMatchObject({ projectName: 'Jansen extension', client: 'Mrs Jansen' });
    const chapter = items.find((item) => item.rowType === 'chapter')!;
    const post = items.find((item) => item.rowType === 'begrotingspost')!;
    const line = items.find((item) => item.rowType === 'regel')!;
    expect([chapter.description, post.description, line.description]).toEqual(['Floor', 'Concrete floor', 'Concrete']);
    expect([post.parentId, line.parentId]).toEqual([chapter.id, post.id]);
    expect(post).toMatchObject({ quantity: 24, unit: 'm²' });
    expect(line).toMatchObject({ resourceType: 'materiaal', quantity: 3.6, unit: 'm³', normUnitPrice: 120 });
    expect(line.total).toBeCloseTo(432, 2);
    expect(chapter.total).toBeCloseTo(432, 2);
    // Only VAT on top, as the last card says: the country came with the project data.
    const vat = s().items.find((item) => item.rowType === 'staart_btw')!;
    expect(estimateTotals(s().items).excl + vat.total).toBeCloseTo(522.72, 2);
    expect(s().documents.find((doc) => doc.id === s().activeDocumentId)?.isModified).toBe(true);
    // The last "Show me" is one step back.
    s().setItems(s().undo()!);
    expect(missing('values')).toBe('type');
    expect(currentEstimate().items.some((item) => item.rowType === 'regel')).toBe(true);
  });

  it('a later "Show me" also makes what an earlier step should have left', () => {
    openPracticeEstimate();
    byId.values.show!(en);
    for (const step of checked.filter((each) => each.id !== 'project')) expect(missing(step.id), step.id).toBeNull();
    expect(currentEstimate().items.filter((item) => item.rowType === 'chapter')).toHaveLength(1);
  });

  it('"Show me" puts the words of the job in place of your own', () => {
    openPracticeEstimate();
    s().setSchedule({ projectName: 'My shed' });
    byId.project.show!(en);
    expect(s().schedule).toMatchObject({ projectName: 'Jansen extension', client: 'Mrs Jansen' });
    // A chapter with another name is renamed, not joined by a second one.
    const chapter = s().addChapter(null);
    s().updateItem(chapter, 'description', 'Walls');
    byId.item.show!(en);
    expect(currentEstimate().items.filter((item) => item.rowType === 'chapter').map((item) => item.description)).toEqual(['Floor']);
    expect(missing('item')).toBeNull();
  });

  it('is strict about the job and says, one thing at a time, what is still missing', () => {
    openPracticeEstimate();
    // The window must be open first; that is seen on screen, not in the estimate.
    expect(missing('project')).toBe('open');
    const dialog = openProjectWindow();
    // Capitals and extra spaces do not matter; other words do.
    expect(missing('project')).toBe('name');
    s().setSchedule({ projectName: 'Shed' });
    expect(missing('project')).toBe('name');
    s().setSchedule({ projectName: '  jansen   EXTENSION ' });
    expect(missing('project')).toBe('client');
    s().setSchedule({ client: 'Mrs Jansen' });
    // The country sets the VAT; choosing it asks nothing in the practice estimate.
    expect(missing('project')).toBe('country');
    const ask = vi.spyOn(window, 'confirm');
    chooseProjectCountry('NL');
    expect(ask).not.toHaveBeenCalled();
    expect(s().items.find((item) => item.rowType === 'staart_btw')?.staartPercentage).toBe(21);
    expect(missing('project')).toBeNull();
    // Closing the window afterwards does not open the step again.
    dialog.remove();
    expect(missing('project')).toBeNull();

    expect(missing('chapter')).toBe('add');
    const chapter = s().addChapter(null);
    expect(missing('chapter')).toBe('name');
    s().updateItem(chapter, 'description', 'Walls');
    expect(missing('chapter')).toBe('name');
    s().updateItem(chapter, 'description', 'Floor');
    expect(missing('chapter')).toBeNull();

    // First the chapter is selected: the button puts the item under the selected row.
    s().setActiveCell(0, 0, 'somewhere-else');
    expect(missing('item')).toBe('select');
    s().setActiveCell(0, 0, chapter);
    expect(missing('item')).toBe('add');
    // An item outside the chapter does not count.
    s().addItem(null);
    expect(missing('item')).toBe('add');
    const post = s().addItem(chapter);
    expect(missing('item')).toBe('name');
    s().updateItem(post, 'description', 'Concrete floor');
    // A new item counts in pieces; the floor is 24 m².
    expect(missing('item')).toBe('quantity');
    s().updateItem(post, 'quantity', 24);
    expect(missing('item')).toBe('unit');
    s().updateItem(post, 'unit', 'm²');
    expect(missing('item')).toBeNull();

    s().setActiveCell(0, 0, chapter);
    expect(missing('line')).toBe('select');
    s().setActiveCell(0, 0, post);
    expect(missing('line')).toBe('add');
    expect(missing('values')).toBe('line');
    const line = s().addRegel(post);
    expect(missing('line')).toBe('name');
    s().updateItem(line, 'description', 'Concrete');
    expect(missing('line')).toBeNull();

    expect(missing('values')).toBe('type');
    s().updateItem(line, 'resourceType', 'materiaal');
    expect(missing('values')).toBe('quantity');
    s().updateItem(line, 'quantity', 5);
    expect(missing('values')).toBe('quantity');
    s().updateItem(line, 'quantity', 3.6);
    expect(missing('values')).toBe('unit');
    s().updateItem(line, 'unit', 'm³');
    expect(missing('values')).toBe('price');
    s().updateItem(line, 'normUnitPrice', 10);
    expect(missing('values')).toBe('price');
    s().updateItem(line, 'normUnitPrice', 120);
    expect(missing('values')).toBeNull();

    // Renaming the chapter afterwards opens the steps that stand on it again.
    s().updateItem(chapter, 'description', 'Roof');
    expect([missing('chapter'), missing('item'), missing('values')]).toEqual(['name', 'select', 'line']);
  });
});

describe('the steps of "Measuring the walls"', () => {
  const steps = tutorialSteps('measurement');
  const checked = steps.filter((step) => step.tasks);
  const byId = Object.fromEntries(steps.map((step) => [step.id, step]));
  const en = tutorialText('measurement', 'en')!.examples;
  const missing = (id: string) => openTask(byId[id], currentEstimate(), en);
  const start = () => { const id = openPracticeEstimate(); prepareTutorial('measurement', 'en'); return id; };
  const wallsPost = () => currentEstimate().items.find((item) => item.description === 'Brick facade')!;

  it('starts from the floor of the first exercise, in a practice estimate that counts as untouched', () => {
    const id = start();
    const { items, schedule } = currentEstimate();
    expect(schedule).toMatchObject({ projectName: 'Jansen extension', client: 'Mrs Jansen' });
    expect(items.find((item) => item.rowType === 'chapter')?.description).toBe('Floor');
    expect(items.find((item) => item.rowType === 'regel')?.total).toBeCloseTo(432, 2);
    expect(s().documents.find((doc) => doc.id === id)?.isModified).toBe(false);
    // The floor chapter is not taken for the walls.
    for (const step of checked) expect(missing(step.id), step.id).not.toBeNull();
    expect(missing('post')).toBe('add');
  });

  it('"Show me" does each step so that the app sees it', () => {
    start();
    for (const [n, step] of checked.entries()) {
      expect(missing(step.id), `${step.id} before`).not.toBeNull();
      step.show!(en);
      expect(missing(step.id), `${step.id} after`).toBeNull();
      for (const earlier of checked.slice(0, n)) expect(missing(earlier.id), `${earlier.id} after ${step.id}`).toBeNull();
    }
    const post = wallsPost();
    expect(post.measurementLines?.map((line) => [line.description, line.count, line.length, line.width, line.height])).toEqual([
      ['Back wall', 1, 6, null, 2.5], ['Side walls', 2, 4, null, 2.5], ['Sliding door', -1, 3, null, 2],
    ]);
    expect(post).toMatchObject({ quantity: 29, unit: 'm²' });
    const line = currentEstimate().items.find((item) => item.parentId === post.id)!;
    expect(line).toMatchObject({ description: 'Bricks and mortar', resourceType: 'materiaal', quantity: 29, unit: 'm²', normUnitPrice: 45 });
    expect(line.total).toBeCloseTo(1305, 2);
    // The floor is still there, in its own chapter.
    expect(currentEstimate().items.filter((item) => item.rowType === 'chapter').map((item) => item.description)).toEqual(['Floor', 'Walls']);
  });

  it('a later "Show me" also makes the walls before it', () => {
    start();
    byId.values.show!(en);
    for (const step of checked) expect(missing(step.id), step.id).toBeNull();
  });

  it('checks each measurement line on its own words and sizes, in the order of the columns', () => {
    start();
    byId.start.show!(en);
    expect(missing('back')).toBe('name');
    const post = wallsPost();
    const line = post.measurementLines![0];
    const set = (patch: object, index = 0) => {
      const lines = [...wallsPost().measurementLines!];
      lines[index] = { ...lines[index], ...patch };
      s().setMeasurementLines(post.id, lines);
    };
    set({ description: 'back WALL ' });
    expect(missing('back')).toBe('sizes');
    expect(byId.back.tasks!.find((task) => task.id === 'sizes')).toBeTruthy();
    set({ count: 1, length: 6, height: 2.5, width: 3 });
    // A width makes it a volume: it stays empty.
    expect(missing('back')).toBe('sizes');
    set({ width: null });
    expect(missing('back')).toBeNull();
    expect(line.id).toBe(wallsPost().measurementLines![0].id);
    // The second wall first needs its own line.
    expect(missing('sides')).toBe('add');
    s().setMeasurementLines(post.id, [...wallsPost().measurementLines!, { ...wallsPost().measurementLines![0], id: 'x', description: '', count: null, length: null, height: null }]);
    expect(missing('sides')).toBe('name');
    set({ description: 'Side walls', count: 2, length: 4, height: 2.5 }, 1);
    expect(missing('sides')).toBeNull();
    expect(wallsPost().quantity).toBeCloseTo(35, 2);
    // The calculation line waits until the lines add up to 29.
    byId.door.show!(en);
    expect(wallsPost().quantity).toBeCloseTo(29, 2);
    set({ count: 1 }, 2);
    expect(missing('line')).toBe('sum');
    // "Show me" makes the lines plain again: a formula would keep the sum wrong.
    set({ expression: '100' }, 0);
    expect(missing('back')).toBe('sizes');
    byId.line.show!(en);
    expect(missing('line')).toBeNull();
    expect(wallsPost().measurementLines!.some((each) => each.expression)).toBe(false);
  });

  it('"Show me" on a wall keeps a later wall you already typed', () => {
    start();
    byId.start.show!(en);
    const post = wallsPost();
    const door = { id: 'door', description: 'Sliding door', count: -1, length: 3, width: null, height: 2 };
    s().setMeasurementLines(post.id, [...wallsPost().measurementLines!, door]);
    byId.sides.show!(en);
    expect(wallsPost().measurementLines!.map((line) => line.description)).toEqual(['Back wall', 'Side walls', 'Sliding door']);
    expect(missing('door')).toBeNull();
  });

  it('folds the lines in when you go on from the last wall', () => {
    start();
    byId.door.show!(en);
    expect(wallsPost().measurementLinesCollapsed).toBeFalsy();
    byId.door.leave!();
    expect(wallsPost().measurementLinesCollapsed).toBe(true);
    expect(wallsPost().quantity).toBeCloseTo(29, 2);
  });

  it('starts in a view with measurement lines, and with the markups at 0', () => {
    s().setGridView('inschrijfstaat');
    start();
    expect(s().gridView).toBe('wpcalc');
    const markups = currentEstimate().items.filter((item) => item.rowType.startsWith('staart_') && !item.rowType.startsWith('staart_btw') && item.quantity !== null);
    expect(markups.length).toBeGreaterThan(0);
    expect(markups.every((item) => item.quantity === 0)).toBe(true);
  });
});

describe('the steps of "From the price library"', () => {
  const steps = tutorialSteps('library');
  const checked = steps.filter((step) => step.tasks);
  const byId = Object.fromEntries(steps.map((step) => [step.id, step]));
  const en = tutorialText('library', 'en')!.examples;
  const missing = (id: string) => openTask(byId[id], currentEstimate(), en);
  const start = () => { const id = openPracticeEstimate(); prepareTutorial('library', 'en'); return id; };

  it('has a practice library only while the exercise runs, with priced articles', () => {
    const before = s().resourceLibrary.length;
    const stop = addPracticeLibrary('library', 'en');
    const practice = s().resourceLibrary.filter((item) => item.id.startsWith('practice-'));
    expect(practice.map((item) => item.description)).toContain('Sliding door uPVC 3000 × 2000 mm');
    expect(practice.every((item) => (item.defaultUnitPrice ?? 0) > 0)).toBe(true);
    expect(s().resourceLibrary.length).toBe(before + practice.length);
    stop();
    expect(s().resourceLibrary.length).toBe(before);
    // Other exercises do not get it.
    addPracticeLibrary('hours', 'en')();
    expect(s().resourceLibrary.length).toBe(before);
  });

  it('starts from the walls, and "Show me" does each step', () => {
    start();
    for (const step of checked) expect(missing(step.id), step.id).not.toBeNull();
    expect(missing('post')).toBe('select');
    for (const [n, step] of checked.entries()) {
      step.show!(en);
      expect(missing(step.id), `${step.id} after`).toBeNull();
      for (const earlier of checked.slice(0, n)) expect(missing(earlier.id), `${earlier.id} after ${step.id}`).toBeNull();
    }
    const items = currentEstimate().items;
    const chapter = items.find((item) => item.description === 'Walls')!;
    expect(items.filter((item) => item.parentId === chapter.id).map((item) => item.description)).toEqual(['Brick facade', 'Sliding door']);
    const line = items.find((item) => item.resourceLibraryId === 'practice-door')!;
    expect(line).toMatchObject({ description: 'Sliding door uPVC 3000 × 2000 mm', unit: 'st', normUnitPrice: 2450 });
    expect(line.total).toBeCloseTo(2450, 2);
    expect(s().resourcePickerOpen).toBe(false);
  });

  it('the brickwork item does not count as the door, and the line must come from the library', () => {
    start();
    const chapter = currentEstimate().items.find((item) => item.description === 'Walls')!;
    s().setActiveCell(0, 0, chapter.id);
    expect(missing('post')).toBe('add');
    const post = s().addItem(chapter.id);
    s().updateItem(post, 'description', 'Sliding door');
    s().updateItem(post, 'quantity', 1);
    expect(missing('post')).toBeNull();
    // A typed line with the same words is not from the library.
    const typed = s().addRegel(post);
    s().updateItem(typed, 'description', 'Sliding door uPVC 3000 × 2000 mm');
    s().updateItem(typed, 'normUnitPrice', 2450);
    s().setActiveCell(0, 0, post);
    expect(missing('pick')).toBe('open');
    s().openResourcePicker(post);
    expect(missing('pick')).toBe('pick');
  });
});

describe('the steps of "Hours and markups"', () => {
  const steps = tutorialSteps('hours');
  const checked = steps.filter((step) => step.tasks);
  const byId = Object.fromEntries(steps.map((step) => [step.id, step]));
  const en = tutorialText('hours', 'en')!.examples;
  const missing = (id: string) => openTask(byId[id], currentEstimate(), en);
  const start = () => { const id = openPracticeEstimate(); prepareTutorial('hours', 'en'); return id; };
  const find = (name: string) => currentEstimate().items.find((item) => item.description === name);

  it('starts from the floor and the walls, folded in, untouched', () => {
    const id = start();
    expect(find('Bricks and mortar')?.total).toBeCloseTo(1305, 2);
    expect(find('Brick facade')?.measurementLinesCollapsed).toBe(true);
    expect(s().documents.find((doc) => doc.id === id)?.isModified).toBe(false);
    expect(estimateTotals(s().items).excl).toBeCloseTo(432 + 1305 + 2450, 2);
    for (const step of checked) expect(missing(step.id), step.id).not.toBeNull();
    // The bricks line is not taken for the work.
    expect(missing('line')).toBe('select');
  });

  it('"Show me" does each step so that the app sees it, and the sums are the ones on the cards', () => {
    start();
    for (const [n, step] of checked.entries()) {
      expect(missing(step.id), `${step.id} before`).not.toBeNull();
      step.show!(en);
      expect(missing(step.id), `${step.id} after`).toBeNull();
      for (const earlier of checked.slice(0, n)) expect(missing(earlier.id), `${earlier.id} after ${step.id}`).toBeNull();
    }
    const line = find('Bricklaying')!;
    expect(line).toMatchObject({ resourceType: 'arbeid', quantity: 29, unit: 'm²', normQuantity: 0.8, tariefGroep: 'A' });
    expect(line.total).toBeCloseTo(1276, 2);
    expect(s().activeContentTab).toBe('urenstaart');
    const total = estimateTotals(s().items).excl;
    const vat = s().items.find((item) => item.rowType === 'staart_btw')!;
    expect(vat.staartPercentage).toBe(21);
    const incl = total + vat.total;
    const money = (value: number, locale: string) => value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    expect(tutorialText('hours', 'en')!.steps.total.text, `incl ${incl}`).toContain(money(incl, 'en-GB'));
    expect(tutorialText('hours', 'nl')!.steps.total.text).toContain(money(incl, 'nl-NL'));
    // The closing card names this total.
    const words = (language: string) => tutorialText('hours', language)!.steps.total.text;
    expect(words('en')).toContain(total.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    expect(words('nl')).toContain(total.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  });

  it('is strict about the line and asks for group A, not an own wage', () => {
    start();
    byId.line.show!(en);
    expect(missing('values')).toBe('type');
    const line = find('Bricklaying')!;
    s().updateItem(line.id, 'resourceType', 'arbeid');
    s().updateItem(line.id, 'quantity', 29);
    s().updateItem(line.id, 'unit', 'm²');
    expect(missing('values')).toBe('perUnit');
    s().updateItem(line.id, 'normQuantity', 0.8);
    expect(missing('values')).toBe('group');
    s().updateItem(line.id, 'labourRate', 55);
    expect(missing('values')).toBe('group');
    s().updateItem(line.id, 'labourRate', null);
    s().updateItem(line.id, 'tariefGroep', 'A');
    expect(missing('values')).toBeNull();
    // The fitting of the door: typed as hours, the app puts it in group A itself.
    expect(missing('fitting')).toBe('select');
    const door = find('Sliding door')!;
    s().setActiveCell(0, 0, door.id);
    const fit = s().addRegel(door.id);
    s().updateItem(fit, 'description', 'Fitting the door');
    s().updateItem(fit, 'resourceType', 'arbeid');
    s().updateItem(fit, 'unit', 'uur');
    expect(missing('fitting')).toBe('quantity');
    s().updateItem(fit, 'quantity', 4);
    expect(missing('fitting')).toBeNull();
    expect(find('Fitting the door')).toMatchObject({ tariefGroep: 'A', normQuantity: 1 });
    // The hours screen: open it, then the rate.
    expect(missing('rate')).toBe('open');
    s().setActiveContentTab('urenstaart');
    expect(missing('rate')).toBe('rate');
    s().updateTarieven({ A: 55, B: 43, C: 82 });
    expect(missing('rate')).toBeNull();
    expect(find('Bricklaying')!.total).toBeCloseTo(1276, 2);
    expect(find('Fitting the door')!.total).toBeCloseTo(220, 2);
    expect(missing('markups')).toBe('overhead');
  });
});

describe('the steps of "The quotation"', () => {
  const steps = tutorialSteps('report');
  const checked = steps.filter((step) => step.tasks);
  const byId = Object.fromEntries(steps.map((step) => [step.id, step]));
  const en = tutorialText('report', 'en')!.examples;
  const missing = (id: string) => openTask(byId[id], currentEstimate(), en);

  it('starts from the whole estimate, and its price is the one on the last card', () => {
    openPracticeEstimate();
    prepareTutorial('report', 'en');
    const vat = s().items.find((item) => item.rowType === 'staart_btw')!;
    const incl = estimateTotals(s().items).excl + vat.total;
    const money = (value: number, locale: string) => value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    expect(tutorialText('report', 'en')!.steps.total.text, `incl ${incl}`).toContain(money(incl, 'en-GB'));
    expect(tutorialText('report', 'nl')!.steps.total.text).toContain(money(incl, 'nl-NL'));
    expect(incl).toBeLessThan(8000);
    // The VAT card of the hours tutorial names what the VAT is calculated over and what it comes to; the low rate has nothing.
    const excl = estimateTotals(s().items).excl;
    for (const [language, locale] of [['en', 'en-GB'], ['nl', 'nl-NL']] as const) {
      const card = tutorialText('hours', language)!.steps.vat.text;
      expect(card, language).toContain(money(excl, locale));
      expect(card, language).toContain(money(vat.total, locale));
    }
    expect(s().items.find((item) => item.rowType === 'staart_btw_laag')?.total ?? 0).toBe(0);
    expect(tutorialSteps('hours').map((step) => step.id).slice(-3)).toEqual(['markups', 'vat', 'total']);
    // The markups card shows the sum in between: the profit goes over the amount with the overhead.
    expect(tutorialText('hours', 'en')!.steps.markups.done).toContain(`${money(5683 * 1.08, 'en-GB')}`);
    expect(tutorialText('hours', 'en')!.steps.markups.done).toContain(money(excl, 'en-GB'));
    expect(tutorialText('hours', 'nl')!.steps.markups.done).toContain(money(5683 * 1.08, 'nl-NL'));
    for (const step of checked) expect(missing(step.id), step.id).not.toBeNull();
  });

  it('asks for the client report, and "Show me" opens it', () => {
    openPracticeEstimate();
    prepareTutorial('report', 'en');
    expect(missing('open')).toBe('view');
    s().setActiveContentTab('rapport');
    s().setReportView('werkbeschrijving');
    expect(missing('open')).toBe('report');
    s().setReportView('hoofdaanneming');
    expect(missing('open')).toBeNull();
    // Nothing is ticked for her: every item keeps its amount.
    expect(currentEstimate().schedule.reportAmountsSubtotalsOnly).toBeFalsy();
    s().setReportView('werkbeschrijving');
    expect(missing('open')).toBe('report');
    byId.open.show!(en);
    expect(missing('open')).toBeNull();
  });
});

describe('the exercise card', () => {
  const start = async (onClose = () => {}) => {
    await act(async () => root.render(<HelpTutorial id={FIRST} onClose={onClose} />));
    await wait(30);
  };
  const practice = () => s().documents.find((doc) => doc.fileName === 'Practice estimate');
  const steps = tutorialSteps(FIRST);
  /** Past the introduction, at the first task. */
  const begin = async (onClose = () => {}) => { await start(onClose); await click('Next'); };

  it('has one place: the lower corner, and just above the part when it would cover it', () => {
    const card = { width: 340, height: 200 }, view = { width: 1000, height: 700 };
    expect(cornerPlace(card, view, false, null)).toEqual({ top: 476, left: 636 });
    expect(cornerPlace(card, view, true, null)).toEqual({ top: 476, left: 24 });
    // A ribbon button far away: the corner.
    expect(cornerPlace(card, view, false, { top: 60, left: 900, width: 70, height: 60 })).toEqual({ top: 476, left: 636 });
    // The total at the bottom: just above it.
    expect(cornerPlace(card, view, false, { top: 640, left: 200, width: 800, height: 24 })).toEqual({ top: 432, left: 636 });
    // A part as tall as the window (a dialog): no room above, so the corner.
    expect(cornerPlace(card, view, false, { top: 8, left: 500, width: 520, height: 680 })).toEqual({ top: 476, left: 636 });
  });

  it('opens a practice estimate and starts with the job', async () => {
    await start();
    expect(practice()?.id).toBe(s().activeDocumentId);
    expect(card()?.querySelector('.help-tour-count')?.textContent).toBe('Your first estimate · Step 1 of 7');
    expect(title()).toBe('An extension for Mrs Jansen');
    expect(card()?.textContent).toContain('Mrs Jansen calls.');
    // A card to read: nothing to check or to show, Next is free.
    expect(button('Show me')).toBeUndefined();
    expect(hint()).toBeUndefined();
    expect(nextOff()).toBe(false);
    // It does not take the app away from you: no modal layer, no dimming.
    expect(card()?.getAttribute('aria-modal')).toBeNull();
    expect(document.querySelector('.help-tour-shade, .help-tour-hole')).toBeNull();
    // A cross in the corner stops the exercise; there is no Stop button.
    expect(cross().getAttribute('aria-label')).toBe('Stop');
    expect(button('Stop')).toBeUndefined();
  });

  it('gives the first task as points that are ticked off; Next waits and says which point is next', async () => {
    await begin();
    expect(title()).toBe('Project details');
    expect(points()).toEqual(['–Click Project details on the tab Budget.', '–Type Jansen extension under Project name.', '–Type Mrs Jansen under Client.', '–Type Netherlands under Country and choose it.']);
    // What to type stands out.
    expect([...card()!.querySelectorAll('.help-tutorial-task code')].map((el) => el.textContent)).toEqual(['Jansen extension', 'Mrs Jansen', 'Netherlands']);
    // Nothing is reported while the step is open; the hint on the Next button is the first open point.
    expect(state()).toBeUndefined();
    expect(nextOff()).toBe(true);
    const tip = () => card()!.querySelector('.help-tutorial-hint')!;
    expect(tip().textContent).toBe('Click Project details on the tab Budget.');
    expect(tip().getAttribute('role')).toBe('tooltip');
    expect(button('Next').getAttribute('aria-describedby')).toBe(tip().id);
    expect(button('Show me').disabled).toBe(false);
    // The window opens: the card sees it at its next look at the screen and ticks the point off.
    openProjectWindow();
    await wait(320);
    expect(points()[0]).toBe('✓Click Project details on the tab Budget.');
    expect(tip().textContent).toBe('Type Jansen extension under Project name.');
    // A click does not move on; it shows the hint for a moment (there is no pointing on a touch screen).
    vi.useFakeTimers();
    expect(tip().classList.contains('help-tutorial-hint--show')).toBe(false);
    await click('Next');
    expect(title()).toBe('Project details');
    expect(tip().classList.contains('help-tutorial-hint--show')).toBe(true);
    await act(async () => { vi.advanceTimersByTime(NUDGE_MS); });
    expect(tip().classList.contains('help-tutorial-hint--show')).toBe(false);
    // The hint follows what you do: one point at a time.
    await click('Next');
    await act(async () => { s().setSchedule({ projectName: 'Jansen extension' }); });
    expect(points().map((point) => point![0])).toEqual(['✓', '✓', '–', '–']);
    expect(tip().textContent).toBe('Type Mrs Jansen under Client.');
    expect(tip().classList.contains('help-tutorial-hint--show')).toBe(false);
    await act(async () => { s().setSchedule({ client: 'Mrs Jansen' }); });
    expect(points().map((point) => point![0])).toEqual(['✓', '✓', '✓', '–']);
    await act(async () => { chooseProjectCountry('NL'); });
    expect(points().map((point) => point![0])).toEqual(['✓', '✓', '✓', '✓']);
    expect(state()).toBe('The country sets the VAT: 21 % in the Netherlands. Next closes the window.');
    expect(card()!.querySelector('.help-tutorial-hint')).toBeNull();
    expect(nextOff()).toBe(false);
  });

  it('can be dragged by its heading, stays inside the window, and a double click puts it back', async () => {
    await begin();
    const handle = card()!.querySelector<HTMLElement>('.help-tutorial-handle')!;
    const pointer = (type: string, x: number, y: number) => act(async () => {
      handle.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y }));
    });
    const place = () => [parseFloat(card()!.style.left), parseFloat(card()!.style.top)];
    const before = place();
    await pointer('pointerdown', 10, 10);
    await pointer('pointermove', 210, 110);
    expect(place()).toEqual([200, 100]);
    // Never out of the window.
    await pointer('pointermove', -500, -500);
    expect(place()).toEqual([0, 0]);
    await pointer('pointerup', 0, 0);
    // Let go: moving the pointer does nothing any more, and the card stays put on the next step.
    await pointer('pointermove', 300, 300);
    expect(place()).toEqual([0, 0]);
    await showMe();
    await click('Next');
    expect(title()).toBe('A chapter');
    expect(place()).toEqual([0, 0]);
    await act(async () => { handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    expect(place()).toEqual(before);
    // The cross is not part of the handle.
    expect(handle.contains(cross())).toBe(false);
  });

  it('"Show me" does the step, then Next is free; the card walks to the end and remembers it', async () => {
    const onClose = vi.fn();
    await begin(onClose);
    // The test moves the clock itself, so a slow machine cannot run the wait out early.
    vi.useFakeTimers();
    const titles = ['Project details', 'A chapter', 'An estimate item', 'A calculation line', 'Quantity, unit and price'];
    for (const expected of titles) {
      expect(title()).toBe(expected);
      expect(nextOff()).toBe(true);
      expect(hint()).toBeTruthy();
      await click('Show me');
      // First the part lights up; the step itself comes a moment later.
      expect(nextOff()).toBe(true);
      await act(async () => { vi.advanceTimersByTime(SHOW_MS - 1); });
      expect(nextOff()).toBe(true);
      await act(async () => { vi.advanceTimersByTime(1); });
      expect(card()!.querySelectorAll('.help-tutorial-task:not([data-done])')).toHaveLength(0);
      expect(hint()).toBeUndefined();
      expect(button('Show me').disabled).toBe(true);
      expect(nextOff()).toBe(false);
      await click('Next');
    }
    // Back goes one card back, with its points still ticked off; the first card has no Back.
    expect(title()).toBe('The total');
    await act(async () => card()!.querySelector<HTMLButtonElement>('button[aria-label="Back"]')!.click());
    expect(title()).toBe('Quantity, unit and price');
    expect(nextOff()).toBe(false);
    await click('Next');
    // The last card is one to read: nothing to check, nothing to show.
    expect(title()).toBe('The total');
    expect(state()).toBeUndefined();
    expect(button('Show me')).toBeUndefined();
    await click('Done');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(s().settings.tutorialsDone).toEqual([FIRST]);
    // What you made stays open to look at.
    expect(practice()?.id).toBe(s().activeDocumentId);
    expect(s().items.find((item) => item.rowType === 'regel')?.total).toBeCloseTo(432, 2);
  }, 40_000);

  it('sees the step done however you did it yourself, but only with the words of the job', async () => {
    await begin();
    await showMe();
    await click('Next');
    expect(title()).toBe('A chapter');
    expect(hint()).toBe('Click Chapter.');
    // The pointer is still on Next: its hint waits until the pointer has left the button once.
    const next = card()!.querySelector('.help-tutorial-next')!;
    expect(next.classList.contains('help-tutorial-next--quiet')).toBe(true);
    await act(async () => { next.dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: document.body })); next.dispatchEvent(new MouseEvent('pointerleave', { bubbles: false })); });
    expect(next.classList.contains('help-tutorial-next--quiet')).toBe(false);
    let chapter = '';
    await act(async () => { chapter = s().addChapter(null); });
    expect(nextOff()).toBe(true);
    expect(points()).toEqual(['✓Click Chapter.', '–Type Floor as its description.']);
    expect(hint()).toBe('Type Floor as its description.');
    await act(async () => { s().updateItem(chapter, 'description', 'floor'); });
    // Nothing to add once the points are ticked: no closing line.
    expect(points()).toEqual(['✓Click Chapter.', '✓Type Floor as its description.']);
    expect(state()).toBeUndefined();
    expect(nextOff()).toBe(false);
    // Undo it and the task is open again.
    await act(async () => { s().deleteItem(chapter); });
    expect(state()).toBeUndefined();
    expect(nextOff()).toBe(true);
  });

  it('leaves another estimate alone: there it only offers the way back', async () => {
    s().addDocument({ id: 'own', fileName: 'Own work' });
    const chapter = s().addChapter(null);
    s().updateItem(chapter, 'description', 'Floor');
    await begin();
    await showMe();
    await click('Next');
    expect(title()).toBe('A chapter');
    await act(async () => { s().setActiveDocument('own'); });
    // The own estimate has a chapter with that very name, but that is not the exercise.
    expect(s().items.some((item) => item.id === chapter)).toBe(true);
    expect(button('Next')).toBeUndefined();
    expect(button('Show me')).toBeUndefined();
    expect(card()?.textContent).toContain('The tutorial continues in the practice estimate.');
    await click('Back to the practice estimate');
    expect(s().activeDocumentId).toBe(practice()?.id);
    expect(nextOff()).toBe(true);
  });

  it('"Show me" does nothing when you went to another estimate in the meantime', async () => {
    s().addDocument({ id: 'own', fileName: 'Own work' });
    await begin();
    await click('Show me');
    await act(async () => { s().setActiveDocument('own'); });
    await wait(SHOW_MS + 60);
    expect(s().schedule.projectName).toBe('');
    expect(s().documents.find((doc) => doc.id === 'own')?.isModified).toBeFalsy();
  });

  it('the cross before anything was done removes the practice estimate and goes back', async () => {
    s().addDocument({ id: 'own', fileName: 'Own work' });
    const onClose = vi.fn();
    await start(onClose);
    await act(async () => cross().click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(s().documents.map((doc) => doc.fileName)).toEqual(['Own work']);
    expect(s().activeDocumentId).toBe('own');
    expect(s().settings.tutorialsDone).toBeUndefined();
  });

  it('the cross halfway keeps the practice estimate, with what you made', async () => {
    const onClose = vi.fn();
    await begin(onClose);
    await showMe();
    await act(async () => cross().click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(practice()?.isModified).toBe(true);
    expect(s().settings.tutorialsDone).toBeUndefined();
  });

  it('the last card offers the next tutorial: this one counts as done and the next one is asked for', async () => {
    const onClose = vi.fn();
    const asked: string[] = [];
    const stop = onTutorialRequest((next) => asked.push(next));
    s().addDocument({ id: 'own', fileName: 'Own work' });
    await begin(onClose);
    // Not on a card halfway.
    expect(button('Next tutorial')).toBeUndefined();
    const en = examplesOf('en');
    for (const step of steps.filter((each) => each.show)) {
      await act(async () => { step.show!(en); });
      await click('Next');
    }
    expect(title()).toBe('The total');
    expect(button('Next tutorial').title).toBe(tutorialText(TUTORIALS[1].id, 'en')!.title);
    await click('Next tutorial');
    stop();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(s().settings.tutorialsDone).toEqual([FIRST]);
    expect(asked).toEqual([TUTORIALS[1].id]);
    // The finished practice estimate goes: the next tutorial builds its result again in its own.
    expect(practice()).toBeUndefined();
    expect(s().activeDocumentId).toBe('own');
  });

  it('in the browser the report tutorial says where the report is; in the desktop app it points at the preview', async () => {
    await act(async () => root.render(<HelpTutorial id="report" onClose={() => {}} />));
    await wait(0);
    await click('Next');
    expect(card()?.textContent).toContain('The browser does not show it here: File → Print does.');
    await act(async () => root.unmount());
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    try {
      root = createRoot(node);
      await act(async () => root.render(<HelpTutorial id="report" onClose={() => {}} />));
      await wait(0);
      await click('Next');
      expect(card()?.textContent).toContain('The report for the client is called');
      expect(card()?.textContent).not.toContain('browser');
    } finally {
      delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    }
  });

  it('a country chosen in the practice estimate does not become the country of new estimates; one chosen in your own does', async () => {
    s().updateSettings({ lastCountry: 'BE' });
    s().addDocument({ id: 'own', fileName: 'Own work' });
    await act(async () => root.render(<HelpTutorial id={FIRST} onClose={() => {}} />));
    await wait(0);
    // By hand, as the project window does: put back at once, not only when the tutorial ends.
    await act(async () => { chooseProjectCountry('NL'); });
    expect(currentEstimate().schedule.country).toBe('NL');
    expect(s().settings.lastCountry).toBe('BE');
    // In your own estimate the choice counts.
    await act(async () => { s().setActiveDocument('own'); });
    await act(async () => { chooseProjectCountry('DE', () => true); });
    expect(s().settings.lastCountry).toBe('DE');
    await act(async () => root.unmount());
    expect(s().settings.lastCountry).toBe('DE');
    root = createRoot(node);
  });

  it('another tutorial started meanwhile takes the untouched practice estimate away, and you stay where you were', async () => {
    s().addDocument({ id: 'own', fileName: 'Own work' });
    await act(async () => root.render(<HelpTutorial id={FIRST} onClose={() => {}} />));
    await wait(0);
    expect(practice()).toBeDefined();
    await act(async () => { requestTutorial('measurement'); });
    expect(practice()).toBeUndefined();
    expect(s().activeDocumentId).toBe('own');
  });

  it('the cross while you are in another estimate leaves you there', async () => {
    s().addDocument({ id: 'x', fileName: 'X' });
    s().addDocument({ id: 'y', fileName: 'Y' });
    s().setActiveDocument('x');
    const onClose = vi.fn();
    await act(async () => root.render(<HelpTutorial id={FIRST} onClose={onClose} />));
    await wait(0);
    await act(async () => { s().setActiveDocument('y'); });
    await act(async () => cross().click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(practice()).toBeUndefined();
    expect(s().activeDocumentId).toBe('y');
  });

  it('the report tutorial keeps its practice estimate after the last card: the report on screen stays that one', async () => {
    s().addDocument({ id: 'own', fileName: 'Own work' });
    const onClose = vi.fn();
    await act(async () => root.render(<HelpTutorial id="report" onClose={onClose} />));
    await wait(0);
    await click('Next');
    // Opening the report changes the screen, not the estimate: it still counts as untouched.
    await act(async () => { s().setActiveContentTab('rapport'); s().setReportView('hoofdaanneming'); });
    await wait(300);
    await click('Next');
    expect(title()).toBe('It fits');
    expect(practice()?.isModified).toBe(false);
    await click('Done');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(practice()).toBeDefined();
    expect(s().activeDocumentId).toBe(practice()!.id);
  });

  it('the cross on the last card counts as done: nothing was left to do', async () => {
    const onClose = vi.fn();
    await begin(onClose);
    const en = examplesOf('en');
    for (const step of steps.filter((each) => each.show)) {
      await act(async () => { step.show!(en); });
      await click('Next');
    }
    expect(title()).toBe('The total');
    await act(async () => cross().click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(s().settings.tutorialsDone).toEqual([FIRST]);
  });

  it('ends when the practice estimate is closed', async () => {
    const onClose = vi.fn();
    await start(onClose);
    await act(async () => { s().removeDocument(practice()!.id); });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(card()).toBeNull();
  });

  it('draws the ring on its part at another interface zoom', async () => {
    // At 90% the browser reports places in screen pixels; a fixed part is placed in page pixels.
    const part = document.createElement('div');
    part.setAttribute('data-help-id', 'home.projectData');
    document.body.append(part);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('help-tutorial-card') ? 340 : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('help-tutorial-card')) return new DOMRect(0, 0, 306, 200);
      if (this === part) return new DOMRect(900, 54, 63, 59.4);
      return new DOMRect(0, 0, 0, 0);
    });
    await begin();
    await wait(300);
    const ring = document.querySelector<HTMLElement>('.help-tutorial-ring')!;
    expect(parseFloat(ring.style.left)).toBeCloseTo(900 / 0.9 - 4, 3);
    expect(parseFloat(ring.style.top)).toBeCloseTo(54 / 0.9 - 4, 3);
    expect(parseFloat(ring.style.width)).toBeCloseTo(63 / 0.9 + 8, 3);
    expect(parseFloat(ring.style.height)).toBeCloseTo(59.4 / 0.9 + 8, 3);
  });

  it('shows Dutch words in Dutch', async () => {
    await i18next.changeLanguage('nl');
    await start();
    expect(title()).toBe('Een aanbouw voor mevrouw Jansen');
    expect(card()?.textContent).toContain('Mevrouw Jansen belt.');
    await act(async () => button('Volgende').click());
    expect(title()).toBe('Projectgegevens');
    expect(hint()).toBe('Klik op het tabblad Begroting op Projectgegevens.');
    expect(points()[1]).toBe('–Typ Aanbouw Jansen bij Projectnaam.');
    expect(button('Laat zien')).toBeTruthy();
    expect(cross().getAttribute('aria-label')).toBe('Stoppen');
    expect(s().documents.slice(-1)[0]?.fileName).toBe('Oefenbegroting');
  });
});

describe('starting an exercise', () => {
  it('a request reaches whoever listens, with the id of the exercise', () => {
    const heard = vi.fn();
    const stop = onTutorialRequest(heard);
    requestTutorial(FIRST);
    expect(heard).toHaveBeenCalledWith(FIRST);
    stop();
    requestTutorial(FIRST);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('the help lists the exercises and offers the one of a topic, where there is a ribbon', async () => {
    await loadHelpContent();
    const heard = vi.fn();
    const stop = onTutorialRequest(heard);
    const onClose = vi.fn();
    const ribbon = document.createElement('div'); ribbon.className = 'ribbon-tabs'; document.body.append(ribbon);
    await act(async () => root.render(<HelpPanel topicId="first-estimate" onClose={onClose} />));
    const nav = [...node.querySelectorAll<HTMLButtonElement>('.help-nav button')];
    expect(nav[0].textContent).toBe('Tutorials');
    // The topic page offers its exercise.
    const offer = node.querySelector('.help-exercise-offer')!;
    expect(offer.textContent).toContain('about 4 minutes');
    await act(async () => offer.querySelector('button')!.click());
    expect(heard).toHaveBeenLastCalledWith(FIRST);
    expect(onClose).toHaveBeenCalledTimes(1);
    // The list, with what is done.
    await act(async () => nav[0].click());
    expect(node.querySelector('.help-article-title')?.textContent).toBe('Tutorials');
    const row = node.querySelector('.help-exercise')!;
    expect(row.querySelector('.help-exercise-title')?.textContent).toBe('Your first estimate');
    expect(row.querySelector('.help-exercise-meta')?.textContent).toBe('About 4 minutes');
    expect(row.querySelector('button')?.textContent).toBe('Start');
    await act(async () => { s().updateSettings({ tutorialsDone: [FIRST] }); });
    expect(row.querySelector('.help-exercise-meta')?.textContent).toBe('About 4 minutes · ✓ done');
    expect(row.querySelector('button')?.textContent).toBe('Again');
    await act(async () => row.querySelector('button')!.click());
    expect(heard).toHaveBeenCalledTimes(2);
    // Another topic has no exercise to offer.
    await act(async () => nav.find((el) => el.textContent === 'Keyboard shortcuts')?.click());
    expect(node.querySelector('.help-exercise-offer')).toBeNull();
    stop();
  }, 40_000);

  it('offers no exercise without a ribbon (phone layout) or over a dialog', async () => {
    await loadHelpContent();
    await act(async () => root.render(<HelpPanel topicId="first-estimate" onClose={() => {}} />));
    expect(node.querySelector('.help-nav button')?.textContent).not.toBe('Tutorials');
    expect(node.querySelector('.help-exercise-offer')).toBeNull();
    const ribbon = document.createElement('div'); ribbon.className = 'ribbon-tabs'; document.body.append(ribbon);
    await act(async () => root.render(<HelpPanel topicId="first-estimate" onClose={() => {}} standalone />));
    expect(node.querySelector('.help-exercise-offer')).toBeNull();
  }, 40_000);
});
