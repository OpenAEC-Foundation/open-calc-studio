import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useAppStore } from '@/state/appStore';
import { changeLanguage } from '@/i18n/config';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { makeStaartItem } from '@/services/calculation/staartDefaults';
import { chooseProjectCountry, planCountryChange, projectCountryOf, reducedRateUnavailable } from '@/services/project/projectCountry';
import { priceCountryOf } from '@/services/pricing/priceLibraries';
import { UrenStaartView } from '@/components/grid/WpCalcBottomPanel';
import { setNumberLocale } from '@/utils/formatting';
import type { CostItem, CostSchedule } from '@/types/costModel';

// Issue #115: the country of an estimate proposes library, currency and tax rows.

const initial = useAppStore.getState();
const taxRows = (high = 21, low = 9): CostItem[] => [
  makeStaartItem('staart_winst', 'Profit:', 5, 1),
  makeStaartItem('staart_btw_laag', 'Low VAT:', low, 2),
  makeStaartItem('staart_btw', 'High VAT:', high, 3),
];
const row = (items: CostItem[], type: 'staart_btw' | 'staart_btw_laag') => items.find(i => i.rowType === type)!;
const store = () => useAppStore.getState();

function load(schedule: Partial<CostSchedule> = {}, items: CostItem[] = taxRows()) {
  useAppStore.setState(initial, true);
  store().addDocument({ id: 'country-doc', items, schedule: { ...createDefaultSchedule(), ...schedule } } as never);
}

beforeEach(async () => {
  await changeLanguage('en');
  load();
});

describe('planCountryChange', () => {
  it('a new estimate in Australia gets AUD, the English library and GST 10% on both rows', () => {
    const { patch, items, replacesOwnValues } = planCountryChange({ currency: 'EUR' }, taxRows(), 'au', 'en');
    expect(patch).toEqual({ country: 'AU', priceCountry: 'AU', currency: 'AUD' });
    expect(replacesOwnValues).toBe(false);
    expect(row(items!, 'staart_btw')).toMatchObject({ description: 'GST:', staartPercentage: 10, quantity: 10 });
    expect(row(items!, 'staart_btw_laag')).toMatchObject({ description: 'GST low:', staartPercentage: 10, staartBtwBasis: null });
    // Other rows untouched.
    expect(items!.find(i => i.rowType === 'staart_winst')!.staartPercentage).toBe(5);
  });

  it('Belgium: 21% and 6%, named per UI language', () => {
    const fr = planCountryChange({ currency: 'EUR' }, taxRows(), 'BE', 'en').items!;
    expect(row(fr, 'staart_btw')).toMatchObject({ description: 'Btw high:', staartPercentage: 21 });
    expect(row(fr, 'staart_btw_laag')).toMatchObject({ description: 'Btw low:', staartPercentage: 6 });
  });

  it('a country without tax data sets the currency only', () => {
    const { patch, items } = planCountryChange({ currency: 'EUR' }, taxRows(), 'US', 'en');
    expect(patch).toEqual({ country: 'US', priceCountry: 'US', currency: 'USD' });
    expect(items).toBeNull();
  });

  it('no country: only the country is cleared', () => {
    const { patch, items } = planCountryChange({ country: 'AU', currency: 'AUD' }, taxRows(10, 10), '', 'en');
    expect(patch).toEqual({ country: undefined });
    expect(items).toBeNull();
  });

  it('a currency or rate changed by hand is reported, and kept when asked', () => {
    const own = planCountryChange({ currency: 'GBP' }, taxRows(), 'BE', 'en');
    expect(own.replacesOwnValues).toBe(true);
    const kept = planCountryChange({ currency: 'GBP' }, taxRows(), 'BE', 'en', true);
    expect(kept.patch).toEqual({ country: 'BE', priceCountry: 'BE' });
    expect(kept.items).toBeNull();
    // Rates that follow the old country are not "own" values.
    expect(planCountryChange({ country: 'AU', priceCountry: 'AU', currency: 'AUD' }, taxRows(10, 10), 'NZ', 'en').replacesOwnValues).toBe(false);
    expect(planCountryChange({ country: 'AU', priceCountry: 'AU', currency: 'AUD' }, taxRows(10, 5), 'NZ', 'en').replacesOwnValues).toBe(true);
  });

  it('passing through a country without tax data is no reason to ask (review #146)', () => {
    // BE sets 21/6; BF (no tax data) leaves them; BG must not see them as changed by hand.
    const viaBF = planCountryChange({ country: 'BF', priceCountry: 'BF', currency: 'XOF' }, taxRows(21, 6), 'BG', 'en');
    expect(viaBF.replacesOwnValues).toBe(false);
    expect(viaBF.patch.currency).toBe('EUR');
    expect(row(viaBF.items!, 'staart_btw_laag').staartPercentage).toBe(20);
    // Antarctica has no currency: the currency it left is not "own" either.
    expect(planCountryChange({ country: 'AQ', priceCountry: 'AQ', currency: 'GBP' }, taxRows(), 'DE', 'en').replacesOwnValues).toBe(false);
  });

  it('without a country, a library chosen by hand stays; the default one follows (review #146)', () => {
    expect(planCountryChange({ priceCountry: 'GB', currency: 'EUR' }, taxRows(), 'NL', 'en').patch.priceCountry).toBeUndefined();
    expect(planCountryChange({ priceCountry: 'INT', currency: 'EUR' }, taxRows(), 'NL', 'nl').patch.priceCountry).toBeUndefined();
    expect(planCountryChange({ priceCountry: 'INT', currency: 'EUR' }, taxRows(), 'NL', 'en').patch.priceCountry).toBe('NL');
    expect(planCountryChange({ currency: 'EUR' }, taxRows(), 'BE', 'nl').patch.priceCountry).toBe('BE');
  });

  it('a library chosen by hand stays; a library that followed the country follows the new one', () => {
    expect(planCountryChange({ country: 'BE', priceCountry: 'NL', currency: 'EUR' }, taxRows(21, 6), 'FR', 'en').patch.priceCountry).toBeUndefined();
    expect(planCountryChange({ country: 'BE', priceCountry: 'BE', currency: 'EUR' }, taxRows(21, 6), 'FR', 'en').patch.priceCountry).toBe('FR');
  });
});

