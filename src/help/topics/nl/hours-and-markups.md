---
title: Uren en opslagen
section: estimate
order: 30
keywords: uurtarief, loon, tariefgroep, uren, staart, staartkosten, algemene kosten, winst, risico, opslag, btw, belasting, afronding, eindbedrag, aanneemsom
---

In de weergave **Uren & opslagen** stel je de uurtarieven in, controleer je het totaal aantal uren en zet je de opslagen en btw die over de directe kosten komen. Je opent hem met **Uren & opslagen** in de linkerkolom.

## Urenoverzicht

De bovenste tabel telt de uren van alle rekenregels op, per tariefgroep (A, B en C). De tariefgroep van een regel kies je in de kolom **Uurloon** van het grid (weergave **UI-2**).

- **Uren** zijn de arbeidsuren van de regels in die groep. Welke regels uren hebben, lees je bij [Kolommen in UI-2 en uren](help:columns-ui2).
- **Tarief** is het uurtarief van de groep. Typ je een nieuw tarief, dan wordt het loon van elke regel met een norm in die groep opnieuw berekend.
- **Totaal** is uren maal tarief; een regel met een eigen uurloon telt met dat loon.
- Regels met uren maar zonder tariefgroep staan in de rij **geen groep**.

Je kunt ook een nieuw aantal uren typen voor een groep of voor het totaal, of op de regel **+** van een hoofdstuk in UI-2. Het programma past dan de normen van de regels naar rato aan. Handig als je op een bekend aantal uren wilt uitkomen. Uren zonder norm (eenheid uur, eigen uurloon) schalen niet mee: die tellen als vast deel, en een totaal dat lager is dan dat vaste deel, wordt genegeerd. Heeft een groep zulke uren, dan kun je de uren van die groep en het totaal hier niet typen; typ ze dan op de regel **+** in UI-2.

## Staartkosten

De onderste tabel, **Staartkosten**, bouwt vanuit de directe kosten de prijs op. Een nieuwe begroting begint met deze regels; pas de percentages aan op je eigen bedrijf.

1. **Totaal kolommen:** de directe kosten van alle hoofdstukken.
2. Daar komen algemene kosten over onderaanneming, algemene bedrijfskosten, garanties en werkvoorbereiding bij. De algemene kosten over onderaanneming tellen alleen over het onderaangenomen deel, de rest elk over loon, materiaal en materieel, en niet over elkaar. Een begroting die al bestond, houdt haar eigen grondslag.
3. **Totaal kostprijs:** de directe kosten plus die opslagen.
4. Risico, winst en verzekering worden over de kostprijs berekend.
5. Afronding, en dan **Totaal excl. btw. incl. opslagen:**.
6. Btw laag en btw hoog, en dan **Totaalprijs incl. btw.:**.

Typ een percentage in de kolom **%** en druk op `Enter`; alle totalen rekenen direct mee. Elke wijziging maak je ongedaan met `Ctrl+Z`.

### Opslagen per land

Een nieuwe begroting krijgt de opslagen van het gekozen land. De stappen hierboven zijn die van Nederland. Duitsland, Oostenrijk, Frankrijk, het Verenigd Koninkrijk, Ierland, Italië, Spanje en Mexico hebben eigen regels met de namen die daar gebruikelijk zijn. Andere landen krijgen bouwplaatskosten, algemene kosten, risico en winst. Staan ze op 0%, vul dan zelf je percentages in.

### Eigen opslagen: naam, volgorde en grondslag

- **Naam:** klik op de naam van een opslag en typ een nieuwe. `Enter` bewaart, `Esc` zet de oude terug.
- **Volgorde:** sleep een opslag aan het greepje (⋮⋮) voor de naam, of kies het greepje en gebruik de pijltjestoetsen. De opslagen rekenen van boven naar beneden, dus de volgorde kan de bedragen veranderen. Een opslag blijft in zijn eigen blok: boven of onder **Kostprijs**. Afronding en btw blijven onderaan.
- **Grondslag:** het grijze bedrag in de kolom **Grondslag** is waarover de opslag rekent. Klik erop om te kiezen: alleen de kosten, of de kosten plus de opslagen erboven. De lijst toont bij elke keuze het bedrag. In Spanje rekenen algemene kosten en winst bijvoorbeeld allebei over de directe kosten. De opslag over onderaanneming rekent alleen over het onderaangenomen deel, tenzij je **Met opslagen erboven** kiest: dan komen de bedragen van de opslagen erboven erbij.
- **Toevoegen:** klik op **+ Opslag op directe kosten** (die hoort dan bij de kostprijs) of **+ Opslag op kostprijs**, en typ de naam en het percentage. Heeft een begroting helemaal geen opslagen meer, klik dan op **+ Opslag toevoegen**: je krijgt er meteen regels voor btw en afronding bij. Staan er alleen eigen opslagen en geen **Kostprijs**, klik dan op **+ Kostprijs**: de standaardopslagen komen er op 0% boven. Vul daar je percentages in en verwijder dezelfde opslagen eronder, anders tellen ze dubbel. Let op het totaal: de standaardopslagen rekenen niet over stelposten en onderaanneming, dus met hetzelfde percentage kan het lager uitkomen. Moet een opslag over alle directe kosten gaan, gebruik dan **+ Opslag op directe kosten**.
- **Verwijderen:** wijs een opslag aan en klik op het **×** achter de naam.

### Afronden en een vast eindbedrag

Kies op de regel afronding een stap (bijvoorbeeld op € 100) om het totaal exclusief btw automatisch af te ronden, of typ zelf een vast afrondingsbedrag. Je kunt ook het gewenste eindbedrag typen op de regel **Totaal excl. btw. incl. opslagen:**; de afronding wordt dan het verschil. Maak het veld leeg om weer automatisch af te ronden.

### Twee btw-tarieven

Normaal valt alles onder het hoge tarief. Wil je werk onder het lage tarief brengen, klik dan met de rechtermuisknop op die regels in het grid en kies **Btw laag tarief**; de grondslag voor het lage tarief wordt dan voor je berekend. Je kunt de grondslag ook zelf typen naast de regel btw laag. Heeft het land van het project geen verlaagd tarief voor de bouw, dan is er geen regel btw laag. Alleen als er nog regels op laag staan, blijft hij grijs staan met de reden erbij.

## Waar het totaal staat

Het bedrag bovenin het scherm, **Begroting · excl. btw**, is het totaal exclusief btw, inclusief opslagen en afronding. [Begeleid begroten](help:calculation-wizard) en de rapporten gebruiken dezelfde regels.

## Het rastertotaal uitklappen

Klik op het pijltje van de totaalregel onder de begroting. Je ziet directe kosten, opslagen (ook oude geïmporteerde opslagen), afronding, totaal exclusief btw, totale btw en totaal inclusief btw. Zonder btw eindigt het overzicht bij exclusief btw. Klik op **Opslagen** om **Uren & opslagen** te openen. De app onthoudt de open/dicht-keuze; het werkt in UI-1, UI-2 en Simple en volgt de gekozen variant.

Het overzicht leest de berekende bedragen en past btw of prijzen niet aan. Apart afgeronde schermbedragen kunnen bij optellen een kleinste valuta-eenheid verschillen.
