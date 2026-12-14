---
title: Kolommen en berekeningen
section: estimate
order: 15
keywords: kolom, kolommen, weergave, UI-1, UI-2, simple, uren, norm, productienorm, capaciteit, hoeveelheid, aantal, prijs/middel, eenheidsprijs, bedrag, kosten e/d, subtotaal, loon, materiaal, materieel, stelpost, onderaanneming, tariefgroep, formule, berekening, klopt niet
---

Lees deze pagina als je wilt weten wat een kolom in het grid betekent, of als een bedrag of een aantal uren anders is dan je verwacht.

Een begroting heeft één set getallen. De weergaven **UI-1**, **UI-2** en **Simple** tonen die met andere kolommen. Je wisselt onder **Begroting › Weergave**. Een kolom verbergen doe je met de rechtermuisknop op de kolomkop.

## Rekenregel en post

Het bedrag van een rekenregel hangt af van de norm:

| Rekenregel | Bedrag |
|---|---|
| zonder norm | Aantal × (prijs + eigen loon per eenheid) |
| met norm en tariefgroep | Aantal × (prijs + norm ÷ capaciteit × tarief van de groep) |
| met norm, zonder tariefgroep | Aantal × norm ÷ capaciteit × prijs |

Een lege capaciteit telt als 1. Een eigen loon per eenheid komt uit een import, de voorbeeldbegroting of het veld **Loon per eenheid** in [Begeleid begroten](help:calculation-wizard).

Een begrotingspost telt de bedragen van de regels eronder op. Zonder regels, of als die samen niets opleveren, rekent hij met zijn eigen prijs: Aantal × prijs. De eenheidsprijs van een post is bedrag ÷ aantal.

### Voorbeeld

In de voorbeeldbegroting heeft de post **Ontgraven bouwput** (92 m³) twee regels:

| Regel | Berekening | Bedrag | Uren |
|---|---|---|---|
| Graafmachine, materieel | 18 uur × € 80 | € 1.440,00 | leeg |
| Grondwerker, arbeid, groep B, zonder norm | 14 uur × € 60 eigen loon | € 840,00 | 14 |
| De post | € 1.440 + € 840 | € 2.280,00 | 14 |

De eenheidsprijs van de post is € 2.280 ÷ 92 = € 24,78 per m³. De grondwerker houdt zijn € 60, ook als groep B een ander tarief heeft: een groepstarief geldt alleen voor regels met een norm. Machine-uren zijn geen arbeidsuren.

## Kolommen in elke weergave

| Kolom | Wat je ziet | Bewerkbaar op |
|---|---|---|
| **ID** | Volgnummer van de rij | — |
| **Type** | Soort regel, afgekort (niet in Simple) | — |
| **Nr** | Nummer volgens de opbouw (01, 01.01); een hoofdstuk bovenaan gebruikt zijn code | — |
| **Omschrijving** | De tekst van de regel | elke regel |
| **Aantal** | Getypt, uit meetregels (**Σ**) of uit een koppeling | rekenregel, post |
| **Eenheid** | m², uur, st enzovoort | rekenregel, post, tekstregel |
| **Variant** | Alleen als [varianten](help:variants) aan staan | — |

## UI-1

UI-1 laat zien hoe een regel uit norm en capaciteit rekent.

| Kolom | Wat je ziet | Hoe het berekend wordt | Bewerkbaar op |
|---|---|---|---|
| **Code** | Eigen code, bijvoorbeeld uit een import | getypt | elke regel |
| **Prod.norm** | Norm per eenheid, bijvoorbeeld uren per m² | getypt | rekenregel |
| **Prod.cap.** | Capaciteit | deler van de norm | rekenregel |
| **Hoeveelheid** | Regel: hoeveelheid middel. Post: het aantal | Aantal × norm ÷ capaciteit | post (wijzigt het aantal) |
| **Verr.** | V verrekenbaar, A aanbod, N niet verrekenbaar, F fictief | gekozen | hoofdstuk |
| **Prijs/middel** | Prijs per eenheid middel; op een post de eigen prijs | getypt | rekenregel, post |
| **Eenheidsprijs** | Regel: het bedrag van de regel. Begrotingspost: bedrag ÷ aantal. Bewakingspost: som van de regels | berekend | — |
| **Bedrag** | Post en hoofdstuk: som van alles eronder; leeg op een rekenregel | berekend | — |

