/**
 * Small defects the help writers found (#148): the grid menu shows only shortcuts that work,
 * the "Back to XPWE/XC4" export has its space in every language, and the option set's
 * names follow the UI language.
 */
import { act } from 'react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { GridContextMenu } from '@/components/grid/GridContextMenu';
import HomeTab from '@/components/ribbon/HomeTab';
import i18next, { loadLocale } from '@/i18n/config';
import { uiText } from '@/i18n/uiText';

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
let node: HTMLDivElement, root: Root, post: string;

async function render(el: React.ReactNode) { await act(async () => root.render(el)); }
const menuButton = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.grid-context-menu-item')]
  .find((b) => b.querySelector('span')?.textContent === label);

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  s().addDocument({ id: 'help-writer-findings', items: [] });
  const chapter = s().addChapter(null);
  post = s().addItem(chapter);
  const rows = s().getGridRows();
  s().setActiveCell(rows.findIndex((r) => r.id === post), 2, post);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); await i18next.changeLanguage('en'); });

describe('grid context menu shortcuts', () => {
  it('shows no Tab shortcut next to Indent and Outdent (Tab moves to the next cell)', async () => {
    await render(<GridContextMenu x={0} y={0} rowIndex={s().getGridRows().findIndex((r) => r.id === post)} itemId={post} onClose={() => {}} />);
    for (const key of ['indent', 'outdent']) {
      const button = menuButton(i18next.t(key));
      expect(button, key).toBeTruthy();
      expect(button!.querySelector('.grid-context-menu-shortcut')).toBeNull();
    }
    const shortcuts = [...document.querySelectorAll('.grid-context-menu-shortcut')].map((el) => el.textContent);
    expect(shortcuts.filter((text) => /Tab/.test(text ?? ''))).toEqual([]);
  });
});

describe('"Back to" export label', () => {
  it('puts the format into the sentence instead of gluing it on', () => {
    expect(uiText('export.back', 'Back to {{format}}', { format: 'XPWE' })).toBe('Back to XPWE');
    expect(uiText('export.back', 'Back to {{format}}', { format: 'XC4' })).toBe('Back to XC4');
  });

  it('has a {{format}} placeholder in every language', () => {
    const locales = join(__dirname, '..', 'i18n', 'locales');
    const missing = readdirSync(locales).filter((lang) => {
      const common = JSON.parse(readFileSync(join(locales, lang, 'common.json'), 'utf8'));
      return !String(common.workspace?.export?.back ?? '').includes('{{format}}');
    });
    expect(missing).toEqual([]);
  });
});

describe('option set names', () => {
  const createOptionSet = async () => {
    await render(<HomeTab />);
    const label = i18next.t('home.optionSet', { ns: 'ribbon' });
    const button = [...document.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent?.trim() === label || b.title === label || b.getAttribute('aria-label') === label);
    expect(button, label).toBeTruthy();
    await act(async () => button!.click());
    return (s().schedule.branches ?? []).filter((b) => b.id !== 'main').map((b) => b.name);
  };

  it('follows English', async () => {
    expect(await createOptionSet()).toEqual(['Option set 1', 'Option A', 'Option B']);
  });

  it('follows Dutch', async () => {
    await i18next.changeLanguage('nl');
    expect(await createOptionSet()).toEqual(['Optieset 1', 'Optie A', 'Optie B']);
  });

  it('follows German', async () => {
    await loadLocale('de');
    await i18next.changeLanguage('de');
    expect(await createOptionSet()).toEqual(['Optionsgruppe 1', 'Option A', 'Option B']);
  });
});
