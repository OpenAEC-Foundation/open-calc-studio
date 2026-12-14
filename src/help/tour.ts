import i18next from 'i18next';
import { uiText } from '@/i18n/uiText';
import type { RibbonTabId } from '@/components/ribbon/ribbonCommands';
import type { ContentTab } from '@/state/slices/uiSlice';

/**
 * The tour of the help: a short walk along the screen that says where
 * everything is. Each step points at one part; the words are in
 * `tourTexts.ts`. `HelpTour` shows it; the welcome of a first start and the
 * help page start it with `requestTour()`.
 */
export interface TourStep {
  id: string;
  /** The part of the screen to point at; the first one that is on screen wins. No target: a card in the middle. */
  targets?: ReadonlyArray<(root: ParentNode) => Element | null | undefined>;
  /** Ribbon tab that must be open for the target to exist. */
  ribbonTab?: RibbonTabId;
  /** View the step is about; the tour opens it. Such a step needs an open estimate. */
  view?: ContentTab;
}

const css = (selector: string) => (root: ParentNode) => root.querySelector(selector);
/** The ribbon group around a button of the button finder. */
const ribbonGroupOf = (helpId: string) => (root: ParentNode) =>
  root.querySelector(`[data-help-id="${helpId}"]`)?.closest('.ribbon-group');

/**
 * The steps, from the top of the screen down and then along the views. There
 * is no card that announces the tour: the welcome and the help page already
 * say what it is, so the first card points at the screen at once. A step
 * whose part is not there (no title bar in a hosted app, no estimate open) is
 * left out by `HelpTour`. Each step points at a whole part of the screen, not
 * at something inside it, so the tour keeps working when a view is redesigned.
 *
 * Only the desktop app can draw a report on screen; the browser version shows
 * a notice there. So the desktop app opens the Reports view behind the card,
 * and the browser leaves the view as it is and only shows the report buttons.
 */
export function tourSteps(desktop: boolean): TourStep[] {
  return [
    { id: 'tabs', targets: [css('.ribbon-tabs')] },
    { id: 'rows', ribbonTab: 'home', view: 'grid', targets: [ribbonGroupOf('home.chapter')] },
    { id: 'grid', view: 'grid', targets: [css('.cost-grid')] },
    { id: 'total', view: 'grid', targets: [css('.grid-totals')] },
    { id: 'nav', targets: [css('.workspace-nav')] },
    { id: 'hours', view: 'urenstaart', targets: [css('.urenstaart-view')] },
    { id: 'reports', ribbonTab: 'rapportage', view: desktop ? 'rapport' : undefined, targets: [css('.ribbon-content-wrapper')] },
    { id: 'help', targets: [css('.titlebar-help-btn'), css('.ribbon-tab.file-tab')] },
  ];
}

/** The steps of the tour, as the desktop app has them. */
export const TOUR_STEPS: readonly TourStep[] = tourSteps(true);

/**
 * Names the tour texts use, as the app shows them in the current UI language:
 * `{home}` in a text becomes the label of the Budget tab, and so on. This
 * keeps the tour in step with the screen, also when the text itself is English.
 */
export function tourLabels(): Record<string, string> {
  const ribbon = (key: string) => String(i18next.t(key, { ns: 'ribbon' }));
  const help = (key: string) => String(i18next.t(key, { ns: 'help' }));
  return {
    file: ribbon('tabs.file'),
    home: ribbon('tabs.home'),
    chapter: ribbon('home.chapter'),
    item: ribbon('home.budgetPost'),
    line: ribbon('home.calculationRule'),
    hours: uiText('shell.hours', 'Hours & markups'),
    report: uiText('shell.report', 'Reports'),
    reportsTab: ribbon('tabs.rapportage'),
    help: help('menu'),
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
