# Bekende bugs en bijvangst

Alles wat een sessie of agent tegenkomt en **niet bij de eigen taak hoort** komt hier: bugs, vreemd gedrag,
verouderde teksten of docs, wensen. Fix het niet stilletjes in een PR over iets anders; zet het hier en noem
het in je rapport of PR-tekst. Kijk hier ook eerst voordat je een "nieuwe" bug meldt.

**Beveiligingsproblemen horen hier niet.** Deze repo is openbaar; meld een lek privé via GitHub
(Security → Report a vulnerability) of rechtstreeks aan de maintainers.

**Zo voeg je iets toe**

- Onderaan in de passende sectie, met het volgende vrije nummer. Nummers worden nooit hergebruikt, ook niet
  na een fix (andere teksten verwijzen ernaar).
- Eén punt: **wat er misgaat** (vetgedrukt, kort), dan waar (`bestand:regel`, scherm of stap) en hoe je het
  zag, en een voorstel als je er een hebt. Sluit af met de zekerheid:
  - **B** = bevestigd: nagespeeld in de app, met een test of script, of door een tweede agent in de code
    gecontroleerd.
  - **S** = alleen gemeld: gezien of afgeleid, maar niet onafhankelijk getoetst.
- Verzin niets: wat je niet hebt gezien of gemeten, schrijf je niet als feit op.
- Opgelost? Haal het punt weg in dezelfde PR als de fix, en noem het nummer in de PR-tekst.

De eerste lijst (punten 1 t/m 266) komt uit een codereview met subagents op 2026-11-06; 45 van de
belangrijkste punten zijn daarna door een tweede agent opnieuw gecontroleerd. Regelnummers gelden voor de
stand van `main` op die datum.

## Rekenen en totalen

## Tabel, invoer en bediening

## Spreadsheets

56. **Het verwijderen van een deelspreadsheet is niet ongedaan te maken.** `removeSubSheet` legt wel een stap
    vast, maar daarna is er geen editor van dat blad meer om Ctrl+Z in te drukken (zonder open blad gaat Ctrl+Z
    naar de begroting), en `undoSpreadsheet` vervangt alleen bladen die nog bestaan. Sinds de geschiedenis per
    blad (punt 55) verbruikt Ctrl+Z in een ander blad die stap niet meer. Open vraag: waar hoort het terugzetten
    van een verwijderd blad (Ctrl+Z in de begroting, een knop)? Voorstel: het blad op zijn oude plek opnieuw
    invoegen als het niet meer bestaat. — B

## Bestanden, import en export

77. **GAEB-Bedarfspositionen (`Provis WithoutTotal`) en alternatieven (`ALNGroupNo`) tellen mee in het totaal**,
    zonder enige markering (`gaebImporter.ts:73-80`). Minder zeker dan de andere importpunten. — S
    *Deels opgelost in #197:* de import meldt nu welke posten het zijn, en de X84-export laat ze buiten het
    totaal. In de begroting zelf tellen ze nog mee: daarvoor ontbreekt een "niet in totaal"-kenmerk op een post.

91. **DNC: de terugvalsamenvatting negeert mogelijk `TOT3` (materieel).** `dncImporter.ts:298-302`. Gezien
    bij het nalopen van de negatieve KU-bedragen #90; nog controleren met een echt bestand. — S

93. **S01: de codering van echte STABU-bestanden is niet gecontroleerd.** `.s01` wordt als UTF-8 gelezen;
    is een echt bestand Windows-1252 of CP850, dan worden letters als Ë verminkt. (Titels met Ë e.d. worden
    inmiddels wel herkend.) Gezien bij #92. — S

95. **BasCalc leest de S-kolom op twee tegengestelde manieren.** Bij `ih`-regels is h arbeid en m materiaal
    (`bascalcImporter.ts:228-236`); bij `cn`-regels is m arbeid en h materieel (`mapResourceType`, r.27-31).
    Nog controleren met een echt bestand. — S

103. **CUF: de staart komt terug met alleen soort, omschrijving en percentage.** `<Staart>` wordt sinds de fix
     weer ingelezen en `<Regel>` draagt het soort middel (`knownbugsCufStaart103.test.ts`), maar de export
     (`cufExporter.ts`) schrijft per opslag alleen het percentage. De grondslag (`staartBasis`), de btw-laag-
     grondslag en een vast bedrag of doelbedrag van de afronding gaan dus verloren bij opnieuw importeren.
     Gezien in de code. — S

