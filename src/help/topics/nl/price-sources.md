---
title: Prijsbronnen en updates
section: files
order: 40
keywords: prijsupdate, catalogus, nieuwe prijzen, peildatum, leverancier, vergelijken, revisie, nieuwe tekening, gewijzigd model, prijsherkomst, bron
---

Prijzen en hoeveelheden veranderen: een leverancier stuurt een nieuwe prijslijst, de architect stuurt een nieuw model of een nieuwe tekening. Hier lees je hoe je ziet waar een prijs vandaan komt, hoe je nieuwere catalogusprijzen overneemt en hoe je twee revisies van een tekening of model vergelijkt.

## Waar een prijs vandaan komt

Een regel die je uit een prijsbibliotheek hebt toegevoegd, onthoudt zijn bron. Selecteer de regel en kijk naar de kaart **Prijsherkomst** in het paneel **Eigenschappen**: de catalogus, de bron, de **Prijspeildatum** en de **Toegepaste bronprijs**. Heb je de prijs zelf veranderd, dan staat op de kaart dat je eigen prijs behouden blijft.

## Prijsupdates beoordelen

1. Open het venster met **Prijsupdates beoordelen** bovenin het venster van de prijsbibliotheek, of vanuit het **Controlecentrum**.
2. Klik op **Geladen catalogus vergelijken** of op **Catalogus JSON** (zie hieronder).
3. Bekijk het resultaat. Bovenaan zie je het begrotingstotaal inclusief btw vóór en na alle passende wijzigingen, en de hoofdstukken die veranderen.
4. Vink in de tabel de regels aan die je wilt bijwerken, of klik op **Alle wijzigingen selecteren**.
5. Klik op **Geselecteerde prijzen toepassen**.

**Geladen catalogus vergelijken** vergelijkt de begroting met de prijsbibliotheken die nu aan staan, bijvoorbeeld nadat je een nieuwe versie van je eigen prijslijst hebt ingelezen of in de bibliotheek een eigen prijs hebt ingevuld. **Catalogus JSON** leest een nieuwer catalogusbestand in met dezelfde catalogus- en artikelcodes.

Alleen regels met de status **Gewijzigd** kun je aanvinken. De andere statussen vertellen waarom een regel blijft zoals hij is:

| Status | Betekenis |
| --- | --- |
| **Ongewijzigd** | De catalogus heeft dezelfde prijs |
| **Eigen prijs behouden** | Je hebt deze prijs zelf veranderd; die blijft staan |
| **Andere variant** | De regel hoort bij een andere variant |
| **Geen zekere koppeling** of **Dubbelzinnig** | Het artikel is niet gevonden, of meer dan eens |
| **Afwijkende eenheid** of **Afwijkende of ontbrekende valuta** | De eenheid of valuta wijkt af; er wordt niet omgerekend |
| **Prijs ontbreekt** | De catalogus heeft geen prijs voor dit artikel |
| **Tariefgroep behouden** | De regel rekent met een uurtariefgroep; de prijs blijft staan |

Je kunt de update in één stap ongedaan maken.

## Twee revisies van een tekening of model vergelijken

Komt er een nieuwe versie van een IFC-model of een PDF-tekening binnen, dan kun je zien wat er veranderd is.

1. Voeg eerst beide versies aan de begroting toe, in **3D & hoeveelheden** of **PDF & metingen**.
2. Klik in het **Controlecentrum** op **Bronrevisies vergelijken**.
3. Kies het **Brontype**, de **Vorige revisie** en de **Nieuwe revisie**, en klik op **Vergelijken**.

Bij IFC zie je welke elementen veranderd, toegevoegd of verwijderd zijn, en welke gekoppelde begrotingsregels een andere hoeveelheid krijgen. Vink de regels aan en klik op **Geselecteerde hoeveelheidskoppelingen toepassen**. Bij PDF zie je de metingen naast elkaar; schaal en vormen controleer je zelf in de tekening.

Zie ook [Controlecentrum](help:review-center).
