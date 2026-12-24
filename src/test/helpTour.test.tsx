import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HelpTour, { pageBox, pageScale, placeCard } from '@/components/help/HelpTour';
import { fillTourText, onTourRequest, requestTour, tourLabels, tourSteps } from '@/help/tour';
import { TOUR_LANGUAGES, tourTexts } from '@/help/tourTexts';
import { useAppStore } from '@/state/appStore';
import i18next from '@/i18n/config';

const initial = useAppStore.getState();
let node: HTMLDivElement, screen: HTMLDivElement, root: Root;

/** A part of the fake screen; jsdom has no layout, so the test gives it a place. */
function part(className: string, rect: [left: number, top: number, width: number, height: number], attrs: Record<string, string> = {}): HTMLElement {
  const el = document.createElement('div');
  el.className = className;
  el.dataset.rect = JSON.stringify(rect);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  screen.append(el);
  return el;
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const [left, top, width, height] = this.dataset.rect ? (JSON.parse(this.dataset.rect) as number[]) : [0, 0, 0, 0];
    return new DOMRect(left, top, width, height);
  });
  screen = document.createElement('div'); document.body.append(screen);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove(); screen.remove();
  vi.restoreAllMocks();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); });
const card = () => document.querySelector<HTMLElement>('.help-tour-card');
const count = () => card()?.querySelector('.help-tour-count')?.textContent;
const title = () => card()?.querySelector('.help-tour-title')?.textContent;
const button = (label: string) => [...(card()?.querySelectorAll('button') ?? [])].find((el) => el.textContent === label)!;
const click = (label: string) => act(async () => button(label).click());

describe('tour texts', () => {
  it('every step has a title and text in English and Dutch, and only uses names the app can fill in', async () => {
    expect(TOUR_LANGUAGES).toEqual(['en', 'nl']);
    const labels = tourLabels();
    for (const language of TOUR_LANGUAGES) {
      await i18next.changeLanguage(language);
      const texts = tourTexts(language);
      expect(texts.sample.text, language).not.toBe('');
      for (const step of tourSteps(true)) {
        const words = texts[step.id];
        expect(words?.title, `${language}/${step.id}`).toBeTruthy();
        expect(words?.text, `${language}/${step.id}`).toBeTruthy();
        for (const text of [words.title, words.text]) {
          for (const [, name] of text.matchAll(/\{(\w+)\}/g)) expect(Object.keys(labels), `${language}/${step.id}: {${name}}`).toContain(name);
          expect(fillTourText(text, tourLabels()), `${language}/${step.id}`).not.toMatch(/\{\w+\}/);
        }
      }
      // A label that is missing would show its key instead of a name.
      for (const [name, label] of Object.entries(tourLabels())) expect(label, `${language}: ${name}`).not.toMatch(/^[a-z]+([.:][A-Za-z.]+)+$/);
    }
  });

  it('is short, and only the desktop app opens the Reports view', () => {
    const ids = (desktop: boolean) => tourSteps(desktop).map((step) => step.id);
    expect(ids(true)).toEqual(['tabs', 'rows', 'grid', 'total', 'nav', 'hours', 'reports', 'help']);
    expect(tourSteps(true).map((step) => step.id)).toEqual(ids(true));
    // The browser version cannot draw a report: same steps, but the Reports view stays closed.
    expect(ids(false)).toEqual(ids(true));
    const reports = (desktop: boolean) => tourSteps(desktop).find((step) => step.id === 'reports')!;
    expect(reports(true).view).toBe('rapport');
    expect(reports(false).view).toBeUndefined();
    expect(reports(false).ribbonTab).toBe('rapportage');
  });

  it('is a tour, not a lesson: every card is one or two short sentences', () => {
    for (const language of TOUR_LANGUAGES) {
      const texts = tourTexts(language);
      for (const step of tourSteps(true)) {
        const text = texts[step.id].text;
        expect(text.length, `${language}/${step.id}`).toBeLessThanOrEqual(190);
        expect(text.split(/[.?!](?:\s|$)/).filter(Boolean).length, `${language}/${step.id}`).toBeLessThanOrEqual(3);
      }
    }
  });

  it('a language without its own text gets English, with the labels of that language', async () => {
    expect(tourTexts('de')).toBe(tourTexts('en'));
    expect(tourTexts('nl-BE')).toBe(tourTexts('nl'));
    await i18next.changeLanguage('nl');
    expect(fillTourText('Under **{file}**, {unknown}', tourLabels())).toBe('Under **Bestand**, {unknown}');
  });
});

