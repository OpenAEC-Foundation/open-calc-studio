---
title: Waar komt een hoeveelheid vandaan
section: models
order: 30
keywords: herkomst, bron, koppeling, gekoppelde hoeveelheid, controleerbaar, hoeveelheid controleren, prijsherkomst, catalogus, waar vandaan
---

Deze pagina is voor als je wilt weten waar een getal in de begroting vandaan komt: met de hand getypt, gemeten op een tekening, uit een model gehaald of berekend in een rekenblad.

## De herkomst openen

Een regel waarvan de hoeveelheid aan een bron gekoppeld is, heeft een klein koppelteken in de cel van de hoeveelheid. Een regel waarvan de hoeveelheid de som van zijn meetregels is, toont een **Σ**. Een rekenregel met precies het aantal van zijn post toont een **↑**: die volgt de post als de meetregels veranderen. Typ je daar een ander getal, dan verdwijnt het teken en volgt de regel de post niet meer. Regels uit een eigen kostenrecept tonen ook een **↑**: die volgen de post met een vaste verhouding, zoals 0,6 m² per m, ook zonder meetregels.

1. Klik op het teken in de cel van de hoeveelheid.
2. Het venster **Herkomst hoeveelheid** gaat open.

Dezelfde kaart staat ook in het paneel **Eigenschappen** rechts als je een regel selecteert.

## Wat de kaart je vertelt

De kaart toont de huidige hoeveelheid en het soort bron: **Handmatige invoer**, **PDF-meting**, **IFC-hoeveelheid**, **Rekenbladcel**, **Externe Excel-verwijzing**, **Meetregels** of **Volgt de post**. Daaronder, afhankelijk van de bron:

- **Bronnen** noemt de tekening en pagina, de modelelementen of de cel waar de hoeveelheid uit komt.
- **Berekening / verwijzing** toont de formule of celverwijzing.
- Een regel "Gekoppeld op … · bronwaarde …" vertelt wanneer de koppeling is gemaakt en wat de bron toen gaf.

Let op de waarschuwingen:

| Waarschuwing | Wat het betekent |
| --- | --- |
| De bron is niet beschikbaar | De tekening, het model of de cel is niet meer te vinden. De regel houdt de laatst bekende hoeveelheid. |
| De gekoppelde bron geeft momenteel … terug | De bron geeft nu een ander getal dan de regel. Beslis zelf welke klopt. |
| Broneenheid … verschilt van regeleenheid … | Bijvoorbeeld m² tegenover m. Er wordt niets voor je omgerekend. |
| Bronidentiteit controleren | Geïmporteerde metingen konden niet zeker aan de tekening worden gekoppeld. |

## Naar de bron gaan

Klik op **Bron openen** om naar de plek te springen waar het getal vandaan komt: de meting op de tekening, de cel in het rekenblad of de elementen in de 3D-weergave. Bij een model moet het IFC-bestand eerst weer open zijn in de 3D-weergave voordat de elementen gemarkeerd kunnen worden.

Het [Controlecentrum](help:review-center) zet alle regels met zo'n waarschuwing op een rij.

## Waar een prijs vandaan komt

Een regel waarvan de prijs uit een prijsbibliotheek komt, heeft in het paneel **Eigenschappen** ook een kaart **Prijsherkomst**: de **Catalogus**, de bron, de **Prijspeildatum** en de **Toegepaste bronprijs**. Heb je de prijs zelf aangepast, dan staat dat erbij. Meer over bibliotheken in [Prijsbibliotheken](help:price-libraries).
