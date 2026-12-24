# Country defaults: currency and tax

Issue #115. For each country, Open Calc Studio knows the currency and the two tax rows an estimate ends with: the **high** row (the standard rate) and the **low** row (the reduced rate for construction work).

## Choosing the country of an estimate

Project details has a **Country** field (`schedule.country`). Choosing a country:

- sets the **currency** (every country, from `currencyByCountry.ts`);
- sets the **tax rows**: rate and label ("GST:", "Btw hoog:"), for the countries in `countries.json`;
- gives the **markups** of the country, as long as nobody changed them (see below);
- proposes the **price library**: the country's own, or the English library. The library dialog keeps its own choice, so a Flemish estimate (country Belgium) can still use the Dutch library. A library chosen by hand stays when the country changes.

All of it is one undo step. When the currency or the tax rates were changed by hand, the app asks before replacing them; Cancel changes only the country. Opening an existing estimate changes nothing; files without a country have none.

## Markups per country

All sets are data in `src/services/project/countryMarkups.ts`:

| Country | Markups |
|---|---|
| Netherlands, or no country | the standard set (`defaultBudget.ts`) |
| Spain, Mexico | their own, with usual percentages (#161) |
| Italy | spese generali 15% on the direct costs, utile 10% on both |
| Germany, Austria, France, United Kingdom, Ireland | their own names, at 0% |
| every other country | site costs, general overheads, risk and profit, at 0%, in the UI language |

In an existing estimate a new country replaces the markups only while they are still exactly as the app wrote them: same rows, order, names, percentages (or all at 0%, as after an import), bases, and no notes. One change by hand and all of them stay. There is no question, and one undo step restores everything. Markups that are all at 0% stay at 0% once the estimate has amounts, so the total does not grow because of a country. Names are recognised in the UI languages loaded now; a name in another language counts as the user's own.

## The country of a new estimate

A new estimate starts with:

1. the country chosen last in Project details (`settings.lastCountry`; when that was "Not set", no country);
2. else the country of this computer: its **time zone** (`Europe/Brussels` → Belgium; `timeZoneCountry.ts`, generated from the IANA time zone database by `scripts/generate-timezone-countries.mjs`), then the region of the preferred languages (`nl-BE`, `en-AU`);
3. else no country, as before: EUR, 21% and 9%, and the library of the UI language.

Nothing goes over the network. Opened files keep their own schedule. An import keeps what the file has, its currency included, and gets the markups (at 0%), tax and rounding it lacks: those of the country in the file, else of the country its format belongs to (GAEB: Germany, ÖNORM: Austria), else of the country above (`completeTail` in `importedTail.ts`). In tests the guess is off (`src/test/setup.ts`); a test sets one with `setCountryDetector`.

## Greyed-out low row

In a country without a reduced rate for construction (Australia, Germany, …) the low row gets the standard rate and is greyed out in Hours & markups, with the reason. "VAT low" in the row menu is then disabled.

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

The US, Canada and India have no single national rate a construction estimate could start with: `tax` is `null` and `taxNote` says why. Choosing them, or a country not in the table, sets both tax rows to 0%, in an existing estimate as well as in a new one or an import: never the rate of another country. Project details and Hours & markups say that you fill in the rate yourself. A rate changed by hand is asked about first, like any other.

## Tax names

`name` is the name on an invoice (`btw`, `TVA`, `USt.`, `GST`). A country with more than one language has `names` per UI language, e.g. Belgium `{ nl: 'btw', fr: 'TVA', de: 'MwSt.' }`. `nameEn` is `VAT` or `GST`.

## Adding or updating a country

1. Find the rates on the national tax authority's site. Third-party VAT tables are often outdated: use them only as a cross-check.
2. Add or change the entry in `countries.json` with `source` (the authority's page) and `checkedOn` (the day you checked). Set `validFrom` only when you verified it.
3. Run `npx vitest run src/test/countryDefaults.test.ts`.

Rates change: Finland, Estonia, Romania and Slovakia all changed theirs in 2024–2025. Recheck the table before each yearly release. Known points to recheck in 2027: Hungary's 5% on new homes (ends 2026-12-31 unless the extension is promulgated), the UK energy-saving materials rate (back to 5% from April 2027), and the Slovenian referendum of 2026-12-06 (food rates only).


### Tax captions (2026.51.0)

UI captions and HTML/PDF report labels use the project country's tax name.
The original translated term is retained when no country/name is known.
Report labels are resolved for the source document, rather than whichever
estimate happens to be active. Text supplied by the user is not rewritten.
Mexico (#161) presets IVA 16% (the general rate) and no low row. The 8%
border-region rate and the 0% rate depend on the customer and the place of
work, so the user sets those by hand.
