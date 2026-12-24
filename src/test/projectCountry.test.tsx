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

  it('a country without tax data sets the currency, and both rates to 0 %', () => {
    const { patch, items, replacesOwnValues } = planCountryChange({ currency: 'EUR' }, taxRows(), 'US', 'en');
    expect(patch).toEqual({ country: 'US', priceCountry: 'US', currency: 'USD' });
    expect(replacesOwnValues).toBe(false);
    expect(row(items!, 'staart_btw')).toMatchObject({ staartPercentage: 0, quantity: 0 });
    expect(row(items!, 'staart_btw_laag')).toMatchObject({ staartPercentage: 0, quantity: 0 });
    expect(items!.find(i => i.rowType === 'staart_winst')!.staartPercentage).toBe(5);
    // Without tax rows there is nothing to set.
    expect(planCountryChange({ currency: 'EUR' }, [], 'US', 'en').items).toBeNull();
  });

  it('a rate typed by hand is asked about, on the way in and on the way out of such a country', () => {
    const into = planCountryChange({ country: 'DE', priceCountry: 'DE', currency: 'EUR' }, taxRows(16, 16), 'US', 'en');
    expect(into.replacesOwnValues).toBe(true);
    expect(planCountryChange({ country: 'DE', priceCountry: 'DE', currency: 'EUR' }, taxRows(16, 16), 'US', 'en', true).items).toBeNull();

    const us = { country: 'US', priceCountry: 'US', currency: 'USD' };
    expect(planCountryChange(us, taxRows(8.25, 0), 'DE', 'en').replacesOwnValues).toBe(true);
    // 0 % is what the country set, not a rate of the user's own.
    const back = planCountryChange(us, taxRows(0, 0), 'NL', 'en');
    expect(back.replacesOwnValues).toBe(false);
    expect([row(back.items!, 'staart_btw').staartPercentage, row(back.items!, 'staart_btw_laag').staartPercentage]).toEqual([21, 9]);
    // The app's own 21/9, from an earlier version: no question either.
    expect(planCountryChange(us, taxRows(21, 9), 'DE', 'en').replacesOwnValues).toBe(false);
    // A rate of the user's own may be that of another country (18 % is also Malta's).
    const india = { country: 'IN', priceCountry: 'IN', currency: 'INR' };
    expect(planCountryChange(india, taxRows(18, 18), 'DE', 'en').replacesOwnValues).toBe(true);
    expect(planCountryChange(us, [makeStaartItem('staart_btw', 'Tax', 10, 1)], 'DE', 'en').replacesOwnValues).toBe(true);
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
    // BE sets 21/6; BF (no tax data) sets 0/0; BG must not see that as changed by hand.
    const inBF = planCountryChange({ country: 'BE', priceCountry: 'BE', currency: 'EUR' }, taxRows(21, 6), 'BF', 'en');
    expect([inBF.replacesOwnValues, row(inBF.items!, 'staart_btw').description]).toEqual([false, 'High VAT:']);
    const viaBF = planCountryChange({ country: 'BF', priceCountry: 'BF', currency: 'XOF' }, inBF.items!, 'BG', 'en');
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

  it('to a country without a known rate and back: 0 %, then the rates of the country, each undone in one step', () => {
    chooseProjectCountry('US', () => { throw Error('no question expected'); });
    const rates = () => [row(store().items, 'staart_btw').staartPercentage, row(store().items, 'staart_btw_laag').staartPercentage];
    expect(rates()).toEqual([0, 0]);
    // A change in between: the next choice is a step of its own.
    store().setItems([...store().items]);
    chooseProjectCountry('BE', () => { throw Error('no question expected'); });
    expect(rates()).toEqual([21, 6]);
    store().setItems(store().undo()!);
    expect([projectCountryOf(store().schedule), store().schedule.currency, ...rates()]).toEqual(['US', 'USD', 0, 0]);
    store().setItems(store().undo()!);
    expect([projectCountryOf(store().schedule), store().schedule.currency, ...rates()]).toEqual([null, 'EUR', 21, 9]);

    // An own rate stays when the user says no.
    load({ country: 'DE', priceCountry: 'DE' }, taxRows(16, 16));
    chooseProjectCountry('US', () => false);
    expect([projectCountryOf(store().schedule), ...rates()]).toEqual(['US', 16, 16]);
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

    it('says that no rate is known until one is filled in', async () => {
      chooseProjectCountry('US');
      await act(async () => root!.render(<UrenStaartView />));
      expect(node.textContent).toContain('Enter the percentage yourself.');
      await act(async () => { store().updateItem(row(store().items, 'staart_btw').id, 'staartPercentage', 8); });
      expect(node.textContent).not.toContain('Enter the percentage yourself.');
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
