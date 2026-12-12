import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HelpTutorial, { SHOW_MS } from '@/components/help/HelpTutorial';
import HelpPanel from '@/components/backstage/HelpPanel';
import { loadHelpContent } from '@/help/preload';
import { TUTORIALS, onTutorialRequest, requestTutorial, tutorialOfTopic } from '@/help/tutorial';
import { currentEstimate, fillTutorialText, openPracticeEstimate, tutorialLabels, tutorialSteps } from '@/help/tutorialSteps';
import { TUTORIAL_LANGUAGES, tutorialText } from '@/help/tutorialTexts';
import { useAppStore } from '@/state/appStore';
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
  document.querySelectorAll('.ribbon-tabs').forEach((el) => el.remove());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const card = () => document.querySelector<HTMLElement>('.help-tutorial-card');
const title = () => card()?.querySelector('.help-tour-title')?.textContent;
const button = (label: string) => [...(card()?.querySelectorAll('button') ?? [])].find((el) => el.textContent === label) as HTMLButtonElement;
const click = (label: string) => act(async () => button(label).click());
const state = () => card()?.querySelector('.help-tutorial-state')?.textContent;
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
          // A step the app checks says what it saw; a card to read has nothing to report.
          expect(!!text.done, `${language}/${step.id}`).toBe(!!step.done);
          for (const value of [text.title, text.text, text.done ?? '']) {
            expect(fillTutorialText(value, words.examples), `${language}/${step.id}`).not.toMatch(/\{\w+\}/);
          }
        }
      }
    }
  });

  it('names the buttons as the app shows them', async () => {
    await i18next.changeLanguage('nl');
    expect(tutorialLabels()).toMatchObject({ home: 'Begroting', chapter: 'Hoofdstuk', projectData: 'Projectgegevens', quantity: 'Aantal', price: 'Prijs' });
    const text = fillTutorialText(tutorialText(FIRST, 'nl')!.steps.chapter.text, examplesOf('nl'));
    expect(text).toContain('**Hoofdstuk**');
    expect(text).toContain('*Vloer*');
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
  const checked = steps.filter((step) => step.done);

  it('a fresh practice estimate has nothing done, and it is a new estimate next to what was open', () => {
    s().addDocument({ id: 'own', fileName: 'Own work' });
    const id = openPracticeEstimate();
    expect(s().activeDocumentId).toBe(id);
    expect(s().documents.map((doc) => doc.fileName)).toEqual(['Own work', 'Practice estimate']);
    expect(s().documents.find((doc) => doc.id === id)?.isModified).toBe(false);
    // The usual markups are there, as in every new estimate; no chapter yet.
    expect(s().items.some((item) => item.rowType.startsWith('staart_'))).toBe(true);
    for (const step of checked) expect(step.done!(currentEstimate()), step.id).toBe(false);
    // A second one gets its own name.
    openPracticeEstimate();
    expect(s().documents.slice(-1)[0]?.fileName).toBe('Practice estimate 2');
  });

  it('"Show me" does each step so that the app sees it, one undo step at a time', () => {
    openPracticeEstimate();
    const examples = examplesOf('en');
    for (const [n, step] of checked.entries()) {
      expect(step.done!(currentEstimate()), `${step.id} before`).toBe(false);
      step.show!(examples);
      expect(step.done!(currentEstimate()), `${step.id} after`).toBe(true);
      // What was done before stays done.
      for (const earlier of checked.slice(0, n)) expect(earlier.done!(currentEstimate()), `${earlier.id} after ${step.id}`).toBe(true);
    }
    const { items, schedule } = currentEstimate();
    expect(schedule).toMatchObject({ projectName: 'Extension 6 × 4 m', client: 'Jansen family' });
    const chapter = items.find((item) => item.rowType === 'chapter')!;
    const post = items.find((item) => item.rowType === 'begrotingspost')!;
    const line = items.find((item) => item.rowType === 'regel')!;
    expect([chapter.description, post.description, line.description]).toEqual(['Floor', 'Concrete floor', 'Concrete']);
    expect([post.parentId, line.parentId]).toEqual([chapter.id, post.id]);
    expect(line).toMatchObject({ quantity: 3.6, unit: 'm³', normUnitPrice: 120 });
    expect(line.total).toBeCloseTo(432, 2);
    expect(chapter.total).toBeCloseTo(432, 2);
    expect(s().documents.find((doc) => doc.id === s().activeDocumentId)?.isModified).toBe(true);
    // The last "Show me" is one step back.
    s().setItems(s().undo()!);
    expect(checked[checked.length - 1].done!(currentEstimate())).toBe(false);
    expect(currentEstimate().items.some((item) => item.rowType === 'regel')).toBe(true);
  });

  it('a later "Show me" also makes what an earlier step should have left', () => {
    openPracticeEstimate();
    steps.find((step) => step.id === 'values')!.show!(examplesOf('en'));
    for (const step of checked.filter((each) => each.id !== 'project')) expect(step.done!(currentEstimate()), step.id).toBe(true);
    expect(currentEstimate().items.filter((item) => item.rowType === 'chapter')).toHaveLength(1);
  });

  it('"Show me" keeps what you typed yourself', () => {
    openPracticeEstimate();
    s().setSchedule({ projectName: 'My shed' });
    steps[0].show!(examplesOf('en'));
    expect(s().schedule).toMatchObject({ projectName: 'My shed', client: 'Jansen family' });
    const chapter = s().addChapter(null);
    s().updateItem(chapter, 'description', 'Walls');
    steps.find((step) => step.id === 'item')!.show!(examplesOf('en'));
    expect(currentEstimate().items.filter((item) => item.rowType === 'chapter').map((item) => item.description)).toEqual(['Walls']);
  });

  it('an item outside a chapter and a line without a price do not count', () => {
    openPracticeEstimate();
    const byId = Object.fromEntries(steps.map((step) => [step.id, step]));
    s().addItem(null);
    expect(byId.item.done!(currentEstimate())).toBe(false);
    const line = s().addRegel(s().addItem(s().addChapter(null)));
    expect(byId.line.done!(currentEstimate())).toBe(true);
    s().updateItem(line, 'quantity', 5);
    expect(byId.values.done!(currentEstimate())).toBe(false);
    s().updateItem(line, 'normUnitPrice', 10);
    expect(byId.values.done!(currentEstimate())).toBe(true);
  });
});

