// #161 / #189: a markup on the direct costs (Spanish GG and BI, staartBasis
// 'kostprijs') shows that in its base choice. Since #189 there is no extra
// "Direct costs" note under the amount any more (Berend found it noisy).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useAppStore } from '@/state/appStore';
import { changeLanguage } from '@/i18n/config';
import { UrenStaartView } from '@/components/grid/WpCalcBottomPanel';
import { makeStaartItem } from '@/services/calculation/staartDefaults';

describe('markups panel: base note for markups on the direct costs (#161)', () => {
  const initial = useAppStore.getState();
  let root: Root | undefined;
  let node: HTMLDivElement;

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await changeLanguage('en');
    useAppStore.setState(initial, true);
    const gg = { ...makeStaartItem('staart_ak', 'Gastos generales', 13, 1), staartBasis: 'kostprijs' as const };
    const winst = makeStaartItem('staart_winst', 'Profit', 3, 2);
    useAppStore.getState().addDocument({ id: 'base-note-doc', items: [gg, winst] });
    node = document.createElement('div');
    document.body.appendChild(node);
    root = createRoot(node);
    await act(async () => root!.render(<UrenStaartView />));
  });

  afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    root = undefined;
    node.remove();
  });

  // Since #189 the name is a field.
  const rowOf = (name: string) =>
    [...node.querySelectorAll('tr')].find((tr) => tr.querySelector<HTMLInputElement>('.hm-input-name')?.value === name);

  it('shows the base as a choice, without a note under the amount', () => {
    const gg = rowOf('Gastos generales');
    const profit = rowOf('Profit');
    expect(gg?.querySelector<HTMLSelectElement>('.hm-base-select')?.value).toBe('kostprijs');
    expect(profit?.querySelector<HTMLSelectElement>('.hm-base-select')?.value).not.toBe('kostprijs');
    expect(node.querySelector('.hm-base-note')).toBeNull();
  });
});
