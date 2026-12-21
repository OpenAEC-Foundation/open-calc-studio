// #161: a markup on the direct costs (Spanish GG and BI, staartBasis
// 'kostprijs') says so under its base amount; a stacked markup does not.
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

  const rowOf = (name: string) =>
    [...node.querySelectorAll('tr')].find((tr) => tr.querySelector('td')?.textContent?.includes(name));

  it('shows "Direct costs" under the base of a markup on the direct costs only', () => {
    expect(rowOf('Gastos generales')?.querySelector('.hm-base-note')?.textContent).toBe('Direct costs');
    expect(rowOf('Profit')?.querySelector('.hm-base-note')).toBeNull();
  });
});
