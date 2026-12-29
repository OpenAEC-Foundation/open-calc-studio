import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ExtensionManagerPanel from '@/components/backstage/ExtensionManagerPanel';
import { SubSheetTabBar } from '@/components/grid/SubSheetTabBar';
import { WorkspaceNavigation } from '@/components/layout/WorkspaceNavigation';
import { MobileWorkspace } from '@/components/mobile/MobileWorkspace';
import SettingsDialog from '@/components/settings/SettingsDialog';
import { createDefaultItems } from '@/data/defaultBudget';
import { registerBuiltinExtensions, syncAssistantExtension } from '@/extensions/builtinExtensions';
import { listCommands } from '@/help/commands';
import { changeLanguage } from '@/i18n/config';
import { useAppStore } from '@/state/appStore';
import { defaultSettings, loadSettings } from '@/utils/settings';

const disk = vi.hoisted(() => ({ settings: null as unknown }));
vi.mock('@/utils/store', () => ({
  storeGet: async (key: string) => (key === 'settings' ? disk.settings : null),
  storeSet: async (key: string, value: unknown) => { if (key === 'settings') disk.settings = value; },
  storeDelete: async () => {},
}));

const initial = useAppStore.getState();
let node: HTMLDivElement, root: Root;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
  disk.settings = null;
  useAppStore.setState({ ...initial, settings: { ...defaultSettings } }, true);
  useAppStore.getState().addDocument({ id: 'doc', items: createDefaultItems() });
  registerBuiltinExtensions();
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); delete window.openaecHost; });

const render = (ui: React.ReactNode) => act(async () => root.render(ui));
const NAV = <><WorkspaceNavigation onStart={() => {}} onSettings={() => {}} /><SubSheetTabBar /></>;
const names = () => [...document.querySelectorAll('button')].map(b => b.getAttribute('aria-label') ?? b.textContent?.trim());
const card = () => [...document.querySelectorAll('.ext-card')].find(c => c.querySelector('.ext-card-name')?.textContent === 'Prompt & Estimate')!;
const flip = () => act(async () => card().querySelector<HTMLButtonElement>('.ext-toggle')!.click());

describe('Prompt & Estimate as a built-in extension (#307)', () => {
  it('is off after a first start, and in an installation from before the switch', async () => {
    expect((await loadSettings()).assistantEnabled).toBe(false);
    disk.settings = { theme: 'dark', locale: 'nl' };
    expect((await loadSettings()).assistantEnabled).toBe(false);
  });

  it('shows nothing of the assistant while it is off', async () => {
    await render(NAV);
    expect(names()).not.toContain('Prompt & Estimate');
    expect(listCommands().some(c => c.id === 'nav.prompt')).toBe(false);
    await render(<MobileWorkspace />);
    expect(names()).toContain('Sheets');
    expect(names().some(n => n?.startsWith('Prompt'))).toBe(false);
    await render(<SettingsDialog open theme="light" onClose={() => {}} onThemeChange={() => {}} />);
    const tabs = [...document.querySelectorAll<HTMLButtonElement>('.settings-tab')];
    expect(tabs).toHaveLength(4);
    await act(async () => tabs[1].click());
    expect(document.querySelector('input[name="showSumBar"]')).not.toBeNull();
    expect(document.querySelector('input[name="showChatBubble"]')).toBeNull();
  });

  it('switches on and off under Extensions, and remembers the choice', async () => {
    await render(<>{NAV}<ExtensionManagerPanel /></>);
    expect(card().querySelector('.ext-remove-btn')).toBeNull();
    await flip();
    expect(names().filter(n => n === 'Prompt & Estimate')).toHaveLength(2);
    expect(listCommands().some(c => c.id === 'nav.prompt')).toBe(true);
    expect((await loadSettings()).assistantEnabled).toBe(true);
    await flip();
    expect(names()).not.toContain('Prompt & Estimate');
    expect((await loadSettings()).assistantEnabled).toBe(false);
  });

  it('the switch shows the remembered choice after a restart', async () => {
    useAppStore.getState().setSettings({ ...defaultSettings, assistantEnabled: true });
    syncAssistantExtension();
    await render(<ExtensionManagerPanel />);
    expect(card().querySelector('.ext-toggle')).toHaveClass('ext-toggle-on');
  });

  it('stays away inside another website, also when it was switched on', async () => {
    useAppStore.getState().updateSettings({ assistantEnabled: true });
    window.openaecHost = { open: async () => { throw Error('unused'); }, save: async () => { throw Error('unused'); }, list: async () => [], versions: async () => [] };
    await render(NAV);
    expect(names()).not.toContain('Prompt & Estimate');
  });
});
