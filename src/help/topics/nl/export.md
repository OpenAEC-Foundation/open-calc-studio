---
title: Bestanden exporteren
section: files
order: 30
keywords: opslaan als, versturen, uitwisselen, omzetten, cuf, bc3, ifc, excel, xlsx, inschrijfstaat, onorm, ibis, raw, wpcalc, xpwe, gaeb, x84, x83, aanbieding, angebot
---

Met **Bestand › Exporteren** geef je je begroting door aan iemand die met een ander programma werkt: een opdrachtgever, een onderaannemer of een collega. Wil je zelf verder aan de begroting werken, sla hem dan op met **Bestand › Opslaan**; wil je een document om te lezen versturen, maak dan een PDF bij [Rapporten](help:reports).

## Wat elke keuze wegschrijft

| Keuze | Waarvoor |
| --- | --- |
| **Als IFC** | De begroting als IFC-kostenbegroting (IfcCostSchedule), voor BIM-software |
| **Export begroting (.xlsx)** | De begroting in de rapporttaal, met formules, om te versturen of in Excel te bewerken |
| **Export Inschrijfstaat (.xlsx)** | De Nederlandse inschrijfstaat in de vaste indeling van WpCalc en BasCalc, altijd in het Nederlands |
| **CUF-XML** | Het Nederlandse uitwisselformaat voor calculaties, te lezen door Ibis, Kraan, ArchiCalc en WpCalc. De aanbevolen keuze voor uitwisseling in Nederland |
| **Excel-bestand van de opdrachtgever invullen** | Jouw eenheidsprijzen in de Excel-inschrijfstaat die je kreeg, zoals een Franse DPGF |
| **FIEBDC-3 (.bc3)** | Het Spaanse uitwisselformaat, met hoofdstukken, partida's en decomposities |
| **GAEB-aanbieding (.x84)** | Een geprijsde aanbieding voor een Duitse aanbesteding: jouw eenheidsprijzen op het GAEB X83-bestek dat je kreeg |
| **ÖNORM A 2063 (.onlv)** | Het Oostenrijkse uitwisselformaat, met Leistungsgruppen, subgroepen en posities |
| **IBIS-TRAD XML** | Experimenteel: alleen de basisstructuur |
| **RAW RSX** | Grond-, weg- en waterbouw (CROW GWW); beperkt |
| **WPCalc (.calc)** | Een WPCalc-database voor uitwisseling met WpCalc. Alleen in de desktop-app |

## Een GAEB-aanbieding (.x84)

Een Duitse aanbesteding komt als GAEB X83-bestand. Importeer het via **Bestand › Importeren › GAEB DA XML**, prijs de posten en kies dan **GAEB-aanbieding (.x84)**. Open Calc Studio bewaart de X83 in je begrotingsbestand, zodat de aanbieding precies zijn positienummers, volgorde en indeling krijgt.

- Voor de export toont een venster de inschrijver: jouw bedrijf uit **Projectgegevens** of **Voorkeuren**. Klopt het, klik dan op **Aanbieding exporteren**, of op **Wijzigen** om het aan te passen. Een GAEB-aanbieding moet bedrijfsnaam, adres, postcode en plaats noemen; ontbreekt er een, dan vraagt het venster erom. Wat je invult wordt bij je bedrijfsgegevens bewaard. Daaronder toont het venster wat je moet nalopen, zoals posten zonder prijs, voordat je op **Aanbieding exporteren** klikt.
- Je opslagen (AK, W&R, afronding) worden naar rato over de eenheidsprijzen verdeeld. Een GAEB-aanbieding kent alleen eenheidsprijzen.
- Alternatieven, stelposten zonder totaal en vervallen posten krijgen een prijs, maar tellen niet mee in het totaal van de aanbieding.
- Posten zonder prijs staan zonder prijs in de aanbieding; de melding na de export noemt ze.
- Toeslagposten (Zuschlagspositionen) krijgen hun grondslag, maar geen toeslagpercentage.
- Een begroting die is ingelezen voordat deze keuze bestond, heeft geen X83 in zich. De export vraagt dan om het X83-bestand.

Is de begroting ingelezen uit een XPWE- of XC4-bestand, dan verschijnt er een extra keuze **Terug naar XPWE** of **Terug naar XC4**. Die schrijft de ondersteunde wijzigingen terug in het bronbestand.

## Prijzen in het Excel-bestand van de opdrachtgever

Stuurt een opdrachtgever een inschrijfstaat in Excel die je met prijzen terug moet sturen, importeer die dan via **Bestand › Importeren › Excel / CSV**, prijs de posten en kies daarna **Bestand › Exporteren › Excel-bestand van de opdrachtgever invullen**. Kies het originele .xlsx-bestand en controleer welke kolommen de omschrijving en de eenheidsprijs bevatten.

- Alleen de cellen met de eenheidsprijs worden ingevuld, en de bedragcellen zonder formule. Opmaak, formules, andere bladen en al het andere blijven zoals ze zijn. Excel rekent de formules opnieuw uit bij het openen.
- Rijen worden op code en omschrijving gezocht. Een rij blijft leeg en staat in de lijst als niet zeker is welke post erbij hoort, bijvoorbeeld bij dezelfde code met een andere omschrijving, of bij een andere eenheid.
- **Opslagen verdelen over de eenheidsprijzen** verwerkt je opslagen en afronding in de prijzen. Zonder die keuze staan de prijzen zonder opslagen in het bestand.
- Het venster noemt rijen en posten die niet bij elkaar gevonden zijn, posten zonder prijs en afwijkende hoeveelheden, en toont het totaal van het bestand naast dat van je begroting. Prijzen worden op centen afgerond (onder 1 op vier decimalen), dus die kunnen iets verschillen.
- Een bestand met meer bladen, zoals een per perceel, vul je blad voor blad in: kies het **Blad** boven de kolommen, sla op, en kies het opgeslagen bestand voor het volgende blad.
- Excel toont de nieuwe bedragen nadat je op **Bewerken inschakelen** klikt. Open het bestand in Excel en sla het op voordat je het verstuurt, dan ziet je opdrachtgever ze ook.

## Een bestand exporteren

1. Klik op **Bestand** en dan op **Exporteren**.
2. Klik op het formaat dat je nodig hebt.
3. Kies waar het bestand moet komen, als daarom wordt gevraagd.

Kan een formaat niet alles uit je begroting bevatten, dan meldt het programma na het exporteren wat er is weggelaten of aangepast. Lees dat voordat je het bestand verstuurt.

> Geen enkel uitwisselformaat bevat elk detail van een begroting. Houd je eigen begrotingsbestand als origineel aan en exporteer opnieuw na wijzigingen.

Het tabblad **Rapportage** heeft ook de knoppen **Excel Export** en **IFC Export**, die hetzelfde wegschrijven. Bij het rapport **Inschrijfstaat** in het Nederlands geeft Excel Export de Nederlandse inschrijfstaat, bij **Stand van het werk** dat overzicht, en bij de andere rapporten de begroting in de rapporttaal.

In het Excel-bestand van de begroting staan hoeveelheid × prijs, subtotalen en totalen als formules, met aparte regels voor het totaal zonder btw, de btw en het totaal met btw. Ook je opslagen staan er als eigen regels in; kijk of je opdrachtgever die mag zien.
