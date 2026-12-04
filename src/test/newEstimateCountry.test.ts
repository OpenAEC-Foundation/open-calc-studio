import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { changeLanguage } from '@/i18n/config';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { detectCountry, newEstimateCountry, setCountryDetector } from '@/services/project/newEstimateCountry';
import { chooseProjectCountry, projectCountryOf } from '@/services/project/projectCountry';
import { priceCountryOf } from '@/services/pricing/priceLibraries';

// Issue #115 step 3: a new estimate starts with the country chosen last, or
// the country of this computer.

const initial = useAppStore.getState();
const store = () => useAppStore.getState();
const taxRow = (type: 'staart_btw' | 'staart_btw_laag') => store().items.find(i => i.rowType === type)!;
const newEstimate = () => store().addDocument({ items: createDefaultItems() });

beforeEach(async () => {
  await changeLanguage('en');
  useAppStore.setState(initial, true);
});

afterEach(() => setCountryDetector(() => null));

describe('detectCountry', () => {
  it('uses the time zone first, also when the language says another country', () => {
    expect(detectCountry({ timeZone: 'Europe/Brussels', languages: ['nl-NL'] })).toBe('BE');
    expect(detectCountry({ timeZone: 'Europe/Amsterdam', languages: ['en-US'] })).toBe('NL');
    expect(detectCountry({ timeZone: 'Europe/Luxembourg' })).toBe('LU');
  });

  it('knows the old names browsers still report', () => {
    expect(detectCountry({ timeZone: 'Asia/Calcutta' })).toBe('IN');
    expect(detectCountry({ timeZone: 'Europe/Kiev' })).toBe('UA');
    expect(detectCountry({ timeZone: 'US/Eastern' })).toBe('US');
  });

  it('falls back to the region of the preferred languages, in order', () => {
    expect(detectCountry({ timeZone: 'UTC', languages: ['en', 'en-AU', 'nl-BE'] })).toBe('AU');
    expect(detectCountry({ timeZone: 'Etc/GMT', languages: ['pt_BR'] })).toBe('BR');
    expect(detectCountry({ languages: ['zh-Hant-TW'] })).toBe('TW');
  });

  it('says nothing when neither tells a country', () => {
    expect(detectCountry({ timeZone: 'UTC', languages: ['en', 'es-419'] })).toBeNull();
    expect(detectCountry({})).toBeNull();
  });
});

describe('newEstimateCountry', () => {
  it('the country chosen last wins; "Not set" chosen last means none, without guessing', () => {
    setCountryDetector(() => 'AU');
    expect(newEstimateCountry('be')).toBe('BE');
    expect(newEstimateCountry('')).toBeNull();
    expect(newEstimateCountry(undefined)).toBe('AU');
  });
});

describe('a new estimate', () => {
  it('starts with the guessed country, its currency, tax rows and library', () => {
    setCountryDetector(() => 'AU');
    newEstimate();
    expect(projectCountryOf(store().schedule)).toBe('AU');
    expect(store().schedule.currency).toBe('AUD');
    expect(priceCountryOf(store().schedule)).toBe('AU');
    expect(taxRow('staart_btw')).toMatchObject({ description: 'GST:', staartPercentage: 10 });
    expect(taxRow('staart_btw_laag')).toMatchObject({ staartPercentage: 10 });
    // A new estimate is not modified, and the defaults are no undo step.
    expect(store().documents.find(d => d.id === store().activeDocumentId)?.isModified).toBe(false);
    expect(store().undoStack).toHaveLength(0);
  });

  it('starts with the country chosen last, before any guess', () => {
    setCountryDetector(() => 'AU');
    newEstimate();
    chooseProjectCountry('BE');
    expect(store().settings.lastCountry).toBe('BE');
    newEstimate();
    expect(projectCountryOf(store().schedule)).toBe('BE');
    expect(taxRow('staart_btw_laag').staartPercentage).toBe(6);

    chooseProjectCountry('');
    expect(store().settings.lastCountry).toBe('');
    newEstimate();
    expect(projectCountryOf(store().schedule)).toBeNull();
    expect(store().schedule.currency).toBe('EUR');
  });

  it('without a guess starts as before: no country, EUR, 21% and 9%', () => {
    newEstimate();
    expect(projectCountryOf(store().schedule)).toBeNull();
    expect(store().schedule.currency).toBe('EUR');
    expect(taxRow('staart_btw').staartPercentage).toBe(21);
    expect(taxRow('staart_btw_laag').staartPercentage).toBe(9);
  });

  it('an opened file or import keeps its own schedule', () => {
    setCountryDetector(() => 'AU');
    store().addDocument({ items: createDefaultItems(), schedule: { ...createDefaultSchedule(), currency: 'EUR' } });
    expect(projectCountryOf(store().schedule)).toBeNull();
    expect(store().schedule.currency).toBe('EUR');
    expect(taxRow('staart_btw').staartPercentage).toBe(21);
  });
});
