---
title: Voorkeuren en projectinstellingen
section: workspace
order: 20
keywords: instellingen, opties, bedrijf, bedrijfsgegevens, adres, postcode, taal, nederlands, engels, thema, donkere modus, kleuren, getalnotatie, komma, punt, land, valuta, munteenheid, btw, belasting, decimalen, ai-model, api-sleutel
---

Deze pagina is voor als je de taal, de kleuren of de getalnotatie wilt veranderen, of het land, de valuta en de btw van een begroting wilt instellen.

Sommige keuzes gelden voor het hele programma en worden op deze computer bewaard: die staan in **Voorkeuren**. Andere horen bij één begroting en worden in het begrotingsbestand opgeslagen: die staan in **Projectgegevens**.

## Voorkeuren

Open **Voorkeuren** onderaan de navigatie links, via **Bestand › Voorkeuren**, of met `Ctrl+,`. Wijzigingen gaan in als je op **Opslaan** klikt; met **Annuleren** blijft alles zoals het was.

**Algemeen**

- **Taal**: de taal van het programma. **Auto-detect** volgt de taal van je computer.
- **Rapporttaal**: de taal van afdrukken en PDF-rapporten. Laat hem op **Zelfde als interface**, of kies een andere taal als je opdrachtgever een andere taal leest.
- **Getalnotatie**: 1.234,56 of 1,234.56. **Volgt de taal van de app** neemt de gebruikelijke notatie van de gekozen taal.

**Uiterlijk**

- **Thema**: **Systeem** volgt de licht- of donkerinstelling van je computer. Je kunt ook kiezen voor **Licht**, **Donker**, **Blueprint**, **Hoog contrast donker** of **Hoog contrast licht**.
- **Chatknop rechtsonder tonen**: een knop die de assistent over je werk heen opent. Je ziet deze keuze alleen als **Prompt & Begroot** aan staat onder **Bestand › Extensies** (zie [De calculatieassistent](help:assistant)).

**Bedrijf**

- Je eigen bedrijf: naam, adres, postcode, plaats, telefoon en e-mail. Elke nieuwe begroting start met deze gegevens. Rapporten en uitwisselbestanden, zoals een GAEB-aanbieding, gebruiken ze.
- **Wijzigingen in Projectgegevens onthouden voor nieuwe begrotingen** (staat standaard aan): pas je je bedrijf aan in een begroting, dan wordt dat ook het bedrijf hier. Zet het uit als je soms een begroting maakt voor een ander bedrijf.

**AI-model** (alleen als **Prompt & Begroot** aan staat)

- Koppel Claude, OpenAI of een lokaal model aan de assistent, in het bureaubladprogramma (zie [De calculatieassistent](help:assistant)).

**Over** toont het versienummer; handig als je een probleem meldt.

Alles groter of kleiner maken doe je met de zoom in de statusbalk; zie [Je weg vinden](help:workspaces).

## Land, valuta en btw van een begroting

1. Ga bovenaan naar het tabblad **Begroting**.
2. Klik op **Projectgegevens**.
3. Kies het **Land** onder **Project**.

Het land bepaalt de prijsbibliotheek, de valuta, de btw en de opslagregels van deze begroting. Elk daarvan kun je daarna nog los aanpassen. Heb je zelf iets aan de opslagen gewijzigd, dan blijven ze staan als je een ander land kiest. Met `Ctrl+Z` maak je de keuze in één keer ongedaan. Is er voor het land geen landelijk btw-tarief bekend, zoals in de Verenigde Staten, dan staan de btw-regels op 0% en vul je het percentage zelf in.

**Valuta** verandert alleen hoe bedragen worden getoond: bedragen worden niet omgerekend.

In hetzelfde venster vul je ook projectnaam en -nummer, opdrachtgever en rapportdatum in, en de **Projectkengetallen** zoals de BVO. Het aantal decimalen voor meetregels stel je daar in onder **Afmetingenstaat** (zie [Afmetingenstaat](help:measurement)).

## Jouw bedrijf in één begroting

In **Projectgegevens** staat onder **Contract** het blok **Jouw bedrijf**. Het is eerst ingeklapt. Het toont het bedrijf van deze begroting. Een nieuwe begroting krijgt het bedrijf uit **Voorkeuren**. Wat je hier aanpast wordt ook onthouden voor nieuwe begrotingen, tenzij je dat in **Voorkeuren › Bedrijf** hebt uitgezet.

Heeft deze begroting geen bedrijf, bijvoorbeeld in een bestand uit een oudere versie, dan biedt het blok **Bedrijf uit Voorkeuren gebruiken** aan.
