import i18next from 'i18next';
import { uiText } from '@/i18n/uiText';
import type { RibbonTabId } from '@/components/ribbon/ribbonCommands';

/**
 * The tour of the help: a short walk along the ribbon, the views and the
 * estimate. Each step points at a part of the screen; the words are in
 * `tourTexts.ts`. `HelpTour` shows it, the help page and the app start it with
 * `requestTour()`.
 */
export interface TourStep {
  id: string;
  /** The part of the screen to point at; the first one that is on screen wins. No target: a card in the middle. */
  targets?: ReadonlyArray<(root: ParentNode) => Element | null | undefined>;
  /** Ribbon tab that must be open for the target to exist. */
  ribbonTab?: RibbonTabId;
}

const css = (selector: string) => (root: ParentNode) => root.querySelector(selector);
/** The ribbon group around a button of the button finder. */
const ribbonGroupOf = (helpId: string) => (root: ParentNode) =>
  root.querySelector(`[data-help-id="${helpId}"]`)?.closest('.ribbon-group');

/** A step whose target is not on screen (no title bar in a hosted app, no estimate open) is left out. */
export const TOUR_STEPS: readonly TourStep[] = [
  { id: 'intro' },
  { id: 'quick', targets: [css('.titlebar-quick-access')] },
  { id: 'file', targets: [css('.ribbon-tab.file-tab')] },
  { id: 'tabs', targets: [css('.ribbon-tabs')] },
  { id: 'rows', ribbonTab: 'home', targets: [ribbonGroupOf('home.chapter')] },
  { id: 'grid', targets: [css('.cost-grid')] },
  { id: 'total', targets: [css('.grid-totals')] },
  { id: 'nav', targets: [css('.workspace-nav')] },
  { id: 'help', targets: [css('.titlebar-help-btn'), css('.ribbon-tab.file-tab')] },
];

/**
 * Names the tour texts use, as the app shows them in the current UI language:
 * `{home}` in a text becomes the label of the Budget tab, and so on. This
 * keeps the tour in step with the screen, also when the text itself is English.
 */
export function tourLabels(): Record<string, string> {
  const ribbon = (key: string) => String(i18next.t(key, { ns: 'ribbon' }));
  const common = (key: string) => String(i18next.t(key, { ns: 'common' }));
  const help = (key: string) => String(i18next.t(key, { ns: 'help' }));
  return {
    file: ribbon('tabs.file'),
    home: ribbon('tabs.home'),
    chapter: ribbon('home.chapter'),
    item: ribbon('home.budgetPost'),
    line: ribbon('home.calculationRule'),
    save: common('save'),
    undo: common('undo'),
    redo: common('redo'),
    preferences: common('preferences'),
    hours: uiText('shell.hours', 'Hours & markups'),
    report: uiText('shell.report', 'Reports'),
    help: help('menu'),
    next: help('tourNext'),
  };
}

/** Fill the `{name}` places of a tour text; an unknown name stays as written. */
export function fillTourText(text: string, labels: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => labels[name] ?? whole);
}

const TOUR_EVENT = 'ocs:start-help-tour';

/** Start the tour from anywhere (the help page, a button); the app shell listens. */
export function requestTour(): void {
  window.dispatchEvent(new CustomEvent(TOUR_EVENT));
}

/** Subscribe to tour requests; returns the unsubscribe function. */
export function onTourRequest(handler: () => void): () => void {
  window.addEventListener(TOUR_EVENT, handler);
  return () => window.removeEventListener(TOUR_EVENT, handler);
}