describe('chooseProjectCountry', () => {
  it('is one undo step that restores country, currency, library and tax rows', () => {
    chooseProjectCountry('AU', () => { throw Error('no question expected'); });
    expect(projectCountryOf(store().schedule)).toBe('AU');
    expect(store().schedule.currency).toBe('AUD');
    expect(priceCountryOf(store().schedule)).toBe('AU');
    expect(row(store().items, 'staart_btw').staartPercentage).toBe(10);
    expect(store().documents.find(d => d.id === store().activeDocumentId)?.isModified).toBe(true);

    store().setItems(store().undo()!);
    expect(projectCountryOf(store().schedule)).toBeNull();
    expect(store().schedule.currency).toBe('EUR');
    expect(row(store().items, 'staart_btw').staartPercentage).toBe(21);
    expect(row(store().items, 'staart_btw_laag').staartPercentage).toBe(9);

    store().setItems(store().redo()!);
    expect(projectCountryOf(store().schedule)).toBe('AU');
    expect(store().schedule.currency).toBe('AUD');
  });

  it('asks before replacing a currency set by hand; cancel keeps it and changes only the country', () => {
    load({ currency: 'GBP' });
    const confirm = vi.fn((_message: string) => false);
    chooseProjectCountry('BE', confirm);
    expect(confirm).toHaveBeenCalledOnce();
    expect(confirm.mock.calls[0][0]).toContain('Belgium');
    expect(projectCountryOf(store().schedule)).toBe('BE');
    expect(store().schedule.currency).toBe('GBP');
    expect(row(store().items, 'staart_btw_laag').staartPercentage).toBe(9);

    load({ currency: 'GBP' });
    chooseProjectCountry('BE', () => true);
    expect(store().schedule.currency).toBe('EUR');
    expect(row(store().items, 'staart_btw_laag').staartPercentage).toBe(6);
  });

  it('choices one after another (arrow keys in the list) are one undo step', () => {
    const before = store().undoStack.length;
    chooseProjectCountry('AT');
    chooseProjectCountry('AU');
    chooseProjectCountry('BE');
    expect(store().undoStack.length).toBe(before + 1);
    store().setItems(store().undo()!);
    expect(projectCountryOf(store().schedule)).toBeNull();
    expect(store().schedule.currency).toBe('EUR');
    expect(priceCountryOf(store().schedule)).toBe(priceCountryOf(createDefaultSchedule()));
    expect(row(store().items, 'staart_btw').staartPercentage).toBe(21);
  });
});

describe('low tax row without a reduced rate', () => {
  it('is unavailable only while the country has none and the row carries the standard rate', () => {
    expect(reducedRateUnavailable({ country: 'AU' }, taxRows(10, 10), 'en')).toEqual({ country: 'AU', rate: 10, name: 'GST' });
    expect(reducedRateUnavailable({ country: 'AU' }, taxRows(10, 5), 'en')).toBeNull();
    expect(reducedRateUnavailable({ country: 'NL' }, taxRows(), 'en')).toBeNull();
    expect(reducedRateUnavailable({}, taxRows(10, 10), 'en')).toBeNull();
  });

  describe('in Hours & markups', () => {
    let root: Root | undefined;
    let node: HTMLDivElement;

    beforeEach(async () => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      setNumberLocale('en-US');
      node = document.createElement('div');
      document.body.appendChild(node);
      root = createRoot(node);
    });

    afterEach(async () => {
      if (root) await act(async () => root!.unmount());
      root = undefined;
      node.remove();
      setNumberLocale(null);
    });

    it('is left out in Australia, and works as usual in the Netherlands', async () => {
      chooseProjectCountry('AU');
      await act(async () => root!.render(<UrenStaartView />));
      // No reduced rate and nothing on it: no row (#189).
      expect(node.textContent).not.toContain('GST low');
      expect(node.textContent).toContain('GST');

      chooseProjectCountry('NL');
      await act(async () => root!.render(<UrenStaartView />));
      expect(node.querySelector('tr[aria-disabled="true"]')).toBeNull();
      expect(node.textContent).toContain('Btw low');
    });

    it('stays, greyed out with the reason, while rows are still marked low', async () => {
      const store = useAppStore.getState();
      const id = store.addItem(null);
      store.updateItem(id, 'quantity', 1);
      store.updateItem(id, 'materialPrice', 1000);
      store.updateItem(id, 'btwTarief', 'laag');
      chooseProjectCountry('AU');
      await act(async () => root!.render(<UrenStaartView />));
      const low = node.querySelector('tr[aria-disabled="true"]');
      expect(low?.textContent).toContain('GST low');
      expect(low?.textContent).toContain('Australia has no reduced GST rate for construction: rows marked low pay 10%.');
      expect(low?.querySelector('input')).toBeNull();
    });
  });
});
