# Het vroegere .ifcCalc-bestandsformaat

> **Bevroren op versie 2.4.0 en niet meer geschreven.** Open Calc Studio bewaart een
> begroting alleen als `.ifcx` (#244); zie [API.md](API.md), 4.2. Dit document is de
> referentie voor het **lezen** van oude bestanden. Schrijf geen nieuwe `.ifcCalc`-
> of `.ocs`-bestanden.

Tot en met versie 2026.51 was `.ifcCalc` het werkbestand (ook als `.ocs` of `.json`,
met dezelfde inhoud). Zulke bestanden blijven te openen. De eerste keer opslaan vraagt
om een naam en maakt een nieuw `.ifcx`-bestand; het oude bestand verandert niet. Zou een
veld niet in het `.ifcx`-bestand terechtkomen, dan stopt het opslaan met een melding die
het veld noemt.

## Wat is een .ifcCalc-bestand?

Een `.ifcCalc`-bestand is een **JSON-document** (UTF-8) met het complete
project: de begroting zelf plus alles eromheen. Top-level structuur:

| Veld | Type | Sinds | Inhoud |
|---|---|---|---|
| `version` | string | altijd | Formaatversie `major.minor.patch` (zie hieronder) |
| `schedule` | object | 1.0 | Projectgegevens: naam, projectnummer, opdrachtgever, status, tarieven (A/B/C), staart-instellingen, `projectInfo` (kengetallen zoals BVO), `branches` |
| `items` | array | 1.0 | Alle begrotingsregels (zie *CostItem*) in hiërarchische volgorde |
| `resourceLibrary` | array | 2.0 | Middelenbibliotheek van het project |
| `companyInfo` | object | 1.0 | Bedrijfsgegevens (naam, logo, adres) voor rapportages |
| `spreadsheets` | object | 2.1 | Spreadsheet-bladen `{ sheets, activeSheetId }` (verving `subSheets[]` uit 2.0) |
| `offerte` | object? | 2.0 | Offertedocument (secties, teksten, afbeeldingen) |
| `snapshots` | array? | 2.1 | Projectsnapshots (versies binnen het bestand) |
| `createdAt` / `modifiedAt` | string | 1.0 | ISO-tijdstempels |

### CostItem (begrotingsregel)

Elke regel heeft `id`, `parentId` (hiërarchie), `sortOrder`, `depth`,
`rowType`, omschrijving/code/eenheid, hoeveelheden en prijzen. Kernvelden:

- `rowType`: `chapter` · `begrotingspost` · `bewakingspost` · `regel` ·
  `tekstregel` · `witregel` · `staart_*` (staartkosten als rijen)
- Normcalculatie (op `regel`): `quantity` (aantal), `normQuantity` (norm),
  `normFactor`/`normDivisor` (capaciteit), `normUnitPrice` (prijs/middel),
  `laborPrice` (loon per eenheid), `tariefGroep` (A/B/C)
- `resourceType`: `arbeid` · `materiaal` · `materieel` · `onderaannemer` ·
  `overig` — bepaalt de kolom in UI-2 en de AK-over-OA-grondslag
- `staartPercentage` op `staart_*`-rijen; `verrekenbaar` op hoofdstukken
- `ifcGuid`: koppeling naar IFC-export
- `history` (optioneel, sinds 2.2): wijzigingshistorie van de regel — per
  veldwijziging `{ field, oldValue, newValue, timestamp, user }` (de Windows-
  gebruiker die de wijziging deed). Snelle opeenvolgende bewerkingen van
  hetzelfde veld worden samengevoegd; maximaal 200 entries per regel.

**Invariant:** de `items`-array staat altijd in hiërarchische volgorde
(kinderen aaneengesloten onder hun ouder, staartregels achteraan). De app
normaliseert dit bij elke herberekening; ook oudere/bewerkte bestanden
worden bij openen automatisch in deze volgorde gezet.

## Versiebeleid

Het `version`-veld identificeert het **formaat** (los van de app-versie).
De laatste formaatversie is **2.4.0**; er komt geen nieuwe. In de code staat ze als
`FILE_FORMAT_VERSION` in `src/services/file/fileService.ts`.

Hoe je de versies leest:

1. **Elke wijziging aan het formaat gaf een nieuwe versie**; ze staan in de
   versiehistorie hieronder.
2. **minor/patch = additief.** Nieuwe optionele velden. Oudere
   bestanden worden bij openen automatisch gemigreerd
   (de migratieladder in `deserializeProject`).
3. **major = breaking.** Oudere apps kunnen het bestand niet veilig
   lezen. De app weigert bestanden met een hogere major dan hij kent, met
   de melding dat een update nodig is — er wordt nooit "half" geopend of
   bij opslaan stilletjes data weggegooid.
4. **Openen is altijd achterwaarts compatibel**: elk ouder bestand (t/m de
   eerste versies zonder `version`-veld) opent in de huidige app en wordt
   stapsgewijs naar het huidige projectmodel gemigreerd. Opslaan gebeurt
   altijd als `.ifcx`.

## Versiehistorie

| Formaat | Wijziging | Migratie bij openen |
|---|---|---|
| *(geen veld)* | Vroege exports met alleen `schedule`+`items` | behandeld als 1.x → volledige v1→v2-migratie |
| **1.x** | `isChapter`-boolean, `resources[]` per post, `rowType: 'normal'` | `isChapter`→`rowType:'chapter'`, `normal`→`begrotingspost`, normvelden aangevuld |
| **2.0.0** | Datamodel v2: `rowType`-enum, normvelden, `resourceType`, `tariefGroep`, `resourceLibrary`, `subSheets[]`, `offerte` | `subSheets[]` → `spreadsheets`-object; `projectInfo`/`branches` aangevuld; legacy `schedule.staartRows` → `staart_*`-rijen |
| **2.1.0** | `spreadsheets`-object (bladen + actief blad), `projectInfo` (kengetallen) op schedule, `branches`-velden, `snapshots` | — |
| **2.4.0** *(laatste)* | `priceOrigin` op regels; gebruikte bronartikelen in `resourceLibrary`; PDF/IFC-revisiemetadata en verificatiestatus bij PDF-meetimport | Additief; oude regels zonder bronrecord blijven bruikbaar maar worden niet automatisch aan een nieuwe catalogus gekoppeld |
| **2.3.0** | `quantityOrigin` op CostItem: bewaarde bronidentiteit, bestandsnaam, pagina/objectselectie, berekening, eenheid en koppelwaarde | Additief; oudere koppelingen worden uit aanwezige bronnen gelezen en krijgen een vastlegging wanneer ze opnieuw gekoppeld worden |
| **2.2.0** | `history` op CostItem: wijzigingshistorie per regel (veld, oud/nieuw, tijd, Windows-gebruiker) | — (additief; oudere bestanden hebben geen historie) |

## Relatie met IFC

`.ifcCalc` is niet meer het werkbestand; dat is IFCX. Daarnaast is er een export
naar IFC 4x3:

- **IFC 4x3 STEP** (`.ifc`): de begroting als `IfcCostSchedule` met geneste
  `IfcCostItem`-en (`IfcRelNests`), hoeveelheden als `IfcQuantity*`, prijzen
  als `IfcCostValue`, en de Open Calc Studio-specifieke velden (normen,
  tariefgroep, resourcetype, staartpercentages) als IFC-properties. Het
  **IFC-tabblad** in de app toont deze export live voor het actieve
  document, met syntax-kleuring.
- **IFCX** (`.ifcx`, IFC5): het complete project volgens het gedeelde
  [OpenAEC-schema](https://github.com/OpenAEC-Foundation/ifcx-schema). Opslaan
  en weer openen geeft hetzelfde project terug; zie [API.md](API.md), 4.2.
  Een `.ifcx`-bestand uit 2026.51 of ouder met de inhoud van een `.ifcCalc` blijft
  leesbaar. Ook daarbij vraagt de eerste keer opslaan om een naam.

Een enkel `.ifcCalc`-bestand kan het optionele veld `ifcxSource` bevatten: de begroting
kwam dan uit een `.ifcx` waar ook gegevens van andere software in staan. `text` is de tekst
van dat `.ifcx`-bestand en `base` wat Calc er bij het openen van zou schrijven. Bij opslaan
als `.ifcx` staan die gegevens er weer. Wie het formaat zelf leest kan het veld overslaan.
Hetzelfde veld staat in de projectgegevens die `getProjectJson()` aan een hostpagina geeft.

Velden zonder IFC-equivalent (spreadsheetbladen, offerteteksten,
bedrijfslogo's) staan niet in de IFC 4x3-export; die is een
kostenstructuur-uitwisseling, geen volledige projectbackup.

## Een nieuw veld in de begroting

Een nieuw veld komt in het IFCX-schema en niet in dit formaat; zie "Een veld toevoegen"
in [API.md](API.md), 4.2. De migratiestappen in `deserializeProject` blijven nodig om oude
bestanden te lezen.
