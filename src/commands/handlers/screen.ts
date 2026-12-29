/** Reports, what is on the screen, layouts of the screen and settings. */
import { builtinWorkspaceLayouts } from '@/state/slices/workspaceSlice';
import type { ContentTab, GridView, PageOrientation, PageSize, ReportView } from '@/state/slices/uiSlice';
import type { AppSettings } from '@/utils/settings';
import { isTauriEnvironment } from '@/services/file/nativeFileService';
import { byId, checkPath, desktop, fail, store, type Handlers } from './common';

/** The reports, by the names of the commands. The quotation comes with its own commands. */
export const REPORT = {
  bouw1: 'bouw1', ibis: 'ibis', clientBudget: 'directie', workDescription: 'werkbeschrijving', mainContract: 'hoofdaanneming', subcontract: 'onderaanneming',
  tenderSchedule: 'inschrijfstaat', postCalculation: 'nacalculatie', measurementSheet: 'afmetingenstaat',
  mediciones: 'mediciones', presupuestoMediciones: 'presupuestoMediciones', presupuesto: 'presupuesto', resumen: 'resumen',
  cuadroPrecios1: 'cuadroPrecios1', cuadroPrecios2: 'cuadroPrecios2', justificacionPrecios: 'justificacionPrecios', listadoRecursos: 'listadoRecursos',
  orderList: 'orderList', largestItems: 'largestItems', chapterCosts: 'chapterCosts',
} as const satisfies Record<string, ReportView>;
type Report = keyof typeof REPORT;

export const TAB = { grid: 'grid', hoursAndMarkups: 'urenstaart', review: 'review', report: 'rapport', drawings: 'pdf', model: 'viewer3d' } as const satisfies Record<string, ContentTab>;
const GRID = { ui1: 'st', ui2: 'wpcalc', simple: 'simple' } as const satisfies Record<string, GridView>;

type On = { on: boolean };

/** Go to a part of the app, as the buttons on the left do: an open spreadsheet closes. */
function open(tab: ContentTab): void {
  if (!store().activeDocumentId) fail('no estimate is open. file.new opens one.');
  store().setActiveSubSheet(null);
  store().setActiveContentTab(tab);
}

/** The windows that a command opens and closes. */
const DIALOGS = ['priceUpdates', 'revisions', 'costRecipe', 'resourcePrices'] as const;

function ownLayout(id: string) {
  return byId(store().settings.workspaceLayouts, id, 'layout of your own', 'workspace.listLayouts');
}

interface SettingValues {
  language?: string; reportLanguage?: string; numberNotation?: AppSettings['numberFormat']; showSumBar?: boolean; expandGridTotals?: boolean;
}

function settingsNow(): Required<SettingValues> {
  const { settings } = store();
  return {
    language: settings.locale, reportLanguage: settings.reportLocale, numberNotation: settings.numberFormat,
    showSumBar: settings.showSumBar, expandGridTotals: !!settings.gridTotalsExpanded,
  };
}