269. **Oude CUF: Middel-regels per eenheid geven na herberekenen een te laag posttotaal.**
    `src/services/importers/cufImporter.ts`, `addRegel`. Sinds de fix voor #96 worden Middel-regels vaste bedragen
    (aantal × prijs) en is het posttotaal hun som; de hoeveelheid van de post telt niet mee. Zijn Middel-
    aantallen in dit formaat per eenheid bedoeld (0,5 uur per m³ bij 10 m³), dan wordt € 225 na herberekenen
    € 22,50. Niet te controleren zonder echt bestand. (#97 is opgelost: een oude CUF-post neemt de hoeveelheid,
    eenheid en prijs van zijn Middel niet meer over.) Gevonden in de review van PR #70. — S

273. **De .calc-export schrijft alleen euro en gulden in `calculaties.valuta`.** Het veld is in het sjabloon
    twee tekens breed, dus een ISO-code past er niet in. De export schrijft `€` of `fl` (wat de import
    terugleest); bij elke andere valuta blijft het veld leeg en leest de import het bestand als euro, zonder
    melding. Nagespeeld met het sjabloon. Open: een melding bij het exporteren van een andere valuta. — B

278. **Een deel van de importers leest onleesbare bedragen nog stil als 0.** BC3 (prijs, factor, rendement,
    meettotaal), DNC (KK/KU), inschrijfstaat en de XML-hulpfunctie `getNumber` (TradXML, RSX, het eigen
    CUF-schema) melden het nu (`readNumber`/`withUnreadableNumbers` in `core.ts`). Nog stil: het standaard
    CUF-schema (`attrNum` in `cufImporter.ts`), BMEcat (`parseFloat`), XTB (`Number(...)`), de BC3-meetregels en
    `~K`, en de DNC-tabellen VT/VD/VU. Gezien in de code. — S

280. **.calc-import: een staartregel met "totaal" in het label of een tweede regel van dezelfde soort valt
    stil weg.** Een onbekend label geeft nu een melding (`staartLabelWarnings` in `wpcalcImporter.ts`), en
    "B.T.W.", "Omzetbelasting", "VAT" en "Risicoverzekering" worden herkend. Nog open: een opslag met "totaal"
    of "total" in het label, of met itemtype 4 of 32, wordt als totaalregel gezien en zonder melding
    overgeslagen; van twee regels van dezelfde soort telt alleen de eerste, ook zonder melding. Wat er met
    dubbele soorten moet, is een productvraag. — B

## Documenten, tabbladen, versies en herstel

119. **De MCP-opdracht `recovery.list` toont ook het journaal van vensters die nog open zijn.**
     `src/services/mcp/desktopCommand.ts:69-72` leest `listRecovery()` rechtstreeks, inclusief het eigen venster;
     `recovery.restore` dupliceert zo'n live document en `recovery.discard` wist een live journaal. De herstelbalk
     doet dit niet meer: elk venster houdt een Web Lock op zijn journaal-id vast (`holdRecoveryLock`) en de balk
     toont alleen journalen zonder levend venster (`listAbandonedRecovery`, getest met nagebootste sloten). Nog
     niet in echte vensters nagespeeld (losgemaakt tabblad op de desktop, twee browsertabbladen); een webview
     zonder `navigator.locks` toont als voorheen alle andere journalen. Voorstel: `recovery.*` dezelfde lijst
     laten gebruiken. — S

## Rapport, offerte en afdrukken

137. **De sjabloonkeuzelijst vervangt de hele offerte zonder bevestiging of undo** (`OfferteTab.tsx:309-320`).
     Met minder zekerheid gemeld. — S

142. **Een `<` in een alinea wist tekst in de PDF, en een gesplitste alinea verliest haar regeleinden.**
     `libs/openaec-reports` → `openaec-layout/src/paragraph.rs:79-91` (`strip_tags`) ziet alles van `<` tot `>`
     als opmaakcode: `"Fundering diepte < 3 m, wapening > 12 mm"` wordt `"Fundering diepte 12 mm"`, en
     `"Kantoor <2025 fase 1"` wordt `"Kantoor"`. Dat raakt projectnamen, staartomschrijvingen en alle
     offerteteksten. Daarnaast plakt `split` (`:283-293`) de stukken met `" "` aan elkaar, zodat het deel op de
     volgende pagina zijn alinea's en regeleinden kwijt is. Voorstel: alleen `<b>`, `</b>`, `<i>`, `</i>`
     strippen; in `split` met `"\n"` samenvoegen en lege regels behouden. — B

