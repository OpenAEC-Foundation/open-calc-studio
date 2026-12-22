import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { changeLanguage, loadLocale } from '@/i18n/config';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { makeStaartItem } from '@/services/calculation/staartDefaults';
import { chooseProjectCountry, planCountryChange } from '@/services/project/projectCountry';
import { isAutomaticTaxCaption, ownTaxCaptions } from '@/services/project/taxCaption';
import { executeDesktopCommand } from '@/services/mcp/desktopCommand';
import type { CostItem, CostSchedule } from '@/types/costModel';

// Issue #178: choosing a country renames the tax rows only while their caption
// is one the app wrote; a caption the user wrote stays.

const initial = useAppStore.getState();
const store = () => useAppStore.getState();
const rows = (high: string, low: string, highPct = 21, lowPct = 9): CostItem[] => [
  makeStaartItem('staart_winst', 'Profit:', 5, 1),
  makeStaartItem('staart_btw_laag', low, lowPct, 2),
  makeStaartItem('staart_btw', high, highPct, 3),
];
const row = (items: CostItem[], type: 'staart_btw' | 'staart_btw_laag') => items.find(i => i.rowType === type)!;

function load(items: CostItem[], schedule: Partial<CostSchedule> = {}) {
  useAppStore.setState(initial, true);
  store().addDocument({ id: 'doc-178', items, schedule: { ...createDefaultSchedule(), ...schedule } } as never);
}

beforeEach(async () => { await changeLanguage('en'); });
afterEach(() => { useAppStore.setState(initial, true); });

describe('isAutomaticTaxCaption', () => {
  it('knows the captions the app writes, in loaded languages and for every tax name', async () => {
    await loadLocale('nl'); await loadLocale('fr'); await loadLocale('de');
    for (const caption of ['High VAT:', 'Low VAT:', 'GST:', 'GST low:', 'Btw high:', 'IVA:', 'IVA high:', 'Btw hoog:', 'BTW laag:', 'btw  hoog:',
      'TVA normale :', 'TVA réduite :', 'MwSt. voll:', 'USt. ermäßigt:', 'TVA hoog:', '', '   ']) {
      expect(isAutomaticTaxCaption(caption), caption).toBe(true);
    }
  }, 60_000);

  it('treats any other text as the user\'s own, also in old files', () => {
    for (const caption of ['Btw 21% (woning ouder dan 2 jaar)', 'Omzetbelasting:', 'High:', 'VAT', 'Tax on materials:', 'Foo high:', 'GST 10%:']) {
      expect(isAutomaticTaxCaption(caption), caption).toBe(false);
    }
  });
});

