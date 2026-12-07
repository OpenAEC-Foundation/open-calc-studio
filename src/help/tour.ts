import i18next from 'i18next';
import { uiText } from '@/i18n/uiText';
import type { RibbonTabId } from '@/components/ribbon/ribbonCommands';
import type { ContentTab } from '@/state/slices/uiSlice';

/**
 * The tour of the help: a short walk along the ribbon, the estimate, the
 * hours and markups and the reports. Each step points at a part of the screen;
 * the words are in `tourTexts.ts`. `HelpTour` shows it; the welcome of a first
 * start and the help page start it with `requestTour()`.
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
 * The steps, in the order of the work: build the estimate, set hours and
 * markups, print a report. A step whose part is not there (no title bar in a
 * hosted app, no estimate open) is left out by `HelpTour`.
 *
 * Only the desktop app can draw a report on screen; the browser version shows
 * a notice there. So in the browser the tour points at the report buttons
 * without opening the Reports view, and has no step for the preview.
 */
export function tourSteps(desktop: boolean): TourStep[] {
  const steps: TourStep[] = [
    { id: 'intro' },
    { id: 'file', targets: [css('.ribbon-tab.file-tab')] },
    { id: 'tabs', targets: [css('.ribbon-tabs')] },
    { id: 'rows', ribbonTab: 'home', view: 'grid', targets: [ribbonGroupOf('home.chapter')] },
    { id: 'grid', view: 'grid', targets: [css('.cost-grid')] },
    { id: 'total', view: 'grid', targets: [css('.grid-totals')] },
    { id: 'nav', targets: [css('.workspace-nav')] },
    { id: 'hours', view: 'urenstaart', targets: [css('.urenstaart-view .wpcalc-fullscreen-panel:nth-child(1)'), css('.urenstaart-view')] },
    { id: 'markups', view: 'urenstaart', targets: [css('.urenstaart-view .wpcalc-fullscreen-panel:nth-child(2)'), css('.urenstaart-view')] },
    { id: 'reports', ribbonTab: 'rapportage', view: desktop ? 'rapport' : undefined, targets: [css('.ribbon-content-wrapper')] },
  ];
  if (desktop) steps.push({ id: 'preview', view: 'rapport', targets: [css('.report-preview')] });
  steps.push(
    { id: 'quick', targets: [css('.titlebar-quick-access')] },
    { id: 'help', targets: [css('.titlebar-help-btn'), css('.ribbon-tab.file-tab')] },
  );
  return steps;
}

/** Every step the tour can have (the desktop app shows them all). */
export const TOUR_STEPS: readonly TourStep[] = tourSteps(true);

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
    hoursOverview: common('wpcalc.hoursOverview'),
    markups: common('wpcalc.tailCosts'),
    reportsTab: ribbon('tabs.rapportage'),
    print: ribbon('rapportage.print'),
    pdfExport: ribbon('rapportage.pdfExport'),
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
