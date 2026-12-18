// knownbug 204: een tabblad sluiten kan met het toetsenbord; het bolletje voor
// "gewijzigd" en het kruisje worden niet als losse tekens voorgelezen.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileTabBar } from '@/components/layout/FileTabBar';
import { useAppStore } from '@/state/appStore';
import i18next from '@/i18n/config';

vi.mock('@/hooks/useFileOperations', () => ({ useFileOperations: () => ({ saveFile: vi.fn(), newFile: vi.fn(), openRecentFile: vi.fn() }) }));
vi.mock('@/components/common/UnsavedChangesDialog', () => ({ showUnsavedChangesDialog: vi.fn(async () => 'discard') }));
vi.mock('@/services/windowBridge', () => ({ onWindowBridgeMessage: () => () => {}, sendCloseDetached: vi.fn() }));

const initial = useAppStore.getState();
let root: Root, node: HTMLDivElement;
const docs = () => useAppStore.getState().documents.map((d) => d.id);
const tab = (name: string) => [...node.querySelectorAll<HTMLButtonElement>('.file-tab')].find((b) => b.textContent?.includes(name))!;
const press = (el: Element, key: string, init: KeyboardEventInit = {}) =>
  act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })); });

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  const s = useAppStore.getState();
  s.addDocument({ id: 'A', fileName: 'Project A', items: [] });
  s.addDocument({ id: 'B', fileName: 'Project B', items: [] });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  await act(async () => root.render(<FileTabBar />));
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

describe('knownbug 204: documenttabbladen', () => {
  it('Ctrl+W en Ctrl+F4 sluiten het tabblad waar de focus op staat', async () => {
    tab('Project A').focus();
    await press(tab('Project A'), 'w', { ctrlKey: true });
    expect(docs()).not.toContain('A');
    tab('Project B').focus();
    await press(tab('Project B'), 'F4', { ctrlKey: true });
    expect(docs()).not.toContain('B');
  });

  it('een gewone W sluit niets', async () => {
    await press(tab('Project A'), 'w');
    expect(docs()).toContain('A');
  });

  it('het contextmenu is een menu met de focus op het eerste item; Sluiten werkt met het toetsenbord', async () => {
    const target = tab('Project A');
    target.focus();
    await act(async () => { target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })); });
    const menu = node.querySelector<HTMLElement>('.grid-context-menu')!;
    expect(menu.getAttribute('role')).toBe('menu');
    expect(menu.contains(document.activeElement)).toBe(true);
    await press(document.activeElement!, 'End');
    expect(document.activeElement!.textContent?.trim()).toBe(i18next.t('closeTab'));
    await act(async () => { (document.activeElement as HTMLElement).click(); });
    expect(docs()).not.toContain('A');
  });

  it('het bolletje heeft een naam, het kruisje wordt niet voorgelezen en het actieve tabblad is gemarkeerd', async () => {
    await act(async () => { useAppStore.getState().updateDocument('A', { isModified: true }); });
    const dot = tab('Project A').querySelector('.file-tab-modified')!;
    expect(dot.getAttribute('role')).toBe('img');
    expect(dot.getAttribute('aria-label')).toBe(i18next.t('workspace.shell.unsaved'));
    expect(tab('Project A').querySelector('.file-tab-close')!.getAttribute('aria-hidden')).toBe('true');
    expect(tab('Project B').getAttribute('aria-current')).toBe('page');
    expect(tab('Project A').hasAttribute('aria-current')).toBe(false);
  });
});
