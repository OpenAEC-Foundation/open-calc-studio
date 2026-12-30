# Desktopfuncties via één MCP-server

De bestaande Open Calc Studio MCP-server bevat zowel bestandsbewerkingen zonder venster als bediening van de draaiende desktopapp. De nieuwe `app_*`-tools gebruiken de actuele desktopbegroting. De JSON-aanroepbare store-acties worden uit de TypeScript-interfaces gegenereerd; daarnaast zijn er opdrachten voor bestanden, PDF-metingen, IFC-Lite en controlecentrum. Alleen drie interne uitbreidingshooks die JavaScript-functies als argument vereisen, zijn geen MCP-acties. Die hooks zijn geen gebruikerscommando's.

## Controlecentrum

`review.list` geeft meldingen, categorietellers en aantallen regels voor de
actieve variant, inclusief ingeklapte regels. Optioneel: `category` met
`all`, `price`, `source` of `unit`. De tellers beschrijven de hele controle;
alleen `issues` wordt op de gekozen categorie gefilterd. Geen bronbytes.

`review.open` opent het overzicht en kan dezelfde `category` instellen.
`review.openItem` met `itemId` uit de meldingen selecteert de juiste regel
en klapt ouders uit. Een inmiddels opgeloste of niet-actieve regel wordt
geweigerd. Bedragen, wijzigingsstatus en undo blijven behouden.
`setReviewFilter` en `setReviewIssue` zijn ook store-acties. De pure SDK
exporteert `reviewBudget` voor dezelfde controles zonder desktopvenster.

## Verbinden

Start de nieuwe desktopbuild en gebruik Node.js om de meegeleverde `ocs-mcp.mjs` te starten in je MCP-client. De app schrijft een voorbeeldconfiguratie naar `~/.claude/open-calc-studio-mcp.json`. Het bestand verwijst naar een blijvende kopie van de server. Neem die configuratie op in je MCP-client als die het bestand niet automatisch ontdekt.

