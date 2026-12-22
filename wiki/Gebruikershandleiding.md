# Gebruikershandleiding Open Calc Studio

[Wiki-home](Home)

Voor versie 0.13.0. [English user guide](https://github.com/OpenAEC-Foundation/open-calc-studio/blob/main/docs/user-guide.md) · [Projectoverzicht](https://github.com/OpenAEC-Foundation/open-calc-studio/blob/main/README.md)

## Installeren en starten

Download de passende installer voor je besturingssysteem en processor via de [releases](https://github.com/OpenAEC-Foundation/open-calc-studio/releases). Windows gebruikt MSI/EXE, macOS DMG en Linux onder meer DEB/AppImage. Kopieer op macOS de app naar Programma's. Maak een AppImage uitvoerbaar via de bestandseigenschappen. Het aanbod kan per release verschillen.

Blokkeert macOS de app? Volg de [instructies voor macOS](https://github.com/OpenAEC-Foundation/open-calc-studio/blob/main/docs/macos-startup.md). Een ontwikkelomgeving of OpenAEC-account is niet nodig voor lokale begrotingen. Cloudopslag en AI via accounttegoed zijn optioneel. Bewaar voor een upgrade een aparte kopie van belangrijke begrotingen; de app is in publieke testfase.

Het lint bovenaan bevat de opdrachten. Bestand opent het bestandsmenu; documenttabbladen wisselen tussen begrotingen. De onderbalk wisselt tussen Data, Uren & Staart, Rapport, Spreadsheet, IFC, PDF & metingen en Prompt & Begroot binnen het actieve document. De taal is instelbaar via Bestand → Voorkeuren.

![Begrotingsscherm](https://raw.githubusercontent.com/OpenAEC-Foundation/open-calc-studio/main/docs/screenshots/nl/1-begroting.png)

## Je eerste begroting

1. Kies Bestand → Nieuw (Ctrl+N). Laat een eventuele voorbeeldbegroting in een apart tabblad staan ter vergelijking.
2. Vul bij Begroting → Projectgegevens de projectnaam, het nummer en de opdrachtgever in.
3. Voeg via Begroting → Hoofdstuk een hoofdstuk “Schilderwerk” toe.
4. Selecteer het hoofdstuk en voeg een Begrotingspost “Wanden schilderen” toe met aantal `10` en eenheid `m²`.
5. Selecteer de post en voeg een Calculatieregel “Verfmateriaal” toe: aantal `10`, prijs/middel `5`, productienorm en loon leeg. Kies eventueel de middelcategorie materiaal.
6. Controleer het bedrag: deze directe prijsregel levert `10 × 5 = 50` vóór toeslagen. De post en het hoofdstuk moeten eveneens 50 tonen. Het aantal op de post dient hier voor de afgeleide eenheidsprijs; het vermenigvuldigt niet nogmaals het aantal op de onderliggende regel.
7. Sla op met Ctrl+Shift+S, kies een map en behoud de extensie `.ifcx`.
8. Open Rapport en controleer omschrijving, hoeveelheid en bedragen.

Dit voorbeeld gebruikt een directe prijs. Bij normregels tellen ook norm, capaciteit en eventueel tariefgroep mee; controleer het resultaat bij een andere rekenwijze.

## Bewerken en indelen

Een hoofdstuk groepeert werk; een begrotingspost beschrijft een post. Onder een begrotingspost kun je een bewakingspost gebruiken. Calculatieregels bevatten de kosten. Tekst- en witregels dienen voor de opmaak.

Selecteer de bedoelde bovenliggende rij voordat je een rij toevoegt. Een bewakingspost vereist een begrotingspost. Met + Regel voeg je een calculatieregel direct onder het geselecteerde item in. Dubbelklik een cel om te bewerken en bevestig met Enter. Selecteer of versleep rijen met de grip links; controleer daarna de structuur.

Het lint biedt Ongedaan maken, Opnieuw, inklappen en procentuele prijsaanpassingen. Maak een kopie vóór brede prijswijzigingen. Varianten en optiesets staan bij Begroting; controleer actieve opties vóór rapportage.

## Uren en staart

Controleer in Uren & Staart de tarieven, uren en toeslagen. Middelcategorieën onderscheiden arbeid, materiaal, materieel, onderaanneming en overig. Bij een arbeidsregel met productienorm en tariefgroep werkt het uurtarief door in de berekening.

De staart berekent ingestelde kostenopslagen, risico, winst, verzekering, btw en afronding achtereenvolgens. Een later percentage kan over een al verhoogd subtotaal gaan. Controleer daarom elke grondslag en tussenuitkomst in plaats van alleen percentages op te tellen. Controleer of de btw-instellingen bij je project passen.

Een aangepast urentotaal schaalt de onderliggende normen naar rato. Bekijk de gewijzigde regels en gebruik Ongedaan maken als dit niet de bedoeling was.

## Opslaan en openen

Bestand → Opslaan bewaart het actieve document; Opslaan als maakt een afzonderlijke kopie. Een begroting wordt opgeslagen als `.ifcx`-bestand met het hele project erin. Een ouder `.ifcCalc`- of `.ocs`-bestand kun je nog openen; de eerste keer opslaan vraagt om een naam en maakt een nieuw `.ifcx`-bestand. Het oude bestand verandert niet. Bewaar het `.ifcx`-bestand als hoofdbestand naast exports voor andere programma's.

Open Calc Studio slaat niet automatisch op in je projectbestand. Gebruik zelf Opslaan, ook voor andere open tabbladen vóór sluiten. Het aparte hersteljournal is een extra vangnet, geen opgeslagen bestand. In de browser wordt bij opslaan een bestand gedownload.

Open een bestand via Bestand → Openen of recente bestanden. Kies bij sluiten bewust tussen Opslaan, Niet opslaan en Annuleren. Bewaar daarnaast een reservekopie.

## Importeren en exporteren

1. Bewaar eerst je huidige werk.
2. Gebruik Bestand → Openen voor ondersteunde begrotingsbestanden, of Bestand → Importeren voor een specifieke importer.
3. Kies het bronbestand. Koppel bij vrije Excel/CSV-import de kolommen aan de gevraagde velden.
4. Lees waarschuwingen en vergelijk structuur, hoeveelheden, eenheden, tarieven, staart en eindbedrag met het bronprogramma.
5. Bewaar het resultaat als nieuw `.ifcx`-bestand.

Ondersteunde routes omvatten onder meer WPCalc/BasCalc, IBIS-TRAD, IFC-kostenstructuren, BC3, ÖNORM, CUF/RAW en GAEB DA XML. Enkele importers, zoals WpCalc, BasCalc, IBIS-TRAD (`.xtb`) en STABU (`.dnc`), zijn ingebouwde extensies: ontbreekt er een onder Bestand → Importeren, kijk dan of hij onder Bestand → Extensies is uitgezet. Gehoste builds hebben geen paneel Extensies. Een gewoon IFC-model bevat niet noodzakelijk een kostenbegroting. Zie [internationale bestandsuitwisseling](Bestandsuitwisseling) voor de precieze grenzen; niet elk formaat bewaart alle functies.

Bij GAEB importeer je eerst een `.x83`-bestek. Een `.x84`-aanbieding bevat hoofdzakelijk prijzen en kan pas daarna via **GAEB-aanbieding (.x84)** op dezelfde positienummers worden toegepast. Bewaar het resultaat onder een nieuwe `.ifcx`-naam. Controleer de importwaarschuwingen en de totalen: bijlagen, alternatieven en bepaalde tekstvelden komen nog niet volledig mee. Je eigen aanbieding exporteer je met **Exporteren → GAEB-aanbieding (.x84)** op het bewaarde X83-bestek.

Gebruik Bestand → Exporteren voor uitwisseling. Controleer de export ook in het ontvangende programma.

## Rapporten en spreadsheets

Open Rapport en kies via Rapportage de gewenste weergave, bijvoorbeeld hoofdaanneming, inschrijfstaat, Bouw 1 of Bouw 2. Stel projectgegevens, logo's, afdrukrichting en rapporteigenschappen in. Controleer paginering, hoeveelheden, subtotalen en btw vóór Printen of PDF-export. Bij afdrukken vanuit de browser is Opslaan als PDF afhankelijk van browser en besturingssysteem.

![Rapportvoorbeeld](https://raw.githubusercontent.com/OpenAEC-Foundation/open-calc-studio/main/docs/screenshots/nl/2-rapport.png)

Maak via Spreadsheet of de + onderaan een deelberekening. Het Spreadsheet-lint verzorgt opmaak; via rechtsklik op een bladtab kun je hernoemen of verwijderen. Sla de begroting op om de bladen te bewaren. Een deelberekening past niet vanzelf een begrotingshoeveelheid aan: controleer een eventuele koppeling en de overgenomen waarde.

## PDF-metingen en Open PDF Studio

Open **PDF & metingen**, voeg een PDF toe, kalibreer een bekende afstand per pagina en meet lengtes of oppervlaktes. Koppel de gemeten hoeveelheid aan een begrotingspost via de hoeveelhedenkiezer, tab PDF. Met Ctrl+S bewaar je de tekening, schaal, meetpunten en koppeling in het begrotingsbestand. Een PDF mag maximaal 30 MB groot zijn. Controleer gekoppelde hoeveelheden na het verwijderen of vervangen van metingen.

Metingen uit Open PDF Studio kun je via de extensie **Open Calc — metingen** naar JSON exporteren en in dezelfde PDF-bron van Open Calc Studio importeren. Dit is handmatige bestandsuitwisseling; wijzigingen verschijnen pas na een nieuwe export en import. Vergelijk tekening en revisie voordat je hoeveelheden overneemt. De volledige procedure staat in [PDF-metingen en Open PDF Studio](https://github.com/OpenAEC-Foundation/open-calc-studio/blob/main/docs/pdf-studio-integration.md).

## Prompt & Begroot en prijsbibliotheek

Open **Prompt & Begroot** om naast de begroting een opdracht te formuleren. Een wijziging verschijnt eerst als voorstel; controleer de regels en kies **Toepassen in begroting**. Je kunt de toepassing in één keer ongedaan maken. Een gerichte opdracht zoals `Voeg onder 21.01 een regel toe: 12,5 m³ Beton C30 à €145,50` kan lokaal werken. Voor vrije vragen en complexere opdrachten is een OpenAEC-aanmelding of ingestelde Anthropic API-sleutel nodig. Het gesprek zelf wordt niet met de begroting opgeslagen. Zie [Prompt & Begroot](https://github.com/OpenAEC-Foundation/open-calc-studio/blob/main/docs/prompt-begroot.md).

De Nederlandse prijsbibliotheek bevat startgegevens, geen gegarandeerd actuele marktprijzen. Kies een passende regio, peildatum en bron, controleer eenheid en inhoud van de post en leg je eigen leveranciersprijzen vast voordat je een aanbieding verstuurt. Zie [Nederlandse prijsbibliotheek](https://github.com/OpenAEC-Foundation/open-calc-studio/blob/main/docs/nederlandse-prijsbibliotheek.md).

## MCP-server

De meegeleverde MCP-server laat een MCP-client begrotingen openen, bewerken, berekenen en een aantal formaten importeren of exporteren. De desktopapp schrijft bij de start een configuratiebestand naar `~/.claude/open-calc-studio-mcp.json`; daarvoor moet Node.js beschikbaar zijn. De `app_*`-tools bedienen de draaiende app, inclusief PDF-metingen en IFC-Lite-selectie en hoeveelhedenovername; `app_list_actions` beschrijft de functies en parameters. Een GAEB-aanbieding schrijf je met `export_gaeb_x84`. Vraag in de MCP-client `get_capabilities` op voor de actuele lijst. Zie [MCP-server](MCP-server).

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

Meld een probleem via de [issues](https://github.com/OpenAEC-Foundation/open-calc-studio/issues) met versie, besturingssysteem, stappen, verwacht en werkelijk resultaat. Gebruik een klein geanonimiseerd voorbeeld. Technische documentatie: [API en `.ifcx`-bestandsformaat](https://github.com/OpenAEC-Foundation/open-calc-studio/blob/main/docs/API.md) en [het vroegere `.ifcCalc`-formaat](https://github.com/OpenAEC-Foundation/open-calc-studio/blob/main/docs/ifccalc-formaat.md).
