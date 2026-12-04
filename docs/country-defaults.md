# Country defaults: currency and tax

Issue #115. For each country, Open Calc Studio knows the currency and the two tax rows an estimate ends with: the **high** row (the standard rate) and the **low** row (the reduced rate for construction work). Choosing the country of an estimate will set these (step 2 of #115; this table is step 1).

## Where it lives

- Data: `src/data/country-defaults/countries.json`, one entry per ISO 3166-1 alpha-2 code.
- Code: `src/data/country-defaults/index.ts` (`countryDefaultsOf`, `taxDefaultsOf`, `taxNameOf`, `defaultCurrencyOf`).
- Test: `src/test/countryDefaults.test.ts` checks every entry (source, dates, low below high, ISO codes, currencies).
- Research behind the numbers: `docs/research/country-tax-2026-12/`, with sources, cross-checks, doubts and announced changes per country.

## What the low rate means

The low rate is the reduced rate that applies to **construction work** in that country, not the lowest rate in general. Food or book rates never count. Where several reduced rates apply to construction, the table takes the one contractors use most and names the others in `note`.

`reduced: null` means construction work never gets a reduced rate there (Germany, Austria, Denmark, Australia, New Zealand, …). The low row is then not available for that country.

Some low rates have a narrow scope (Slovakia, Romania: social housing only; Hungary: sale of new homes). They are in the table because they exist, but most work in those countries uses the high rate. The `reducedScope` and `note` say so.

## Countries without tax defaults

The US, Canada and India have no single national rate a construction estimate could start with: `tax` is `null` and `taxNote` says why. Choosing them sets only the currency. Countries not in the table at all change neither currency nor tax.

## Tax names

`name` is the name on an invoice (`btw`, `TVA`, `USt.`, `GST`). A country with more than one language has `names` per UI language, e.g. Belgium `{ nl: 'btw', fr: 'TVA', de: 'MwSt.' }`. `nameEn` is `VAT` or `GST`.

## Adding or updating a country

1. Find the rates on the national tax authority's site. Third-party VAT tables are often outdated: use them only as a cross-check.
2. Add or change the entry in `countries.json` with `source` (the authority's page) and `checkedOn` (the day you checked). Set `validFrom` only when you verified it.
3. Run `npx vitest run src/test/countryDefaults.test.ts`.

Rates change: Finland, Estonia, Romania and Slovakia all changed theirs in 2024–2025. Recheck the table before each yearly release. Known points to recheck in 2027: Hungary's 5% on new homes (ends 2026-12-31 unless the extension is promulgated), the UK energy-saving materials rate (back to 5% from April 2027), and the Slovenian referendum of 2026-12-06 (food rates only).
