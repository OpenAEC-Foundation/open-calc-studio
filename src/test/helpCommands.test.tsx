import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18next, { changeLanguage } from '@/i18n/config';
import { useAppStore } from '@/state/appStore';
import Ribbon from '@/components/ribbon/Ribbon';
import { WorkspaceNavigation } from '@/components/layout/WorkspaceNavigation';
import { RIBBON_COMMANDS, RIBBON_TABS, requestRibbonTab, type RibbonCommandDef } from '@/components/ribbon/ribbonCommands';
import { listCommands, showCommand, SPOTLIGHT_MS } from '@/help/commands';

// Captured before any fake timers, to let frames and renders run in tests that fake setTimeout.
const realSetTimeout = globalThis.setTimeout;
const initial = useAppStore.getState();
let node: HTMLDivElement, root: Root, post: string;

const defs = Object.entries(RIBBON_COMMANDS) as [string, RibbonCommandDef][];
const byId = (id: string) => node.querySelector<HTMLElement>(`[data-help-id="${id}"]`);
const marked = () => [...document.querySelectorAll('[data-help-spotlight]')];
const activeTabText = () => node.querySelector('.ribbon-tab.active')?.textContent;
const tabText = (tab: string) => i18next.t(`tabs.${tab}`, { ns: 'ribbon' });

async function flush() {
  await act(async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => realSetTimeout(resolve, 0)); });
}
async function render() {
  await act(async () => root.render(<><Ribbon /><WorkspaceNavigation onStart={vi.fn()} onSettings={vi.fn()} /></>));
}
async function show(id: string) {
  await act(async () => showCommand(id));
  await flush();
}
/** What a user reads as the control's name. */
function nameOf(control: Element): string | null | undefined {
  return control.getAttribute('aria-label') ?? control.querySelector('.ribbon-btn-label')?.textContent ?? control.getAttribute('title');
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
  useAppStore.setState(initial, true);
  const s = useAppStore.getState();
  s.addDocument({ id: 'help-commands', items: [] });
  const chapter = s.addChapter(null);
  post = s.addItem(chapter);
  // Controls that only show in some states: the Excel group and the sheet picker.
  s.updateItem(post, 'excelLink', { filePath: 'C:/x.xlsx', sheet: 'Blad1', cell: 'A1' });
  s.addSubSheet();
  // requestAnimationFrame on a real timer, so faking setTimeout does not stall it.
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => realSetTimeout(() => callback(0), 0));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
});

afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('the list stays in step with the screen', () => {
  it.each(RIBBON_TABS)('every control on the %s tab is findable, and every entry has its control', async (tab) => {
    await render();
    await act(async () => requestRibbonTab(tab));
    await flush();
    expect(activeTabText()).toBe(tabText(tab));
    const panel = node.querySelector('.ribbon-content-panel')!;
    const controls = [...panel.querySelectorAll('button, select, input, textarea, [role=button]')];
    // A new control without an id: give a RibbonButton a `helpId`, anything else `helpProps(id)`.
    expect(controls.filter((c) => !c.getAttribute('data-help-id')).map((c) => c.outerHTML.slice(0, 160))).toEqual([]);
    const shown = controls.map((c) => c.getAttribute('data-help-id')!);
    expect(new Set(shown).size).toBe(shown.length);
    // An entry in ribbonCommands.ts without a control on its tab.
    expect([...shown].sort()).toEqual(defs.filter(([, def]) => def.tab === tab).map(([id]) => id).sort());
    for (const control of controls) {
      const def = RIBBON_COMMANDS[control.getAttribute('data-help-id') as keyof typeof RIBBON_COMMANDS] as RibbonCommandDef;
      expect(nameOf(control), control.getAttribute('data-help-id')!).toBe(def.label());
      expect(control.closest('.ribbon-group')?.querySelector('.ribbon-group-label')?.textContent).toBe(def.group());
    }
  });

  it('every view of the left column is findable under its own name', async () => {
    await render();
    const nav = node.querySelector('nav.workspace-nav')!;
    const views = [...nav.querySelectorAll('.workspace-nav-sections button')];
    expect(views.length).toBeGreaterThan(0);
    expect(views.filter((v) => !v.getAttribute('data-help-id'))).toEqual([]);
    const listed = new Map(listCommands().filter((c) => c.id.startsWith('nav.')).map((c) => [c.id, c]));
    const onScreen = [...nav.querySelectorAll('[data-help-id]')];
    expect(onScreen.map((el) => el.getAttribute('data-help-id')).sort()).toEqual([...listed.keys()].sort());
    for (const el of onScreen) expect(el.getAttribute('aria-label')).toBe(listed.get(el.getAttribute('data-help-id')!)!.label);
  });
});

