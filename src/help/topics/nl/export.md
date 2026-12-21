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
| **Export Inschrijfstaat (.xlsx)** | Een Excel-werkmap met de geprijsde staat, om te versturen of in Excel te bewerken |
| **CUF-XML** | Het Nederlandse uitwisselformaat voor calculaties, te lezen door Ibis, Kraan, ArchiCalc en WpCalc. De aanbevolen keuze voor uitwisseling in Nederland |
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

## Een bestand exporteren

1. Klik op **Bestand** en dan op **Exporteren**.
2. Klik op het formaat dat je nodig hebt.
3. Kies waar het bestand moet komen, als daarom wordt gevraagd.

Kan een formaat niet alles uit je begroting bevatten, dan meldt het programma na het exporteren wat er is weggelaten of aangepast. Lees dat voordat je het bestand verstuurt.

> Geen enkel uitwisselformaat bevat elk detail van een begroting. Houd je eigen begrotingsbestand als origineel aan en exporteer opnieuw na wijzigingen.

Het tabblad **Rapportage** heeft ook de knoppen **Excel Export** en **IFC Export**, die dezelfde inschrijfstaat en hetzelfde IFC-bestand wegschrijven.
