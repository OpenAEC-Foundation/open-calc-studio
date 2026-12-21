import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsDialog from '@/components/settings/SettingsDialog';
import GaebBidderDialog from '@/components/backstage/GaebBidderDialog';
import { CompanyDetailsCard } from '@/components/report/CompanyDetailsCard';
import { useAppStore } from '@/state/appStore';
import { defaultCompanyInfo } from '@/state/slices/companySlice';
import { defaultSettings } from '@/utils/settings';
import { companyPostal, companyPostalLine, sameCompanyDetails, withCompanyDefaults } from '@/services/company/companyDetails';
import { bidderFromCompany } from '@/services/export/gaebX84Exporter';
import { buildInschrijfstaatRows } from '@/services/export/inschrijfstaatExporter';
import { createDefaultSchedule } from '@/data/defaultBudget';
import i18next from '@/i18n/config';

const mocks = vi.hoisted(() => ({ set: vi.fn(async () => {}) }));
vi.mock('@/utils/store', () => ({ storeGet: async () => null, storeSet: mocks.set, storeDelete: async () => {} }));

const DEFAULTS = { name: 'Bouwbedrijf De Vries', postalAddress: 'Dorpsstraat 1', postalCode: '1234 AB', postalCity: 'Delft', email: 'info@example.org' };

let node: HTMLDivElement, root: Root;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState({ settings: { ...defaultSettings }, companyInfo: { ...defaultCompanyInfo } });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')];
const button = (text: string) => buttons().find((b) => b.textContent?.trim() === text)!;
const inputFor = (label: string) => {
  const l = [...document.querySelectorAll('label')].find((x) => x.textContent?.replace(' *', '').trim() === label)!;
  return (l.htmlFor ? document.getElementById(l.htmlFor) : l.querySelector('input')) as HTMLInputElement;
};
async function type(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(input, text); input.dispatchEvent(new Event('input', { bubbles: true })); });
}

