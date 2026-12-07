# Gebruikershandleiding Open Calc Studio

Voor Open Calc Studio 2026.48.0 en de huidige ontwikkelversie. [English user guide](user-guide.md) · [Projectoverzicht](../README.md)

## Installeren en starten

Download de passende installer voor je besturingssysteem en processor via de [releases](https://github.com/OpenAEC-Foundation/open-calc-studio/releases). Windows gebruikt MSI/EXE, macOS DMG en Linux onder meer DEB/AppImage. Kopieer op macOS de app naar Programma's. Maak een AppImage uitvoerbaar via de bestandseigenschappen. Het aanbod kan per release verschillen.

Blokkeert macOS de app? Volg de [instructies voor macOS](macos-startup.md). Een ontwikkelomgeving of OpenAEC-account is niet nodig voor lokale begrotingen. Cloudopslag en AI via accounttegoed zijn optioneel. Bewaar voor een upgrade een aparte kopie van belangrijke begrotingen; de app is in publieke testfase.

Het lint bovenaan bevat de opdrachten. Bestand opent het bestandsmenu; documenttabbladen wisselen tussen begrotingen. De vaste navigatie links wisselt tussen de werkruimten; onderaan staan de begroting en de rekenbladen van het actieve document. De taal is instelbaar via Bestand → Voorkeuren.

![Begrotingsscherm](screenshots/nl/1-begroting.png)

## Wizard en gehoste bestanden

Kies **Calculatiewizard** op het startscherm of in de onderbalk voor vijf stappen: project, hoeveelheden, kosten, toeslagen en controle. De wizard bewerkt dezelfde begroting als Data. **Volledige editor** brengt je terug zonder opnieuw te importeren. Zie de [wizardhandleiding](calculation-wizard.md).

In de gehoste platformbuild regelt de werkplek het openen en opslaan. **Openen** toont bestanden en versies van de host. **Opslaan** controleert de geopende versie; een conflict bewaart je wijzigingen. Gebruik **Opslaan als** voor een bewerkbare kopie van een historische alleen-lezen versie. Zonder host blijf je bestanden lokaal openen en downloaden. Zie het [hostcontract](supercloud.md).

## Je eerste begroting

1. Kies Bestand → Nieuw (Ctrl+N). Laat een eventuele voorbeeldbegroting in een apart tabblad staan ter vergelijking.
2. Vul bij Begroting → Projectgegevens de projectnaam, het nummer en de opdrachtgever in.
3. Voeg via Begroting → Hoofdstuk een hoofdstuk “Schilderwerk” toe.
4. Selecteer het hoofdstuk en voeg een Begrotingspost “Wanden schilderen” toe met aantal `10` en eenheid `m²`.
5. Selecteer de post en voeg een Calculatieregel “Verfmateriaal” toe: aantal `10`, prijs/middel `5`, productienorm en loon leeg. Kies eventueel de middelcategorie materiaal.
6. Controleer het bedrag: deze directe prijsregel levert `10 × 5 = 50` vóór toeslagen. De post en het hoofdstuk moeten eveneens 50 tonen. Het aantal op de post dient hier voor de afgeleide eenheidsprijs; het vermenigvuldigt niet nogmaals het aantal op de onderliggende regel.
7. Sla op met Ctrl+Shift+S, kies een map en behoud de standaardextensie `.ifcCalc`.
8. Open Rapport en controleer omschrijving, hoeveelheid en bedragen.

Dit voorbeeld gebruikt een directe prijs. Bij normregels tellen ook norm, capaciteit en eventueel tariefgroep mee; controleer het resultaat bij een andere rekenwijze.

## Bewerken en indelen

Een hoofdstuk groepeert werk; een begrotingspost beschrijft een post. Onder een begrotingspost kun je een bewakingspost gebruiken. Calculatieregels bevatten de kosten. Tekst- en witregels dienen voor de opmaak.

Selecteer de bedoelde bovenliggende rij voordat je een rij toevoegt. Een bewakingspost vereist een begrotingspost. Met + Regel voeg je een calculatieregel direct onder het geselecteerde item in. Dubbelklik een cel om te bewerken en bevestig met Enter. Selecteer of versleep rijen met de grip links; controleer daarna de structuur.

Het lint biedt Ongedaan maken, Opnieuw, inklappen en procentuele prijsaanpassingen. Maak een kopie vóór brede prijswijzigingen. Varianten en optiesets staan bij Begroting; controleer actieve opties vóór rapportage.

## Hoeveelheden onderbouwen: meetstaat en uittrekstaat

Een **meetstaat** legt vast hoe een hoeveelheid is bepaald; de begrotingspost
gebruikt de som. Een **uittrekstaat** is een overzicht van benodigde hoeveelheden
of middelen. Dat is niet automatisch een planning: een regel kost geld door de
ingevulde hoeveelheid, prijs en eventuele arbeidsnorm, niet door zijn duur.

### Voorbeeld: 28 m² wand schilderen

1. Maak een hoofdstuk *Schilderwerk* en een begrotingspost *Wanden schilderen*,
   met eenheid `m²`. Gebruik UI-1, UI-2 of de inschrijfstaat voor meetregels.
2. Selecteer de post en klik in het lint **Meetregel**, of kies die optie met
   de rechtermuisknop. Er verschijnt een tabel onder de post. Had de post al
   een hoeveelheid, dan staat die in de eerste regel: vervang die regel voor
   dit voorbeeld, zodat je de oude hoeveelheid niet dubbel telt.
3. Vul een meetregel in met aantal `1`, lengte `4`, hoogte `3` en omschrijving
   *Wand noord*. Laat de breedte leeg: het resultaat is `1 × 4 × 3 = 12`.
4. Voeg *Wand oost* toe met aantal `1`, lengte `6`, hoogte `3`: `18`.
5. Voeg *Deuropening* toe met aantal `-1`, lengte `1`, hoogte `2`: `-2`.
   Controleer de som: `12 + 18 − 2 = 28 m²`. De hoeveelheid van de post volgt
   de meetregels. Een leeg maatvak wordt overgeslagen; een ingevulde nul telt wel mee.
6. Voeg een rekenregel onder de post toe, met aantal `28` en prijs/middel `5`.
   Laat norm en loon leeg. Die regel draagt `28 × 5 = € 140` directe kosten bij.
   De `28` van de post vermenigvuldigt dit niet nogmaals: bij een post met
   onderliggende regels komt het bedrag uit die regels; de eenheidsprijs is
   het bedrag gedeeld door de posthoeveelheid. Dit zijn demonstratiewaarden.
7. Klap onder het raster de totaalregel uit en controleer de stap van directe
   kosten naar opslagen, afronding en btw. Kies **Rapporten → Afmetingenstaat**
   voor de meetregels. Bewaar het native `.ifcCalc`-bestand om de regels en
   koppelingen later te kunnen bewerken.

Onderliggende middelen met hetzelfde aantal als de post kunnen bij een
hoeveelheidswijziging meeschalen. Controleer andere factoren zelf. Een bestaande
PDF-, IFC- of Excel-hoeveelheidskoppeling vervangen door meetregels vereist een
bevestiging. Bewaar vooraf een kopie als je de oude bron wilt behouden.

Voor een uittrekstaat kun je hoeveelheden uit een rekenblad koppelen via de
hoeveelhedenkiezer bij de post, of een Excel/CSV-bestand via **Bestand → Importeren**
inlezen. Controleer de kolomkoppeling, eenheden en totalen in het importvoorbeeld.
Het rekenblad, meetregels en een gekoppelde bron zijn verschillende manieren om
één posthoeveelheid vast te leggen; stapel ze niet als aparte hoeveelheden op.

## Varianten toewijzen en controleren

Schakel varianten in via **Begroting → Varianten** en maak in de variantenboom
je opties aan. Selecteer de gewenste rij(en), klik rechts en kies bij
**Toewijzen aan variant (inclusief onderliggende rijen)** een bestaande variant.
Ook ingeklapte onderliggende rijen gaan mee. Gebruik Ongedaan maken om de hele
zet terug te draaien. Kies de actieve variant in de statusbalk en controleer de
posten en het totaal voordat je exporteert.

De hoofdvariant `main` blijft gemeenschappelijk; een gekozen variant bevat ook
zijn voorouders. Een doelvariant waarin de bovenliggende rij ontbreekt is
uitgeschakeld: selecteer dan ook die bovenliggende rij. Toewijzen verplaatst de
bestaande rijen en maakt geen extra kopieën voor andere varianten.

## Van Open Planner Studio naar een calculatie

Een rechtstreekse omzetting van een Planner-project naar een complete calculatie
is in deze versie niet aanwezig. Een planning levert structuur en tijd, maar nog
geen gecontroleerde materiaalhoeveelheden, productienormen en prijzen.

Als Planner een passende Excel/CSV-export biedt, kun je die via de generieke
import in Calc proberen. Koppel alleen werkelijk aanwezige velden. Behandel
kalenderduur niet als arbeidsuren: bijvoorbeeld twee dagen met drie personen
kan bij acht uur per dag 48 mensuren betekenen, maar pauzes, inzet en productiviteit
moet je zelf vastleggen. Voeg ontbrekende middelen en tarieven toe en vergelijk
structuur, hoeveelheden en eindbedragen met de bron. Dit is geen geteste native
Planner-import en geen automatische kostprijsberekening uit een planning.

## Uren en staart

Controleer in Uren & Staart de tarieven, uren en toeslagen. Middelcategorieën onderscheiden arbeid, materiaal, materieel, onderaanneming en overig. Bij een arbeidsregel met productienorm en tariefgroep werkt het uurtarief door in de berekening.

De staart berekent ingestelde kostenopslagen, risico, winst, verzekering, btw en afronding achtereenvolgens. Een later percentage kan over een al verhoogd subtotaal gaan. Controleer daarom elke grondslag en tussenuitkomst in plaats van alleen percentages op te tellen. Controleer of de btw-instellingen bij je project passen.

Een aangepast urentotaal schaalt de onderliggende normen naar rato. Bekijk de gewijzigde regels en gebruik Ongedaan maken als dit niet de bedoeling was.

## Opslaan en openen

Bestand → Opslaan bewaart het actieve document; Opslaan als maakt een afzonderlijke kopie. `.ifcCalc` is de standaard voor het eigen formaat; native `.ocs` wordt ook herkend. Bewaar een native hoofdbestand naast exports voor andere programma's.

Open Calc Studio slaat niet automatisch op in je projectbestand. Gebruik zelf Opslaan, ook voor andere open tabbladen vóór sluiten. Het aparte hersteljournal (zie *Herstel en veilig opslaan* hieronder) is een extra vangnet, geen opgeslagen bestand. In de browser wordt bij opslaan een bestand gedownload.

Open een bestand via Bestand → Openen of recente bestanden. Kies bij sluiten bewust tussen Opslaan, Niet opslaan en Annuleren. Bewaar daarnaast een reservekopie.

## Importeren en exporteren

1. Bewaar eerst je huidige werk.
2. Gebruik Bestand → Openen voor ondersteunde begrotingsbestanden, of Bestand → Importeren voor een specifieke importer.
3. Kies het bronbestand. Koppel bij vrije Excel/CSV-import de kolommen aan de gevraagde velden.
4. Lees waarschuwingen en vergelijk structuur, hoeveelheden, eenheden, tarieven, staart en eindbedrag met het bronprogramma.
5. Bewaar het resultaat als nieuw native bestand.

Ondersteunde routes omvatten onder meer WPCalc/BasCalc, IBIS-TRAD, IFC-kostenstructuren, BC3, ÖNORM, CUF/RAW en GAEB DA XML. Enkele importers, zoals WpCalc, BasCalc, IBIS-TRAD (`.xtb`) en STABU (`.dnc`), zijn ingebouwde extensies: ontbreekt er een onder Bestand → Importeren, kijk dan of hij onder Bestand → Extensies is uitgezet. Gehoste builds hebben geen paneel Extensies. Een gewoon IFC-model bevat niet noodzakelijk een kostenbegroting. Zie [internationale bestandsuitwisseling](wereldwijde-uitwisseling.md) voor de precieze grenzen; niet elk formaat bewaart alle functies.

Bij GAEB importeer je eerst een `.x83`-bestek. Een `.x84`-aanbieding bevat hoofdzakelijk prijzen en kan pas daarna via **GAEB-aanbieding (.x84)** op dezelfde positienummers worden toegepast. Bewaar het resultaat onder een nieuwe `.ifcCalc`-naam. Controleer de importwaarschuwingen en de totalen: bijlagen, alternatieven en bepaalde tekstvelden komen nog niet volledig mee. GAEB-export is er nog niet.

Gebruik Bestand → Exporteren voor uitwisseling. Controleer de export ook in het ontvangende programma.

## Rapporten en spreadsheets

Open Rapport en kies via Rapportage de gewenste weergave, bijvoorbeeld hoofdaanneming, inschrijfstaat, Bouw 1 of Bouw 2. Stel projectgegevens, logo's, afdrukrichting en rapporteigenschappen in. Controleer paginering, hoeveelheden, subtotalen en btw vóór Printen of PDF-export. Bij afdrukken vanuit de browser is Opslaan als PDF afhankelijk van browser en besturingssysteem.

![Rapportvoorbeeld](screenshots/nl/2-rapport.png)

Maak via Spreadsheet of de + onderaan een deelberekening. Het Spreadsheet-lint verzorgt opmaak; via rechtsklik op een bladtab kun je hernoemen of verwijderen. Sla de begroting op om de bladen te bewaren. Een deelberekening past niet vanzelf een begrotingshoeveelheid aan: controleer een eventuele koppeling en de overgenomen waarde.

## PDF-metingen en Open PDF Studio

Open **PDF & metingen**, voeg een PDF toe, kalibreer een bekende afstand per pagina en meet lengtes of oppervlaktes. Koppel de gemeten hoeveelheid aan een begrotingspost via de hoeveelhedenkiezer, tab PDF. Met Ctrl+S bewaar je de tekening, schaal, meetpunten en koppeling in het native begrotingsbestand. Een PDF mag maximaal 30 MB groot zijn. Controleer gekoppelde hoeveelheden na het verwijderen of vervangen van metingen.

Metingen uit Open PDF Studio kun je via de extensie **Open Calc — metingen** naar JSON exporteren en in dezelfde PDF-bron van Open Calc Studio importeren. Dit is handmatige bestandsuitwisseling; wijzigingen verschijnen pas na een nieuwe export en import. Vergelijk tekening en revisie voordat je hoeveelheden overneemt. De volledige procedure staat in [PDF-metingen en Open PDF Studio](pdf-studio-integration.md).

## Prompt & Begroot en prijsbibliotheek

Open **Prompt & Begroot** om naast de begroting een opdracht te formuleren. Een wijziging verschijnt eerst als voorstel; controleer de regels en kies **Toepassen in begroting**. Je kunt de toepassing in één keer ongedaan maken. Een gerichte opdracht zoals `Voeg onder 21.01 een regel toe: 12,5 m³ Beton C30 à €145,50` kan lokaal werken. Voor vrije vragen en complexere opdrachten is een OpenAEC-aanmelding of ingestelde Anthropic API-sleutel nodig. Het gesprek zelf wordt niet met de begroting opgeslagen. Zie [Prompt & Begroot](prompt-begroot.md).

De Nederlandse prijsbibliotheek bevat startgegevens, geen gegarandeerd actuele marktprijzen. Kies een passende regio, peildatum en bron, controleer eenheid en inhoud van de post en leg je eigen leveranciersprijzen vast voordat je een aanbieding verstuurt. Zie [Nederlandse prijsbibliotheek](nederlandse-prijsbibliotheek.md).

## MCP-server

De meegeleverde MCP-server laat een MCP-client begrotingen openen, bewerken, berekenen en een aantal formaten importeren of exporteren. De desktopapp schrijft bij de start een configuratiebestand naar `~/.claude/open-calc-studio-mcp.json`; daarvoor moet Node.js beschikbaar zijn. De `app_*`-tools bedienen de draaiende app, inclusief PDF-metingen en IFC-Lite-selectie en hoeveelhedenovername; `app_list_actions` beschrijft de functies en parameters. GAEB-export is nog niet geïmplementeerd. Vraag in de MCP-client `get_capabilities` op voor de actuele lijst. Zie [MCP-server](../mcp-server/README.md).

## Sneltoetsen en hulp

Gebruik op macOS Command in plaats van Ctrl. Browser of besturingssysteem kan een sneltoets onderscheppen.

| Actie | Toetsen |
| --- | --- |
| Nieuw / Openen | Ctrl+N / Ctrl+O |
| Opslaan / Opslaan als | Ctrl+S / Ctrl+Shift+S |
| Ongedaan / Opnieuw | Ctrl+Z / Ctrl+Y |
| Kopiëren / Knippen / Plakken | Ctrl+C / Ctrl+X / Ctrl+V |
| Calculatieregel toevoegen | Ctrl+Enter |
| Geselecteerde rijen verwijderen | Delete, buiten celbewerking |
| Afdrukken | Ctrl+P |
| Inzoomen / Uitzoomen / Herstellen | Ctrl+Plus / Ctrl+Minus / Ctrl+0 |

Klopt een totaal niet, controleer dan rijtype, structuur, aantal, norm, prijs, loon, tariefgroep en staart. Ontbreekt een importer, controleer dan het werkelijke bronformaat en of de importer onder Bestand → Extensies is uitgezet. Ontbreekt een opgeslagen bestand, controleer het actieve tabblad en de bestemming.

Meld een probleem via de [issues](https://github.com/OpenAEC-Foundation/open-calc-studio/issues) met versie, besturingssysteem, stappen, verwacht en werkelijk resultaat. Gebruik een klein geanonimiseerd voorbeeld. Technische documentatie: [API](API.md) en [bestandsformaat](ifccalc-formaat.md).

## Werkplekken en een tweede scherm

Kies onder de projectkop **Meten**, **Begroten** of **Controleren**.
Met **Opslaan / beheren** bewaar je de huidige weergave, paneelbreedten,
raster- en PDF-zoom en zichtbare kolommen als eigen werkplek. Kies deze later
uit de lijst, werk haar bij of verwijder haar. De laatst gekozen werkplek
wordt bij het volgende starten hersteld. De begrotingsinhoud verandert niet.

**Tweede scherm** opent een alleen-lezen venster dat de actieve begroting
volgt. Zet het op een andere monitor en kies **PDF-tekening** of
**Herkomst hoeveelheid**. Een geselecteerde PDF-koppeling in het hoofdvenster
opent de juiste tekening/pagina. Bewerken doe je in het hoofdvenster.
Bij een verbroken verbinding staat erbij dat de laatst ontvangen gegevens
worden getoond. Sta zo nodig het extra venster toe in de browser; de functie
werkt in de zelfstandige desktop- en webapp, niet in ingebouwde frames.

## Controlecentrum

Klik links op **Controlecentrum**; de teller toont het aantal actuele
meldingen. Op een telefoon kies je **Controle** in de onderste navigatie.
Filter op **Prijzen**, **Bronnen** of **Eenheden**, selecteer een melding en
kies **Toon regel**. De juiste regel wordt geselecteerd en bovenliggende
regels worden zo nodig uitgeklapt. Op mobiel opent het regelvenster.
**Terug naar controlecentrum** bewaart je categorie en melding. Wisselen
van document wist deze navigatiecontext.

De controles omvatten de actieve variant, inclusief ingeklapte regels.
Ontbrekende prijsinvoer wordt gemeld bij kostenregels met een hoeveelheid
ongelijk aan nul. Opgetelde bovenliggende regels, tekst, pro-memoria en
nulhoeveelheden krijgen hiervoor geen melding. Een expliciete nulprijs
geldt als ingevuld. Broncontroles melden ontbrekende/niet-numerieke
verwijzingen, afwijkende bronwaarden en verschillende eenheden. Bewaarde
IFC-hoeveelheden blijven bruikbaar zonder geladen geometrie. Externe
Excel-verwijzingen staan als niet-gecontroleerde informatie vermeld.

Deze controles bewijzen geen marktconforme prijzen of volledige begroting.
Bekijken wijzigt geen waarden, wijzigingsstatus of undo-geschiedenis.
Opgeloste meldingen verdwijnen automatisch.

## De herkomst van een hoeveelheid bekijken

Klik op het koppelingsicoon bij een hoeveelheid of bekijk de kaart
**Herkomst hoeveelheid** in Eigenschappen. Je ziet de PDF en pagina,
het IFC-model met objectselectie en benoemde hoeveelheid, of de rekenbladcel
met formule. **Bron openen** navigeert naar de bron. Voor markering van
IFC-geometrie kan het nodig zijn het oorspronkelijke model opnieuw te openen.
Externe Excel-bestanden staan als niet-gecontroleerde verwijzing vermeld.

De bronidentiteit en de koppelwaarde worden met het project opgeslagen.
Verdwijnt een bron, dan blijven die gegevens en de laatst bekende hoeveelheid
bewaard. Een afwijkende eenheid levert een waarschuwing op, geen stille conversie.

## Een assistentvoorstel beoordelen

Een voorstel in **Prompt & Begroot** toont directe kosten, totaal exclusief
btw, btw en totaal inclusief btw vóór en na de wijziging, plus gewijzigde
regels en aannames. Ook bovenliggende totalen staan in de regellijst; tel
hun verschillen niet bij de verschillen van onderliggende regels op.

**Toepassen op begroting** verwerkt het volledige voorstel met één undo-stap.
**Verwerpen** verandert niets. **Gehele voorstel ongedaan maken** draait de
hele wijziging terug. Maak latere bewerkingen eerst ongedaan als die knop
niet beschikbaar is. Bij gewijzigde invoer of een andere actieve begroting
moet je het voorstel opnieuw voorbereiden. Voorstellen blijven alleen deze
sessie beschikbaar. Wijzig gekoppelde hoeveelheden bij de bron of ontkoppel
ze voordat je ze overschrijft.

## Invoer, herstel en IFC-selectie (2026.44.5)

Op mobiel volgt de getalinvoer je interfacetaal: Engels `1.234` betekent
1,234 eenheden; Nederlands `1.234` betekent 1234 eenheden. Voor een
Nederlandse decimaal gebruik je `1,234`. Nul is een ingevulde prijs;
een leeg veld betekent dat de prijs ontbreekt. Bedragen volgen de projectvaluta.
Met **Ongedaan maken** en **Opnieuw uitvoeren** bovenin herstel je mobiele
regelwijzigingen. Gekoppelde hoeveelheden kun je pas aanpassen na
**Hoeveelheid ontkoppelen**; **Gereed** bevestigt dit, sluiten annuleert het.

De wizard houdt ongeldige conceptinvoer apart van de begrotingswaarden.
**Ga naar ongeldig veld** heropent ook een veld dat door een hoofdstukfilter
verborgen is. **Ongeldige invoer verwijderen** herstelt de laatst geldige
waarden. Je kunt altijd naar de volledige editor terug.

In **3D & hoeveelheden** kun je alle IFC-elementen via pagina's van 100
bereiken. De teller toont zoekresultaten en het modeltotaal. **Alle resultaten
selecteren** omvat ook de andere pagina's; controleer de selectieteller vóór
het overnemen van een hoeveelheid. **Selectie wissen** maakt de selectie leeg.

## Herstel en veilig opslaan vanaf 2026.44.6

Zodra een begroting gewijzigd is, bewaart de app een afzonderlijk hersteljournal
met alle open tabbladen, rekenbladen, brongegevens en snapshots. **Herstel
opgeslagen** verschijnt na een geslaagde IndexedDB-transactie. Een opslagfout
verschijnt bovenaan: sla dan zelf een projectbestand op. De laatste wijzigingen
voor abrupt procesverlies kunnen nog buiten het laatste checkpoint vallen.
Herstelopslag vervangt een eigen back-up niet.

Bij een volgende start kun je **Herstellen als nieuwe begrotingen** kiezen.
De oorspronkelijke bestanden worden niet overschreven; gebruik daarna
**Opslaan als**. **Herstelgegevens verwijderen** verwijdert het gekozen journal.
PDF-bytes, kalibratie en metingen blijven aanwezig. De IFC-uittrekstaat blijft
beschikbaar; laad het juiste oorspronkelijke IFC-bestand opnieuw voor de
3D-geometrie. Browsergegevens wissen verwijdert ook het journal.

Native opslaan bewaart de vorige versie als `bestandsnaam.ifcCalc.bak` naast het
project. Kopieer deze zo nodig naar een nieuwe `.ifcCalc`-naam en open die.
Eerst wordt een tijdelijk bestand geschreven; daarna wordt het doel vervangen.
De app slaat niet automatisch op in het projectbestand; een nieuw document
zonder pad vraagt bij Opslaan om een bestandsnaam. Bij sluiten worden alle gewijzigde
begrotingen behandeld. Bewerken tijdens opslaan maakt de nieuwe wijzigingen
niet stilzwijgend ongewijzigd.

## Prijsherkomst en prijsupdates

Een toegepaste bibliotheekprijs bewaart bron, peildatum, catalogusversie en
valuta op de begrotingsregel. Je ziet deze gegevens bij de eigenschappen.
Handmatige prijswijzigingen beschermen die regel tegen catalogusupdates.

Open **Controlecentrum → Prijsupdates beoordelen**. Op een telefoon open je
**Controle**; vanuit de middelenkiezer is er ook een knop naar prijsupdates.
Laad een nieuwere JSON-catalogus of kies **Geladen catalogus vergelijken**.
Catalogus-ID en artikel-ID moeten gelijk blijven tussen versies; lijstvolgorde
is geen identiteit. Voorbeeld:

```json
{
  "id": "mijn-prijzen", "version": "2026-11", "currency": "EUR",
  "resources": [{
    "id": "baksteen-01", "code": "M.01", "description": "Baksteen",
    "unit": "st", "resourceType": "materiaal", "category": "Metselwerk",
    "source": "Eigen leveranciersofferte", "priceDate": "2026-10-30",
    "defaultUnitPrice": 1.25
  }]
}
```

De preview toont oude en nieuwe prijzen en het effect van alle passende
wijzigingen op hoofdstukken en totaal inclusief btw. Vink de gewenste regels
individueel aan en kies **Geselecteerde prijzen toepassen**. Alleen die regels
wijzigen. **Ongedaan maken** draait de actie terug.
Eigen prijzen, tariefgroepen, andere varianten en afwijkende of ontbrekende
valuta/eenheden worden niet stilzwijgend vervangen. Oude regels zonder
prijsherkomst worden uitgesloten van automatische verversing. Na een tussentijdse wijziging
van de begroting moet je de preview opnieuw maken.

## Bronrevisies vergelijken

Voeg de oude en nieuwe bron eerst toe via **PDF & metingen** of **3D &
hoeveelheden**. Open **Controlecentrum → Bronrevisies vergelijken**, kies PDF
of IFC en selecteer beide revisies. De verkorte hash onderscheidt bestanden
met dezelfde naam.

Bij IFC worden unieke GlobalIds en de exacte hoeveelheidssleutel vergeleken.
Een ander Express-regelnummer is op zichzelf geen nieuw object. Controleer de
begrotingsregels, vink passende koppelingen aan en kies **Geselecteerde
hoeveelheidskoppelingen toepassen**. Ontbrekende of dubbele objecten, andere
eenheden, eigen hoeveelheden en andere varianten blijven ter beoordeling staan.
Undo herstelt de vorige hoeveelheden en koppelingen. Geometriewijzigingen
zonder gewijzigde hoeveelheden vragen controle in de 3D-viewer.

Bij PDF toont de vergelijking geïmporteerde meetwaarden. Controleer pagina,
schaal, rotatie en geometrie in de tekening; meetpunten worden niet automatisch
naar een andere revisie overgezet. Een Open PDF Studio-export met `sourceHash`
moet bij de geselecteerde PDF horen. Een verkeerde hash wordt geweigerd. Een
oudere export zonder hash vraagt bevestiging en blijft als onbevestigde bron
zichtbaar in de metingen en het Controlecentrum.

## Grote bestanden importeren

Spreadsheetimport begrenst de invoer op 64 MiB, gedeclareerde uitgepakte ZIP-inhoud
op 256 MiB, rijen op 100.000, kolommen op 1.024 en het totale cel-/bereikbudget
op twee miljoen. De interface verwerkt imports in een worker en stopt deze na
30 seconden. Bij afwijzing vervangt een gedeeltelijk resultaat de begroting
niet. Synchrone libraryfuncties controleren dezelfde workbookgrenzen; de
workerdeadline geldt voor de interface, niet voor iedere externe aanroeper.
Gebruik native `.ifcCalc` voor een compleet project met bronnen en metadata.