describe('listCommands', () => {
  it('has unique ids and a label and a place for each entry', () => {
    const commands = listCommands();
    expect(new Set(commands.map((c) => c.id)).size).toBe(commands.length);
    // The ribbon commands, the views in the navigation on the left (Execution is one of them), Projects and Preferences.
    // Prompt & Estimate is an extension that is off by default (#307), so it is not listed.
    expect(commands.length).toBe(defs.length + 13);
    for (const c of commands) {
      expect(c.label.trim(), c.id).not.toBe('');
      expect(c.location.trim(), c.id).not.toBe('');
    }
    expect(commands.find((c) => c.id === 'home.paste')).toMatchObject({ label: 'Paste', location: 'Budget › Clipboard', shortcut: 'Ctrl+V' });
    expect(commands.find((c) => c.id === 'home.undo')?.shortcut).toBe('Ctrl+Z');
    expect(commands.find((c) => c.id === 'nav.report')).toMatchObject({ label: 'Reports', location: 'Workspace navigation › Estimating' });
  });

  it('follows the language of the app', async () => {
    const english = listCommands().find((c) => c.id === 'home.paste')!;
    await changeLanguage('nl');
    const dutch = listCommands().find((c) => c.id === 'home.paste')!;
    expect(dutch.label).toBe('Plakken');
    expect(dutch.label).not.toBe(english.label);
    expect(dutch.location).toBe(`${i18next.t('tabs.home', { ns: 'ribbon' })} › ${i18next.t('home.clipboard', { ns: 'ribbon' })}`);
    expect(listCommands().find((c) => c.id === 'nav.estimate')!.label).not.toBe('Estimate');
  });

  it('leaves out what is not there: the hidden experimental tab and controls of absent features', () => {
    expect(listCommands().some((c) => c.id.startsWith('quote.'))).toBe(true);
    vi.stubEnv('VITE_HIDE_EXPERIMENTAL', 'true');
    expect(listCommands().some((c) => c.id.startsWith('quote.'))).toBe(false);
    useAppStore.getState().updateItem(post, 'excelLink', null);
    expect(listCommands().some((c) => c.id === 'home.updateExcel')).toBe(false);
  });

  it('finds the overviews in every country, the Spanish documents only in Spain and Mexico', () => {
    const keywords = () => listCommands().find((c) => c.id === 'reports.projectDocuments')!.keywords;
    useAppStore.getState().setSchedule({ country: 'NL' });
    expect(keywords()).toEqual(['resource list', 'order list', 'largest items', 'costs per chapter']);
    useAppStore.getState().setSchedule({ country: 'ES' });
    expect(keywords()).toContain('price list no. 1');
  });
});

describe('showCommand', () => {
  it('switches the tab, marks and focuses the control, and clears the mark again', async () => {
    await render();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await show('reports.print');
    expect(activeTabText()).toBe(tabText('rapportage'));
    const button = byId('reports.print')!;
    expect(button.hasAttribute('data-help-spotlight')).toBe(true);
    expect(document.activeElement).toBe(button);
    expect(marked()).toHaveLength(1);
    await act(async () => { vi.advanceTimersByTime(SPOTLIGHT_MS); });
    expect(button.hasAttribute('data-help-spotlight')).toBe(false);
  });

  it('a new request moves the mark', async () => {
    await render();
    await show('home.paste');
    await show('nav.report');
    expect(marked()).toEqual([byId('nav.report')]);
  });

  it('opens the text formatting tab on request and points out a disabled button', async () => {
    await render();
    expect(node.querySelector('.ribbon-tabs')!.textContent).not.toContain(tabText('tekstopmaak'));
    await show('text.bold');
    expect(activeTabText()).toBe(tabText('tekstopmaak'));
    const bold = byId('text.bold') as HTMLButtonElement;
    expect(bold.disabled).toBe(true);
    expect(bold.hasAttribute('data-help-spotlight')).toBe(true);
    // Choosing another tab lets the contextual tab go again.
    const homeTab = [...node.querySelectorAll<HTMLButtonElement>('.ribbon-tab')].find((b) => b.textContent === tabText('home'))!;
    await act(async () => homeTab.click());
    expect(node.querySelector('.ribbon-tabs')!.textContent).not.toContain(tabText('tekstopmaak'));
  });

  it('does nothing for an unknown id or a hidden experimental button', async () => {
    await render();
    await show('no.such.button');
    vi.stubEnv('VITE_HIDE_EXPERIMENTAL', 'true');
    await show('quote.pdf');
    expect(activeTabText()).toBe(tabText('home'));
    expect(marked()).toEqual([]);
  });
});
