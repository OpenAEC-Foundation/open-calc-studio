// Knownbug 292: a report language without a built-in PDF font lost all its labels in the PDF.
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { getReportContext, getReportRequestLocale, intlLocaleFor, reportNumberFormat, resolvePdfLanguage } from '@/i18n/reportI18n';
import { LANGUAGES } from '@/i18n/config';
import { projectDocumentFor } from '@/services/print/reportRequest';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { useAppStore } from '@/state/appStore';

const root = process.cwd();
const fontDir = resolve(root, 'src-tauri/fonts');
const FALLBACKS = [resolve(root, 'src/styles/blueprint/fonts/NotoSans-Regular.ttf'),
  ...readdirSync(fontDir).filter((name) => name.endsWith('.ttf')).map((name) => resolve(fontDir, name))];

/** The code points a TrueType font has a glyph for (cmap format 4 and 12). */
function codePoints(path: string): Set<number> {
  const b = readFileSync(path);
  const out = new Set<number>();
  let cmap = 0;
  for (let i = 0; i < b.readUInt16BE(4); i++) {
    const record = 12 + i * 16;
    if (b.toString('latin1', record, record + 4) === 'cmap') cmap = b.readUInt32BE(record + 8);
  }
  for (let i = 0; i < b.readUInt16BE(cmap + 2); i++) {
    const t = cmap + b.readUInt32BE(cmap + 4 + i * 8 + 4);
    const format = b.readUInt16BE(t);
    if (format === 12) {
      for (let g = 0; g < b.readUInt32BE(t + 12); g++) {
        const at = t + 16 + g * 12;
        for (let c = b.readUInt32BE(at); c <= b.readUInt32BE(at + 4); c++) out.add(c);
      }
    } else if (format === 4) {
      const segments = b.readUInt16BE(t + 6) / 2;
      for (let s = 0; s < segments; s++) {
        const end = b.readUInt16BE(t + 14 + s * 2);
        for (let c = b.readUInt16BE(t + 16 + segments * 2 + s * 2); c <= end && c < 0xffff; c++) out.add(c);
      }
    }
  }
  return out;
}

const setReportLocale = (reportLocale: string) => {
  const { settings, setSettings } = useAppStore.getState();
  setSettings({ ...settings, reportLocale });
};
afterEach(() => setReportLocale('auto'));

describe('PDF report language (knownbug 292)', () => {
  it('falls back to English for exactly the languages whose labels the built-in fonts cannot draw', () => {
    expect(FALLBACKS.every((path) => existsSync(path))).toBe(true);
    const known = new Set(FALLBACKS.flatMap((path) => [...codePoints(path)]));
    // Liberation Sans, the main font, has Hebrew. It is in a submodule that is not always checked out.
    for (let c = 0x590; c <= 0x5ff; c++) known.add(c);
    const languages = LANGUAGES.map(({ code }) => code).filter((code) => code !== 'auto');
    const withoutFont = languages.filter((code) => {
      // From disk: loading all languages into i18next takes many times longer.
      const texts = ['report', 'units'].map((ns) => readFileSync(resolve(root, `src/i18n/locales/${code}/${ns}.json`), 'utf8'));
      const { currency, date } = reportNumberFormat(intlLocaleFor(code), 'JPY');
      return [...new Set([...texts, currency, date].join(''))].some((c) => c.trim() && !known.has(c.codePointAt(0)!));
    });
    expect(withoutFont.sort()).toEqual(['hi', 'ja', 'ko', 'lo', 'ta', 'zh']);
    expect(languages.filter((code) => resolvePdfLanguage(code) !== code).sort()).toEqual(withoutFont);
  });

  it('labels, notation and language are English together; printing and Excel keep the report language', async () => {
    expect(await getReportRequestLocale('ja', 'JPY')).toEqual(await getReportRequestLocale('en', 'JPY'));
    expect(resolvePdfLanguage('th')).toBe('th');
    expect((await getReportContext('ja')).lang).toBe('ja');
  });

  it('the project documents, which are built outside Rust, follow', async () => {
    const make = async (lang: string) => { setReportLocale(lang); return projectDocumentFor('orderList', [], createDefaultSchedule()); };
    expect(await make('ko')).toEqual(await make('en'));
    expect(await make('ko')).not.toEqual(await make('nl'));
  });
});
