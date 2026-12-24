import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18next from '@/i18n/config';
import { findCommand } from '@/commands/list';
import { REPORT } from '@/commands/handlers/screen';
import { localStore } from '@/utils/browserStorage';
import { defaultSettings } from '@/utils/settings';
import { freshEstimate, modified, refused, run, store } from './commandsHelper';

const files = vi.hoisted(() => ({ existing: [] as string[], invoke: vi.fn(async (_command: string, _args: Record<string, unknown>) => undefined as unknown) }));
vi.mock('@/utils/store', () => ({ storeGet: async () => null, storeSet: async () => {}, storeDelete: async () => {} }));
vi.mock('@tauri-apps/plugin-fs', () => ({ exists: async (path: string) => files.existing.includes(path) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: files.invoke }));

beforeEach(async () => {
  await i18next.changeLanguage('en');
  freshEstimate();
  store().updateSettings({ ...defaultSettings, workspaceLayouts: undefined, gridTotalsExpanded: undefined });
  store().setActiveSubSheet(null);
  store().setActiveContentTab('grid');
  store().setReportView('bouw1');
  store().closeDialog();
});
afterEach(() => { delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__; files.existing = []; files.invoke.mockClear(); });

describe('reports', () => {
  it('knows every report of the list', () => {
    expect(findCommand('report.show').params.properties!.report.enum).toEqual(expect.arrayContaining(Object.keys(REPORT)));
    expect(findCommand('report.show').params.properties!.report.enum).toHaveLength(Object.keys(REPORT).length);
  });

  it('shows a report, and closes an open spreadsheet', async () => {
    store().addSubSheet('Sheet');
    expect((await run('report.show', { report: 'clientBudget' })).note).toContain('File > Print');
    expect(store()).toMatchObject({ reportView: 'directie', activeContentTab: 'rapport', activeSubSheetId: null });
  });

  it('sets the paper and keeps the size for the next start', async () => {
    await run('report.setPage', { pageSize: 'A3', pageOrientation: 'portrait' });
    expect(store()).toMatchObject({ pageSize: 'A3', pageOrientation: 'portrait' });
    expect(store().settings.reportPageSize).toBe('A3');
    expect(await refused('report.setPage')).toContain('give pageSize, pageOrientation or both');
  });

  it('saves what is on the screen as PDF, and only over a file when asked', async () => {
    expect(await refused('report.savePdf', { path: 'C:/out/a.pdf' })).toContain('desktop app');
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    expect(await run('report.show', { report: 'mainContract' })).toBeNull();
    expect(await run('report.savePdf', { path: 'C:/out/a.pdf', pageSize: 'A3' })).toEqual({ path: 'C:/out/a.pdf' });
    expect(files.invoke).toHaveBeenCalledWith('generate_pdf_report', { outputPath: 'C:/out/a.pdf', request: expect.objectContaining({ reportView: 'hoofdaanneming', pageSize: 'A3' }) });
    expect(modified()).toBe(false);

    files.existing = ['C:/out/a.pdf'];
    files.invoke.mockClear();
    expect(await refused('report.savePdf', { path: 'C:/out/a.pdf' })).toContain('overwrite: true');
    expect(await refused('report.savePdf', { path: 'C:/out/a.doc' })).toContain('.pdf');
    expect(await refused('report.savePdf', { path: 'b.pdf' })).toContain('full path');
    store().setActiveContentTab('offerte');
    expect(await refused('report.savePdf', { path: 'C:/out/b.pdf' })).toContain('Give report');
    store().setActiveContentTab('rapport');
    expect(files.invoke).not.toHaveBeenCalled();
    await run('report.savePdf', { path: 'C:/out/a.pdf', overwrite: true });
    expect(files.invoke).toHaveBeenCalledTimes(1);
  });
});