143. **Tabelcellen in de PDF negeren regeleinden, en ingesprongen vervolgregels lopen de volgende kolom in.**
     `openaec-layout/src/table.rs:196-270` (`wrap_text`) behandelt `"\n"` niet als regeleinde. De technische
     sectie van de offerte bouwt haar omschrijving met `desc_parts.join("\n")` (`offerte.rs:221`); de opsomming en
     eigenschappen komen op één regel en de rijhoogte blijft één regel (37,6 pt). Vervolgregels worden zonder de
     inspringing gemeten: in een kolom van 100 pt werd een regel ongeveer 121 pt breed. Voorstel: eerst op `'\n'`
     splitsen en per deel afbreken; vervolgregels mét inspringing meten. — B

148. **In `openaec-layout` doen afbeeldingsuitlijning en zebrastrepen het niet goed.**
     `image_flowable.rs:125-126` rekent midden en rechts uit als `x + w/2 - w/2` en `x + w - w`, dus altijd `x`
     (alleen gebruikt door `openaec-core`/`gen_pdf`, niet door de app). In `table.rs` beginnen gesplitste tabellen
     na een paginawissel weer bij rij 0, wat alleen telt bij gestreepte tabelstijlen. — S

304. **In de Bouw 1- en Bouw 2-PDF staat een losse regel zonder hoofdstuk onder het naastliggende hoofdstuk,
     en zonder enig hoofdstuk staat er niets in de tabel.** `src-tauri/src/reports/bouw1.rs` en `ibis.rs`
     (`build_bouw1_data`, `build_ibis_data`) verzamelen rijen per hoofdstuk van niveau 0: een losse regel vóór het
     eerste hoofdstuk komt in dat hoofdstuk terecht, een losse regel erna in het laatste, buiten het subtotaal
     van dat hoofdstuk. Is er geen hoofdstuk, dan worden de rijen niet afgedrukt; de totalen kloppen wel.
     Gezien in de code bij de fix van knownbug 283. Voorstel: losse regels in een eigen blok zonder kop. — S

292. **Rapporten in 6 talen tonen hun labels niet: ja, zh, ko, lo, hi en ta.** Geen ingebouwd lettertype
     heeft die schriften, en dat was vóór #99 op Windows ook al zo (Arial en Segoe UI evenmin). De labels en
     door de gebruiker getypte tekst in die schriften ontbreken in alle PDF-rapporten, op elk systeem, zonder
     melding; ook de CJK-valutatekens 元 en ￥. (th en bn tonen hun tekens sinds Noto Sans Thai en Noto
     Sans Bengali meegaan, maar niet overal netjes gezet, zie 294.) Voorstel: Engelse labels als terugval voor die talen, of een waarschuwing bij het
     kiezen van zo'n rapporttaal. Lettertypen meeleveren kost veel: CJK alleen al is meer dan 15 MB. —
     B (cmap-vergelijking per rapporttaal)

293. **In Typst-rapporten in het Arabisch, Perzisch, Urdu en Hebreeuws kan een bedrag of getal met een
     Latijns stuk in de verkeerde volgorde staan.** De regels en kolommen lopen nu van rechts naar links
     (`begroting.typ` en `ibis.typ` zetten `text(lang: …)` uit de rapporttaal). Wat overblijft:
     `src/i18n/reportI18n.ts` (`normalizeSpaces`) haalt de richtingstekens uit de bedrag- en procentpatronen,
     zodat een valuta met punt (د.إ.) of een label met een Latijns stuk door het bidi-algoritme anders kan
     komen te staan dan een lezer verwacht. Nagespeeld met een Nederlands bedragpatroon in een Arabisch
     rapport: "€ 800,00" staat er als "800,00 €". Niet beoordeeld door iemand die een van deze talen leest. — S

