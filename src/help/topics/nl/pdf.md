---
title: Meten op een PDF-tekening
section: models
order: 20
keywords: pdf, dxf, dwg, cad, laag, tekening, plattegrond, meten, uittrekken, schaal, kalibreren, lengte, oppervlakte, vierkante meter, tellen, aantal, stuks, koppelen
---

Deze pagina is voor als je lengtes en oppervlaktes op een PDF-tekening wilt meten en die als hoeveelheden in de begroting wilt gebruiken.

## Een tekening toevoegen

Open **PDF & metingen** onder **Tekeningen & gegevens** in de navigatie links.

1. Klik op **PDF toevoegen** en kies de tekening. Een tekening mag maximaal 30 MB zijn.
2. Voeg je meer tekeningen toe, dan wissel je ertussen met de keuzelijst bovenaan.
3. Blader met de paginaknoppen door een tekening met meer bladen, en gebruik de zoomknoppen of **Passend op breedte** voor een goed beeld.

De tekening wordt in de begroting bewaard, samen met de metingen. Open je de begroting later weer, dan is alles er nog.

## De schaal instellen

Voordat je kunt meten, heeft elke pagina een schaal nodig. Die kan het programma niet uit de PDF zelf halen.

1. Klik op **Kalibreren**.
2. Klik twee punten op de tekening waarvan je de echte afstand kent, bijvoorbeeld de uiteinden van een maatlijn.
3. Druk op `Enter` en vul de echte afstand in meters in.

De balk toont nu de schaal, bijvoorbeeld "Schaal ≈ 1:100". Klopte het niet, kalibreer dan opnieuw; je eigen metingen op die pagina worden dan opnieuw berekend.

## Meten

1. Kies **Lengte** of **Oppervlakte**.
2. Klik de punten aan op de tekening. Klik bij een oppervlakte de hoeken op volgorde rond de vorm.
3. Klik op **Meting afronden** of druk op `Enter`. Met `Esc` gooi je de punten weg.

De meting komt rechts in de lijst **PDF-metingen**, met de pagina en de waarde. Lengtes zijn in meters (m), oppervlaktes in vierkante meters (m²). Kies **Bekijken** om rond te kijken zonder punten te zetten. Sleep met de muis om de tekening te verschuiven; dat kan ook tijdens het meten.

## Stuks tellen

Met **Stuks** tel je deuren, stopcontacten of palen. Klik ze één voor één aan; elke klik zet een genummerde stip. Druk op `Enter` of dubbelklik op het laatste om af te ronden; met `Ctrl+Z` haal je de laatste stip weer weg. Je hebt er geen schaal voor nodig en opnieuw kalibreren verandert het aantal niet. Achteraf verplaats of verwijder je een stip met **Punten bewerken** in de lijst.

## Meten op een DXF-tekening

Open **DXF-tekeningen** onder **Tekeningen & gegevens**. Alles werkt zoals bij een PDF: **Stuks**, **Lengte** en **Oppervlakte**, de lijst met metingen, punten bewerken en koppelen. De tekening wordt ook in de begroting bewaard. Een DWG sla je eerst in je CAD-programma op als DXF; een DXF mag maximaal 20 MB zijn.

- Een DXF kent zijn eigen maten. Kalibreren hoeft daarom meestal niet: kijk alleen of de maat van de hele tekening in de balk klopt. Klopt die niet, kies dan bij **Getekend in** een andere eenheid, meestal millimeter. Is de tekening niet op ware grootte gemaakt, kies dan onderaan die lijst **Kalibreren…**.
- Met **Selecteren** klik je vormen in de tekening aan, of een hele laag of alle blokken van één soort in de lijst rechts. `Ctrl`+klik voegt toe. Onder de tekening bewaar je de selectie als meting: het aantal, de lengte of de oppervlakte. Daarna kies je meteen de regel waar hij bij hoort; met **Annuleren** blijft alleen de meting staan.
- Met het vinkje voor een laag zet je die laag uit.
- De tekening ligt vrij op het scherm: zoom met het scrollwiel en sleep hem waar je wilt. **Hele tekening tonen** zet hem weer in het midden.

## Een meting koppelen aan de begroting

1. Klik in de lijst op de koppelknop naast een meting (**Koppelen aan begrotingsregel…**).
2. Zoek de regel op code of omschrijving en selecteer hem.
3. Klik op **Koppelen**.

Hoeveelheid en eenheid van die regel worden de gemeten waarde en volgen voortaan de meting. De regel krijgt een koppelteken bij de hoeveelheid; klik erop om te zien waar de hoeveelheid vandaan komt (zie [Waar komt een hoeveelheid vandaan](help:quantity-origin)). Verwijder je een meting, dan houdt een gekoppelde regel de laatst bekende hoeveelheid. Een regel met het totaal van alle metingen gaat naar 0 als je de laatste meting verwijdert.

> Met **Importeer Open PDF-metingen** haal je metingen binnen die in het aparte programma Open PDF Studio zijn gemaakt, als je dat gebruikt.

Zelf uitmeten met maten in de begroting zelf staat bij [Afmetingenstaat](help:measurement).