De knop **Hoeveelheid** onder **Begroting › Weergave** toont of verbergt de kolom Hoeveelheid.

## UI-2

UI-2 splitst de kosten per soort en telt de uren. Een hoofdstukrij blijft leeg; de totalen staan op de regel met **+** onder het hoofdstuk.

| Kolom | Wat je ziet | Hoe het berekend wordt | Bewerkbaar op |
|---|---|---|---|
| **Hst** | Code van het hoofdstuk | uit het hoofdstuk | hoofdstuk |
| **Paragraaf** | Code van het subhoofdstuk | uit de paragraaf | — |
| **Prijs** | Prijs per eenheid; op een post de eigen prijs | getypt | rekenregel, post |
| **Norm** | Uren of verbruik per eenheid | getypt | rekenregel |
| **Uren** | Arbeidsuren | zie hieronder | regel **+** (verdeelt naar rato) |
| **Tar.** | Tariefgroep A, B of C | gekozen; het tarief per groep staat in [Uren en opslagen](help:hours-and-markups) | rekenregel |
| **Loon** t/m **Onderaann.** | Het bedrag, verdeeld naar soort | zie hieronder | — |
| **Kosten e/d** | Regel: prijs + loon per eenheid. Post: totaal ÷ aantal | berekend | — |
| **Subtotaal** | Regel: het bedrag. Post: als Eenheidsprijs in UI-1. **+**: som van Loon t/m Onderaann. | berekend | — |
| **Totaal** | Post en hoofdstuk: som van alles eronder | berekend | — |

Elke rekenregel verdeelt zijn bedrag over vijf kolommen. **Loon** is Aantal × loon per eenheid. De rest gaat naar de kolom van de soort: materieel naar **Materieel**, overig naar **Stelpost**, andere soorten naar **Materiaal**. Bij een onderaannemer gaat het hele bedrag naar **Onderaann.** Dubbelklik in een van deze kolommen op een rekenregel om de soort te wijzigen.

### Uren

| Rekenregel | Uren |
|---|---|
| met norm, en een tariefgroep, soort arbeid of geen soort | Aantal × norm ÷ capaciteit |
| arbeid of tariefgroep, eenheid uur, zonder norm | het aantal |
| materiaal, materieel, onderaanneming of overig zonder tariefgroep | leeg |
| post en de regel **+** | som van de uren eronder |

Op een rekenregel of post typ je geen uren: je verandert het aantal of de norm. Typ je een aantal uren op de regel **+** van een hoofdstuk, dan past het programma de normen van de regels eronder naar rato aan. Uren die zonder norm zijn ingevuld, blijven staan. **Uren & opslagen** telt met dezelfde regel.

## Simple

Simple heeft naast de gewone kolommen alleen **Code**, **Prijs**, **Eenheidsprijs** en **Totaal**, met dezelfde betekenis als hierboven. Een norm zie je hier niet, maar een regel rekent er wel mee. Is Aantal × Prijs niet gelijk aan de Eenheidsprijs, kijk dan in UI-1.

De inschrijfstaat is geen weergave van het grid maar een rapport: **Rapportage › Inschrijfstaat**. Zie [Rapporten, afdrukken en PDF](help:reports).

## Waarom is mijn getal zo?

- **Uren op een post zijn niet het aantal van de post.** Een post van 28 m² met 6 arbeidsuren eronder toont 6 bij Uren; de 28 staat bij Aantal.
- **Een nieuw groepstarief verandert mijn regel niet.** Het tarief rekent alleen regels met een norm opnieuw uit. Een regel zonder norm houdt zijn eigen prijs en loon.
- **Eenheid uur op een lege rekenregel** maakt er arbeid van met tariefgroep A en norm 1. De regel rekent dan met het tarief van groep A.
- **Σ bij Aantal.** Het aantal van de post is de som van zijn meetregels. De Σ staat alleen bij Aantal: uren komen uit de rekenregels, niet uit de meetregels. Zie [Meetregels](help:measurement).
- **Ander aantal op de post, zelfde bedrag.** Een post met regels kost de som van die regels. Typ je een ander aantal op de post, dan verandert alleen de eenheidsprijs.
