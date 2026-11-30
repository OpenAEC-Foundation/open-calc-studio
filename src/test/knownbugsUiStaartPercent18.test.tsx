import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useAppStore } from '@/state/appStore';
import { changeLanguage } from '@/i18n/config';
import { UrenStaartView } from '@/components/grid/WpCalcBottomPanel';
import { makeStaartItem } from '@/services/calculation/staartDefaults';
import { setNumberLocale } from '@/utils/formatting';

// Vervolg op knownbug 18: de strikte getallezer las "5%" niet meer, terwijl
// een procentteken in een percentageveld heel gewoon is.
describe('staartpercentage met procentteken (vervolg knownbug 18)', () => {
  const initial = useAppStore.getState();
  let root: Root | undefined;
  let node: HTMLDivElement;
  let winstId = '';

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await changeLanguage('en');
    setNumberLocale('nl-NL');
    useAppStore.setState(initial, true);
    const winst = makeStaartItem('staart_winst', 'Winst', 3, 1);
    winstId = winst.id;
    useAppStore.getState().addDocument({ id: 'pct-doc', items: [winst] });
    node = document.createElement('div');
    document.body.appendChild(node);
    root = createRoot(node);
    await act(async () => root!.render(<UrenStaartView />));
  });

  afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    root = undefined;
    node.remove();
    setNumberLocale(null);
  });

  const pct = () => useAppStore.getState().items.find((i) => i.id === winstId)!.staartPercentage;
  // Het enige percentageveld in de staarttabel (de urentabel heeft andere velden).
  const field = () => [...node.querySelectorAll<HTMLInputElement>('input[type="text"]')]
    .find((i) => i.style.width === '50px')!;
  const commit = async (text: string) => {
    const input = field();
    input.value = text;
    await act(async () => { input.focus(); input.blur(); });
  };

  it('"5%" en "7,5 %" worden 5 en 7,5', async () => {
    expect(pct()).toBe(3);
    await commit('5%');
    expect(pct()).toBe(5);
    await commit('7,5 %');
    expect(pct()).toBe(7.5);
  });

  it('onleesbare tekst laat het percentage staan en zet het oude getal terug in het veld', async () => {
    await commit('abc');
    expect(pct()).toBe(3);
    expect(field().value).toBe('3');
  });
});