describe('choosing a country', () => {
  it('keeps a caption the user wrote, renames an automatic one, and still sets the rates', () => {
    const { items } = planCountryChange({ currency: 'EUR' }, rows('VAT on labour (21%)', 'Low VAT:'), 'AU', 'en');
    expect(row(items!, 'staart_btw')).toMatchObject({ description: 'VAT on labour (21%)', staartPercentage: 10, quantity: 10 });
    expect(row(items!, 'staart_btw_laag')).toMatchObject({ description: 'GST low:', staartPercentage: 10 });
  });

  it('rates and amounts come out the same whether a caption is kept or not', () => {
    const own = planCountryChange({ currency: 'EUR' }, rows('Mine high', 'Mine low'), 'BE', 'en').items!;
    const auto = planCountryChange({ currency: 'EUR' }, rows('High VAT:', 'Low VAT:'), 'BE', 'en').items!;
    const numbers = (items: CostItem[]) => items.map(i => [i.rowType, i.staartPercentage, i.quantity, i.staartBtwBasis]);
    expect(numbers(own)).toEqual(numbers(auto));
  });

  it('reports the own captions, and replaces them only when asked', () => {
    const plain = planCountryChange({ currency: 'EUR' }, rows('Mine:', 'Low VAT:'), 'AU', 'en');
    expect(plain.ownCaptions).toEqual(['Mine:']);
    const replaced = planCountryChange({ currency: 'EUR' }, rows('Mine:', 'Low VAT:'), 'AU', 'en', false, true);
    expect(row(replaced.items!, 'staart_btw').description).toBe('GST:');
    expect(replaced.ownCaptions).toEqual([]);
    // Automatic captions only: nothing to ask.
    expect(planCountryChange({ currency: 'EUR' }, rows('High VAT:', 'Low VAT:'), 'AU', 'en').ownCaptions).toEqual([]);
  });

  it('asks once, with the caption and the country in the question; no keeps it, yes replaces it', () => {
    const keep = vi.fn((_message: string) => false);
    load(rows('Belasting werk:', 'High VAT:'));
    chooseProjectCountry('BE', () => true, keep);
    expect(keep).toHaveBeenCalledOnce();
    expect(keep.mock.calls[0][0]).toContain('"Belasting werk:"');
    expect(keep.mock.calls[0][0]).toContain('Belgium');
    expect(row(store().items, 'staart_btw').description).toBe('Belasting werk:');
    expect(row(store().items, 'staart_btw_laag').description).toBe('Btw low:');

    load(rows('Belasting werk:', 'High VAT:'));
    chooseProjectCountry('BE', () => true, () => true);
    expect(row(store().items, 'staart_btw').description).toBe('Btw high:');
  });

  it('asks nothing when the captions are the app\'s own', () => {
    load(rows('High VAT:', 'Low VAT:'));
    chooseProjectCountry('AU', () => { throw Error('no question expected'); });
    expect(row(store().items, 'staart_btw').description).toBe('GST:');
  });

  it('keeping the rates (no to the first question) does not ask about captions', () => {
    load(rows('Mine:', 'Low VAT:', 19, 7));
    const captions = vi.fn(() => true);
    chooseProjectCountry('AU', () => false, captions);
    expect(captions).not.toHaveBeenCalled();
    expect(row(store().items, 'staart_btw')).toMatchObject({ description: 'Mine:', staartPercentage: 19 });
  });

  it('kept through several countries, also on the name-only Mexico path', () => {
    load(rows('Belasting werk:', 'High VAT:'));
    for (const code of ['BE', 'MX', 'FR']) chooseProjectCountry(code, () => true, () => false);
    expect(row(store().items, 'staart_btw').description).toBe('Belasting werk:');
    expect(row(store().items, 'staart_btw_laag').description).toBe('TVA low:');
  });

  it('undo and redo bring back exactly the captions there were', () => {
    load(rows('Mine:', 'Low VAT:'));
    chooseProjectCountry('AU', () => true, () => false);
    expect(row(store().items, 'staart_btw_laag').description).toBe('GST low:');
    store().setItems(store().undo()!);
    expect(row(store().items, 'staart_btw').description).toBe('Mine:');
    expect(row(store().items, 'staart_btw_laag').description).toBe('Low VAT:');
    store().setItems(store().redo()!);
    expect(row(store().items, 'staart_btw').description).toBe('Mine:');
    expect(row(store().items, 'staart_btw_laag').description).toBe('GST low:');
  });

  it('a reopened file needs no marker: the caption itself decides', () => {
    const saved = JSON.parse(JSON.stringify(rows('Mine:', 'Low VAT:'))) as CostItem[];
    load(saved);
    chooseProjectCountry('NZ', () => true, () => false);
    expect(row(store().items, 'staart_btw').description).toBe('Mine:');
    expect(ownTaxCaptions(store().items).map(i => i.description)).toEqual(['Mine:']);
  });

  it('the MCP command keeps it and says which captions stayed', async () => {
    load(createDefaultItems());
    const items = store().items.map(i => i.rowType === 'staart_btw' ? { ...i, description: 'Own tax caption' } : i);
    store().setItems(items);
    const result = await executeDesktopCommand('project.setCountry', { country: 'AU', replaceOwnValues: true }) as { ownTaxCaptions: string[] };
    expect(result.ownTaxCaptions).toEqual(['Own tax caption']);
    expect(row(store().items, 'staart_btw')).toMatchObject({ description: 'Own tax caption', staartPercentage: 10 });
    expect(row(store().items, 'staart_btw_laag').description).toBe('GST low:');
    load(store().items.map(i => i.rowType === 'staart_btw' ? { ...i, description: 'Own tax caption' } : i));
    const replaced = await executeDesktopCommand('project.setCountry', { country: 'NZ', replaceOwnValues: true, replaceOwnCaptions: true }) as { ownTaxCaptions: string[] };
    expect(replaced.ownTaxCaptions).toEqual([]);
    expect(row(store().items, 'staart_btw').description).toBe('GST:');
    await expect(executeDesktopCommand('project.setCountry', { country: 'NZ', replaceOwnCaptions: 'yes' })).rejects.toThrow();
  });
});
