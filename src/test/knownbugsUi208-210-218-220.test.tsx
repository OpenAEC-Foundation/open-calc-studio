// Getallen op de telefoon, werkruimte opnieuw toepassen, lagen en rechts-naar-links
// (knownbugs 208, 210, 218, 220).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import i18next from '@/i18n/config';
import { useAppStore } from '@/state/appStore';
import { GridHeader } from '@/components/grid/GridHeader';
import { getColumnsForView, getColumnWidth } from '@/components/grid/gridConstants';
import { WorkspaceLayoutBar } from '@/components/layout/WorkspaceLayoutBar';
import { keypadInputMode, parseKeypadNumber, parseLocaleNumber } from '@/utils/numberInput';

const initial = useAppStore.getState();
let node: HTMLDivElement, root: Root;
const s = () => useAppStore.getState();

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  vi.restoreAllMocks();
});

const mount = (ui: React.ReactNode) => act(async () => root.render(ui));
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });

describe('knownbug 208: getalvelden op de telefoon', () => {
  it('het andere scheidingsteken telt als decimaalteken waar het geen duizendtal kan zijn', () => {
    expect(parseKeypadNumber('1.5', true)).toBe(1.5);
    expect(parseKeypadNumber('0.250', true)).toBe(0.25);
    expect(parseKeypadNumber('1234.567', true)).toBe(1234.567);
    expect(parseKeypadNumber('-2.75', true)).toBe(-2.75);
    expect(parseKeypadNumber('1,5', false)).toBe(1.5);
    expect(parseKeypadNumber('0,250', false)).toBe(0.25);
    // Kan een duizendtal zijn: de getalnotatie van de app beslist.
    expect(parseKeypadNumber('1.250', true)).toBe(1250);
    expect(parseKeypadNumber('1,250', false)).toBe(1250);
    expect(parseKeypadNumber('1,250', true)).toBe(1.25);
    expect(parseKeypadNumber('1.2.3', true)).toBeUndefined();
    expect(parseKeypadNumber('1,5,', false)).toBeUndefined();
    expect(parseKeypadNumber('', true)).toBeNull();
    // De strikte lezer (wizard) blijft zoals hij was.
    expect(parseLocaleNumber('1.5', true)).toBeUndefined();
  });

  it('iOS krijgt het teksttoetsenbord (met mintoets), andere telefoons het decimale', () => {
    expect(keypadInputMode('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe('text');
    expect(keypadInputMode('Mozilla/5.0 (Linux; Android 14; Pixel 8)')).toBe('decimal');
  });
});

describe('knownbug 210: werkruimte opnieuw toepassen', () => {
  it('een knop zet de actieve opgeslagen werkruimte terug', async () => {
    s().addDocument({ id: 'kb210', items: [] });
    await act(async () => { s().setGridZoom(100); s().saveWorkspaceLayout('Mine'); });
    await mount(<WorkspaceLayoutBar />);
    await act(async () => { s().setGridZoom(140); });
    expect(s().gridZoom).toBe(140);
    const apply = [...node.querySelectorAll<HTMLButtonElement>('.workspace-layout-bar > button')].find((b) => b.textContent === i18next.t('apply'))!;
    expect(apply).toBeTruthy();
    await click(apply);
    expect(s().gridZoom).toBe(100);
  });

  it('zonder actieve opgeslagen werkruimte is de knop er niet', async () => {
    s().addDocument({ id: 'kb210b', items: [] });
    await mount(<WorkspaceLayoutBar />);
    expect([...node.querySelectorAll('button')].some((b) => b.textContent === i18next.t('apply'))).toBe(false);
  });
});

describe('knownbug 218: lagen', () => {
  it('het contextmenu ligt boven het paneel met importwaarschuwingen en onder de dialogen', () => {
    const css = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');
    const layer = (name: string) => Number(new RegExp(`${name}:\\s*(\\d+)`).exec(css('src/styles/layers.css'))![1]);
    const z = (file: string, selector: string) => layer(/z-index:\s*var\((--layer-[a-z-]+)\)/.exec(css(file).split(`${selector} {`)[1].split('}')[0])![1]);
    const menu = z('src/components/grid/grid.css', '\n.grid-context-menu');
    expect(menu).toBeGreaterThan(z('src/components/common/ImportWarningsDialog.css', '.import-warnings-panel'));
    expect(menu).toBeLessThan(z('src/components/common/Modal.css', '.modal-overlay'));
    // De drie dialogen uit het punt liggen op de laag van de gewone dialogen.
    expect(z('src/components/panels/panels.css', '.resource-picker-overlay')).toBe(z('src/components/common/Modal.css', '.modal-overlay'));
  });

  it('elke laag boven de app komt uit de gedeelde schaal', () => {
    const files = readdirSync(join(process.cwd(), 'src'), { recursive: true, encoding: 'utf8' }).filter(name => name.endsWith('.css'));
    const scale = readFileSync(join(process.cwd(), 'src/styles/layers.css'), 'utf8');
    for (const name of files) {
      const text = readFileSync(join(process.cwd(), 'src', name), 'utf8');
      expect(/z-index:\s*\d{4,}/.exec(text)?.[0], name).toBeUndefined();
      for (const [, used] of text.matchAll(/var\((--layer-[a-z-]+)\)/g)) expect(scale, name).toContain(`${used}:`);
    }
  });
});

describe('knownbug 220: rechts-naar-links', () => {
  it('kolom verbreden: naar links slepen maakt de kolom breder', async () => {
    s().addDocument({ id: 'kb220', items: [] });
    await act(async () => { useAppStore.setState({ gridView: 'st' } as never); });
    await mount(<GridHeader />);
    const column = getColumnsForView('st', false).find((c) => c.key === 'description')!;
    const width = () => getColumnWidth(s().columnWidths, 'st', column);
    const before = width();
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
      const style = real(el, pseudo);
      return new Proxy(style, { get: (target, prop) => (prop === 'direction' ? 'rtl' : Reflect.get(target, prop)) });
    });
    const index = getColumnsForView('st', false).findIndex((c) => c.key === column.key);
    const handle = node.querySelectorAll<HTMLElement>('.grid-header-resize')[index];
    await act(async () => { handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 300 })); });
    await act(async () => { document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 260 })); });
    await act(async () => { document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); });
    expect(width()).toBe(before + 40);
  });

  it('de greep en de submenu\'s gebruiken logische CSS-eigenschappen', () => {
    const block = (css: string, selector: string) => css.slice(css.indexOf(`${selector} {`)).split('}')[0];
    const grid = readFileSync(join(process.cwd(), 'src/components/grid/grid.css'), 'utf8');
    const ribbon = readFileSync(join(process.cwd(), 'src/components/ribbon/Ribbon.css'), 'utf8');
    expect(block(grid, '.grid-header-resize')).toContain('inset-inline-end: 0');
    expect(block(grid, '.grid-header-resize')).not.toMatch(/\bright:/);
    expect(block(grid, '.grid-context-submenu')).toContain('inset-inline-start: 100%');
    expect(block(grid, '.grid-context-submenu')).not.toMatch(/\bleft:/);
    expect(block(grid, '.grid-context-menu-shortcut')).toContain('margin-inline-start');
    expect(block(ribbon, '.ribbon-group')).toContain('border-inline-end');
    expect(block(ribbon, '.ribbon-group')).not.toMatch(/(border|margin)-right/);
  });
});