294. **openaec-layout-rapporten zetten Arabisch, Bengaals en Thai niet goed.** Werkbeschrijving, hoofd- en
     onderaanneming, inschrijfstaat, nacalculatie en offerte tekenen elk teken los, van links naar rechts
     (geen shaping in openaec-layout). Arabische, Perzische en Urdu-letters staan daardoor los en in
     omgekeerde volgorde, zoals vóór #99 op Windows; Bengaalse klinkertekens zoals ি staan achter in plaats
     van vóór hun medeklinker, zonder ligaturen. Thaise klinker- en toontekens staan boven hun medeklinker,
     maar botsen als er twee boven elkaar horen (ที่) en schuiven niet op bij hoge medeklinkers (ป ฝ ฟ). De
     tekens zelf staan er wel (terugvallettertypen in `reports/fonts.rs`). De Typst-rapporten vormen deze
     letters wel goed (voor de regelrichting zie 293). Vet Thai en Bengaals komt in beide engines normaal uit:
     alleen de normale snit gaat mee. Voorstel: shaping en bidi in openaec-layout (rustybuzz, unicode-bidi).
     — B (Arabisch in een voorbeeld-PDF gezien; Bengaals en Thai uit de glyph-metrieken, door twee agents)

## IFC, PDF en hoeveelheden

155. **De meegeleverde Open PDF Studio-plugin leest de PDF niet zelf uit de host.** De plugin
     (`integrations/open-pdf-studio/index.js`) zet nu wel de SHA-256 als `sourceHash` in de export, maar van het
     bestand dat de gebruiker in het paneel kiest: de plugin-API van de host geeft geen bytes of pad van het open
     document. Kiest de gebruiker een andere PDF dan de geopende, dan klopt de hash bij dat andere bestand. Het
     paneel is alleen in een test met een nagebootste host gedraaid, niet in Open PDF Studio zelf. Voorstel: de
     hash uit de host halen zodra die de bytes of een hash van het open document aanbiedt. — S

157. **Het PDF-tabblad verlaten en terugkomen gooit onafgemaakte punten weg.** De viewer wordt bij het
     verlaten ontkoppeld (`App.tsx`, `activeContentTab === 'pdf'`) en de punten staan in lokale state van
     `PdfViewer.tsx`. (Het terugspringen naar pagina 1 of naar een oud doel is opgelost.) Productvraag: moeten
     halve metingen een tabwissel overleven? Zo ja, de punten in de store bewaren. — S

297. **IFC-export hangt de posten met `IfcRelNests` aan de `IfcCostSchedule`.** `ifcCostGenerator.ts`
     (onderaan, "Top-level items nested under schedule"). Voor zover bekend verwacht IFC4/IFC4X3 dat posten via
     `IfcRelAssignsToControl` aan een kostenschema hangen en alleen onderling met `IfcRelNests` genest zijn.
     Niet getoetst met een IFC-validator. Voorstel: eerst met een validator (bv. IfcOpenShell) controleren;
     zo ja, `IfcRelAssignsToControl` schrijven en de parser beide laten lezen. — S

## Varianten

## Assistent, MCP en extensies

187. **Bestandskoppeling werkt onbetrouwbaar** (`src-tauri/src/lib.rs:262-274`). Op macOS wordt
     `RunEvent::Opened` genegeerd, dus de app opent leeg. Op Windows/Linux gaat het event één keer af na vaste
     800 ms, zodat het bij een koude start gemist kan worden. Een tweede dubbelklik start een tweede app-proces.
     Voorstel: `RunEvent::Opened` afhandelen; de frontend het wachtende pad laten ophalen zodra zijn listener
     klaar is; een single-instance-plugin gebruiken. — S

303. **De losse MCP-server kent de getalnotatie van de app niet.** `set_cell` en `set_cells_batch`
     (`mcp-server/src/index.ts`) lezen getallen nu zoals de app, rekenen formules door en houden de opmaak
     (`applyTypedCellValues` in `subSheetSlice.ts`), maar altijd in de notatie 1.234,56. Staat de app op
     1,234.56, dan leest de app `1,250` als 1250 en de eigen kopie van de server als 1,25, en ziet `get_cell`
     een andere waarde dan de app toont. Gezien in de code, niet nagespeeld. Voorstel: de notatie of de
     berekende waarden bij de app opvragen. — S

## Wizard, bibliotheek en prijzen

