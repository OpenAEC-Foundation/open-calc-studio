import i18next from 'i18next';
import { useAppStore } from '@/state/appStore';
import { uiText } from '@/i18n/uiText';
import { countryHasProjectDocuments } from '@/services/report/projectDocumentViews';

/**
 * Every control of the ribbon that the help search can find (issue #148).
 *
 * Each control carries its id as `data-help-id`: `RibbonButton` requires a
 * `helpId`, other controls spread `helpProps(id)`. Both only accept ids from
 * this list, so a typo does not compile, and `helpCommands.test.tsx` renders
 * every tab and fails when a control has no id, an entry has no control, or
 * the label or group here differs from what the ribbon shows.
 */

/** All tabs in screen order. */
export const RIBBON_TABS = ['home', 'offerte', 'rapportage', 'spreadsheet', 'tekstopmaak'] as const;
export type RibbonTabId = (typeof RIBBON_TABS)[number];
/** Contextual: only shows while the cursor is on a text or blank line. */
export const CONTEXT_TABS: readonly RibbonTabId[] = ['tekstopmaak'];
export const EXPERIMENTAL_TABS: readonly RibbonTabId[] = ['offerte'];

/** Read at call time, so tests can switch it with `vi.stubEnv`. */
export function experimentalTabsHidden(): boolean {
  return import.meta.env.VITE_HIDE_EXPERIMENTAL === 'true';
}

export function isRibbonTab(value: unknown): value is RibbonTabId {
  return (RIBBON_TABS as readonly unknown[]).includes(value);
}

type Text = () => string;
/** A shortcut as keys: `mod` is Ctrl, or ⌘ on a Mac. */
type Shortcut = readonly string[];

export interface RibbonCommandDef {
  tab: RibbonTabId;
  group: Text;
  label: Text;
  shortcut?: Shortcut;
  /** Extra search words in the UI language (e.g. the choices of a drop-down). */
  keywords?: () => string[];
  /** False when the control is not drawn right now; it is then not offered. */
  available?: () => boolean;
}

const r = (key: string, defaultValue?: string): Text => () =>
  String(i18next.t(key, { ns: 'ribbon', ...(defaultValue ? { defaultValue } : {}) }));
const literal = (text: string): Text => () => text;
const words = (...keys: string[]) => () => keys.map((key) => r(key)().toLowerCase());

const home = (group: Text, label: Text, extra: Partial<RibbonCommandDef> = {}): RibbonCommandDef => ({ tab: 'home', group, label, ...extra });
const reports = (group: Text, label: Text, extra: Partial<RibbonCommandDef> = {}): RibbonCommandDef => ({ tab: 'rapportage', group, label, ...extra });
const sheet = (group: Text, label: Text, extra: Partial<RibbonCommandDef> = {}): RibbonCommandDef => ({ tab: 'spreadsheet', group, label, ...extra });
const quote = (group: Text, label: Text): RibbonCommandDef => ({ tab: 'offerte', group, label });
const text = (group: Text, label: Text): RibbonCommandDef => ({ tab: 'tekstopmaak', group, label });

const rows = r('home.rows');
const clipboard = r('home.clipboard');
const prices: Text = () => uiText('pricing.title', 'Prices');
const history = r('home.history');
const homeDisplay = r('home.display');
const changes = r('home.changesGroup');
const project = r('home.projectGroup');
const helpGroup = r('home.helpGroup');
const reporting = r('rapportage.reporting');
const execution: Text = () => uiText('shell.execution', 'Execution');
const reportDisplay = r('rapportage.display');
const sheets = r('spreadsheet.sheets');
const sheetFormat = r('spreadsheet.format');
const sheetNumber = r('spreadsheet.number');
const quoteType = r('offerte.type');
const quoteSections = r('offerte.sections');
const quoteDocument = r('offerte.document');
const quoteVersion = r('offerte.version');
const quoteExport = r('offerte.export');
const textStyle = r('tekstopmaak.textStyle');
const textSize = r('tekstopmaak.size');
const textAlign = r('tekstopmaak.alignment');