describe('company details (#197 follow-up)', () => {
  it('reads postcode and city from old files (one field) and new ones (two fields)', () => {
    expect(companyPostal({ postalCity: '1234 AB Delft' })).toEqual({ postalCode: '1234 AB', city: 'Delft' });
    expect(companyPostal({ postalCode: 'SW1A 1AA', postalCity: 'London' })).toEqual({ postalCode: 'SW1A 1AA', city: 'London' });
    expect(companyPostal({ postalCode: '', postalCity: '1234 AB Delft' })).toEqual({ postalCode: '', city: '1234 AB Delft' });
    expect(companyPostalLine({ postalCode: '70327', postalCity: 'Stuttgart' })).toBe('70327 Stuttgart');
    expect(bidderFromCompany({ name: 'X', postalAddress: 'A 1', postalCode: 'SW1A 1AA', postalCity: 'London' }))
      .toMatchObject({ postalCode: 'SW1A 1AA', city: 'London' });
  });

  it('fills an estimate without a company from the preferences, and leaves one with a company alone', () => {
    const empty = { ...defaultCompanyInfo, logoLeft: 'logo' };
    expect(withCompanyDefaults(empty, DEFAULTS)).toMatchObject({ ...DEFAULTS, phone: '', logoLeft: 'logo' });
    const own = { ...defaultCompanyInfo, name: 'Ander BV' };
    expect(withCompanyDefaults(own, DEFAULTS)).toBe(own);
    expect(withCompanyDefaults(empty, undefined)).toBe(empty);
    expect(sameCompanyDetails({ ...defaultCompanyInfo, ...DEFAULTS }, DEFAULTS)).toBe(true);
    expect(sameCompanyDetails({ ...defaultCompanyInfo, name: 'Ander BV' }, DEFAULTS)).toBe(false);
  });

  it('a new estimate starts with the company from the preferences', () => {
    useAppStore.setState({ settings: { ...defaultSettings, companyDefaults: DEFAULTS } });
    useAppStore.getState().addDocument();
    expect(useAppStore.getState().companyInfo).toMatchObject(DEFAULTS);
    useAppStore.setState({ settings: { ...defaultSettings } });
    useAppStore.getState().addDocument();
    expect(useAppStore.getState().companyInfo.name).toBe('');
  });

  it('Preferences > Company saves the default on Save, not before', async () => {
    await act(async () => root.render(<SettingsDialog open theme="light" onClose={vi.fn()} onThemeChange={vi.fn()} />));
    await act(async () => button(i18next.t('tabs.company', { ns: 'settings' })).click());
    await type(inputFor(i18next.t('company')), 'Bau GmbH');
    await type(inputFor(i18next.t('projectInfo.companyPostalCode')), '70327');
    expect(useAppStore.getState().settings.companyDefaults).toBeUndefined();
    await act(async () => button(i18next.t('save')).click());
    expect(useAppStore.getState().settings.companyDefaults).toEqual({ name: 'Bau GmbH', postalCode: '70327' });
    expect(useAppStore.getState().settings.companyRemember).toBe(true);
  });

  it('Project details: changes to your company become the default when you leave the fields', async () => {
    useAppStore.setState({ settings: { ...defaultSettings, companyDefaults: DEFAULTS } });
    await act(async () => root.render(<CompanyDetailsCard />));
    await act(async () => button(i18next.t('projectInfo.companyFillFromDefaults')).click());
    expect(useAppStore.getState().companyInfo).toMatchObject(DEFAULTS);
    expect(buttons().length).toBe(0);
    const city = inputFor(i18next.t('projectInfo.companyCity'));
    await type(city, 'Rotterdam');
    expect(useAppStore.getState().companyInfo.postalCity).toBe('Rotterdam');
    expect(useAppStore.getState().settings.companyDefaults?.postalCity).toBe('Delft');
    await act(async () => { city.focus(); city.blur(); });
    expect(useAppStore.getState().settings.companyDefaults?.postalCity).toBe('Rotterdam');
  });

  it('Project details: nothing is remembered when switched off, or when you only looked', async () => {
    useAppStore.setState({ settings: { ...defaultSettings, companyDefaults: DEFAULTS }, companyInfo: { ...defaultCompanyInfo, name: 'Collega BV' } });
    await act(async () => root.render(<CompanyDetailsCard />));
    await act(async () => root.unmount());
    expect(useAppStore.getState().settings.companyDefaults?.name).toBe(DEFAULTS.name);
    root = createRoot(node);
    useAppStore.setState({ settings: { ...defaultSettings, companyDefaults: DEFAULTS, companyRemember: false } });
    await act(async () => root.render(<CompanyDetailsCard />));
    const name = inputFor(i18next.t('company'));
    await type(name, 'Ander BV');
    await act(async () => { name.focus(); name.blur(); });
    expect(useAppStore.getState().companyInfo.name).toBe('Ander BV');
    expect(useAppStore.getState().settings.companyDefaults?.name).toBe(DEFAULTS.name);
  });

  it('the GAEB bid asks "is this right?" when the company is complete, and the fields when it is not', async () => {
    const onConfirm = vi.fn();
    const full = { name: 'Bau GmbH', street: 'Hauptstr. 1', postalCode: '70327', city: 'Stuttgart' };
    await act(async () => root.render(<GaebBidderDialog open initial={full} onCancel={vi.fn()} onConfirm={onConfirm} />));
    expect(document.querySelector('.gaeb-bidder-summary')?.textContent).toContain('70327 Stuttgart');
    expect(document.querySelector('[role=dialog] input')).toBeNull();
    await act(async () => button('Export bid').click());
    expect(onConfirm).toHaveBeenCalledWith(full);
    await act(async () => button('Change').click());
    expect(inputFor(i18next.t('projectInfo.companyCity')).value).toBe('Stuttgart');

    await act(async () => root.render(<GaebBidderDialog open={false} initial={full} onCancel={vi.fn()} onConfirm={onConfirm} />));
    await act(async () => root.render(<GaebBidderDialog open initial={{ ...full, postalCode: '' }} onCancel={vi.fn()} onConfirm={onConfirm} />));
    expect(document.querySelector('.gaeb-bidder-summary')).toBeNull();
    expect(button('Export bid').disabled).toBe(true);
  });

  it('the GAEB bid shows what the export will report before Export', async () => {
    const full = { name: 'Bau GmbH', street: 'Hauptstr. 1', postalCode: '70327', city: 'Stuttgart' };
    await act(async () => root.render(<GaebBidderDialog open initial={full} warnings={['9 items have no unit price.']} onCancel={vi.fn()} onConfirm={vi.fn()} />));
    expect(document.querySelector('.gaeb-bidder-warnings')?.textContent).toContain('9 items have no unit price.');
    expect(button('Export bid').disabled).toBe(false);
  });

  it('exchange formats with one field get postcode and city together', () => {
    const rows = buildInschrijfstaatRows(createDefaultSchedule(), [], { ...defaultCompanyInfo, postalCode: '1234 AB', postalCity: 'Delft' });
    expect(rows[5][2]).toBe('1234 AB Delft');
  });
});