194. **Verf is geprijsd per post (`ls`) in plaats van per liter** (data). `src/data/price-libraries/NL.json`
     (`NL.BOUW.AF.005`/`.006`, referentieprijs 8,50 en 14,00) en `src/data/defaultResourceLibrary.ts:107-108`. De
     Engelse bibliotheek gebruikt m² zonder prijs. Er bestaat geen eenheid liter (`CostUnit`, `COST_UNITS` in
     `gridConstants.ts`, `normalizeUnit`, de uitwisselformaten), en omrekenen naar m² vraagt een verbruik per m²
     dat nergens in de data staat. Voorstel: een eenheid liter toevoegen, of een verbruik kiezen en per m²
     prijzen. — S

## Weergave, mobiel en toegankelijkheid

199. **Het hoofdgrid is niet met een schermlezer getest, en niet alles valt binnen de rijen en cellen.** Het
     grid heeft nu `role=grid/row/gridcell`, `aria-rowcount`/`aria-rowindex`, `aria-activedescendant` en een
     label op de editor (`CostGrid.tsx`, `GridRow.tsx`, `GridHeader.tsx`, `GridCellEditor.tsx`). Wat overblijft:
     de knop "+" per rij staat als knop direct in de rij, en de meetregels onder een post en de totaalregel
     vallen buiten de rijstructuur. Afgeleid uit de code; voorlezen is niet in de app getest. — S

200. **Het kolomkopmenu en het rijkleurmenu van een rekenblad zijn niet met het toetsenbord te openen.** De
     menu's zelf werken nu met pijltjes en Escape, en het contextmenu van het grid opent met Shift+F10 of de
     menutoets op de actieve rij. Maar een kolomkop (`GridHeader.tsx`) en de rijkop van een rekenblad
     (`SubSheetEditor.tsx`) krijgen geen focus, dus hun menu vraagt nog een muis; het rijkleurmenu sluit ook
     nog bij mouseleave (`SubSheetRowContextMenu.tsx`). Afgeleid uit de code, niet in de app getest. — S

203. **In de offerte-editor hebben de velden in tabellen en secties geen gekoppeld label.**
     `OfferteView.tsx` (ongeveer regel 88-580: sectiekeuze, tekstvakken, eigenschappen, lagen, betalingstermijnen,
     garanties); de kolomkop staat er wel boven, maar hoort niet bij het veld. De losse formuliervelden
     (projectgegevens, offertegegevens, ondertekening, wizard, voorkeuren, eigenschappenpaneel, statusbalk) zijn
     gekoppeld met `useId()` + `htmlFor`. Afgeleid uit de code, niet in de app getest. Voorstel: `aria-label`
     met de kolomnaam per cel. — S

208. **Getalvelden op de telefoon: `1,250` bij punt-notatie (en `1.250` bij komma-notatie) wordt stil gelezen
     als 1250.** `MobileWorkspace.tsx`, `numberInput.ts` (`parseKeypadNumber`). Het andere scheidingsteken telt
     nu als decimaalteken waar het geen duizendtalscheiding kan zijn (`1,5`, `0,250`), en iOS krijgt het
     teksttoetsenbord zodat er een mintoets is. Wat overblijft is het dubbelzinnige geval: precies drie cijfers
     achter het andere teken leest de app volgens de ingestelde getalnotatie, zonder melding. Het toetsenbord op
     iOS is niet op een toestel getest. Voorstel: bij zo'n invoer het gelezen getal tonen vóór het opslaan. — S

213. **Een ingebouwde werkruimte-indeling wist zonder melding verborgen kolommen, rasterweergave en zoom.**
     `workspaceSlice.ts:22`, `:38-40`. Nagespeeld; mogelijk bewust. Voorstel: `gridView`, `hiddenColumns` en
     `gridZoom` buiten de ingebouwde indelingen houden. — B

218. **Er is geen gedeelde z-index-schaal, en drie dialogen staan niet in een portal.** ResourcePicker,
     RevisionDialog en PriceUpdateDialog liggen op de laag van de dialogen (`.resource-picker-overlay`, 10000),
     en het contextmenu van het grid (9500) ligt boven het paneel met importwaarschuwingen (9000). Maar de
     waarden staan los in een tiental CSS-bestanden (chat 1000, Backstage 1000, titelbalk 9999, Modal 10000), en
     deze drie dialogen worden op hun plek in de boom getekend in plaats van via de portal van `Modal`. Gezien in
     de code. Voorstel: één gedeelde z-index-schaal (CSS-variabelen) en de Modal-laag voor alle dialogen. — S

