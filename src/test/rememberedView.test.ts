import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n/config';
import { createDefaultItems } from '@/data/defaultBudget';
import { serializeProject } from '@/services/file/fileService';
import { openProjectJson } from '@/services/file/openProject';
import { loadRememberedView, sanitizeRememberedView, startWithRememberedView } from '@/services/system/rememberedView';
import { useAppStore } from '@/state/appStore';
import { defaultSettings } from '@/utils/settings';
import { storeGet, storeSet } from '@/utils/store';

const embed = vi.hoisted(() => ({ on: false }));
vi.mock('@/lib/hostRoot', async (original) => ({ ...await original<typeof import('@/lib/hostRoot')>(), isEmbedded: () => embed.on }));

// Issue #279: the app opens the way the person left it.

const initial = { ...useAppStore.getState(), activeContentTab: 'grid' as const };
const DEFAULTS = { gridView: 'wpcalc', hiddenColumns: {}, showHoeveelheid: true, showSoort: true, gridZoom: 100, reportView: 'bouw1' };
const s = () => useAppStore.getState();
let stop = () => {};

/** Closes the app and opens it again. */
async function restart(lastWorkspaceLayoutId?: string): Promise<void> {
  stop();
  const { workspaceLayouts } = s().settings;
  useAppStore.setState({ ...initial, settings: { ...defaultSettings, workspaceLayouts } }, true);
  stop = startWithRememberedView((await loadRememberedView())!, lastWorkspaceLayoutId);
}
const kept = (field: string, value: unknown) => vi.waitFor(async () => expect(await storeGet(`view.${field}`)).toEqual(value));

beforeEach(async () => {
  localStorage.clear();
  useAppStore.setState({ ...initial, settings: { ...defaultSettings, workspaceLayouts: [] } }, true);
  await restart();
});
afterEach(async () => {
  stop();
  // Writes that are still under way must not reach the next test.
  await new Promise((resolve) => setTimeout(resolve, 20));
  embed.on = false; delete window.openaecHost; vi.restoreAllMocks(); localStorage.clear();
});

describe('the app opens the way it was left', () => {
  it('starts with the defaults when nothing was chosen, and stores nothing', async () => {
    expect(s()).toMatchObject(DEFAULTS);
    expect(Object.keys(localStorage).filter((key) => key.includes('view.'))).toEqual([]);
  });

  it('brings back the view, the hidden columns, the zoom and the report', async () => {
    s().setGridView('st');
    s().setColumnHidden('st', 'productienorm', true);
    s().toggleHoeveelheid();
    s().toggleSoort();
    s().setGridZoom(125);
    s().setReportView('directie');
    await kept('reportView', 'directie');
    await kept('gridZoom', 125);
    await restart();
    expect(s()).toMatchObject({
      gridView: 'st', hiddenColumns: { 'st:productienorm': true }, showHoeveelheid: false, showSoort: false, gridZoom: 125, reportView: 'directie',
    });
  });

  it('brings back the column widths, and forgets them after a reset', async () => {
    s().setGridView('st');
    s().setColumnWidth({ key: 'unit', minWidth: 30 }, 90);
    s().setColumnWidth({ key: 'unit', minWidth: 30 }, 123);
    s().setGridView('simple');
    s().setColumnWidth({ key: 'unit', minWidth: 30 }, 77);
    await kept('columnWidths', { 'st:unit': 123, 'simple:unit': 77 });
    await restart();
    expect(s().columnWidths).toEqual({ 'st:unit': 123, 'simple:unit': 77 });
    s().resetColumnWidths('st');
    await kept('columnWidths', { 'simple:unit': 77 });
    expect(sanitizeRememberedView({ columnWidths: { 'st:unit': 1, 'st:gone': 90, 'st:code': 'x' } }).columnWidths).toEqual({});
  });

  it('keeps the settings of a host that stores them itself', async () => {
    const values = new Map<string, unknown>();
    const file = async () => { throw Error('no files'); };
    window.openaecHost = {
      open: file, save: file, list: async () => [], versions: async () => [],
      settings: { get: async (key) => values.get(key), set: async (key, value) => values.set(key, value), delete: async (key) => values.delete(key) },
    };
    s().setGridZoom(150);
    await vi.waitFor(() => expect(values.get('view.gridZoom')).toBe(150));
    localStorage.clear();
    await restart();
    expect(s().gridZoom).toBe(150);
  });

  it('leaves the start to the host page when embedded', async () => {
    await storeSet('view.gridZoom', 150);
    embed.on = true;
    expect(await loadRememberedView()).toBeNull();
  });
});

