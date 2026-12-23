/** Het rechtermuismenu, het venster en de regel in Eigenschappen voor een werkzaamheid (#249). */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18next from '@/i18n/config';
import { LinkWorkDialog } from '@/components/common/LinkWorkDialog';
import { GridContextMenu } from '@/components/grid/GridContextMenu';
import { PropertiesPanel } from '@/components/panels/PropertiesPanel';
import { openProjectJson } from '@/services/file/openProject';
import { useAppStore } from '@/state/appStore';
import { freshEstimate, store } from './commandsHelper';

const example = readFileSync('src/test/fixtures/heiwerk.ifcx', 'utf8');
let node: HTMLDivElement, root: Root;
const mount = (element: React.ReactNode) => act(async () => root.render(element));
const row = (id: string) => store().items.find((item) => item.id === id)!;
const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((entry) => entry.textContent?.trim() === text)!;
const click = (element: HTMLElement) => act(async () => { element.click(); });
const type = (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
const rows = () => [...document.querySelectorAll<HTMLElement>('.link-work-row')];

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('nl');
  freshEstimate();
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

describe('het venster Werkzaamheid koppelen', () => {
  it('toont één regel per werk met bron, bouwdelen en taken, en koppelt de keuze', async () => {
    openProjectJson(example, 'heiwerk.ifcx');
    const close = vi.fn();
    await mount(<LinkWorkDialog rowId="post-heien" onClose={close} />);
    expect(rows()).toHaveLength(2);
    expect(rows()[1].textContent).toContain('Heien van zes palen');
    expect(rows()[1].textContent).toContain('heiwerk.ifcx');
    expect(rows()[1].textContent).toContain('Bouwdelen (6): P01, P02, P03, P04, P05, P06');
    expect(rows()[1].textContent).toContain('Heien P01 t/m P03, Heien P04 t/m P06');
    // Het huidige werk staat al gekozen; daar valt niets te koppelen.
    expect(rows()[1].querySelector<HTMLInputElement>('input[type=radio]')!.checked).toBe(true);
    expect(button('Koppelen').disabled).toBe(true);

    await type(document.querySelector<HTMLInputElement>('.link-work-tools input[type=text]')!, 'leveren');
    expect(rows()).toHaveLength(1);
    await click(rows()[0].querySelector<HTMLInputElement>('input[type=radio]')!);
    expect(document.querySelector('.link-work-replaces')!.textContent).toContain('Heien van zes palen');
    await click(button('Koppelen'));
    expect(row('post-heien').workReferences).toEqual([{ work: 'werk-leveren' }]);
    expect(close).toHaveBeenCalledOnce();
  });

  it('een deel pas als daar bouwdelen voor zijn aangevinkt', async () => {
    openProjectJson(example, 'heiwerk.ifcx');
    await mount(<LinkWorkDialog rowId="post-heien" onClose={() => {}} />);
    await click(document.querySelector<HTMLInputElement>('.link-work-part > label input')!);
    expect(button('Koppelen').disabled).toBe(true);
    await click(document.querySelectorAll<HTMLInputElement>('.link-work-elements input')[3]);
    await click(button('Koppelen'));
    expect(row('post-heien').workReferences).toEqual([{ work: 'werk-heien', elements: ['paal-04'] }]);
  });

  it('zegt dat er nog geen werkzaamheden zijn en maakt een nieuwe', async () => {
    const item = store().addItem(store().addChapter(null));
    store().updateItem(item, 'description', 'Palen heien');
    await mount(<LinkWorkDialog rowId={item} onClose={() => {}} />);
    expect(document.querySelector('.link-work-empty')!.textContent).toBe('Dit project heeft nog geen werkzaamheden.');
    await click(button('Nieuwe werkzaamheid'));
    expect(document.querySelector<HTMLInputElement>('.link-work-new input')!.value).toBe('Palen heien');
    await click(button('Koppelen'));
    expect(row(item).workReferences).toHaveLength(1);
    expect(store().schedule.ifcx!.works).toMatchObject([{ path: row(item).workReferences![0].work, attributes: { 'openaec::work': { name: 'Palen heien', elements: [] } } }]);
  });
});

it('het rechtermuismenu biedt het alleen bij een post aan', async () => {
  openProjectJson(example, 'heiwerk.ifcx');
  const chapter = store().addChapter(null), link = vi.fn();
  const menu = (itemId: string) => mount(<GridContextMenu key={itemId} x={0} y={0} rowIndex={0} itemId={itemId} onClose={() => {}} onLinkWork={link} />);
  await menu(chapter);
  expect(document.body.textContent).not.toContain('Werkzaamheid koppelen');
  await menu('post-heien');
  await click([...document.querySelectorAll<HTMLElement>('button, [role=menuitem]')].find((entry) => entry.textContent?.includes('Werkzaamheid koppelen...'))!);
  expect(link).toHaveBeenCalledWith(expect.objectContaining({ id: 'post-heien' }));
});

it('Eigenschappen noemt het werk, en Ontkoppelen laat het werk staan', async () => {
  openProjectJson(example, 'heiwerk.ifcx');
  await act(async () => useAppStore.setState({ activeItemId: 'post-heien' }));
  await mount(<PropertiesPanel />);
  expect(node.textContent).toContain('Heien van zes palen');
  await click(node.querySelector<HTMLButtonElement>('button[title="Werkzaamheid ontkoppelen"]')!);
  expect(row('post-heien').workReferences).toBeUndefined();
  expect(node.textContent).not.toContain('Heien van zes palen');
  expect(store().schedule.ifcx!.works).toHaveLength(2);
});
