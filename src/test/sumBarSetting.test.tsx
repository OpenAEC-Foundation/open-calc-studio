/**
 * #173 stap 1: de som onder het grid staat standaard aan en is uit te zetten
 * onder Voorkeuren > Weergave. Zonder gekozen regel staat er een korte hint.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SettingsDialog from '@/components/settings/SettingsDialog';
import { GridSumBar } from '@/components/grid/GridSumBar';
import { useAppStore } from '@/state/appStore';
import { defaultSettings } from '@/utils/settings';
import { makeCostItem } from '@/services/importers/core';
import { recalculateItems } from '@/services/calculation/calculator';
import i18next from '@/i18n/config';

vi.mock('@/utils/store', () => ({ storeGet: async () => null, storeSet: vi.fn(async () => {}), storeDelete: async () => {} }));

let node: HTMLDivElement, root: Root;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('nl');
  useAppStore.setState({ settings: { ...defaultSettings } });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('[role=dialog] button')].find(b => b.textContent?.trim() === label)!;

it('staat standaard aan en gaat uit onder Weergave', async () => {
  expect(defaultSettings.showSumBar).toBeUndefined();
  await act(async () => root.render(<SettingsDialog open theme="light" onClose={vi.fn()} onThemeChange={vi.fn()} />));
  await act(async () => button(i18next.t('tabs.appearance', { ns: 'settings' })).click());
  const box = document.querySelector<HTMLInputElement>('[role=dialog] input[name="showSumBar"]')!;
  expect(box.checked).toBe(true);
  await act(async () => box.click());
  await act(async () => button(i18next.t('save', { ns: 'common' })).click());
  expect(useAppStore.getState().settings.showSumBar).toBe(false);
});

it('toont een hint zonder regel en de som met een regel', async () => {
  await act(async () => root.render(<GridSumBar item={undefined} />));
  expect(node.textContent).toContain('Kies een regel om de som te zien');
  const [r] = recalculateItems([makeCostItem({ id: 'r', rowType: 'regel', parentId: null, description: 'Tegellijm', quantity: 40, unit: 'm²', normQuantity: 2, normUnitPrice: 1.4, resourceType: 'materiaal' })]);
  await act(async () => root.render(<GridSumBar item={r} />));
  expect(node.textContent).toContain('Tegellijm');
  expect(node.querySelector('.is-result')?.textContent?.replace(/ /g, ' ')).toBe('€ 112,00');
});