export const RIBBON_COMMANDS = {
  // Budget
  'home.chapter': home(rows, r('home.chapter')),
  'home.budgetPost': home(rows, r('home.budgetPost')),
  'home.monitorPost': home(rows, r('home.monitorPost')),
  'home.calculationRule': home(rows, r('home.calculationRule'), { shortcut: ['mod', 'Enter'] }),
  'home.textLine': home(rows, r('home.textLine')),
  'home.blankLine': home(rows, r('home.blankLine')),
  'home.addRegelDirect': home(rows, r('home.addRegelDirect'), { shortcut: ['mod', 'Enter'] }),
  'home.measurementLine': home(rows, r('home.measurementLine')),
  // No shortcut: in the grid the Delete key empties cells, it does not remove rows.
  'home.deleteRow': home(rows, r('budget.deleteRow')),
  'home.paste': home(clipboard, r('home.paste'), { shortcut: ['mod', 'V'] }),
  'home.cut': home(clipboard, r('home.cut'), { shortcut: ['mod', 'X'] }),
  'home.copy': home(clipboard, r('home.copy'), { shortcut: ['mod', 'C'] }),
  'home.priceLibrary': home(prices, () => uiText('pricing.library', 'Price library')),
  'home.costRecipe': home(prices, r('home.costRecipe')),
  'home.pricesPct': home(prices, r('home.pricesPct')),
  'home.resourcePrices': home(prices, r('home.resourcePrices')),
  'home.undo': home(history, r('home.undo'), { shortcut: ['mod', 'Z'] }),
  'home.undoList': home(history, r('home.undoMultipleTitle')),
  'home.redo': home(history, r('home.redo'), { shortcut: ['mod', 'Y'] }),
  'home.viewUi1': home(homeDisplay, r('home.viewUi1')),
  'home.viewUi2': home(homeDisplay, r('home.viewUi2')),
  'home.viewUi3': home(homeDisplay, r('home.viewUi3', 'UI-3')),
  'home.quantity': home(homeDisplay, r('home.quantity')),
  'home.resourceType': home(homeDisplay, r('home.resourceType')),
  'home.collapse': home(homeDisplay, r('home.collapse'), { keywords: words('home.expandAll', 'home.collapseTo') }),
  'home.trackChanges': home(changes, r('home.trackChanges')),
  'home.clearMarks': home(changes, r('home.clearMarks')),
  'home.wholeRow': home(changes, r('home.wholeRow')),
  'home.cellOnly': home(changes, r('home.cellOnly')),
  'home.projectData': home(project, r('home.projectData')),
  'home.variants': home(project, r('home.variants')),
  'home.optionSet': home(project, r('home.optionSet')),
  'home.tutorials': home(helpGroup, r('home.tutorials')),
  'home.updateExcel': home(r('home.excelGroup'), r('home.updateExcel'), {
    available: () => useAppStore.getState().items.some((item) => !!item.excelLink),
  }),

  // Reports
  'reports.werkbeschrijving': reports(reporting, r('rapportage.viewWerkbeschrijving')),
  'reports.hoofdaanneming': reports(reporting, r('rapportage.viewHoofdaanneming')),
  'reports.onderaanneming': reports(reporting, r('rapportage.viewOnderaanneming')),
  'reports.inschrijfstaat': reports(reporting, r('rapportage.viewInschrijfstaat')),
  'reports.nacalculatie': reports(reporting, r('rapportage.viewNacalculatie')),
  'reports.bouw1': reports(reporting, r('rapportage.viewBouw1')),
  'reports.ibis': reports(reporting, r('rapportage.viewBouw2')),
  'reports.directie': reports(reporting, r('rapportage.viewDirectie')),
  'reports.afmetingenstaat': reports(reporting, r('rapportage.viewAfmetingenstaat')),
  'reports.standvanhetwerk': reports(execution, r('rapportage.viewStandVanHetWerk')),
  'reports.termijnstaat': reports(execution, r('rapportage.viewTermijnstaat')),
  // De overzichten (#291) zijn er in elk land, de Spaanse documenten (#161) alleen bij Spanje en Mexico.
  'reports.projectDocuments': reports(r('rapportage.projectGroup'), r('rapportage.projectDocuments'), {
    keywords: () => words('rapportage.docListadoRecursos', 'rapportage.docLargestItems', 'rapportage.docChapterCosts',
      ...(countryHasProjectDocuments(useAppStore.getState().schedule?.country)
        ? ['rapportage.docPresupuestoMediciones', 'rapportage.docCuadroPrecios1', 'rapportage.docCuadroPrecios2'] : []))(),
  }),
  'reports.properties': reports(reportDisplay, r('rapportage.properties')),
  'reports.pageA4': reports(reportDisplay, literal('A4')),
  'reports.pageA3': reports(reportDisplay, literal('A3')),
  'reports.pageLetter': reports(reportDisplay, literal('Letter')),
  'reports.pageTabloid': reports(reportDisplay, literal('Tabloid')),
  'reports.portrait': reports(reportDisplay, r('rapportage.portrait')),
  'reports.landscape': reports(reportDisplay, r('rapportage.landscape')),
  'reports.logos': reports(reportDisplay, r('rapportage.logos')),
  'reports.print': reports(r('rapportage.printing'), r('rapportage.print'), { shortcut: ['mod', 'P'] }),
  'reports.pdfExport': reports(r('rapportage.export'), r('rapportage.pdfExport')),
  'reports.excelExport': reports(r('rapportage.export'), literal('Excel'), { keywords: words('rapportage.excelExport') }),
  'reports.ifcExport': reports(r('rapportage.export'), literal('IFC'), { keywords: words('rapportage.ifcExport') }),
  'reports.htmlExport': reports(r('rapportage.export'), literal('HTML'), { keywords: words('rapportage.htmlExport') }),

  // Spreadsheet
  'sheet.new': sheet(sheets, r('spreadsheet.newSheet')),
  'sheet.delete': sheet(sheets, r('spreadsheet.deleteSheet')),
  'sheet.choose': sheet(sheets, sheets, { available: () => useAppStore.getState().subSheets.length > 0 }),
  'sheet.bold': sheet(sheetFormat, r('spreadsheet.bold')),
  'sheet.italic': sheet(sheetFormat, r('spreadsheet.italic')),
  'sheet.alignLeft': sheet(sheetFormat, r('spreadsheet.alignLeft')),
  'sheet.alignCenter': sheet(sheetFormat, r('spreadsheet.alignCenter')),
  'sheet.alignRight': sheet(sheetFormat, r('spreadsheet.alignRight')),
  'sheet.numberFormat': sheet(sheetNumber, sheetNumber, {
    keywords: words('spreadsheet.formatAuto', 'spreadsheet.formatNumber', 'spreadsheet.formatPercentage', 'spreadsheet.formatText'),
  }),
  'sheet.decimalUp': sheet(sheetNumber, r('spreadsheet.decimalUp')),
  'sheet.decimalDown': sheet(sheetNumber, r('spreadsheet.decimalDown')),
  'sheet.textSize': sheet(r('spreadsheet.textSize'), r('spreadsheet.textSize')),

  // Quotation (experimental)
  'quote.particulier': quote(quoteType, r('offerte.particulier')),
  'quote.raw': quote(quoteType, r('offerte.raw')),
  'quote.eenvoudig': quote(quoteType, r('offerte.eenvoudig')),
  'quote.technisch': quote(quoteSections, r('offerte.technisch')),
  'quote.opties': quote(quoteSections, r('offerte.opties')),
  'quote.vrij': quote(quoteSections, r('offerte.vrij')),
  'quote.meerwerk': quote(quoteSections, r('offerte.meerwerk')),
  'quote.remove': quote(quoteSections, r('offerte.remove')),
  'quote.gegevens': quote(quoteDocument, r('offerte.gegevens')),
  'quote.termijnen': quote(quoteDocument, r('offerte.termijnen')),
  'quote.garanties': quote(quoteDocument, r('offerte.garanties')),
  'quote.send': quote(quoteVersion, r('offerte.send')),
  'quote.concept': quote(quoteVersion, r('offerte.concept')),
  'quote.template': quote(r('offerte.templateGroup'), () => r('offerte.applyTemplate')().replace(/\s*(\.\.\.|…)\s*$/, '')),
  'quote.pdf': quote(quoteExport, r('offerte.pdfQuotation')),
  'quote.print': quote(quoteExport, r('offerte.printBtn')),

  // Text formatting (contextual)
  'text.bold': text(textStyle, r('tekstopmaak.bold')),
  'text.italic': text(textStyle, r('tekstopmaak.italic')),
  'text.underline': text(textStyle, r('tekstopmaak.underline')),
  'text.larger': text(textSize, r('tekstopmaak.larger')),
  'text.smaller': text(textSize, r('tekstopmaak.smaller')),
  'text.alignLeft': text(textAlign, r('tekstopmaak.alignLeft')),
  'text.alignCenter': text(textAlign, r('tekstopmaak.alignCenter')),
  'text.alignRight': text(textAlign, r('tekstopmaak.alignRight')),
  'text.clearFormat': text(r('tekstopmaak.restore'), r('tekstopmaak.clearFormat')),
} satisfies Record<string, RibbonCommandDef>;

