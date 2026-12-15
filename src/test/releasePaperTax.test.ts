import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import i18next, { LANGUAGES, changeLanguage, loadLocale } from '@/i18n/config';
import { defaultSettings, loadSettings, saveSettings } from '@/utils/settings';
import { setCountryDetector } from '@/services/project/newEstimateCountry';
import { cssPageSize, defaultPageSize } from '@/services/print/paperSizes';
import { generatePrintHtml } from '@/services/print/printService';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { buildOfferteRequest } from '@/services/offerte/offerteRequest';
import { executeDesktopCommand } from '@/services/mcp/desktopCommand';
import { createDefaultItems } from '@/data/defaultBudget';
import { taxDefaultsOf } from '@/data/country-defaults';
import { getReportLabels, makeReportContext } from '@/i18n/reportI18n';

const initial = useAppStore.getState();
const state = () => useAppStore.getState();
beforeEach(async () => { useAppStore.setState(initial, true); await changeLanguage('en'); setCountryDetector(() => null); });
afterEach(() => { useAppStore.setState(initial, true); setCountryDetector(() => null); });

describe('paper preferences and all browser report layouts (#176)', () => {
  it('starts on Letter for US/MX only and honours the computer country on first start', () => {
    expect(defaultPageSize('US')).toBe('Letter'); expect(defaultPageSize('mx')).toBe('Letter');
    expect(defaultPageSize('NL')).toBe('A4');
    setCountryDetector(() => 'MX'); state().setSettings({ ...defaultSettings });
    expect(state().pageSize).toBe('Letter');
    state().setSettings({ ...defaultSettings, reportPageSize: 'A3' }); expect(state().pageSize).toBe('A3');
  });
  it('persists an explicit paper choice and restores it before rendering', async () => {
    state().setPageSize('Tabloid'); expect(state().settings.reportPageSize).toBe('Tabloid');
    await saveSettings(state().settings); const settings = await loadSettings();
    useAppStore.setState({ pageSize: 'A4' }); state().setSettings(settings);
    expect(state().pageSize).toBe('Tabloid');
    expect(buildOfferteRequest().pageSize).toBe('Tabloid');
  });
  it('rejects invalid paper without mutating state', () => {
    expect(() => state().setPageSize('B5' as never)).toThrow(); expect(state().pageSize).toBe(initial.pageSize);
  });
  it.each(['bouw1', 'ibis', 'directie'] as const)('uses the selected sheet, always landscape, for %s', async view => {
    for (const paper of ['A4','A3','Letter','Tabloid'] as const) {
      const html = await generatePrintHtml(createDefaultSchedule(), [], view, true, undefined, undefined, 'portrait', paper, 'en');
      expect(html).toContain(`size: ${cssPageSize(paper, 'landscape')};`);
      expect(html).not.toContain('size: A4 landscape');
      expect(html).not.toContain('NaNpx');
    }
  });
});

describe('country-specific tax labels (#172)', () => {
  it('switches UI labels on country choice, document switch and undo without changing interpolated user text', async () => {
    state().setSchedule({ country: 'AU' }); expect(i18next.t('totalInclVat')).toBe('Total incl. GST');
    expect(i18next.t('chat.localTotal', { total: 'VAT Company Ltd', list: '' })).toContain('VAT Company Ltd');
    expect(i18next.t('chat.localTotal', { total: 'VAT Company Ltd', list: '' })).toContain('excl. GST');
    state().setSchedule({ country: 'MX' }); expect(i18next.t('totalInclVat')).toBe('Total incl. IVA');
    state().setSchedule({ country: undefined }); expect(i18next.t('totalInclVat')).toBe('Total incl. VAT');
    await changeLanguage('nl'); expect(i18next.t('totalInclVat')).toBe('Totaal incl. BTW');
  });
  it('uses the source project country for HTML and PDF labels, independently of the active project', async () => {
    state().setSchedule({ country: 'MX' });
    const labels = await getReportLabels('en', 'AU');
    expect(labels['totals.contractSumExclVat']).toBe('Contract sum excl. GST');
    expect(labels['footer.page']).toBe('Page {{page}} / {{total}}');
    expect(Object.values(labels).some(label => label.includes('taxName'))).toBe(false);
    const html = await generatePrintHtml({ ...createDefaultSchedule(), country: 'AU' }, [], 'bouw1', true, undefined, undefined, 'landscape', 'Letter', 'en');
    expect(html).toContain('GST'); expect(html).not.toContain('VAT');
    expect(html).not.toContain('IVA');
    const context = makeReportContext('en', 'AU'); state().setSchedule({ country: 'NL' });
    expect(context.t('staart.totalVat')).toBe('Total GST');
  });
  it('creates a new no-country estimate without inheriting the active estimate tax word', () => {
    state().setSchedule({ country: 'AU' });
    const rows = createDefaultItems().filter(item => item.rowType === 'staart_btw');
    expect(rows[0].description).not.toContain('GST');
  });
  it('exposes an explicit, undoable country command without guessing Mexico tax rates', async () => {
    state().setItems(createDefaultItems());
    const rates = state().items.filter(item => item.rowType.startsWith('staart_btw')).map(item => item.staartPercentage);
    await executeDesktopCommand('project.setCountry', { country: 'MX' });
    expect(state().schedule.country).toBe('MX'); expect(taxDefaultsOf('MX')).toBeNull();
    expect(state().items.filter(item => item.rowType.startsWith('staart_btw')).map(item => item.staartPercentage)).toEqual(rates);
    expect(state().items.find(item => item.rowType === 'staart_btw')!.description).toContain('IVA');
    expect(state().undoStack).toHaveLength(1);
    await expect(executeDesktopCommand('project.setCountry', { country: 'ZZ' })).rejects.toThrow();
  });
  it.each(LANGUAGES.filter(lang => lang.code !== 'auto').map(lang => lang.code))('substitutes the tax name in %s, leaving the original no-country label intact', async lang => {
    await loadLocale(lang); state().setSchedule({ country: 'AU' });
    const text = i18next.t('totalInclVat', { lng: lang }); const raw = i18next.getResource(lang, 'common', 'totalInclVat') as string;
    if (raw.includes('taxName')) expect(text).toContain('GST');
    else expect(text).toBe(raw);
    expect(text).not.toContain('{{');
    const labels = await getReportLabels(lang, 'AU'); expect(labels['staart.totalVat']).toContain('GST');
    const original = await getReportLabels(lang, null); expect(original['staart.totalVat']).not.toContain('{{');
  });
});
