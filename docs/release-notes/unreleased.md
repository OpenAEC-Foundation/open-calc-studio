# Open Calc Studio — releasehistorie en voorbereiding

Volledige release-informatie: [2026.52.1](v2026.52.1.md) · [2026.52.0](v2026.52.0.md) · [2026.51.0](v2026.51.0.md) · [2026.48.0](v2026.48.0.md) · [2026.46.1](v2026.46.1.md) · [2026.46.0](v2026.46.0.md).

## Nog niet uitgebracht

- **Opslagen in de kostprijs rekenen niet meer over elkaar** (#385): in een nieuwe
  begroting voor Nederland of zonder land rekenen algemene bedrijfskosten, garanties en
  werkvoorbereiding elk over loon, materiaal en materieel. Risico, winst en verzekering
  blijven zoals ze waren. Een nieuwe begroting komt daardoor iets lager uit; bestaande
  begrotingen veranderen niet. Een .ifc-bestand onthoudt nu ook waarover een opslag rekent.
- **Prijslijst van de bouwmaterialenhandel:** een artikelbericht van Ketenstandaard (XML,
  SALES005 of INSBOU003) kun je inlezen als prijsbibliotheek, zonder kolommen te
  koppelen. Prijzen per 100 of 1000 worden een prijs per stuk. Calc neemt de
  nettoprijs, of de brutoprijs als er geen nettoprijs in staat.
- **Verborgen offertemodule weg** (#129): die stond sinds juli uit. In de app verandert
  er niets. Offertegegevens in een bestaand bestand blijven bewaard bij opslaan. Via de
  API en MCP kun je geen PDF met `reportView: "offerte"` meer maken.
- **Kostprijs toevoegen** (#383): heeft een begroting alleen eigen opslagen, dan staat bij
  Uren & opslagen de regel **+ Kostprijs**. Die zet de standaardopslagen op 0 % erboven;
  het totaal verandert pas als je er een percentage invult.

### [2026.53.0](v2026.53.0.md)

- **Indirecte kosten bij Uren & opslagen:** in "Directe kosten per soort" hebben ze een
  eigen regel onder de directe kosten. Voorheen stonden ze bij de stelposten, en was
  "Directe kosten" daar een ander bedrag dan bij de opslagen.
- **Bestellijst** (#347): een rapport met het materiaal per leverancier, voor alle
  leveranciers of één. Prijzen staan standaard uit; een artikel zonder prijs staat
  er met "opvragen" in. Akkoord meer- en minderwerk telt mee. Stuur de PDF of de
  afdruk: **Excel Export** geeft bij dit rapport nog de hele begroting met prijzen.
- **Meer- en minderwerk in de begroting** (#46): meer of minder van een post is een
  regel eronder, zoals **+50** of **-50**; de post houdt zijn contracthoeveelheid.
  Je typt de hoeveelheid op die regel. Nog geen akkoord: grijs, met de tekst erbij.
- **Eenheden van leveranciers** (#339) zoals MTR worden herkend als meter.
  Onbekende eenheden zoals ROL blijven behouden. De kolom met de omschrijving
  kun je breder maken.
- De beschrijving voor de **Snap Store** (#352) noemt voorbeelden van rapporten,
  onderscheidt de landgebonden documenten en vermeldt LGPL-3.0-only voor de
  applicatiecode. De publieke vermelding volgt bij de volgende synchronisatie.
- **Eigen prijzen in de prijsbibliotheek:** klik in de lijst op een prijs of op
  **Invullen**, typ je eigen prijs en druk op Enter. Dat kan in elke bibliotheek, ook
  in de Engelse zonder prijzen. Een prijs van jezelf herken je aan de stippellijn;
  maak je het vak leeg, dan komt de prijs uit de bibliotheek terug. Ook de soort en de
  eenheid pas je zo aan. Met **Eigen artikel** onderaan de lijst voeg je een middel
  toe dat er niet in staat. Alles blijft op deze computer bewaard, voor al je
  begrotingen, en een nieuwe prijslijst verandert je eigen prijs niet. Regels die al
  in een begroting staan, veranderen pas via **Prijsupdates beoordelen**.
- **Prijslijst van een leverancier goed inlezen** (#358): artikelen zonder soort in
  het bestand komen binnen als materiaal. Een prijs per 100 wordt een prijs per stuk
  als je die kolom koppelt. Een prijs als "op aanvraag" houdt de lijst niet meer
  tegen. Na het importeren zie je welke artikelen geen prijs hebben en welke eenheden
  Calc niet kent. Prijzen bijwerken werkt nu ook bij een lijst zonder valuta, en een
  dubbele artikelcode houdt zijn eigen prijs in een nieuwe lijst.
- **Eenheden uit Excel en CSV kloppen** (#353): een `u` in een Franse of Spaanse
  tabel is nu een stuk en geen uur. Franse koppen en eenheden (ml, j, forf.)
  worden herkend. Een eenheid die Calc niet kent, zoals kWc, blijft staan en komt
  in de importmeldingen in plaats van stil "st" te worden.
- **De begroting in Excel, in de rapporttaal** (#354): **Export begroting (.xlsx)**
  geeft koppen, eenheden en totalen in de rapporttaal, met formules en aparte regels
  voor totaal zonder btw, btw en totaal met btw. De Nederlandse inschrijfstaat blijft
  een eigen export. **Excel Export** op Rapportage volgt het gekozen rapport.
- **Nieuwe hoeveelheden uit Excel of CSV** (#355): **Hoeveelheden bijwerken** zoekt
  posten op code en laat eerst elke wijziging zien. Dubbele codes, andere eenheden en
  lege cellen blijven ongemoeid. Eén keer ongedaan maken draait alles terug. Ook als
  opdracht: `quantity.previewUpdate` en `quantity.applyUpdate`.
- **Prijzen terug in het Excel-bestand van de opdrachtgever** (#356): Calc vult alleen
  de eenheidsprijzen in, en bedragen zonder formule. De rest van het bestand blijft
  zoals het is. Je kiest of de opslagen in de prijzen zitten.
- **Excel-bestanden met meer bladen en totaalregels** (#353, #356): boven de kolommen
  kies je het blad. Regels zoals "Sous-total" en "TVA 20 %" worden geen posten meer.
  Bij het invullen van prijzen blijft een rij leeg als de omschrijving of eenheid afwijkt.
- **AI vindt opdrachten sneller** (#236): `calc_command_search` geeft de beste
  treffers eerst en begrijpt ook zoekwoorden als "surcharge" en "wage".
  Standaard komen hoogstens 20 opdrachten terug; zonder zoekterm alleen namen.
  `calc_command_list` blijft werken met het bestaande antwoordformaat en zoeken
  op parameternamen. Grote zoekresultaten blijven onder de antwoordlimiet.
- **De prijs van een middel één keer wijzigen** (#292): met **Prijzen per middel**
  op de tab Begroting zie je elk middel één keer, met het aantal regels en de
  totale hoeveelheid. Typ een nieuwe prijs, bekijk het nieuwe totaal en klik op
  Toepassen: alle regels met dat middel en die prijs veranderen in één stap. Een
  assistent doet hetzelfde met `resourcePrice.list` en `resourcePrice.set`.
  Een percentage over alle prijzen vul je in hetzelfde venster in; de losse knop
  **Prijzen %** is weg. Je ziet nu vooraf het nieuwe totaal.
- **Prompt & Begroot staat standaard uit** (#307): de assistent is een ingebouwde
  extensie geworden. Zolang hij uit staat, zie je hem nergens. Gebruikte je hem al,
  zet hem dan één keer aan bij **Bestand › Extensies › Prompt & Begroot**. Op een
  telefoon en binnen een andere website is hij er niet meer.
- **Eigen AI-model voor de assistent**: bij **Voorkeuren › AI-model** koppel je
  in het bureaubladprogramma Claude, OpenAI, een lokaal model (Ollama) of een
  ander adres in OpenAI-formaat, met een knop om de verbinding te testen. De
  sleutel staat in de wachtwoordkluis van je computer, niet in de begroting.
  **Prompt & Begroot** zegt vooraf waar je begroting heen gaat, en noemt prijzen
  in een voorstel die van het model komen apart.
- **Melding van een nieuwe versie** (#331): staat er een nieuwere versie klaar, dan
  zie je dat rechtsboven in de titelbalk en één keer in een venster. **Download** opent
  de downloadpagina. Calc installeert zelf niets. Niet in de webversie en niet bij Snap
  of Flatpak, want die werken vanzelf bij.
- **Een rekenblad verwijderen** (#271): het rechtermuisknopmenu op de tab van een
  blad gaat naar boven open. **Verwijderen** viel onder de rand van het venster.
  De vraag vooraf noemt de regels die hun hoeveelheid uit het blad halen; die
  houden hun getal. Met Ctrl+Z komt het blad terug.
- **Kopiëren en typen in de tabel** (#278): een gekopieerd blok cellen plak je
  met Ctrl+V ook in het grid; voorheen kwamen de regels terug die je eerder
  kopieerde. De knop **Kopiëren** zet ook iets klaar voor een ander programma.
  Naar Excel gaan hele getallen in plaats van afgeronde, en de koppen staan in
  de taal van de app. Je eerste letter in een lege begroting blijft staan,
  Backspace opent de cel leeg, en een afgekapte tekst lees je helemaal als je
  hem aanwijst. Nieuwe toetsen: Ctrl+D voert een waarde door naar beneden,
  Alt+pijl omhoog of omlaag verplaatst regels.
- **Meteen typen in een nieuwe begroting:** na de knop **+** gaat wat je typt naar de
  tabel. Voorheen bleef de knop actief en maakte Enter nog een begroting.
- **Een nieuwe begroting wordt een `.ifcx`** (#235): dat stelt Calc voor bij **Opslaan** en
  **Opslaan als**. Een begroting die al een `.ifcCalc` is, blijft dat. In de desktop-app
  en in Chrome en Edge kun je zelf kiezen; andere browsers downloaden een `.ifcx`. Dubbelklikken op een `.ifcx` opent Calc. Opslaan in SuperCloud verandert niet.
- **Opslaan als op de website:** in Chrome en Edge kies je nu zelf de map, de naam en het
  bestandstype, `.ifcx` of `.ifcCalc`. Andere browsers downloaden het bestand, zoals
  voorheen.
- **Kolombreedtes blijven staan:** Calc onthoudt hoe breed je de kolommen maakte. Klik met
  rechts op een kolomkop en kies **Standaardbreedtes herstellen** om ze terug te zetten.
- **Melding tijdens importeren:** bij elk bestand zie je nu ook via Importeren dat Calc het bestand leest, net als bij Openen.
- **BC3-bestand controleren** is overzichtelijker: het totaal in het bestand, het
  berekende totaal en het verschil staan groot naast elkaar, met daaronder de
  hoofdstukken en posten.
- **Eigen recept van een post** (#233): klik met rechts op een post met regels en
  kies **Bewaren als recept…**. Per regel kies je of hij het aantal van de post
  volgt of vast blijft. Zet je het recept in een begroting, dan rekenen de regels
  mee als je het aantal van de post wijzigt; ze hebben een pijltje ↑. Eigen
  recepten staan alleen op deze computer en hun prijzen staan vast op de dag van
  bewaren.
- **Overzichten voor elk land** (#291): de knop **Projectdocumenten** op het
  tabblad Rapportage staat er nu bij elke begroting, met de **Middelenlijst**
  (alle middelen per soort opgeteld), **Grootste posten** (van groot naar klein,
  met aandeel en opgeteld aandeel) en **Kosten per hoofdstuk** (met het bedrag
  per m² als het kengetal BVO is ingevuld). Elk overzicht telt op tot de
  directe kosten. De Spaanse documenten blijven alleen bij Spanje en Mexico.
- **Eigen sjablonen** (#234): bewaar een begroting als sjabloon en begin er een
  nieuwe begroting mee. Projectgegevens en koppelingen gaan niet mee.
- **Met twee mensen in hetzelfde `.ifcx`-bestand** (#250): sloeg een collega het
  bestand op terwijl jij het open had, dan blijven bij Opslaan die
  wijzigingen en die van jou allebei staan. Die van je collega zie je meteen op je
  scherm, met een melding welke regels anders zijn. Ongedaan maken begint dan opnieuw. Veranderden jullie allebei hetzelfde, dan slaat Calc
  niets op, noemt het de regels en kun je jouw versie onder een andere naam bewaren.
  Ook `save_budget` in de MCP-server werkt zo.
- **Meten op PDF-tekeningen** (#161, idee en eerste versie van Juan): punten van een
  getekende lengte of oppervlakte later nog verslepen, toevoegen of weghalen
  (**Punten bewerken** in de lijst met metingen); klikken springen naar een bestaand
  meetpunt in de buurt; een oppervlakte als **Rechthoek** met twee hoeken; een
  pagina een kwartslag draaien; en een hele tekening verwijderen, met vooraf hoeveel
  begrotingsregels eraan gekoppeld zijn.
- **Stuks tellen op een PDF-tekening** (#293): met **Stuks** klik je deuren,
  stopcontacten of palen aan. Elke klik zet een genummerde stip; het aantal is
  te koppelen aan een regel, net als een lengte, en heeft geen schaal nodig. Een
  meting maken, bewerken of verwijderen kun je nu ongedaan maken.
- **IFC-elementen filteren op type en koppeling** (#161, idee van Juan): in 3D &
  Begroting kies je een IFC-type of "Nog niet gekoppeld"; het model toont dan alleen
  die elementen. Achter elk element staat het nummer van de regel die zijn hoeveelheid
  gebruikt; klik erop om naar die regel te gaan. Zoeken vindt ook `#id` en GlobalId.
- **Eigen bibliotheek als landbibliotheek** (#161): heeft een land geen eigen
  prijsbibliotheek, zoals Spanje, dan kies je in **Kies middel** bij een eigen
  bibliotheek *Gebruiken als landbibliotheek voor …*. Begrotingen van dat land
  tonen dan die bibliotheek in plaats van de Engelse zonder prijzen. Het venster
  **Kies middel** kun je nu ook verslepen, groter of kleiner maken, en de linker
  kolom breder of smaller slepen. Idee en eerste versie van Juan.
- **Notities groter maken** (#161): het notitieveld in het Eigenschappen-paneel
  kun je nu aan de onderrand groter slepen, handig voor een lange omschrijving
  van een post. Idee van Juan.
- **Een optie in de begroting opnemen** (#161, idee en eerste versie van Juan):
  in de variantenboom zet **Opnemen** naast een optie die optie definitief. Haar
  rijen gaan naar main, de andere opties van dezelfde set verdwijnen met hun rijen.
  Eén stap terug met Ctrl+Z. De boom is ook compacter, zodat de knoppen in het paneel passen.
- **Formules typen in het rekenblad zoals in Excel** (#161, idee van Juan):
  sleep tijdens het typen van een formule over cellen en het bereik (`A1:C3`)
  komt in de formule, op de plek van de cursor; de cellen van een bereik
  worden gemarkeerd. Vergeten sluithaakjes worden bij Enter aangevuld
  (`=SUM(A1:A3` wordt `=SUM(A1:A3)`). Een nieuw blad heet in de taal van het
  programma, bijvoorbeeld "Sheet 2" of "Hoja 2".
- **SUM met losse cellen**: `=SUM(A1+A2)`, `=SUM(A1;A2)` en `=SUM(A1:A3;B1)`
  geven nu een getal. Voorheen kende een rekenblad alleen één bereik en bleef de
  formule in de cel staan. `=SUM(10,20)` kan één getal zijn of twee; gebruik
  daar een puntkomma.
- **Ondertekening onder het Resumen** (#161, idee van Juan): het Spaanse
  Resumen eindigt nu met plaats en datum ("En Madrid, a 22 de diciembre de
  2026") en een vak om te tekenen voor wie de begroting opstelde. In
  **Rapportage → Eigenschappen** kies je de plaats, de namen en of er ook een
  vak komt voor wie goedkeurt en voor de opdrachtgever. Werkt in de PDF en in
  de afdruk vanuit de browser.
- **Meetregels kopiëren en per regel koppelen** (#161, idee van Juan): kies regels
  met Ctrl+klik of Shift+klik en kopieer ze met Ctrl+C of via rechtsklik; plak ze
  bij een andere post met Ctrl+V in een meetregel, via rechtsklik op een regel of
  via het menu van de post. Formules, vormen en eigen kolommen gaan mee. Via
  rechtsklik koppel je ook één vak van een regel aan een PDF-meting, een
  IFC-hoeveelheid of een cel van een werkblad: de regel toont de bron, klikken
  opent hem, en het getal volgt als de bron verandert. "Koppeling weghalen" laat
  het getal staan.
- **Meten op een DXF-tekening** (#161, idee en eerste versie van Juan): de nieuwe
  weergave **DXF-tekeningen** opent een DXF en toont per laag de totale lengte,
  het oppervlak van gesloten vormen en het aantal blokken. Meten gaat zoals op een
  PDF: tel stuks, meet een lengte of oppervlakte en koppel de meting aan een post.
  Je kunt ook een laag, een soort blok of losse vormen kiezen en die selectie als
  meting bewaren. De tekening en de metingen worden in de begroting bewaard. DWG
  eerst als DXF opslaan in het CAD-programma.
- **Rustiger lijnen bij het meten**: een gemeten lengte of oppervlakte heeft geen
  stippen meer op elk punt, op een PDF en op een DXF.
- **Tekening verslepen**: een PDF-tekening verschuif je nu door met de muis te slepen,
  ook tijdens het meten.
- **BC3-bestand eerst controleren** (#161): bij het importeren van een
  FIEBDC-3-bestand (.bc3) toont de app eerst wat erin staat: aantal hoofdstukken,
  posten, regels en meetregels, de opslagen, de meldingen, en het totaal van het
  bestand naast het hier berekende totaal, met per hoofdstuk en post het verschil.
  Pas na **Importeren** wordt het een begroting. Idee en eerste versie: Juan.
- **Uitvoering (#46):** nieuwe weergave **Uitvoering** in de navigatie links.
  Per termijn leg je per post vast hoe ver het werk is, als percentage,
  hoeveelheid of bedrag, of met **meetregels** onder de post (aantal × lengte
  × breedte × hoogte). Elke termijn is een tabblad boven de tabel; **Alle
  termijnen** zet ze naast elkaar. De begroting zelf verandert niet. Zonder
  ingevulde aanneemsom volgt de weergave het totaal excl. btw van de begroting.
  - **Paneel Termijnstaat**, rechts van de tabel op de plek van Eigenschappen:
    bovenaan wat de opdrachtgever voor de termijn betaalt, daaronder de
    mijlpalen, het meer- en minderwerk en de berekening, van de waarde van het
    werk via vorige termijnen, inhouding en voorschot naar het bedrag incl. btw.
    Elk deel kun je dichtklappen, het hele paneel ook; je kunt het breder of
    smaller slepen. Met **Vastzetten** houdt de termijn de posten, hoeveelheden,
    prijzen en aanneemsom van die dag, ook als de begroting later verandert.
  - **Mijlpalen:** onder het kopje **Mijlpalen** voeg je vaste delen van de
    aanneemsom toe; zonder mijlpalen betaalt de opdrachtgever naar de stand van
    het werk. Een mijlpaal vink je aan in de
    termijn waarin hij bereikt is; hoort hij bij een hoofdstuk, dan zie je hoe
    ver dat is.
  - **Meer- en minderwerk** staat in hetzelfde paneel. Je vinkt het aan zodra
    de opdrachtgever akkoord is; vanaf de termijn waarin die datum valt telt
    het mee, en het bedrag ligt dan vast.
    Meerwerk met een eigen hoofdstuk wordt naar de voortgang gerekend, een los
    bedrag in één keer. Minderwerk wijst de post of het hoofdstuk aan dat
    vervalt en gaat er precies één keer af, ook als de post later wijzigt of
    verdwijnt. Posten die na de eerste vastgezette termijn zonder opdracht
    afwijken van het contract, worden gemeld.
  - **Rapporten** in een eigen groep **Uitvoering** op het tabblad Rapportage,
    naast Export. **Stand werk** toont per post wat begroot en gereed is, met de
    meetregels van de termijn, in directe kosten of op het niveau van de
    aanneemsom, als PDF en Excel-bestand. **Termijnstaat** is het paneel op
    papier; met **Vakken om te tekenen afdrukken** in de kaart **Contract**
    komen er plaats, datum en twee tekenregels onder.
  - Zes helppagina's leggen de weergave uit.
- **Een bestand openen met dubbelklikken** (knownbug 187): het bestand opent
  zodra de app klaar is, ook bij een trage start, en zonder de
  voorbeeldbegroting ernaast. Op macOS opent het nu ook. De desktop-app wacht bij
  het opstarten niet meer op het klaarzetten van de MCP-server.
- **De app start sneller:** het deel dat Excel-bestanden leest en schrijft, zit
  niet meer in het opstartscript en wordt opgehaald als de app even stil is. Het
  pictogram is een klein bestand geworden. Staat er een nieuwe versie online
  terwijl de pagina open was, dan zegt Excel, 3D of de pdf-weergave dat je moet
  opslaan en herladen, en blijft de begroting staan.
- **Opslagen en btw bij een planning uit Open Planner Studio** (#330): een
  geïmporteerde planning (.ifc of .csv) krijgt nu de opslagregels van een nieuwe
  begroting, op 0 % en zelf in te vullen, met de btw en valuta van je land en een
  regel voor afronding. Het totaal exclusief btw verandert daardoor niet.
- **Opslag toevoegen kan altijd** (#330): ook in een begroting zonder
  opslagregels, zoals na sommige imports, staat nu **+ Opslag toevoegen**. De
  regels voor btw en afronding komen er dan meteen bij.
- **Elke import heeft opslagen en btw** (vervolg op #330): bevat een bestand geen
  opslagen, zoals Excel, CUF, RAW, ÖNORM of XPWE, dan staan ze er na het openen
  op 0 %, met btw en afronding. Het totaal exclusief btw en de valuta blijven die
  van het bestand. De importmelding noemt wat erbij kwam; zitten de prijzen al
  inclusief btw, zet de btw dan op 0. De MCP-server doet hetzelfde: het totaal
  inclusief btw (`grandTotal`) van een geïmporteerd bestand kan daardoor hoger zijn.
  - Een DNC-bestand rekent nu met de percentages die erin staan.
  - Een WpCalc-bestand zonder opslagen krijgt 0 % in plaats van Nederlandse percentages.
  - Een nieuwe begroting in een land zonder bekend btw-tarief (VS, Canada, India en
    landen die niet in de tabel staan) begint met 0 % btw in plaats van 21 %. Kies je
    zo'n land in een bestaande begroting, dan gaat de btw ook naar 0 %, met de vraag
    het percentage zelf in te vullen. Een zelf ingevuld percentage wijzigt niet zonder
    te vragen.
- **Opslagen per land:** een nieuwe begroting begint met opslagen die bij het land
  passen. Duitsland, Oostenrijk, Frankrijk, het Verenigd Koninkrijk en Ierland hebben
  hun eigen namen, op 0 %. Italië begint met 15 % spese generali en 10 % utile. Andere
  landen krijgen bouwplaatskosten, algemene kosten, risico en winst op 0 %, in plaats
  van de Nederlandse percentages. Nederland, Spanje en Mexico blijven zoals ze waren.
  Kies je in een bestaande begroting een ander land, dan gaan de opslagen mee zolang
  je er niets aan hebt gewijzigd; Ctrl+Z zet alles in één keer terug.
- **Bij welke optieset hoort een optie** (#325): de lijstjes bij **Variant:** en
  **Toewijzen aan variant** tonen "Optieset 6 › Optie A". Een nieuwe optieset
  krijgt ook na verwijderen geen naam die al bestaat.
- **Afdrukken:** tekens als `<` en `"` in Nr., Verrekenbaar en Tariefgroep komen als
  gewone tekst op papier.
- **Desktop:** de app start zonder script van de website.
- **Uitvoering:** tussen de totaalregels onder de tabel schemeren de posten niet meer door.
- **Keuzelijsten:** het pijltje loopt niet meer door de gekozen tekst, zoals bij de termijn boven de
  Termijnstaat.
- **Rustiger lint:** wat aan staat, heeft een dunne lijn en een zwaarder woord
  in plaats van een oranje vlak. Past het lint niet in het venster, dan worden
  grote knoppen klein en komen ze onder elkaar, in dezelfde volgorde. De
  hover-tekst noemt nu ook de sneltoets, en een knop met een lijst heeft een
  pijltje.
- **Rekendienst (API) voor de SuperCloud** (#273): werkt nu ook op ARM-servers,
  zegt bij onvolledige invoer wat er ontbreekt, en telt bij een gekozen variant
  alleen die variant mee, net als het programma. Aantallen uit een rekenblad rekenen
  mee als een cel wijzigt, en van een `.ifcx` geeft de dienst de totalen. Standaard
  nu hoogstens 2 MB per verzoek en 2 berekeningen tegelijk; beide zijn in te stellen.

## 2026.52.1

- **Linux:** de AppImage opent weer op computers met een nieuw stuurprogramma voor
  het beeld. Daar bleef het venster leeg.

## 2026.52.0

- **Opslaan als `.ifcx`** wordt niet meer geweigerd als je een regel boven een
  regel met dezelfde naam zet.
- **Je werk blijft bewaard:** Ctrl+S en Ctrl+N nemen de cel mee die je nog aan het
  typen bent, een verwijderde variant komt met Ongedaan maken terug met haar
  rijen, en een los venster terugzetten vraagt eerst of je wilt opslaan.
- **Bedragen:** een post met indirecte kosten volgt een nieuw aantal, geplakte
  arbeid neemt meteen het uurloon van deze begroting, en een geplakte rij komt in
  de gekozen variant.
- **Offerte, inschrijfstaat en PDF's:** de offerteprijs telt ook posten buiten een
  hoofdstuk mee, en de inschrijfstaat via de browser toont geen rekenregels met
  inkoopprijzen meer.
- **Exports** bevatten alleen de gekozen variant en de prijzen die je getypt hebt.
  De knop Excel op het tabblad Rapporten werkt weer.
- **Overal dezelfde rijen als de tabel** (#277): zoeken en vervangen,
  eigenschappen, statusbalk en verwijderen rekenen met de gekozen variant.
- **Import** meldt nu bij meer formaten welke bedragen en opslagen niet te lezen
  waren, in plaats van ze stil op 0 te zetten.
- **Een beschadigd bestand** waarin twee rijen onder elkaar hangen, laat het
  programma niet meer vastlopen.
- **Een fout getal verdwijnt niet meer stil** (#276): typ je iets in een
  getalkolom dat geen getal is, zoals `12,5x`, dan blijft de cel bij Enter, Tab
  of een pijltje open, met een rode rand en een korte uitleg. Escape of ergens
  anders klikken zet de oude waarde terug.
- **Andere programma's hebben een sleutel nodig** (#236): een AI-assistent of
  script dat met de open app werkt, moet nu een sleutel laten zien die bij elke
  start nieuw is. De MCP-server zoekt de
  sleutel zelf op; start je AI-programma na de update één keer opnieuw. Een
  eigen script leest de sleutel uit een bestand, zie
  [de desktop-API](../api/README.md#rest-api-authentication).
- **Opdrachten met een vaste naam voor AI-assistenten** (#236): een assistent
  ziet met `calc_command_list` wat het programma kan en voert het uit met
  `calc_command_run`, ook een begroting openen en opslaan. De namen, zoals
  `row.add`, blijven gelijk; zie
  [de lijst](../commands.md). De bestaande MCP-tools werken gewoon door.
- **Varianten ongedaan maken** (#236): **Varianten** aan- of uitzetten en een
  **Optieset** maken op de tab Begroting kun je nu terugdraaien met Ongedaan
  maken. Kan een knop of een rechtermuisknopkeuze ergens niet, dan zegt het
  programma waarom.
- **Het hele project als IFCX (.ifcx):** opslaan met de extensie `.ifcx`
  (bestandstype **IFCX (IFC5)** bij **Opslaan als**) schrijft nu echte IFCX
  volgens het gedeelde OpenAEC-schema, met alles erin: regels, meetstaten,
  opslagen, varianten, offerte, spreadsheets, tekeningen en momentopnamen.
  Openen geeft hetzelfde project terug. Geprijsde posten dragen ook het gedeelde
  kostenprofiel, zodat bijvoorbeeld de IFCX Explorer ze leest. Voorheen was een
  `.ifcx`-bestand een kopie van het `.ifcCalc`-formaat, en miste de export in het
  IFC-tabblad een deel van het project. **Let op:** een `.ifcx` uit deze versie
  opent niet volledig in 2026.51 of ouder; `.ifcCalc` blijft het gewone werkbestand.
  In de MCP-server werkt dit via `save_budget` met een `.ifcx`-pad.
- **Niets gaat verloren in een `.ifcx`** (#235): openen en opslaan zonder
  wijziging verandert geen byte. Na een wijziging verandert alleen wat je zelf
  veranderde; gegevens van andere programma's, velden van een nieuwere versie en
  elk cijfer van een getal blijven staan, ook via `.ifcCalc` en na herstel. Een
  `.ifcx` van een ander programma zonder begroting opent met een melding en kan
  de begroting erbij krijgen. Een beschadigd bestand geeft een fout in plaats van
  een lege begroting. De knop voor het gedeelde kostenprofiel heet nu
  **Download uittreksel (OpenAEC IFCX)**, want daar staat niet alles in.
- **Schemaversie zichtbaar** (#222): **Bestand › Over** toont welke versie van het
  IFCX-schema het programma gebruikt, en **Recente bestanden** de versie van elk
  `.ifcx`-bestand. Bij een bestand met een nieuwere versie vraagt het programma
  eerst of je het toch wilt openen.
- **Begroting en planning op hetzelfde werk** (#232): in een `.ifcx`-bestand
  verwijst een post die aan objecten uit een IFC-model hangt nu naar een gedeelde
  werkzaamheid met die objecten. Een planning kan naar dezelfde werkzaamheid
  verwijzen. Werkzaamheden uit een ander programma blijven bij openen en opslaan
  staan. De projectgegevens staan nu ook onder hun gedeelde naam in het bestand.
  Noemt een bestand twee verschillende schemaversies, dan waarschuwt het programma.
- **GAEB-aanbieding (.x84)** (#197): op een geïmporteerd Duits X83-bestek
  schrijf je nu je eigen geprijsde aanbieding, via **Exporteren → GAEB-aanbieding
  (.x84)** en in de MCP-server als `export_gaeb_x84`. De aanbieding houdt de
  positienummers, ID's, volgorde en indeling van het bestek; opslagen worden over
  de eenheidsprijzen verdeeld; alternatieven, Bedarfspositionen ohne GB en
  vervallen posten tellen niet mee in het totaal. Een venster vraagt de
  inschrijver (naam en adres) en bewaart die bij de bedrijfsgegevens. Het X83
  gaat daarvoor mee in het begrotingsbestand. Een OZ-index (bv. `0030A`) komt
  bij de import nu ook in de code. De import meldt welke posten alternatieven of
  stelposten zijn: in de begroting tellen ze (nog) mee in het totaal.
  Een GAEB-import krijgt de opslagregels van een nieuwe begroting (op 0 %, in
  te vullen) en de Duitse btw; voorheen had zo'n begroting geen opslagregels.
- **Bedrijfsgegevens** (vervolg op #197): je eigen bedrijf (naam, adres, postcode,
  plaats, telefoon, e-mail) vul je één keer in onder **Voorkeuren → Bedrijf**; elke
  nieuwe begroting start ermee. Per begroting pas je het aan in het ingeklapte
  blok **Jouw bedrijf** in **Projectgegevens**; dat wordt ook onthouden (uit
  te zetten in Voorkeuren). Postcode en plaats zijn nu
  aparte velden. De GAEB-aanbieding vraagt alleen nog "klopt dit?" met
  **Wijzigen** ernaast, tenzij er iets ontbreekt.
- **Spaanse projectdocumenten** (#161): bij een begroting voor Spanje of Mexico
  heeft het tabblad Rapportage de knop **Projectdocumenten** met *Presupuesto y
  mediciones* (posten met lange omschrijving, meetregels en bedragen per
  hoofdstuk), *Cuadro de precios nº 1* (eenheidsprijs in cijfers en in Spaanse
  letters, pesos op de Mexicaanse manier) en *Cuadro de precios nº 2* (prijs
  verdeeld over loon, materieel, materiaal en de rest). Daarbij ook
  *Mediciones* (zonder prijzen), *Presupuesto* (zonder meetregels), *Resumen de
  presupuesto* (hoofdstukken, opslagen, btw en het eindbedrag in letters),
  *Justificación de precios* (de regels van elke prijs per eenheid) en *Listado
  de recursos* (alle middelen per soort opgeteld). Als PDF in de desktop-app en
  via de printfunctie in de browser.
- **Spanje en Mexico** (#161): een begroting met een van deze landen verbergt de
  kolom Verrekenbaarheid (V/A/N/F, voorheen "Verr.") in het raster en in de rapporten, want daar regelt het
  contract dat voor alle posten tegelijk. Terughalen kan via het kolomkopmenu of
  het vinkje in Rapportage. Een nieuwe begroting begint met de opslagen die
  daar gebruikelijk zijn, en Mexico krijgt 16 % IVA. In **Uren & opslagen** zet
  je één percentage indirecte kosten op alle posten.
- **Annuleren annuleert weer in de desktop-app:** bij een vraag als "Dit blad
  verwijderen?" ging het programma na Annuleren toch door. Dat gold voor
  hoofdstukken en posten verwijderen in de structuurboom, meetregels, bladen,
  varianten, PDF-metingen, eigen prijsbibliotheken en het land van de begroting.
- **Open in nieuw venster op Linux** (#218): werkt nu ook voor een begroting die
  nog niet is opgeslagen; er gebeurde niets. Op elk systeem krijgt zo'n venster
  een eigen bestand, ook als een eerdere begroting dezelfde naam had.
- **Kolom Verrekenbaarheid voluit:** in het raster (UI-1) heette de kolom met
  V/A/N/F "Verr." en was hij zo smal dat je alleen "V…" zag. De kop staat nu
  voluit, in elke taal, en de kolom is standaard breed genoeg.

- **Kostenrecept, reparaties:** na **Varianten als begrotingsvarianten
  zetten** haalt Ongedaan maken nu ook de gemaakte varianten weg. Een * staat
  nu ook bij referentieprijzen uit de prijsbibliotheek en bij arbeidsnormen uit
  het recept. Een maat buiten het bereik geeft geen tweede, onbegrijpelijke
  fout meer. Exporteren opent in de desktop-app een opslaan-venster. Is de
  begroting in een andere valuta dan het recept (euro), dan zegt het venster
  dat. Het venster heeft de opbouw van de rest van de app gekregen (tabel met
  dubbel onderstreept totaal, eenheden naast de maten, F1 opent de hulp).
  De meegeleverde recepten en hun meldingen zijn in het Nederlands, en in elke
  andere taal voorlopig in het Engels (voorheen altijd Nederlands met Engelse
  meldingen). Een variant heet nu naar wat er anders is, bijvoorbeeld
  "Balkhoogte 221 mm", of "Standaardmaten".
- **Vijf oefeningen in Help** (#171): je eerste begroting, meten, de
  prijsbibliotheek, uren en opslagen, en de offerte. Je doet de stappen zelf in
  een aparte oefenbegroting; **Laat zien** doet een stap voor je. Openen gaat met
  **Oefeningen** op het tabblad Begroting of in Help, vanuit UI-1, UI-2 en
  Simple. Ze hebben het lint nodig: in de telefoonweergave en in een
  ingebouwde weergave zonder lint zijn ze er niet.
- **In UI-2 is de prijs het uurloon** (#173): heeft een rekenregel een uurloon
  (tariefgroep of eigen), een waarde onder **Per eenheid** en geen eigen prijs,
  dan toont **Prijs** het uurloon. Je leest de regel als Aantal × Per eenheid ×
  Prijs. Arbeid in uren krijgt vanzelf 1 per eenheid; bij arbeid in bijvoorbeeld
  m² vul je eerst de uren per eenheid in. Een regel met een prijs én een uurloon
  houdt zijn prijs. Kies je in UI-2 een uurloon op een arbeidsregel in uren die
  al een prijs heeft, dan vraagt het programma eerst of die mag vervallen. De
  kolom **Norm** heet in UI-2 nu **Per eenheid**. Bedragen van
  bestaande regels, UI-1 en Simple veranderen niet.
- **Opslagen** (#189, #219, #220): naam en volgorde aanpassen, opslagen toevoegen
  en verwijderen, en de grondslag kiezen. Ze blijven bewaard in een WpCalc-bestand
  en staan hetzelfde op de Bouw 1-afdruk in de browser.
- **Meetregels** (#198): een toeslagregel, zoals 10 % zaagverlies, en verwijzen
  naar de uitkomst van een regel met `[R3]`.
- **Prijslijst uit elk XML-bestand** (#203) via hetzelfde kolommenvenster als
  Excel en CSV. Op Linux mislukt het importeren van een eigen prijsbibliotheek
  niet meer (#218).
- **Rapporten en afdrukken:** logo's blijven scherp en zijn te bewaren voor nieuwe
  begrotingen (#192). Afdrukken vanuit de telefoonweergave of het browsermenu
  geeft het rapport in plaats van het scherm (#207).
- **Scherm:** een zoekknop rechts naast de tabbladen en een melding tijdens het
  inlezen van een groot bestand (#190), een kleinere herstelbalk, een
  Controlecentrum met de opbouw van Uren & opslagen, en sneller bewerken en
  scrollen in grote begrotingen.
- **Land kiezen** (#178) vraagt eerst of een zelf geschreven btw-tekst vervangen
  mag worden.
- **Opslaan als** maakt geen `.ifcCalc.ifcCalc` meer.

### 2026.52.0: kostenrecepten, bekende fouten en rapporten

- **Kostenrecept in de app:** de knop **Kostenrecept** op het tabblad Begroting
  rekent de kosten van één bouwdeel uit zijn maten en zet het als post met
  regels in de begroting. Sets maten zijn als varianten te vergelijken en als
  begrotingsvarianten te zetten. Eigen recepten importeer en exporteer je als
  JSON-bestand; hetzelfde bestand werkt in de library, de rekenservice en de
  MCP-server. De dialoog toetst niet of een ontwerp constructief voldoet.
- **Sneller bij grote begrotingen** (knownbugs 224 en 226): veel rijen tegelijk verwijderen, cellen leegmaken,
  alles vervangen, opmaak of btw-tarief op een selectie en het bijwerken van gekoppelde hoeveelheden rekenen de
  begroting nu één keer door in plaats van één keer per rij. Scrollen tekent alleen nog het grid opnieuw, niet
  het lint, de statusbalk en de panelen.
- **Export naar het externe databaseformaat (.calc):** de calculatiedatum is de
  datum van vandaag (was soms weken verschoven). Mislukt het schrijven van een
  regel, dan stopt de export met een melding en blijft een bestaand bestand
  ongemoeid, in plaats van een onvolledig bestand als gelukt te melden. Het
  valutaveld wordt gevuld voor euro en gulden.
- **CUF-XML:** de staart (soort, omschrijving, percentage) en het soort middel
  van een regel komen terug als je een eigen export opnieuw importeert.
- **Import:** tekst op de plek van een getal (bijvoorbeeld "n.v.t." als prijs)
  geeft nu ook bij BC3, DNC, inschrijfstaat, TradXML, RSX en het eigen
  CUF-schema een melding in plaats van stil 0 te worden.
- **Import uit het externe databaseformaat (.calc):** een staartregel met een
  onbekend label geeft een melding in plaats van stil weg te vallen.
- **Extensies:** een extensie-ZIP die streamend is ingepakt (met een data
  descriptor) wordt nu gelezen.
- **MCP-server (los):** `set_cell` en `set_cells_batch` lezen `6,66` en
  `1.234,56` als getal, rekenen formules door en laten de opmaak van de cel
  staan, zoals de app.
- **Toegankelijkheid van het raster (knownbugs 199, 200):** het raster meldt
  zich aan hulptechnologie als tabel met rijen, cellen, het aantal rijen en de
  actieve cel; de editor draagt de kolomnaam. Het contextmenu opent met
  Shift+F10 of de menutoets op de actieve rij. In het contextmenu, het
  kolomkopmenu, het rijkleurmenu van een rekenblad en het menu van een
  documenttabblad loop je met de pijltjes, Home en End; Escape sluit en zet de
  focus terug.
- **Lint (knownbug 202):** de lijsten bij Ongedaan maken en Inklappen openen
  met de focus erin en werken met pijltjes en Escape; de knop "▾" heeft een
  naam, en een linttabblad meldt of het gekozen is.
- **Kiezers (knownbug 201):** in de kiezers voor een kostenregel en een
  Excel-cel blijft Tab binnen de dialoog en annuleert Escape. Een Excel-cel
  kies je nu ook met de pijltjes, zonder muis.
- **Labels en knoppen (knownbugs 203, 204):** de velden van projectgegevens,
  offertegegevens, ondertekening, wizard, voorkeuren en notities zijn aan hun
  label gekoppeld. Knoppen met alleen een symbool (assistent, zoeken en
  vervangen, documenttabbladen) hebben een naam. Een documenttabblad sluit je
  met Ctrl+W of Ctrl+F4 als de focus op het tabblad staat.
- **Getallen op de telefoon (knownbug 208):** `1,5` wordt ook bij punt-notatie
  als 1,5 gelezen (en `1.5` bij komma-notatie), zolang het geen
  duizendtalscheiding kan zijn. Op iOS toont een getalveld het
  teksttoetsenbord, zodat een minteken mogelijk is.
- **Werkruimtes (knownbug 210):** naast de lijst met opgeslagen werkruimtes
  staat **Toepassen**, om de actieve werkruimte terug te zetten.
- **Rechts-naar-links (knownbug 220):** de greep om een kolom te verbreden
  zit aan de goede kant en sleept in de goede richting; het submenu van het
  contextmenu en de scheidingslijnen in het lint spiegelen mee.
- **Lagen (knownbug 218):** het contextmenu van het raster opent boven het
  paneel met importwaarschuwingen.
- **Valutakeuze (knownbug 285):** de lijst met valuta's hoort voor
  hulptechnologie bij het veld in de dialoog.
- **Rapporten, lange bedragen:** een bedrag met een lang valutateken of veel cijfers staat in de PDF weer op één regel in zijn eigen kolom. De getalkolommen groeien mee met het breedste bedrag; de ruimte komt van de omschrijving en van getalkolommen die over hebben. Rapporten in euro's blijven zoals ze waren.
- **Afdrukken via de browser, lange bedragen (Bouw 1, IBIS, Directie):** een groot bedrag, bijvoorbeeld in pesos, wordt niet meer met "…" afgekapt. De getalkolom wordt breder en de omschrijving geeft ruimte af; alleen bij uitzonderlijk grote bedragen worden de getallen iets kleiner. Kolomkoppen mogen over twee regels lopen.
- **Versies:** het totaal excl. btw van een opgeslagen versie telt nu ook de opslagen oude stijl en de afronding mee, over de gekozen variant, zoals het totaal onder het grid.
- **Rapporten, alleen hoofdstuktotalen:** Hoofdaanneming toont het bedrag nu op de hoofdstukregel in de PDF. Een losse regel zonder hoofdstuk blijft in de tabel staan (PDF en afdruk) en telt mee in "Subtotaal directe kosten" en het totaal.
- **Rapporten, afronding:** staat op de afrondingsregel zowel een vast bedrag als een doelbedrag, dan rekent de PDF met het vaste bedrag, net als de app.
- **Offerte-PDF:** de inhoud begint onder het briefhoofd (40 mm van de bovenrand). Secties "Opties" worden afgedrukt; meerwerk en "door opdrachtgever" drukken hun introtekst af en vrije secties de omschrijving per onderdeel. "Geldig voor N dagen" staat er ook zonder voorwaardentekst. Het percentage van een betalingstermijn volgt de notatie van de rapporttaal (12,5%).
- **Bouw 1- en Bouw 2-PDF:** in het Arabisch, Perzisch, Urdu en Hebreeuws lopen tekst en kolommen van rechts naar links. In de Bouw 1-PDF blijft een hoofdstukkop bij zijn tabel en staat hij niet meer los onderaan een pagina.
- **Rapportvoorbeeld en export:** PDF-rapporten, het voorbeeld en de database-export rekenen op de achtergrond; het venster blijft reageren.
- **Afdrukken op het web:** in donkere modus is de pagina-achtergrond bij afdrukken wit.
- **OpenAEC Cloud:** datum en tijd in de bestandslijst volgen de taal van de app.
- **Offerte:** de knop voor de betalingstermijnen heet in het Engels "Payment schedule" en zegt ook in het Maleis, Bengaals, Grieks, Hindi, Hongaars, Tamil, Turks, Tsjechisch en Slowaaks niet meer "voorwaarden" of "data".
- **Ontwikkeltool `gen_pdf`:** de standaardhuisstijl gebruikt het meegeleverde lettertype Liberation Sans, zodat de PDF op een schone checkout tekst bevat.
- **Sneller bewerken van grote begrotingen:** een ongedaan-stap bewaart de
  stand zelf in plaats van er een volledige kopie van te maken. Bij 20.000
  regels kostte dat per bewerking tientallen tot honderden milliseconden en
  veel geheugen (knownbug 223).
- Bij een bewerking die de structuur niet wijzigt (een prijs, een aantal, een
  tekst) bouwt de herberekening de volgorde van de regels niet meer opnieuw
  op; dat gebeurt alleen nog als de volgorde niet klopt (knownbug 227).
- Automatisch opslaan gebruikt het ingestelde interval, ook als de
  instellingen na het starten laden of later wijzigen; eerder gold het
  interval van het moment van opstarten (knownbug 298).
- De herstelbalk biedt het werk van een venster dat nog open is (een
  losgemaakt tabblad, een tweede browsertabblad) niet meer aan als
  "herstelbaar". Herstellen verdubbelde die begrotingen en Weggooien wiste
  het herstelbestand van het andere venster (knownbug 119).
- **PDF-metingen uit Open PDF Studio:** de meegeleverde extensie (0.2.0)
  vraagt om de opgeslagen PDF in plaats van een ingetypte bestandsnaam en zet
  de SHA-256 van dat bestand in de export. De import controleert daarmee dat
  de metingen bij precies die PDF horen; een andere revisie wordt geweigerd
  en de waarschuwing "geen PDF-hash" vervalt (knownbug 155).
- **Titelbalk (desktop):** dubbelklikken op de titelbalk schakelt het
  maximaliseren nog maar één keer; de app deed dat ook nog eens naast de
  ingebouwde afhandeling van het sleepgebied (knownbug 189). De code die bij
  de maximaliseerknop een niet-geïnstalleerde plugin aanriep is weg
  (knownbug 188); de Snap Layouts-popup van Windows 11 verscheen daar al niet.
- **Variant verwijderen** (knownbug 162): de rijen van de verwijderde variant
  (en van zijn sub-varianten) gaan naar de variant erboven. Ze bleven eerst
  achter zonder bestaande variant: verborgen, maar nog meegeteld.
- **Varianten per deelboom** (knownbugs 163 en 164): een rij onder een ouder
  uit een niet-gekozen variant is zelf ook verborgen en telt niet mee. Een
  nieuwe rij neemt de variant van zijn ouder over. Inspringen (Tab) kiest de
  ouder alleen uit de rijen die je ziet.
- **Kolom Variant** (knownbug 161): alleen-lezen; toewijzen gaat via de
  rechtermuisknop (**Toewijzen aan variant**).
- **Kopiëren naar Excel** (knownbug 28): getallen volgen de getalnotatie van
  de app (decimale komma in het Nederlands), zonder scheidingsteken voor
  duizendtallen en zonder afrondruis; een bedrag van 0 blijft 0.
- **Eenheid van uur af** (knownbug 266): op een arbeidsregel vervallen de
  automatisch ingevulde tariefgroep A en norm 1 weer als je een andere
  eenheid kiest. Een zelf gekozen groep, norm, uurloon of prijs blijft staan.
- **Kostenrecepten:** de kosten van één bouwdeel uit zijn maten, zonder
  scherm. Meegeleverd: houten balklaag, prefab betonpaal en stalen buispaal;
  een eigen recept kan als JSON. Meerdere ontwerpvarianten komen op volgorde
  van kosten terug, met de goedkoopste die constructief voldoet. Beschikbaar
  in de library (`/core`), de headless rekenservice en de MCP-server
  (`list_cost_recipes`, `evaluate_cost_recipe`, `compare_cost_variants`).
  De meegeleverde prijzen en normen zijn richtwaarden: geef eigen prijzen mee
  voor een aanbieding. Zie `docs/kostenrecepten.md`.
- **MCP-controle op Windows:** `npm --prefix mcp-server run test:http` vond de
  gebundelde server niet door een verkeerd opgebouwd pad.

## 2026.51.0: hulp, varianten en totaalopbouw

- **Varianten (#150):** selecteer een of meer rijen en kies via de
  rechtermuisknop **Toewijzen aan variant**. Onderliggende rijen gaan mee,
  ook als ze zijn ingeklapt. De wijziging is één ongedaan-stap en wordt
  in het native bestand bewaard. Een variant waarin de bovenliggende rij
  niet zichtbaar is, is niet te kiezen: selecteer dan ook de ouder.
  Ook beschikbaar als MCP-actie `assignItemsToBranch { ids, branchId }`.
- **Totaalopbouw (#151):** klap de totaalregel onder het grid open voor
  directe kosten, opslagen (inclusief oude BasCalc-opslagen), afronding,
  totaal excl. btw, btw en totaal incl. btw. Zonder btw eindigt de lijst bij
  excl. btw. Klik op Opslagen om Uren & opslagen te openen. De open/dicht-keuze
  wordt bewaard, geldt voor alle vier gridweergaven en volgt de actieve variant.
  Btw blijft het echte berekende bedrag: apart afgeronde weergaven kunnen
  een cent verschillen; er wordt geen prijs aangepast om het scherm sluitend te maken.
  Het gesplitste scherm, contract- en projectgegevens gebruiken nu eveneens
  het excl.-bedrag inclusief oude opslagen en afronding. De statusbalk benoemt
  expliciet of het totaal inclusief of exclusief btw is.
- **Hulp in de app (#148):** Bestand → Help en F1, zoeken in onderwerpen en
  knoppen, knoppen terugvinden en hulp bij het actieve scherm of dialoog.
  Onderwerpen in Nederlands en Engels, hulpschermteksten in alle 40 talen.
  De handleidingen worden gegenereerd uit dezelfde onderwerpen.
- **Handleiding (#152):** Nederlandse en Engelse voorbeelden voor meetregels,
  uittrekstaten en het doorrekenen van een hoeveelheid naar een bedrag.
  Uitgelegd welke controle nodig is bij overdracht vanuit een planning.
- **Planning uit Open Planner Studio openen (#155):** open het .ifc-bestand
  van een planning met Bestand → Openen of Bestand → Importeren → Uit
  IFC-bestand. Fasen worden hoofdstukken, taken worden posten met dezelfde
  nummering, mijlpalen worden tekstregels. Toegewezen mensen, ploegen,
  onderaannemers en materieel worden regels met uren × tarief; de uren
  rekenen zoals de planner (per dag × werkdagen × uren per werkdag uit de
  kalender). Duur en datums staan in de notitie. Het meldingenvenster toont
  uren en bedragen per soort en wat niet is overgenomen (relaties,
  kalenders, baselines, voortgang). Een CSV-export uit de planner wordt bij
  Excel / CSV herkend, maar heeft geen middelen of uren.

## 2026.46.1: PDF's in de webversie, varianten en gedeeld kostenprofiel

- **PDF's laden weer in de webversie (#80).** De PDF-worker heet nu `.js` in
  plaats van `.mjs`; de webserver stuurde `.mjs` mee als
  `application/octet-stream` en de browser weigerde hem.
- **Totalen volgen de gekozen variant** (knownbugs 12 en 264): tabel,
  statusbalk, staart- en urenpaneel, kop, samenvatting, structuurboom, mobiel
  en wizard tellen alleen de actieve variant. **Let op:** in begrotingen met
  varianten kunnen de getoonde totalen lager uitvallen dan in 2026.46.0.
  Rapporten en afdrukken tellen nog alle varianten (knownbug 165).
- **Controlecentrum** (knownbugs 11, 13, 14): een post met alleen lege regels
  eronder krijgt de melding "Prijs niet ingevuld"; lege regels onder een post
  waarvan de eigen prijs het totaal draagt niet meer; een tariefgroep zonder
  tarief telt niet als prijs.
- **Gedeeld OpenAEC-kostenprofiel (#69):** Calc schrijft
  `openaec::cost::estimateItem` (IFC data → Download uittreksel (OpenAEC IFCX), of MCP
  `export_ifcx` met `profile: "openaec"`) en leest vrije posten met een inline
  hoeveelheid. Voorstel voor de gedeelde afspraak in
  [IFCX-interoperabiliteit](../ifcx-interoperability.md).
- Productversie 2026.46.1; MSI 26.46.1; bestandsformaat blijft 2.4.0.

## 2026.46.0: structuurboom

- Het paneel **Structuur** links is een echte boom geworden: hoofdstukken,
  paragrafen, begrotingsposten, bewakingsposten en regels, in en uit te klappen
  samen met het raster. Kies de diepte (Hoofdstukken, Begrotingsposten of alles).
  Een klik op een rij springt in het raster naar die rij, en andersom.
- **Slepen:** versleep hoofdstukken, paragrafen, posten en regels. Een rij houdt
  zijn niveau: een hoofdstuk wordt nooit ongemerkt een paragraaf. Een dichte map
  gaat na een halve seconde open als je erboven blijft hangen (boven het pijltje
  bijna meteen), en Escape breekt het slepen af. Elke zet is één ongedaan-stap.
- **Rechtermuisknop (of Shift+F10):** Omhoog/Omlaag (Alt+↑/↓), **Verplaats naar**,
  **Maak paragraaf van** en **Maak hoofdstuk**, alles eronder in- of uitklappen,
  en Verwijderen (altijd met een vraag). Een grijze optie zegt in een tooltip
  waarom hij nu niet kan.
- **Weergave:** zet het Nr (de plek, zoals de kolom Nr), de eigen Code of niets
  vóór de omschrijving. Bedragen staan rechts, desgewenst met **% van totaal**;
  het % verschijnt alleen als het paneel breed genoeg is.
- Ook bij grote begrotingen (duizenden regels) tekent de boom alleen de rijen
  die veranderen.

## 2026.46.0: verplaatsen en selectie in het raster

- Een rij verplaatsen (slepen in het raster, of via de AI-koppeling) verandert
  alleen nog de plek van die rij. In geïmporteerde begrotingen konden eerder ook
  rijen in andere hoofdstukken van volgorde wisselen.
- Na het verplaatsen blijft de selectie op de verplaatste rijen staan. Eerder
  stond hij op de rijen die nu op die regelnummers stonden, zodat een Delete
  direct na het slepen andere rijen kon raken.
- Na in- of uitklappen (pijltje, Inklappen tot niveau, bewakingsposten) vervalt
  een selectie van meerdere rijen; de actieve cel blijft op zijn rij, of op het
  ingeklapte hoofdstuk als die rij nu verborgen is.
- Slepen naar dezelfde plek maakt geen ongedaan-stap meer en markeert de
  begroting niet als gewijzigd.

## 2026.46.0: arbeid met productiecapaciteit

- **Let op: bedragen kunnen dalen.** Op een regel met een tariefgroep deelt de
  productiecapaciteit (pcap) nu ook het loon, zoals hij de uren al deelde: 10 m²
  × norm 1 ÷ capaciteit 2 = 5 uur × € 64 = € 320 (was € 640). Bestaande
  begrotingen met zo'n regel (tariefgroep én capaciteit anders dan 1) krijgen bij
  het openen een lager arbeidsbedrag. Regels met capaciteit 1 of leeg, regels met
  een direct ingevuld uurloon en het UI-1-model veranderen niet.
- De WpCalc-export en de urenkolom in de Bouw 1- en IBIS-rapporten rekenen met
  dezelfde deling, zodat ze hetzelfde bedrag en dezelfde uren tonen als de app.

## 2026.46.0: SuperCloud-tools op de desktop

- `npm run build:platform` levert `mcp-tools.json` naast de bundel: de
  definities van de negen `calc_*`-tools van `window.__OPDS_APP__`, gelijk aan
  `siteAppTools.json`, zodat de host ze zonder draaiende app kan controleren.
- De desktop-MCP-server biedt dezelfde `calc_*`-tools onder dezelfde namen aan,
  naast de `app_*`-tools en de oudere tools zonder voorvoegsel. Ze lopen via
  het app-commando `calc.tool` door dezelfde code als in de browser; export,
  herstel en tweede scherm worden op de desktop niet geweigerd.
- De knop **Tweede scherm** is verborgen in een afgeschermd frame zonder eigen
  origin (de SuperCloud-werkplek) en in de ingebouwde weergave, waar hij niet
  kan werken. Op de desktop, in de gewone webversie en op een gewone hostpagina
  blijft hij staan.
- Het herstelscript voor het opstarten staat niet meer inline in `index.html`
  maar in `startup-recovery.js` naast de bundel, zodat een gehoste pagina met een
  strikte CSP zonder `unsafe-inline` (de SuperCloud-werkplek) zonder CSP-fout start.
- Bewaart de site een opslag als conflictkopie omdat iemand anders intussen een
  nieuwere versie opsloeg, dan meldt de app nu de naam van die kopie (eerder
  veranderde alleen de naam van het tabblad), en dat opslaan vanaf nu naar die
  kopie gaat. Weigert de site de opslag (`VERSION_CONFLICT`), dan zegt een vertaalde
  melding dat er niets is opgeslagen, dat de wijzigingen nog in de app staan en dat
  Opslaan als ze bewaart.
- `npm run verify:werkplek` bootst de SuperCloud-werkplek lokaal na (strikte CSP,
  afgeschermd frame, brug naar een nep-host die de regels van `openaec-storage`
  volgt) en voert 20 controles uit op de platformbuild.
- De web- en gehoste versie proberen geen Tauri-koppelingen voor bestandskoppeling
  en slepen meer te starten; de twee waarschuwingen in de console zijn weg.

## 2026.45.1: nieuw logo en compacte schermindeling

- Het goedgekeurde amber euroteken op antraciet met afgeronde transparante
  hoeken wordt gebruikt in de app, browser, PWA en desktopinstallers.
- Compacte kop, inklapbare zijbalk, scrollbaar lint en aangepaste dialogen
  maken de interface bruikbaarder op kleine laptopschermen.
- De eigenschappenpaneelvoorkeur wordt onthouden; zoompresets zijn ook via
  de interfacezoom bereikbaar. Rapporthoeveelheden en rasterkolommen hebben
  onafhankelijke weergaveopties.
- Duitse interfaceteksten zijn bijgewerkt en Lao is als taal toegevoegd.
- Productversie 2026.45.1; MSI 26.45.1; bestandsformaat blijft 2.4.0.

## 2026.45.0: Excel-import, platformassistent en accountcontrole

- Algemene Excel-bestanden openen met een kolomkoppelvenster wanneer ze geen
  BasCalc-bestand zijn. Spaanse kolommen, materieel en hiërarchische codes worden
  ondersteund. De veldlabels zijn vertaald; annuleren geeft geen importfout.
- De platformassistent krijgt het browserkoppelvlak `window.__OPDS_APP__`.
  Hostinstellingen blijven via de site bewaard en geïmporteerde bestanden worden
  als nieuwe `.ifcCalc` opgeslagen. Desktopacties die browseropslag of native
  export nodig hebben blijven beschermd.
- Feedback gebruikt geen CORS-blokkerende User-Agent-header meer. Het formulier
  verklaart ontbrekende velden en biedt bij fouten een e-mailalternatief.
- GAEB-aanbiedingsmeldingen volgen de gekozen taal.
- Accounts worden alleen in een expliciet ingeschakelde native build aangeboden.
  Ontbrekende of ongeldige accountconfiguratie geeft direct uitleg; er is geen
  terugval meer op ontwikkelservers. Linux en macOS gebruiken hun eigen
  keyringbackend. Netwerkverzoeken hebben een deadline en tokenfouten worden
  op HTTP-status gecontroleerd.
- De zelfstandige productielogin is nog niet bewezen met een geregistreerde
  productieclient op alle drie platforms; issue #42 blijft daarom open.
- Productversie 2026.45.0; MSI 26.45.0; bestandsformaat blijft 2.4.0.

## 2026.44.6: herstel, prijsbronnen en revisiecontrole

- Herstelopslag via IndexedDB bewaart alle open documenten en snapshots wanneer
  er gewijzigd werk is. Opslagfouten zijn zichtbaar. Herstellen opent nieuwe
  begrotingen en overschrijft geen oorspronkelijke bestanden. De 3D-geometrie
  vraagt na herstart nog het oorspronkelijke IFC-bestand.
- Native opslaan gebruikt een tijdelijk bestand, bewaart de vorige versie als
  `.bak` en behoudt nieuwe edits tijdens een lopende schrijfactie. Bij sluiten
  worden alle gewijzigde documenten behandeld; autosave volgt de instellingen.
- Catalogusartikelen hebben vaste ID's. Toegepaste prijzen bewaren hun bron,
  peildatum, versie en valuta. De eigenschappen tonen die prijsherkomst.
- Het Controlecentrum biedt een prijsupdatepreview met hoofdstuk-/totaaleffect,
  expliciete regelselectie en undo. Eigen prijzen, tariefgroepen, afwijkende
  eenheden/valuta en inactieve varianten worden beschermd.
- Bronrevisies vergelijken koppelt IFC-objecten via unieke GlobalIds en dezelfde
  hoeveelheidssleutel. Beoordeelde hoeveelheidskoppelingen zijn selectief toe
  te passen en terug te draaien. PDF-metingen en kalibratie blijven handmatig
  te beoordelen; geometrische overlays zijn geen onderdeel van deze vergelijking.
- PDF-meetimport weigert een verkeerde bronhash. Oudere exports zonder hash
  vragen expliciete bevestiging en krijgen een zichtbare controlemelding.
- SheetJS 0.20.3 wordt uit de officiële, vastgelegde tarball gebouwd; PDF.js
  is bijgewerkt naar 6.4.299. Ongebruikte ThatOpen-afhankelijkheden zijn verwijderd.
  Spreadsheetimport heeft grootte-/ZIP-/celgrenzen en de UI gebruikt een worker
  met een deadline van 30 seconden. App en MCP zijn apart geaudit en getest.
- Prijsupdates, revisies en herstel zijn ook via de desktop-MCP-acties beschikbaar;
  de library exporteert de pure prijs- en IFC-vergelijkingsfuncties.
- Productversie 2026.44.6, MSI 26.44.6; optionele bronvelden in bestandsformaat 2.4.0.

## 2026.44.5: SuperCloud, containers en releasevoorbereiding

- Gehoste sessies volgen taal en thema van `openaecHost` (`locale`/`theme` of
  `taal`/`thema`), ook bij late injectie en voorkeurwijzigingen. De eigen
  titelbalk vervalt in gehoste en ingebouwde weergave.
- Grafische Docker-runtime voorbereid vanuit het bestaande Linux-DEB:
  één fullscreen app, geen root/FUSE/GPU, `/openaec` en `/config`, gezondheid
  op `/gezond`, privé-MCP op poort 9743 en controles vóór publicatie.
  De [containerproef](https://github.com/OpenAEC-Foundation/open-calc-studio/actions/runs/41041765193)
  slaagt zonder netwerk, inclusief stream, MCP en crashdetectie. De volledige
  container gebruikt in rust 255,7 MiB op de GitHub Linux-runner (geen bestand
  geopend). De eerste publieke imagepublicatie is nog niet uitgevoerd.
- De volledige MCP-server ondersteunt optioneel stateful HTTP met echte
  SDK-sessies, Bearer-authenticatie, aanvraaglimiet en browser-originweigering.
  Stdio blijft de standaard. Native containerdialogen starten in `/openaec`;
  externe accounts, releaseverzoeken, feedback en analytics blijven uit.
- De updater-signingaanvulling uit PR #34 is geïntegreerd; ook het macOS
  updaterarchief en zijn handtekening worden verzameld. Release-signingbewijs
  blijft per platform en werkelijk aangeboden artifact nodig.
- Klein native DynLex-prototype uitgevoerd met vijf vergelijkingen tegen de
  bestaande kern. Dit is geen herschrijving of aangetoonde prestatiewinst.
- Productversie 2026.44.5, MSI 26.44.5; bestandsformaat blijft 2.3.0.

## 2026.44.4: knopcontrole en herstel

- Licentieteksten zijn ook rechtstreeks in de hoofdmap van het npm-inbouwpakket
  beschikbaar als `LICENSE`, `COPYING` en `NOTICE.md`. De Blueprint-bronvermelding
  verwijst naar de daadwerkelijk gebruikte commit.
- Kopiëren, knippen en verwijderen in het lint volgen de volledige selectie,
  ook als het selectie-eindpunt een berekende hoofdstukfooter is. Kopiëren en
  knippen nemen onderliggende rekenregels mee bij ingeklapte posten.
- Knoppen zonder geldig doel worden uitgeschakeld: bewakingspost zonder
  bovenliggende begrotingspost, opmaak zonder actief rekenblad, ongeldige
  prijsschaalfactor en bronselecties zonder gegevens. Een ontbrekende cel
  wordt niet langer als een fictieve nulhoeveelheid gekoppeld.
- Zoeken opent ingeklapte ouders zonder de begroting als gewijzigd te markeren.
  Wijzigingen aan offerte, rekenblad, varianten en projectkengetallen krijgen
  juist wel de wijzigingsstatus, zodat sluiten niet stilzwijgend data verliest.
- Opslaan bij sluiten van een inactief tabblad bewaart dat tabblad. Een
  tweede venster krijgt de gekozen begroting en bijbehorende bedrijfsgegevens.
- Afdrukken, PDF-export en MCP gebruiken dezelfde PDF-generator en gekozen
  rapportopties, inclusief voorblad en samenvatting. IBIS/directie-afdrukken
  gebruiken de juiste generator en het tijdelijke pad van het besturingssysteem.
- Offerte afdrukken werkt in de desktopapp; browserknoppen tonen de
  desktopvereiste. PDF-fouten worden zichtbaar gemeld. Wisselen van document
  tijdens een opslaan-dialoog leidt niet tot export van de verkeerde begroting.
- Zoompresets reageren ook op toetsenbordactivering. De twee lege
  instellingentabbladen Raster/Bestanden zijn verwijderd. Afsluiten is in
  de browser uitgeschakeld; decoratieve linticonen zijn verborgen voor
  schermlezers. Ook oudere dialoogknoppen houden een eigen sneltoetscontext.
- Automatische knoptests gebruiken echte React-componenten en de echte
  applicatiestore met geïsoleerde bestands-, netwerk- en vensteradapters.
  Er is geen echte feedback verstuurd en geen cloudaccount gewijzigd.
  GPU-weergave, native bestandsdialogen, fysieke printers en live browser-
  bediening vereisen aanvullende controle in een bestuurbare omgeving.
- Productversie 2026.44.4, MSI 26.44.4; bestandsformaat blijft 2.3.0.

## 2026.44.3: invoer herstellen en efficiënter werken

- Mobiel bewaart expliciete nulprijzen, verwerkt getallen volgens de
  interfacetaal en toont de projectvaluta. Bewerkingen en verwijderen krijgen
  één undo-stap; de kop bevat knoppen voor ongedaan maken en opnieuw uitvoeren.
- Gekoppelde hoeveelheden en eenheden zijn alleen-lezen. Kies **Hoeveelheid
  ontkoppelen**, voer de handmatige waarde in en bevestig met **Gereed**.
  Annuleren behoudt de koppeling; undo herstelt de oude koppeling en waarde.
- Mobiele lijst, wizard, raster en controlecentrum gebruiken dezelfde actieve
  variantselectie. De financiële rekenregels blijven ongewijzigd.
- Delete, knippen, plakken en nieuwe regels via het toetsenbord vereisen focus
  in het raster. Tekstvelden behouden hun eigen undo; dialogen hebben hun
  eigen toetsenbordcontext.
- De wizard toont een foutoverzicht met **Ga naar ongeldig veld** en
  **Ongeldige invoer verwijderen**. Ongeldige concepten bewaren de laatst
  geldige financiële waarde. De volledige editor blijft bereikbaar.
  Nulprijzen tellen in de wizard en het controlecentrum als ingevuld.
- Gedeelde dialogen en mobiele bewerkvensters hebben een naam, focusbeheer,
  Tab-begrenzing, Escape en focusterugkeer, ook bij geneste dialogen.
- IFC: 100 elementen per pagina, resultaat- en modelaantallen, vorige/volgende
  pagina en **Alle resultaten selecteren** over alle pagina's. MCP:
  `ifc.selectFiltered {search?: string}`; bestaande `ifc.select` wist de
  selectie met `elementIds: []`.
- PDF-broncontrole indexeert de workspace één keer per controle,
  in plaats van alle metingen opnieuw per begrotingsregel te doorlopen.
- De eigen zwevende assistent wordt verborgen in de ingebouwde/hostomgeving,
  ook wanneer de SuperCloud-host pas na het opstarten wordt gekoppeld.
- Productversie 2026.44.3, MSI 26.44.3. Bestandsformaat blijft 2.3.0.

## 2026.44.2: controlecentrum

- Nieuwe ingang **Controlecentrum** met actuele meldingenteller in de
  linkerzijbalk. Op mobiel staat **Controle** in de onderste navigatie.
- Filter ontbrekende prijsinvoer, bronproblemen en afwijkende eenheden;
  inspecteer een melding en ga naar de exacte begrotingsregel. Ingeklapte
  ouders worden geopend. Terugkeren bewaart de categorie en melding.
- Controles omvatten de actieve variant. Expliciete nulprijzen zijn geldig;
  tekst, pro-memoria en opgetelde bovenliggende regels worden niet onterecht
  als ongeprijsd gemeld. Externe Excel-verwijzingen zijn niet geverifieerd;
  opgeslagen IFC-hoeveelheden vereisen geen geladen geometrie.
- Inspectie behoudt financiële waarden, wijzigingsstatus en undo. Opgeloste
  meldingen verdwijnen automatisch. Dit is geen volledigheidsverklaring
  of toets van marktprijzen.
- MCP: `review.list`, `review.open`, `review.openItem`; ook beschikbaar als
  pure SDK-functie `reviewBudget`. 211 JSON-aanroepbare store-acties.
- Productversie 2026.44.2, MSI 26.44.2. Bestandsformaat blijft 2.3.0;
  de controlecontext wordt niet in het project opgeslagen.

## 2026.44.1: werkplekken, herkomst en financiële voorstellen

- Kies Meten, Begroten of Controleren onder de projectkop. Bewaar eigen
  indelingen met paneelbreedten, zichtbare kolommen, rasterzoom en PDF-zoom.
  De laatst gekozen werkplek wordt bij de volgende start hersteld.
- Tweede scherm opent een gesynchroniseerd, alleen-lezen venster voor
  PDF-tekeningen of de herkomst van de geselecteerde hoeveelheid. Plaats het
  venster op de gewenste monitor. Bewerk de begroting in het hoofdvenster.
  Ingebouwde frames ondersteunen dit extra venster niet.
- De herkomstkaart toont PDF-bestand en pagina, IFC-model en elementselectie,
  of rekenbladcel en formule. Bronidentiteit en koppelwaarde blijven in het
  project bewaard. Ontbrekende bronnen behouden de laatst bekende hoeveelheid;
  afwijkende eenheden krijgen een waarschuwing. Externe Excel-bestanden worden
  als niet-gecontroleerde verwijzing getoond.
- Assistentvoorstellen tonen directe kosten, totaal exclusief btw, btw en
  totaal inclusief btw vóór en na de wijziging, plus gewijzigde regels en
  aannames. Voorbereiden verandert de begroting niet. Goedkeuren publiceert
  de hele wijziging met één undo-stap; verouderde voorstellen worden geweigerd.
  Een verwijdering mag latere verwijzingen niet naar een hernummerde buurregel
  omleiden. Gekoppelde hoeveelheden kunnen niet door een voorstel worden overschreven.
- Nieuwe MCP-acties maken dezelfde werkplekken, bronkaarten en
  voorbereiden/goedkeuren/ongedaan-maken-werkwijze beschikbaar.
- Productversie 2026.44.1, MSI 26.44.1; additief native bestandsformaat 2.3.0
  voor optionele `quantityOrigin`-gegevens. Oudere projecten blijven leesbaar.

## 2026.44.0: Blueprint, wizard en gehost gebruik

De ontwikkeltak volgt nu OpenAEC Blueprint met vijf thema's en lokaal
meegeleverde fonts. Nieuw zijn een optionele calculatiewizard, versievaste
hostopslag voor SuperCloud en een onafhankelijke REST/HTTP-MCP-rekenservice.
De productpakketten gebruiken hetzelfde jaar.ISOweek.patch-versienummer.
Zie [de ontwikkelreleasenotes](v2026.44.0.md) en
[de issue-/acceptatiematrix](../issue-readiness.md) voor wat is gebouwd,
getest en nog moet worden geverifieerd.

## Vollediger vertaald naar Engels en Nederlands

PDF-metingen, de IFC-splitsweergave, Prompt & Begroot, de prijsbibliotheek, assistentvoorstellen en fout-/importmeldingen volgen nu de gekozen interfacetaal. Nieuwe begrotingen en offertes krijgen vertaalde standaardteksten. De assistent antwoordt in de gekozen taal en begrijpt ook het Engelse voorbeeldcommando. Bestaande documentinhoud wordt niet automatisch herschreven.

## Mobiele webapp voor Android en iPhone

Open Calc Studio heeft een compacte telefoonweergave waarin je dezelfde `.ifcCalc`-begroting als op de desktop kunt aanpassen. Hoofdstukken, begrotingsposten en rekenregels zijn als kaarten te zoeken en te bewerken; hoeveelheden, eenheden, prijzen, productienormen en notities rekenen mee met de bestaande calculatiemotor. Ook deelbladcellen en Prompt & Begroot zijn bereikbaar.

Je kunt een project uit de bestandsapp openen en met **Opslaan** als nieuw `.ifcCalc`-bestand downloaden. Het laatste actieve project wordt lokaal als concept hersteld na opnieuw openen van de browser. Voor een overdraagbare kopie blijft handmatig opslaan nodig.

De webbuild bevat een manifest en pictogrammen voor het beginscherm. Voor gebruik op een telefoon moet de build via HTTPS worden aangeboden. Rapportopmaak, IFC/3D en PDF-metingen blijven voorlopig in de desktopweergave. Zie de [mobiele handleiding](../mobiele-webapp.md).

Dit is een concept voor de volgende release; v0.13.0 bevat deze functie niet.
De resterende acceptatiecriteria staan in [feature-issue #25](https://github.com/OpenAEC-Foundation/open-calc-studio/issues/25).
