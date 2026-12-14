---
title: Kolommen in UI-2 en uren
section: estimate
order: 16
keywords: UI-2, uren, arbeidsuren, loon, materiaal, materieel, stelpost, onderaanneming, onderaannemer, overig, soort, kosten e/d, subtotaal, totaal, hst, paragraaf, tariefgroep, naar rato, uren verdelen, plusregel
---

Lees deze pagina als je in **UI-2** werkt: het bedrag verdeeld naar soort kosten, en de arbeidsuren. Hoe het bedrag van een regel ontstaat, staat in [Kolommen en berekeningen](help:columns).

Een hoofdstukrij toont in UI-2 alleen nummer, codes en omschrijving; zijn totalen staan op de regel **+** eronder. Alleen hoofdstukken bovenaan krijgen zo'n regel. Een paragraaf telt mee in de **+** van zijn hoofdstuk.

## Kolommen

| Kolom | Wat je ziet | Bewerkbaar op |
|---|---|---|
| **Hst** | Code van het hoofdstuk bovenaan | hoofdstuk; op een paragraaf de eigen code van de paragraaf |
| **Paragraaf** | Code van de paragraaf | — |
| **Prijs** | Prijs per eenheid; op een post de eigen prijs | rekenregel, post |
| **Norm** | Uren of verbruik per eenheid | rekenregel |
| **Uren** | Arbeidsuren, zie hieronder | regel **+** |
| **Tar.** | Tariefgroep A, B of C; tarieven in [Uren en opslagen](help:hours-and-markups) | rekenregel |
| **Loon** t/m **Onderaann.** | Het bedrag, verdeeld naar soort | — |
| **Kosten e/d** | Regel: prijs + loon per eenheid. Post: bedrag ÷ aantal | — |
| **Subtotaal** | Regel: het bedrag. Post: als **Eenheidsprijs** in UI-1. **+**: som van Loon t/m Onderaann. | — |
| **Totaal** | Post: het bedrag. **+**: het bedrag van het hoofdstuk. Leeg op een rekenregel | — |

## Loon, Materiaal, Materieel, Stelpost en Onderaann.

Elke rekenregel verdeelt zijn bedrag over deze kolommen:

- **Loon** is Aantal × loon per eenheid. Bij soort arbeid staat ook de prijs in Loon.
- Bij materieel gaat de prijs naar **Materieel**, bij overig naar **Stelpost**. Bij materiaal en bij een regel zonder soort gaat hij naar **Materiaal**.
- Bij een onderaannemer gaat het hele bedrag naar **Onderaann.**

Welke soort een regel heeft, zie je in de kolom **Soort**. Die zet je aan of uit met **Begroting › Weergave › Soort**; hij werkt in UI-1, UI-2 en Simple. Dubbelklik op de cel om een andere soort te kiezen. Een dubbelklik op de rekenregel in een van de kolommen hierboven kan ook: **Loon** maakt er arbeid van, **Materiaal** materiaal, **Materieel** materieel, **Stelpost** overig en **Onderaann.** onderaannemer.

## Kosten e/d

Op een rekenregel is **Kosten e/d** de prijs plus het loon per eenheid. Heeft de regel een norm en geen loon, dan is het alleen de prijs, en is Aantal × Kosten e/d niet het bedrag: de regel rekent Aantal × norm ÷ capaciteit × prijs. Het bedrag staat bij **Subtotaal**.

## Uren

| Rekenregel | Uren |
|---|---|
| met norm en een tariefgroep (welke soort ook; de groep geeft het loon) | Aantal × norm ÷ capaciteit |
| met norm, zonder tariefgroep, soort arbeid | Aantal × norm ÷ capaciteit |
| zonder norm, eenheid uur, soort arbeid (of een tariefgroep en geen soort) | het aantal |
| alle andere regels (materiaal, materieel, onderaanneming of overig zonder groep; een norm zonder soort en zonder groep, zoals kg per m² uit UI-1; arbeid in m² zonder norm) | leeg |
| post en de regel **+** | som van de uren eronder, binnen de actieve variant |

Op een rekenregel of post typ je geen uren: je verandert **Aantal** of **Norm**. Op de regel **+** van een hoofdstuk kun je wel uren typen. De normen van de regels eronder schalen dan naar rato mee. Uren die zonder norm zijn ingevuld, blijven staan; een totaal dat lager is dan die vaste uren, wordt genegeerd. **Uren & opslagen** telt met dezelfde regel.

## Waarom is mijn getal zo?

- **Uren op een post zijn niet het aantal van de post.** Een post van 28 m² met 6 arbeidsuren eronder toont 6 bij Uren; de 28 staat bij Aantal.
- **Een norm typen in UI-2** op een regel zonder soort en zonder tariefgroep maakt er arbeid van. Het bedrag verandert niet, het staat dan onder Loon.
- **Eenheid uur op een lege rekenregel** maakt er arbeid van met tariefgroep A en norm 1. De regel rekent dan met het tarief van groep A.
- **Σ bij Aantal.** Het aantal van de post komt uit zijn [meetregels](help:measurement); de uren komen uit de rekenregels.