describe('the screen', () => {
  it('goes to a part of the app', async () => {
    store().addSubSheet('Sheet');
    await run('view.showTab', { tab: 'hoursAndMarkups' });
    expect(store()).toMatchObject({ activeContentTab: 'urenstaart', activeSubSheetId: null });
    for (const [tab, kept] of [['drawings', 'pdf'], ['model', 'viewer3d'], ['report', 'rapport'], ['review', 'review'], ['grid', 'grid']]) {
      await run('view.showTab', { tab });
      expect(store().activeContentTab).toBe(kept);
    }
  });

  it('turns parts on and off by what is asked, not by turning them around', async () => {
    const parts = [['view.setPanel', { panel: 'project' }, 'showSchedulePanel'], ['view.setPanel', { panel: 'properties' }, 'showPropertiesPanel'],
      ['report.setQuantities', {}, 'reportShowQuantities']] as const;
    for (const [id, params, key] of parts) {
      for (const on of [true, true, false, false, true]) {
        await run(id, { ...params, on });
        expect(store()[key], `${key} ${on}`).toBe(on);
      }
    }
    expect(localStore.getItem('ocs-properties-open')).toBe('1');
    expect(modified()).toBe(false);
    expect(store().canUndo()).toBe(false);
  });

  it('chooses the grid, zooms and opens windows', async () => {
    for (const [grid, kept] of [['ui1', 'st'], ['simple', 'simple'], ['ui2', 'wpcalc']]) {
      await run('view.setGrid', { grid });
      expect(store().gridView).toBe(kept);
    }
    await run('view.setGridZoom', { zoom: 120 });
    expect(store().gridZoom).toBe(120);
    expect(await run('view.setZoom', { zoom: 100 })).toEqual({ zoom: 100 });
    expect(await run('view.zoomIn')).toEqual({ zoom: 110 });
    expect(await run('view.zoomOut')).toEqual({ zoom: 100 });
    await run('view.openDialog', { dialog: 'revisions' });
    expect(store().activeDialog).toBe('revisions');
    expect(await refused('view.openDialog', { dialog: 'costRecipe' })).toContain('revisions is open');
    await run('view.closeDialog');
    expect(store().activeDialog).toBeNull();
    store().openDialog('settings');
    expect(await refused('view.closeDialog')).toContain('for the person');
    expect(store().activeDialog).toBe('settings');
  });

  it('needs an estimate to go anywhere', async () => {
    store().removeDocument(store().activeDocumentId!);
    await expect(run('view.showTab', { tab: 'review' })).rejects.toThrow('no estimate is open');
    await expect(run('view.openDialog', { dialog: 'costRecipe' })).rejects.toThrow('no estimate is open');
  });
});

describe('layouts', () => {
  it('keeps, uses, replaces and removes a layout', async () => {
    await run('view.setGrid', { grid: 'simple' });
    const { id } = await run('workspace.saveLayout', { name: 'Mine' });
    await run('workspace.applyLayout', { id: 'measure' });
    // A built-in layout leaves the grid alone (#279); your own brings its grid back.
    expect(store()).toMatchObject({ activeContentTab: 'pdf', gridView: 'simple' });
    await run('view.setGrid', { grid: 'ui1' });
    await run('workspace.applyLayout', { id });
    expect(store()).toMatchObject({ activeContentTab: 'grid', gridView: 'simple' });
    expect(await run('workspace.saveLayout', { name: 'Yours', id })).toEqual({ id });
    const { activeId, builtIn, own } = await run('workspace.listLayouts');
    expect({ activeId, own }).toEqual({ activeId: id, own: [{ id, name: 'Yours' }] });
    expect(builtIn.map((layout: { id: string }) => layout.id)).toEqual(['measure', 'estimate', 'review']);
    await run('workspace.removeLayout', { id });
    expect((await run('workspace.listLayouts')).own).toEqual([]);
    expect(modified()).toBe(false);
  });

  it('refuses a layout that is not there or not your own', async () => {
    expect(await refused('workspace.applyLayout', { id: 'nope' })).toContain('workspace.listLayouts has the ids');
    expect(await refused('workspace.removeLayout', { id: 'measure' })).toContain('layout of your own measure');
    expect(await refused('workspace.saveLayout', { name: 'x', id: 'estimate' })).toContain('layout of your own estimate');
  });
});

describe('settings', () => {
  it('changes only what is given and says what it is now', async () => {
    const result = await run('settings.set', { values: { language: 'nl', numberNotation: 'en-US', expandGridTotals: true, showSumBar: true } });
    expect(i18next.language).toBe('nl');
    expect(store().settings).toMatchObject({ locale: 'nl', numberFormat: 'en-US', gridTotalsExpanded: true, showSumBar: true, reportLocale: 'auto' });
    expect(result).toEqual({ language: 'nl', reportLanguage: 'auto', numberNotation: 'en-US', showSumBar: true, expandGridTotals: true });
    expect(await run('settings.get')).toEqual(result);
    expect(modified()).toBe(false);
  });

  it('refuses a language the app does not have, and then changes nothing', async () => {
    const settings = store().settings;
    expect(await refused('settings.set', { values: { reportLanguage: 'klingon', showSumBar: true } })).toContain('values.reportLanguage is one of auto, ');
    expect(store().settings).toBe(settings);
  });
});