De app-opdrachten gebruiken standaard `http://127.0.0.1:9742/api/v1/command`. Met `OCS_DESKTOP_API_URL` kan de MCP-server een andere lokale instantie kiezen; de desktop gebruikt dan `OCS_API_PORT`. De app vraagt om een sleutel die bij elke start nieuw is. De MCP-server zoekt die zelf op in de instellingenmap van de app (`OCS_API_KEY_DIR` laat de MCP-server in een andere map zoeken; de app zelf kijkt er niet naar); je hoeft niets in te stellen. Heb je de app bijgewerkt terwijl je AI-programma openstond, start dat programma dan één keer opnieuw. Zie [de desktop-API](api/README.md#rest-api-authentication) voor eigen scripts. Een opdracht geeft pas succes terug nadat de webview haar heeft uitgevoerd. Een gesloten app, ongeldige invoer of mislukte uitvoering geeft een fout.

## Werkwijze

1. Vraag `app_list_actions` op. Gebruik `group` om bijvoorbeeld `Offerte`, `SubSheet`, `Version`, `Ui`, `CostItems` of `Accounts` te bekijken. Gebruik `action` voor de volledige invoerspecificatie van één functie.
2. Lees `app_get_state` om de echte document-, regel- en selectie-ID's te krijgen. Deze status laat accountgeheimen en de ingebedde PDF-bytes weg.
3. Voer `app_action` uit met `action` en een object met **benoemde parameters**. Bijvoorbeeld: `{"action":"setActiveContentTab","params":{"tab":"viewer3d"}}`.
4. Controleer de terugmelding en sla het project op met `app_save_budget` naar een nieuw native bestand of met `file.export` naar een gekozen pad.

Voorbeeld spreadsheet: `addSubSheet` met `name` geeft een `result` met de echte blad-ID terug. Gebruik die ID in `setSubSheetCell` met `sheetId`, `cellRef` en `value`.

De oude tools zoals `open_budget` en `add_item` werken op het afzonderlijke document in het MCP-proces. Gebruik voor de live app consequent de `app_*`-tools. De automatisch geschreven configuratie schakelt de oudere achtergrondbrug uit. Staat die aan (`OCS_DISABLE_BRIDGE` is niet `1`), dan opent `open_budget` de begroting ook als tabblad in de app en gaat elke wijziging naar dat tabblad. De app weigert een wijziging, met de reden, als dat tabblad niet vooraan staat, gesloten is, of als de gebruiker intussen de regels heeft veranderd. `set_cell` en `set_cells_batch` lezen getallen dan in de getalnotatie van de app. Staat de begroting niet in de app open, dan weigeren ze een waarde die twee dingen kan betekenen (`1,250` is 1,25 of 1250), tenzij `decimalSign` zegt wat het decimaalteken is.

## De `calc_*`-tools van de SuperCloud-assistent

De twaalf tools die de gehoste app als `window.__OPDS_APP__` aan de site aanbiedt
(zie [SuperCloud](supercloud.md#de-assistent-van-de-site)) staan onder dezelfde
namen ook in de desktop-MCP-server, naast de `app_*`-tools en de oudere tools
zonder voorvoegsel. Die blijven ongewijzigd werken.

| Tool | Doet |
| --- | --- |
| `calc_get_budget_summary` | Open documenten en, voor de actieve begroting, projectgegevens, hoofdstuktotalen, staart en prijsopbouw |
| `calc_get_items` | Regels van het actieve document; filters `parentId`, `rowType`, `search`, plus `limit` (standaard 100, maximaal 500) en `offset` |
| `calc_new_budget` | Nieuwe begroting met de standaardopzet als documenttab; optioneel `fileName` |
| `calc_create_budget_structure` | Hoofdstukken met posten en regels in één undo-stap (`chapters`) |
| `calc_preview` | `assistant.preview`: voorstel voorbereiden zonder mutatie; met `apply: true` meteen toepassen als het voorstel geen fouten heeft |
| `calc_apply` | `assistant.apply`: voorbereid voorstel toepassen (`proposalId`) |
| `calc_undo` | Laatste wijziging in de actieve begroting ongedaan maken |
| `calc_list_actions` | `app_list_actions`: groepen, namen met signatuur of de parameters van één actie |
| `calc_action` | `app_action`: een actie uit `calc_list_actions` uitvoeren met benoemde parameters |
| `calc_command_search` | Opdrachten zoeken: met `search` de opdrachten die passen, de beste bovenaan en met hun parameters (hoogstens `max`, standaard 20); zonder `search` alleen alle namen. Werkt ook als de app dicht is |
| `calc_command_list` | Compatibiliteit met bestaande assistenten: behoudt `total`, `commands`, beschrijvingen en zoeken op parameternamen. Nieuwe integraties gebruiken `calc_command_search` |
| `calc_command_run` | Opdrachten uit die lijst achter elkaar uitvoeren (`commands`) |

De parameters zijn die van `src/services/mcp/siteAppTools.json`, hetzelfde
bestand dat de platformbuild als `mcp-tools.json` meelevert. De server stuurt
elke aanroep als app-commando `calc.tool` met `{ name, args }` naar de
draaiende desktopapp (`mcp-server/src/calcTools.ts`); daar loopt dezelfde code
als in de browser. Anders dan in de browser worden `file.export`, `export.*`,
`recovery.*`, `workspace.openSecondScreen` en de groep `Accounts` op de desktop
niet geweigerd. `calc.tool` zelf is geen actie uit de catalogus: `calc_action`
weigert het (anders zou de tool zichzelf aanroepen). Via `app_action` werkt het
wel, maar roep liever de `calc_*`-tool rechtstreeks aan. Een gesloten app geeft,
net als bij `app_*`, een fout.

### Opdrachten met een vaste naam

Een opdracht heeft een Engelse naam `groep.naam`, zoals `row.add` of
`project.summary`; [Commands](commands.md) noemt ze allemaal. Namen van
opdrachten, parameters, waarden en de velden in een antwoord veranderen na een
uitgave niet meer; er kunnen er wel bij komen.

```json
{ "commands": [
  { "command": "file.new", "params": { "name": "Aanbouw" } },
  { "command": "row.add", "params": { "rows": [
    { "kind": "chapter", "values": { "description": "Fundering" }, "children": [
      { "kind": "item", "values": { "description": "Beton C30", "quantity": 12, "unit": "m³", "price": 145 } } ] } ] } }
] }
```

- Alle opdrachten worden eerst nagekeken. Klopt er één niet, dan gebeurt er niets.
- Een opdracht lukt helemaal of verandert niets. Een onbekende parameter geeft een
  fout die zegt welke er wel zijn.
- Mislukt er onderweg een, dan blijven de opdrachten ervoor staan; de fout zegt welke.
- Een wijziging van regels is één stap ongedaan maken (`edit.undo`), en een meting op
  een tekening maken of verwijderen ook. Projectgegevens, de tekening zelf en
  rekenbladen gaan niet mee terug; een rekenblad heeft `sheet.undo`.
- Na 60 seconden begint er geen volgende opdracht meer; de fout zegt welke er zijn
  uitgevoerd.
- Is een antwoord te lang, dan staat er dat de opdracht wel is uitgevoerd.

Een assistent begint met `document.inspect`. `file.open` en `file.save` openen en
bewaren een bestand op deze computer; bij een Excel-bestand worden de kolommen
geraden, zonder venster.

Op de site ontbreken de opdrachten die de desktopapp nodig hebben: `file.open`,
`file.save`, `file.export`, `report.savePdf` en `workspace.openSecondScreen`. Nog
geen opdracht zijn: bestanden in de cloud, offertes, kostenrecepten, koppelingen met
Excel, zoeken en vervangen, afdrukken, export naar HTML, GAEB X84 en XPWE, de
opties van rapporten en de geleide weergave van de begroting. Gebruik daarvoor de
andere tools, die gewoon blijven werken.

## Bereik

| Onderdeel | MCP-bediening |
| --- | --- |
| Begroting, structuur, regels, normen, tarieven en staart | `app_action` met de acties uit `CostItems` en `CostSchedule` |
| Rijen selecteren, kopiëren, knippen, plakken, undo/redo | `Selection`, `Clipboard`, `History` |
| Varianten, uren verdelen, prijsaanpassingen, wijzigingen bijhouden | `CostSchedule`, `CostItems` |
| Spreadsheets en opmaak | `SubSheet`, `SpreadsheetHistory` |
| Offertes, secties, lagen, afbeeldingen, termijnen en garanties | `Offerte` |
| Versies en vergelijken | `Version` |
| Bibliotheken en codes | `ResourceLibrary`, `CodeLibrary` |
| Documenten, thema's, tabbladen, zoom, kolommen en rapportinstellingen | `Document`, `Ui`, `View`, `Settings` |
| Account- en cloudfuncties | `Accounts`; aanmelden loopt via de normale appaanmelding |
| Openen, importeren, opslaan en exporteren | `app_open_budget`, `app_save_budget`, `file.import`, `file.export`, `export.pdf`, `export.ifc` |
| PDF toevoegen, schaal, lengte/oppervlakte, verwijderen, import en koppelen | `app_open_pdf`, `pdf.*` |
| IFC laden, zoeken, selecteren, isoleren, camera passend maken, hoeveelheden koppelen | `app_open_ifc`, `ifc.*` |

## PDF-metingen

Gebruik `app_open_pdf` met een absoluut bestandspad. Het resultaat bevat `sourceId`. Kalibreer met `pdf.calibrate`: `sourceId`, `page` (vanaf 1), twee `points` op PDF-viewport-schaal 1 en `distanceMeters`. Maak daarna met `pdf.measure` een `length` of `area`. Met `count` tel je stuks: één punt per stuk, ook zonder kalibratie. `pdf.link` koppelt de teruggegeven `measurementId` aan een bestaande `itemId`. Herkalibreren werkt ook de gekoppelde begrotingshoeveelheid bij. `pdf.importMeasurements` neemt de export uit Open PDF Studio over.

## IFC en 3D-splitview

`app_open_ifc` opent het model in **3D & Begroting**. `ifc.listElements` geeft de element-ID's en benoemde IFC-quantitysets terug. `ifc.select` accepteert `elementIds`. Gebruik `ifc.takeoff` met `quantityKey` en optioneel `itemId`: zonder post-ID krijg je alleen de som; met post-ID wordt de hoeveelheid gekoppeld aan die begrotingsregel. `__count__` telt unieke elementen. Selectie van een hoeveelheid die niet op alle elementen voorkomt geeft een fout; er wordt niet gedeeltelijk overgenomen.

Zie [3D & Begroting](ifc-lite-splitview.md) voor de bediening met de muis en het bewaren van bronnen.

## Wat dit niet toevoegt

De MCP-server maakt bestaande appfuncties bereikbaar. Niet-geïmplementeerde bestandsformaten worden hierdoor niet ondersteund: andere GAEB-exports dan de X84-aanbieding, SIA 451/CRBX, PriMus DCF en OST/OSP ontbreken nog. WpCalc-export houdt zijn Windows/Access-driververeiste. IFC-hoeveelheden komen uit opgegeven quantitysets; ontbrekende hoeveelheden worden niet uit een omhullende doos geschat.

## Ontwikkeling en controle

Na wijzigingen aan store-interfaces: `node scripts/generate-mcp-actions.mjs`. De test `desktopCommand.test.ts` controleert dat elke store-functie in de catalogus of de expliciete lijst met callbackhooks staat. `ifcLiteTakeoff.test.ts` gebruikt een echt IFC-bestand om eenheden en aggregatie te controleren. `mcp-server/scripts/check-desktop.mjs` controleert de stdio-MCP-keten tegen een **aparte** desktop op poort 19742, inclusief IFC-geometrie, PDF-metingen, opslaan en foutmeldingen.

## Dekkingscontrole — 30 september 2026

202 JSON-aanroepbare store-methoden zijn opgenomen in de catalogus. De dekkingstest controleert de aanwezigheid van die methoden, niet alle UI-handlers of alle uitvoeringspaden. De gerichte MCP/PDF/IFC-tests zijn opnieuw uitgevoerd: 12 geslaagd. De eerdere desktopintegratietest controleerde daadwerkelijke IFC-selectie, PDF-metingen, gekoppelde hoeveelheden, exports en foutafhandeling.

Volledige functionele gelijkheid met de interface is nog niet aangetoond. Bij broncontrole zijn onder meer deze verschillen gevonden:

- GAEB X84-prijzen toepassen en een X84-aanbieding exporteren bestaan in de interface en als `apply_gaeb_x84` en `export_gaeb_x84` op het afzonderlijke serverdocument, maar hebben nog geen directe live `app_*`-opdracht.
- CSV/XLSX-import gebruikt via MCP automatische kolomdetectie. De handmatige kolomkoppeling uit het importdialoog is nog niet als benoemde live opdracht beschikbaar.
- Linttabblad, backstage-paneel, IFC-zoektekst en de gekozen hoeveelheid in de keuzelijst zijn lokale componentstatus. De onderliggende IFC-selectie en hoeveelhedenovername zijn wel aanroepbaar.
- De cloudaanmelding vereist gebruikersinteractie. De beschikbaarheid in de catalogus is geen bewijs dat alle account-/cloudpaden zijn getest.

Een visuele UI-test is in deze sessie niet uitgevoerd: native desktopbediening was niet beschikbaar en de opgeslagen browsertoestemming blokkeerde het openen van de lokale webinterface. API- en unit-tests vervangen die visuele controle niet.

## Werkplekken, brongegevens en financiële voorstellen (2026.44.1)

- `workspace.layouts` geeft de ingebouwde en eigen werkplekken. Gebruik
  `applyWorkspaceLayout`, `saveWorkspaceLayout` en `deleteWorkspaceLayout`
  met de parameters uit `app_list_actions` om dezelfde indelingen te beheren.
- `workspace.openSecondScreen` opent een alleen-lezen tweede venster voor PDF
  en hoeveelheidherkomst. De begroting wordt uitsluitend in het hoofdvenster bewerkt.
- `quantity.origin { itemId }` leest bronidentiteit, pagina/objecten, formule,
  koppelwaarde en waarschuwingen zonder bronbytes. `quantity.openSource`
  navigeert met `itemId` en een optionele nulgebaseerde `sourceIndex`.
- `assistant.preview { actions }` berekent een voorstel zonder begrotingsmutatie
  en geeft een `id`, gewijzigde regels, aannames en financiële totalen terug.
- `assistant.apply { proposalId }` keurt dat voorbereide voorstel expliciet goed.
  De volledige begrotingswijziging krijgt één undo-stap. Een inmiddels gewijzigde
  begroting of een ander actief document wordt geweigerd.
- `assistant.discard { proposalId }` verwerpt het voorstel.
- `assistant.undo { proposalId }` draait de hele toegepaste wijziging terug,
  mits er geen latere bewerkingen zijn en het oorspronkelijke document actief is.

Voorstel-ID's zijn sessiegebonden en eenmalig voor toepassing. De server bewaart
maximaal 50 voorbereide voorstellen; bereid verlopen voorstellen opnieuw voor.
Deze functies gebruiken het actuele desktopdocument. De aparte headless rekenservice
blijft een onafhankelijke rekeninterface en opent geen vensters.

### IFC-resultaten in één keer selecteren

`ifc.selectFiltered {search?: string}` vervangt de 3D-selectie door alle
naam/type-overeenkomsten, onafhankelijk van de zichtbare pagina van 100
elementen. Een lege zoektekst selecteert het hele geopende model.
`ifc.select {elementIds: []}` wist de selectie. Met `ifc.getSelection`
controleer je het resultaat; `ifc.listElements {search}` leest dezelfde
zoekresultaten. Een geladen 3D-model is vereist voor selectie.


## Project country and report paper (2026.51.0)

`project.setCountry { country, replaceOwnValues? }` uses the UI country workflow
without opening a confirmation dialog. `country` is an ISO code or `""` to clear
it. Custom currency/tax rates are preserved unless `replaceOwnValues: true` is
explicitly supplied. A change is one undo step; selecting a currency does not
convert item prices. Tax captions follow the project country.

Use `setPageSize { size: "Letter" }` (or A4, A3, Tabloid) from the generated
catalogue to set and remember report paper. PDF exports also accept `pageSize`
as a per-request override. These are live-app actions; the separate headless calculation API still exposes its two calculation
tools and is not a complete reporting service.