285. **De valutalijst staat buiten de dialoog (portal); of VoiceOver de opties voorleest is niet getest**
     (`CurrencyPicker.tsx`; de dialoog heeft `aria-modal="true"`). Het veld wijst de lijst nu aan met
     `aria-owns`, zodat hij voor hulptechnologie binnen de dialoog hoort; dat is niet met VoiceOver nagegaan.
     Met toetsenbord en muis werkt hij gewoon. — S

## Prestaties


226. **De cursor verplaatsen rendert de hele app opnieuw en bouwt de rijenlijst opnieuw op.** Scrollen doet dat
     niet meer: onderdelen buiten het grid volgen de store zonder de scrollpositie
     (`useAppStoreWithoutScroll` in `appStore.ts`), dus een scroll-event tekent alleen het grid opnieuw. Elke
     andere wijziging, ook een andere actieve cel, tekent die onderdelen nog wel opnieuw, omdat ze de hele store
     volgen; `HomeTab.tsx` roept daarbij de niet-gecachete `getGridRows()` aan (20k ≈ 59 ms, gemeten op een
     belaste machine). Smalle selectors per onderdeel zijn niet zomaar veilig: verschillende onderdelen roepen
     tijdens het tekenen store-functies aan (`getGridRows`, `canUndo`) of lezen `useAppStore.getState()`, en
     missen dan wijzigingen die ze niet zelf volgen. Voorstel: per onderdeel de velden kiezen die het echt
     gebruikt en de afgeleide waarden als selector ophalen; `getGridRows` cachen; `useMemo` voor het
     eindtotaal. — B (`getGridRows` gemeten), S (re-renders bij een andere cel)

227. **Elke bewerking rekent de hele begroting opnieuw door.** `recalculateItems` loopt bij elke wijziging alle
     regels langs (kopie per regel, bedragen, optelling, staart, nummering). De volgorde wordt alleen nog
     opnieuw opgebouwd als die niet klopt (`isCanonicalItemOrder`); dat scheelde bij 20k regels ongeveer een
     kwart (gemeten: 13–15 ms naar ±10 ms per aanroep, op een andere machine dan de eerdere 56–128 ms). De rest
     van de tijd is het rekenen zelf. Voorstel: alleen de gewijzigde post en zijn ouders doorrekenen. — B

## Teksten, vertalingen en documentatie

233. **"Wat is er nieuw" toont de releases 2026.45.0 t/m 2026.51.0 alleen in het Engels.** De gebundelde lijst in
     `ReleaseNotesPanel.tsx` loopt inmiddels tot de huidige versie (bewaakt door
     `src/test/bundledReleaseNotes.test.ts`), maar `src/i18n/locales/*/releases.json` heeft geen `names`/
     `highlights` voor deze versies, dus elke taal toont daar de Engelse titel en tekst. Bij 44.0 staat
     nog "acceptance pending" (niet nagegaan of dat nog klopt); offline- en hosted-gebruikers zien alleen deze
     lijst. — B

300. **De offerteknop `ribbon:offerte.termijnen` zegt in het Kroatisch, Roemeens en Laotiaans mogelijk "data" of
     "deadlines" in plaats van betaaltermijnen.** HR "Rokovi", RO "Termene", LO "ກຳນົດເວລາ". De knop opent de
     betalingstermijnen (`__termijnen`). De talen uit de eerste melding (EN, MS, BN, EL, HI, HU, TA, TR, CS, SK)
     gebruiken nu het woord van `common:workspace.quotationDefaults.payments`; deze drie zijn niet door een
     spreker beoordeeld en daarom niet gewijzigd. — S

## Wensen en open taken (geen bug)

262. **De tabel kan geen tekst uit Excel of Sheets plakken.** Ctrl+V plakt alleen regels die binnen de app zijn
     gekopieerd. — S

265. **Een gekoppeld totaal houdt zijn oude waarde als de laatste meting weg is.** `pdfWorkspace.ts:40` en
     `src/hooks/useQuantityLinkSync.ts:37` (`null` wordt genegeerd). Nagespeeld, maar waarschijnlijk bedoeld:
     het is gedocumenteerd (laatste waarde blijft staan, met een ⚠-tooltip). Alleen dat `sum-*` dan niet naar 0
     gaat, is discutabel. Voorstel: geef 0 terug voor `sum-*`-koppelingen als er geen metingen meer zijn. — B