describe('placing the card', () => {
  const view = { width: 1000, height: 700 };
  const size = { width: 340, height: 160 };
  it('goes below the part, centred on it', () => {
    expect(placeCard({ top: 30, left: 400, width: 200, height: 40 }, size, view)).toEqual({ top: 82, left: 330 });
  });
  it('goes above when there is no room below', () => {
    expect(placeCard({ top: 640, left: 0, width: 1000, height: 30 }, size, view)).toEqual({ top: 468, left: 330 });
  });
  it('goes beside a tall part', () => {
    expect(placeCard({ top: 0, left: 0, width: 200, height: 700 }, size, view)).toEqual({ top: 270, left: 212 });
  });
  it('stays inside the window, also over a part that fills it', () => {
    expect(placeCard({ top: 30, left: 980, width: 20, height: 20 }, size, view).left).toBe(1000 - 340 - 12);
    const over = placeCard({ top: 0, left: 0, width: 1000, height: 700 }, size, view);
    expect(over.top + size.height).toBeLessThanOrEqual(700 - 12);
    expect(over.left).toBe(330);
  });
  it('is in the middle without a part', () => {
    expect(placeCard(null, size, view)).toEqual({ top: 270, left: 330 });
  });
  it('corrects a measured place for the interface zoom of the browser version', () => {
    // At 90% a card of 340 wide measures 306 on screen.
    const probe = (layout: number, onScreen: number) => ({ offsetWidth: layout, getBoundingClientRect: () => ({ width: onScreen }) }) as unknown as HTMLElement;
    expect(pageScale(probe(340, 306))).toBeCloseTo(0.9, 6);
    expect(pageScale(probe(340, 340))).toBe(1);
    // Nothing to measure on (no card yet, no layout): no correction.
    expect(pageScale(null)).toBe(1);
    expect(pageScale(probe(0, 0))).toBe(1);
    expect(pageBox({ top: 54, left: 900, width: 63, height: 59.4 }, 0.9)).toEqual({ top: 54 / 0.9, left: 900 / 0.9, width: 63 / 0.9, height: 59.4 / 0.9 });
  });
});