describe('with a workspace', () => {
  it('what was changed after choosing it wins', async () => {
    s().setGridView('simple');
    s().setGridZoom(80);
    const id = s().saveWorkspaceLayout('Mine');
    s().setGridZoom(120);
    await kept('gridZoom', 120);
    await restart(id);
    expect(s()).toMatchObject({ gridView: 'simple', gridZoom: 120, activeWorkspaceLayoutId: id });
  });

  it('a table that came from an earlier workspace stays after a built-in one', async () => {
    s().setGridView('simple');
    const id = s().saveWorkspaceLayout('Mine');
    await kept('gridView', 'simple');
    // From before this was remembered: only the workspace knows the table.
    stop();
    localStorage.clear();
    await restart(id);
    expect(s().gridView).toBe('simple');
    await kept('gridView', 'simple');
    s().applyWorkspaceLayout('estimate');
    await restart('estimate');
    expect(s()).toMatchObject({ gridView: 'simple', showPropertiesPanel: initial.showPropertiesPanel });
  });

  it('opens on the screen the person was on, and on the drawing when they were there', async () => {
    s().applyWorkspaceLayout('measure');
    await restart('measure');
    expect(s().activeContentTab).toBe('pdf');
    s().setActiveContentTab('rapport');
    await restart('measure');
    expect(s().activeContentTab).toBe('rapport');
  });

  it('starts normally when the workspace is gone', async () => {
    await restart('removed');
    expect(s()).toMatchObject(DEFAULTS);
  });
});

describe('a stored value that no longer fits', () => {
  it('falls back to the default', () => {
    expect(sanitizeRememberedView({ gridView: 'old', hiddenColumns: 'x', showHoeveelheid: 1, showSoort: null, gridZoom: 20, reportView: 'toString' })).toEqual({});
    for (const gridZoom of [Number.NaN, 0, 49, 201, '100']) expect(sanitizeRememberedView({ gridZoom })).toEqual({});
    // Views and reports without a button to leave or choose them.
    expect(sanitizeRememberedView({ gridView: 'inschrijfstaat', reportView: 'offerte' })).toEqual({});
  });

  it('drops only the columns that are gone, may not be hidden or are damaged', () => {
    const hiddenColumns = { 'st:unit': true, 'st:verrekenbaar': false, 'st:gone': true, 'old:unit': true, 'st:description': true, 'st:code': 'yes' };
    expect(sanitizeRememberedView({ hiddenColumns }).hiddenColumns).toEqual({ 'st:unit': true, 'st:verrekenbaar': false });
    expect(sanitizeRememberedView({ hiddenColumns: ['st:unit'] })).toEqual({});
  });

  it('knows the reports of the ribbon and the Spanish documents', () => {
    for (const reportView of ['ibis', 'afmetingenstaat', 'mediciones']) expect(sanitizeRememberedView({ reportView })).toEqual({ reportView });
  });

  it('starts with the defaults when the storage is damaged', async () => {
    for (const field of Object.keys(DEFAULTS)) localStorage.setItem(`ocs:view.${field}`, '{broken');
    await restart();
    expect(s()).toMatchObject(DEFAULTS);
  });

  it('starts and works when the storage is blocked', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('blocked'); });
    await restart();
    s().setGridZoom(110);
    expect(s()).toMatchObject({ ...DEFAULTS, gridZoom: 110 });
  });
});

describe('it belongs to the person, not to the estimate', () => {
  const file = () => serializeProject(s().schedule, s().items, s().companyInfo, s().subSheets, s().offerte, s().snapshots);
  /** Saving writes the time of saving; that is not what this is about. */
  const withoutTimes = (json: string) => json.replace(/"\d{4}-\d\d-\d\dT[^"]*"/g, '"time"');

  it('does not change the file or mark the estimate as changed', () => {
    s().addDocument({ id: 'own', items: createDefaultItems() });
    const before = withoutTimes(file());
    s().setGridView('simple');
    s().setColumnHidden('simple', 'unit', true);
    s().setGridZoom(140);
    s().setReportView('ibis');
    expect(withoutTimes(file())).toBe(before);
    expect(s().documents.find((doc) => doc.id === 'own')!.isModified).toBeFalsy();
  });

  it('stays the same when a file is opened and when another estimate comes in front', () => {
    s().addDocument({ id: 'own', items: createDefaultItems() });
    const json = file();
    s().setGridView('simple');
    s().setGridZoom(140);
    s().setReportView('ibis');
    openProjectJson(json, 'Colleague');
    expect(s().activeDocumentId).not.toBe('own');
    expect(s()).toMatchObject({ gridView: 'simple', gridZoom: 140, reportView: 'ibis' });
    s().setActiveDocument('own');
    expect(s()).toMatchObject({ gridView: 'simple', gridZoom: 140, reportView: 'ibis' });
  });

  it('two windows keep each other\'s choices, and an open window does not jump', async () => {
    s().setGridZoom(140);
    await kept('gridZoom', 140);
    // The other window, opened earlier, still has zoom 100 and changes its view.
    await storeSet('view.gridView', 'simple');
    expect(s().gridView).toBe('wpcalc');
    s().setReportView('ibis');
    await kept('reportView', 'ibis');
    await restart();
    expect(s()).toMatchObject({ gridView: 'simple', gridZoom: 140, reportView: 'ibis' });
  });
});