export type RibbonCommandId = keyof typeof RIBBON_COMMANDS;

export function ribbonCommand(id: string): RibbonCommandDef | undefined {
  return Object.prototype.hasOwnProperty.call(RIBBON_COMMANDS, id)
    ? (RIBBON_COMMANDS as Record<string, RibbonCommandDef>)[id]
    : undefined;
}

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.userAgent);

/** The shortcut of a command as the user reads it (`Ctrl+V`, or `⌘V` on a Mac), if it has one. */
export function shortcutText(id: string): string | undefined {
  const keys = ribbonCommand(id)?.shortcut;
  if (!keys) return undefined;
  const mac = isMac();
  const names: Record<string, [string, string]> = { mod: ['Ctrl', '⌘'], Enter: ['Enter', '↩'] };
  return keys.map((key) => names[key]?.[mac ? 1 : 0] ?? key).join(mac ? '' : '+');
}

/** Attributes for a ribbon control that is not a `RibbonButton`. */
export function helpProps(id: RibbonCommandId): { 'data-help-id': RibbonCommandId } {
  return { 'data-help-id': id };
}

/** Same for a drop-down, which has no visible name of its own: it also gets one for screen readers. */
export function selectHelpProps(id: RibbonCommandId): { 'data-help-id': RibbonCommandId; 'aria-label': string } {
  return { 'data-help-id': id, 'aria-label': RIBBON_COMMANDS[id].label() };
}

/** Ask the ribbon to switch to a tab (also the contextual text tab); see `Ribbon.tsx`. */
export const SHOW_RIBBON_TAB_EVENT = 'ocs:help-show-ribbon-tab';

export function requestRibbonTab(tab: RibbonTabId): void {
  window.dispatchEvent(new CustomEvent<{ tab: RibbonTabId }>(SHOW_RIBBON_TAB_EVENT, { detail: { tab } }));
}