describe('the exercise card', () => {
  const start = async (onClose = () => {}) => {
    await act(async () => root.render(<HelpTutorial id={FIRST} onClose={onClose} />));
    await wait(30);
  };
  const practice = () => s().documents.find((doc) => doc.fileName === 'Practice estimate');

  it('opens a practice estimate and gives the first task; Next waits for the result', async () => {
    await start();
    expect(practice()?.id).toBe(s().activeDocumentId);
    expect(card()?.querySelector('.help-tour-count')?.textContent).toBe('Your first estimate · Step 1 of 6');
    expect(title()).toBe('Project data');
    expect(card()?.textContent).toContain('Extension 6 × 4 m');
    expect(state()).toBe('Not done yet');
    expect(button('Next').disabled).toBe(true);
    expect(button('Show me').disabled).toBe(false);
    // It does not take the app away from you: no modal layer, no dimming.
    expect(card()?.getAttribute('aria-modal')).toBeNull();
    expect(document.querySelector('.help-tour-shade, .help-tour-hole')).toBeNull();
  });

  it('"Show me" does the step, then Next is free; the card walks to the end and remembers it', async () => {
    const onClose = vi.fn();
    await start(onClose);
    // The test moves the clock itself, so a slow machine cannot run the wait out early.
    vi.useFakeTimers();
    const titles = ['Project data', 'A chapter', 'An estimate item', 'A calculation line', 'Quantity, unit and price'];
    for (const expected of titles) {
      expect(title()).toBe(expected);
      expect(button('Next').disabled).toBe(true);
      await click('Show me');
      // First the part lights up; the step itself comes a moment later.
      expect(button('Next').disabled).toBe(true);
      await act(async () => { vi.advanceTimersByTime(SHOW_MS - 1); });
      expect(button('Next').disabled).toBe(true);
      await act(async () => { vi.advanceTimersByTime(1); });
      expect(state()).toMatch(/^✓ /);
      expect(button('Show me').disabled).toBe(true);
      expect(button('Next').disabled).toBe(false);
      await click('Next');
    }
    // The last card is one to read: nothing to check, nothing to show.
    expect(title()).toBe('The total');
    expect(state()).toBeUndefined();
    expect(button('Show me')).toBeUndefined();
    expect(button('Stop')).toBeUndefined();
    await click('Done');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(s().settings.tutorialsDone).toEqual([FIRST]);
    // What you made stays open to look at.
    expect(practice()?.id).toBe(s().activeDocumentId);
    expect(s().items.find((item) => item.rowType === 'regel')?.total).toBeCloseTo(432, 2);
  }, 40_000);

  it('sees the step done however you did it yourself', async () => {
    await start();
    await showMe();
    await click('Next');
    expect(title()).toBe('A chapter');
    expect(button('Next').disabled).toBe(true);
    await act(async () => { s().addChapter(null); });
    expect(state()).toBe('✓ The chapter is in the estimate.');
    expect(button('Next').disabled).toBe(false);
    // Undo it and the task is open again.
    await act(async () => { s().deleteItem(s().items.find((item) => item.rowType === 'chapter')!.id); });
    expect(state()).toBe('Not done yet');
    expect(button('Next').disabled).toBe(true);
  });

  it('leaves another estimate alone: there it only offers the way back', async () => {
    s().addDocument({ id: 'own', fileName: 'Own work' });
    const chapter = s().addChapter(null);
    await start();
    await showMe();
    await click('Next');
    expect(title()).toBe('A chapter');
    await act(async () => { s().setActiveDocument('own'); });
    // The own estimate has a chapter, but that is not the exercise.
    expect(s().items.some((item) => item.id === chapter)).toBe(true);
    expect(button('Next')).toBeUndefined();
    expect(button('Show me')).toBeUndefined();
    expect(card()?.textContent).toContain('The exercise continues in the practice estimate.');
    await click('Back to the practice estimate');
    expect(s().activeDocumentId).toBe(practice()?.id);
    expect(button('Next').disabled).toBe(true);
  });

  it('"Show me" does nothing when you went to another estimate in the meantime', async () => {
    s().addDocument({ id: 'own', fileName: 'Own work' });
    await start();
    await click('Show me');
    await act(async () => { s().setActiveDocument('own'); });
    await wait(SHOW_MS + 60);
    expect(s().schedule.projectName).toBe('');
    expect(s().documents.find((doc) => doc.id === 'own')?.isModified).toBeFalsy();
  });

  it('stopping before anything was done removes the practice estimate and goes back', async () => {
    s().addDocument({ id: 'own', fileName: 'Own work' });
    const onClose = vi.fn();
    await start(onClose);
    await click('Stop');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(s().documents.map((doc) => doc.fileName)).toEqual(['Own work']);
    expect(s().activeDocumentId).toBe('own');
    expect(s().settings.tutorialsDone).toBeUndefined();
  });

  it('stopping halfway keeps the practice estimate, with what you made', async () => {
    const onClose = vi.fn();
    await start(onClose);
    await showMe();
    await click('Stop');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(practice()?.isModified).toBe(true);
    expect(s().settings.tutorialsDone).toBeUndefined();
  });

  it('ends when the practice estimate is closed', async () => {
    const onClose = vi.fn();
    await start(onClose);
    await act(async () => { s().removeDocument(practice()!.id); });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(card()).toBeNull();
  });

  it('shows Dutch words in Dutch', async () => {
    await i18next.changeLanguage('nl');
    await start();
    expect(title()).toBe('Projectgegevens');
    expect(state()).toBe('Nog niet gedaan');
    expect(button('Laat zien')).toBeTruthy();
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
    expect(nav[0].textContent).toBe('Exercises');
    // The topic page offers its exercise.
    const offer = node.querySelector('.help-exercise-offer')!;
    expect(offer.textContent).toContain('about 4 minutes');
    await act(async () => offer.querySelector('button')!.click());
    expect(heard).toHaveBeenLastCalledWith(FIRST);
    expect(onClose).toHaveBeenCalledTimes(1);
    // The list, with what is done.
    await act(async () => nav[0].click());
    expect(node.querySelector('.help-article-title')?.textContent).toBe('Exercises');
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
    expect(node.querySelector('.help-nav button')?.textContent).not.toBe('Exercises');
    expect(node.querySelector('.help-exercise-offer')).toBeNull();
    const ribbon = document.createElement('div'); ribbon.className = 'ribbon-tabs'; document.body.append(ribbon);
    await act(async () => root.render(<HelpPanel topicId="first-estimate" onClose={() => {}} standalone />));
    expect(node.querySelector('.help-exercise-offer')).toBeNull();
  }, 40_000);
});