export const screenHandlers: Handlers = {
  'report.show': ({ report }: { report: Report }) => {
    open('rapport');
    store().setReportView(REPORT[report]);
    return isTauriEnvironment() ? undefined : { note: 'Only the desktop app draws the report. Here the person can print it with File > Print.' };
  },
  'report.savePdf': async ({ path, report, pageSize, pageOrientation, overwrite }: { path: string; report?: Report; pageSize?: PageSize; pageOrientation?: PageOrientation; overwrite?: boolean }) => {
    if (!isTauriEnvironment()) fail('only in the desktop app.');
    if (!/\.pdf$/i.test(path)) fail('path has to end in .pdf.');
    if (!report && store().activeContentTab === 'offerte') fail('the quotation is on the screen, and it has no command yet. Give report.');
    const reportView = report ? REPORT[report] : store().reportView;
    await checkPath(path, overwrite);
    const { outputPath } = await desktop<{ outputPath: string }>('export.pdf', { outputPath: path, reportView, pageSize, pageOrientation });
    if (reportView !== 'orderList') return { path: outputPath };
    const { reportOrderPrices, reportOrderSupplier } = store();
    return { path: outputPath, note: `${reportOrderPrices ? 'With' : 'Without'} prices, for ${reportOrderSupplier === null ? 'all suppliers' : 'the supplier chosen on the screen'}.` };
  },
  'report.setPage': ({ pageSize, pageOrientation }: { pageSize?: PageSize; pageOrientation?: PageOrientation }) => {
    if (!pageSize && !pageOrientation) fail('give pageSize, pageOrientation or both.');
    if (pageSize) store().setPageSize(pageSize);
    if (pageOrientation) store().setPageOrientation(pageOrientation);
  },
  'report.setQuantities': ({ on }: On) => { if (store().reportShowQuantities !== on) store().toggleReportShowQuantities(); },

  'view.showTab': ({ tab }: { tab: keyof typeof TAB }) => open(TAB[tab]),
  'view.setGrid': ({ grid }: { grid: keyof typeof GRID }) => store().setGridView(GRID[grid]),
  'view.setPanel': ({ panel, on }: On & { panel: 'project' | 'properties' }) => {
    if (panel === 'project') { if (store().showSchedulePanel !== on) store().toggleSchedulePanel(); }
    else if (store().showPropertiesPanel !== on) store().togglePropertiesPanel();
  },
  'view.setGridZoom': ({ zoom }: { zoom: number }) => store().setGridZoom(zoom),
  'view.setZoom': ({ zoom }: { zoom: number }) => { store().setUiZoom(zoom); return { zoom: store().uiZoom }; },
  'view.zoomIn': () => { store().stepUiZoom(1); return { zoom: store().uiZoom }; },
  'view.zoomOut': () => { store().stepUiZoom(-1); return { zoom: store().uiZoom }; },
  'view.openDialog': ({ dialog }: { dialog: typeof DIALOGS[number] }) => {
    const { activeDocumentId, activeDialog } = store();
    if (!activeDocumentId) fail('no estimate is open. file.new opens one.');
    if (activeDialog && activeDialog !== dialog) fail(`the window ${activeDialog} is open. The person has to close it first.`);
    store().openDialog(dialog);
  },
  'view.closeDialog': () => {
    const { activeDialog } = store();
    if (!activeDialog) return;
    if (!(DIALOGS as readonly string[]).includes(activeDialog)) fail(`the window ${activeDialog} is for the person to close.`);
    store().closeDialog();
  },

  'workspace.listLayouts': () => {
    const names = (layouts: { id: string; name: string }[]) => layouts.map(({ id, name }) => ({ id, name }));
    return { activeId: store().activeWorkspaceLayoutId, builtIn: names(builtinWorkspaceLayouts()), own: names(store().settings.workspaceLayouts ?? []) };
  },
  'workspace.applyLayout': ({ id }: { id: string }) => {
    byId([...builtinWorkspaceLayouts(), ...(store().settings.workspaceLayouts ?? [])], id, 'layout', 'workspace.listLayouts');
    store().applyWorkspaceLayout(id);
  },
  'workspace.saveLayout': ({ name, id }: { name: string; id?: string }) => {
    if (id !== undefined) ownLayout(id);
    return { id: store().saveWorkspaceLayout(name, id) };
  },
  'workspace.removeLayout': ({ id }: { id: string }) => { ownLayout(id); store().deleteWorkspaceLayout(id); },
  'workspace.openSecondScreen': async () => { await desktop('workspace.openSecondScreen'); },

  'settings.get': () => settingsNow(),
  'settings.set': async ({ values }: { values: SettingValues }) => {
    const { LANGUAGES, changeLanguage } = await import('@/i18n/config');
    const codes = LANGUAGES.map(({ code }) => code);
    for (const key of ['language', 'reportLanguage'] as const) {
      const code = values[key];
      if (code !== undefined && !codes.includes(code)) fail(`values.${key} is one of ${codes.join(', ')}.`);
    }
    const next: Partial<AppSettings> = {
      locale: values.language, reportLocale: values.reportLanguage, numberFormat: values.numberNotation,
      showSumBar: values.showSumBar, gridTotalsExpanded: values.expandGridTotals,
    };
    store().updateSettings(Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined)) as Partial<AppSettings>);
    if (values.language !== undefined) await changeLanguage(values.language);
    return settingsNow();
  },
};