describe('the tour on screen', () => {
  it('walks only along the parts that are there, lights each one up and ends with Done', async () => {
    const fileTab = part('ribbon-tab file-tab', [0, 30, 60, 26]);
    part('ribbon-tabs', [0, 30, 1000, 26]);
    const onClose = vi.fn();
    await act(async () => root.render(<HelpTour onClose={onClose} />));
    await settle();

    // No title bar, no estimate: the ribbon and the closing step (which falls back to File).
    // No card announces the tour; it starts at the first part of the screen.
    expect(count()).toBe('Step 1 of 2');
    expect(title()).toBe('The ribbon');
    const hole = () => document.querySelector<HTMLElement>('.help-tour-hole')!;
    expect([hole().style.left, hole().style.top, hole().style.width, hole().style.height]).toEqual(['-4px', '26px', '1008px', '34px']);
    expect(document.querySelector('.help-tour-shade')).toBeNull();
    expect(card()!.querySelector('strong')?.textContent).toBe('File');
    expect(button('Back')).toBeUndefined();
    expect(document.activeElement).toBe(button('Next'));
    expect(document.querySelector('.help-tour')!.getAttribute('aria-modal')).toBe('true');

    await click('Next');
    expect(count()).toBe('Step 2 of 2');
    expect(title()).toBe('Help');
    expect(document.activeElement).toBe(button('Done'));
    await click('Back');
    expect(count()).toBe('Step 1 of 2');
    await click('Next');
    // The title bar is not there, so the closing step points at File instead.
    expect(fileTab.dataset.rect).toBe('[0,30,60,26]');
    expect([hole().style.left, hole().style.width]).toEqual(['-4px', '68px']);
    expect(button('Next')).toBeUndefined();
    expect(onClose).not.toHaveBeenCalled();
    await click('Done');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens the sample estimate when none is open, says so, and shows the estimate', async () => {
    part('ribbon-tabs', [0, 30, 1000, 26]);
    part('cost-grid', [200, 150, 800, 500]);
    part('grid-totals', [200, 626, 800, 24]);
    const onLoadSample = vi.fn(async () => { useAppStore.getState().addDocument({ id: 'tour-sample', items: [] }); });
    useAppStore.setState({ activeContentTab: 'rapport' });
    await act(async () => root.render(<HelpTour onClose={() => {}} onLoadSample={onLoadSample} />));
    await settle();
    expect(onLoadSample).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().activeContentTab).toBe('grid');
    expect(card()!.querySelector('.help-tour-note')?.textContent).toContain('sample estimate has been opened');
    expect(count()).toBe('Step 1 of 4'); // ribbon, estimate, total, hours
    expect(title()).toBe('The ribbon');
    await click('Next');
    expect(card()!.querySelector('.help-tour-note')).toBeNull();
  });

  it('leaves an open estimate alone: no sample, no note', async () => {
    part('ribbon-tabs', [0, 30, 1000, 26]);
    part('cost-grid', [200, 150, 800, 500]);
    useAppStore.getState().addDocument({ id: 'mine', items: [] });
    const onLoadSample = vi.fn(async () => {});
    await act(async () => root.render(<HelpTour onClose={() => {}} onLoadSample={onLoadSample} />));
    await settle();
    expect(onLoadSample).not.toHaveBeenCalled();
    expect(useAppStore.getState().documents).toHaveLength(1);
    expect(card()!.querySelector('.help-tour-note')).toBeNull();
  });

  it('shows the estimate during the tour and returns to the view you were in afterwards', async () => {
    part('ribbon-tabs', [0, 30, 1000, 26]);
    part('cost-grid', [200, 150, 800, 500]);
    useAppStore.getState().addDocument({ id: 'mine', items: [] });
    useAppStore.setState({ activeContentTab: 'rapport' });
    const onClose = vi.fn();
    await act(async () => root.render(<HelpTour onClose={onClose} />));
    await settle();
    expect(useAppStore.getState().activeContentTab).toBe('grid');
    await act(async () => card()!.querySelector<HTMLElement>('.help-tour-close')!.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().activeContentTab).toBe('rapport');
  });

  it('opens the view a step is about, points at its part once that is drawn, and ends where you were', async () => {
    part('ribbon-tabs', [0, 30, 1000, 26]);
    part('cost-grid', [200, 150, 800, 500]);
    useAppStore.getState().addDocument({ id: 'mine', items: [] });
    const onClose = vi.fn();
    await act(async () => root.render(<HelpTour onClose={onClose} />));
    await settle();
    expect(count()).toBe('Step 1 of 3'); // ribbon, estimate, hours
    await click('Next');
    expect(title()).toBe('The estimate');
    expect(useAppStore.getState().activeContentTab).toBe('grid');

    await click('Next');
    expect(title()).toBe('Hours & markups');
    expect(useAppStore.getState().activeContentTab).toBe('urenstaart');
    // The view is not drawn yet: the card waits in the middle, without a lit part.
    expect(document.querySelector('.help-tour-hole')).toBeNull();
    part('urenstaart-view', [200, 150, 800, 500]);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 320)); });
    const hole = () => document.querySelector<HTMLElement>('.help-tour-hole')!;
    expect([hole().style.left, hole().style.top, hole().style.width]).toEqual(['196px', '146px', '808px']);

    await click('Back');
    expect(title()).toBe('The estimate');
    expect(useAppStore.getState().activeContentTab).toBe('grid');
    await click('Next');
    expect(useAppStore.getState().activeContentTab).toBe('urenstaart');
    await click('Done');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().activeContentTab).toBe('grid');
  });

  it('Escape stops the tour and the arrow keys step through it', async () => {
    part('ribbon-tab file-tab', [0, 30, 60, 26]);
    part('ribbon-tabs', [0, 30, 1000, 26]);
    const onClose = vi.fn();
    await act(async () => root.render(<HelpTour onClose={onClose} />));
    await settle();
    const press = (key: string) => act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
    await press('ArrowRight');
    expect(count()).toBe('Step 2 of 2');
    await press('ArrowLeft');
    expect(count()).toBe('Step 1 of 2');
    await press('Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is started through a request the app shell listens to', () => {
    const handler = vi.fn();
    const stop = onTourRequest(handler);
    requestTour();
    stop();
    requestTour();
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
