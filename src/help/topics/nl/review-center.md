---
title: De begroting nalopen in het Controlecentrum
section: review
order: 10
keywords: controle, nalopen, controleren, fouten, waarschuwingen, ontbrekende prijs, ontbrekende bron, kwaliteit, voor verzenden
---

Deze pagina is voor als je een begroting wilt nalopen voordat hij de deur uitgaat, of als je een lijst wilt van regels die mogelijk niet kloppen: regels zonder prijs, en hoeveelheden waarvan de bron ontbreekt of veranderd is.

## Het Controlecentrum openen

Klik op **Controlecentrum** in de navigatie links. Het getal ernaast is het aantal meldingen op dit moment; het loopt mee terwijl je werkt.

Het Controlecentrum controleert de variant waarin je werkt, ook ingeklapte regels. Het kijkt alleen: het verandert nooit een hoeveelheid of prijs. Marktprijzen en externe Excel-bestanden worden niet gecontroleerd.

## Wat er gecontroleerd wordt

| Melding | Soort | Wat je doet |
| --- | --- | --- |
| **Prijs niet ingevuld** | Controle | De regel heeft een hoeveelheid maar geen prijs. Vul een prijs in, of 0 als het echt niets kost. |
| **Hoeveelheidsbron niet beschikbaar** | Fout | De tekening, het model of de cel achter de hoeveelheid is weg. Controleer het bestand, de meting of de celverwijzing. |
| **Bronhoeveelheid wijkt af** | Controle | De bron geeft nu een ander getal dan de regel. Bekijk beide voordat je iets wijzigt. |
| **Bron en regel gebruiken andere eenheden** | Controle | Bijvoorbeeld m² in de bron en m in de regel. Er wordt niets omgerekend. |
| **PDF-bronidentiteit onbevestigd** | Controle | Geïmporteerde metingen konden niet zeker aan de tekening worden gekoppeld. Vergelijk tekening en revisie. |
| **Externe Excel-verwijzing niet gecontroleerd** | Info | Alleen een herinnering dat het Excel-bestand buiten de begroting niet is bekeken. |

De meldingen staan per soort onder één kop, met het aantal erachter. Fouten staan bovenaan, dan de controles, dan de informatie. Per regel zie je de hoeveelheid in de begroting, de waarde uit de bron en het verschil daartussen; het verschil staat er alleen als beide dezelfde eenheid hebben.

## De meldingen afwerken

1. Maak de lijst kleiner door bovenin op **Alles**, **Prijzen**, **Bronnen** of **Eenheden** te klikken. Het getal eronder is het aantal meldingen; **Regels geraakt** zegt hoeveel begrotingsregels minstens één melding hebben.
2. Klik op een regel in de tabel. Rechts zie je wat er mis is, om welke regel het gaat en bij bronmeldingen uit welke bron de hoeveelheid komt (zie [herkomst van de hoeveelheid](help:quantity-origin)).
3. Klik op **Toon regel** om naar die regel in de begroting te springen en hem daar te verbeteren.
4. Klik op **Terug naar controlecentrum** in de balk boven de begroting om terug te gaan naar de lijst.

Is een regel in orde, dan verdwijnt de melding vanzelf uit de lijst.

## Andere controles vanuit hier

Rechtsboven in het Controlecentrum staan ook **Prijsupdates beoordelen**, om een nieuwere versie van een prijscatalogus in te lezen en te kiezen welke prijswijzigingen je overneemt; eigen prijzen blijven staan (zie [Prijsbibliotheken](help:price-libraries)), en **Bronrevisies vergelijken**, om een oude en een nieuwe versie van een tekening of model naast elkaar te leggen en te zien welke gekoppelde regels veranderen.
