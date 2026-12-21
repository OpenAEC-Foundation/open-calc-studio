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
| **Hst** | Code van het hoofdstuk bovenaan | hoofdstuk. Typ je op een paragraafrij in Hst, dan verandert de code van de paragraaf |
| **Paragraaf** | Code van de paragraaf | — |
| **Prijs** | Prijs per eenheid; op een post de eigen prijs. Op een regel met uurloon en zonder eigen prijs is de prijs het uurloon: typ je hier een bedrag, dan wordt dat het eigen uurloon | rekenregel, post |
| **Per eenheid** | De norm: uren of verbruik per eenheid (bijv. 0,5 u/m²). Heeft de regel een capaciteit uit UI-1, dan staat hier norm ÷ capaciteit. Is het leeg op een arbeidsregel in m² (of een andere eenheid dan uur) met een uurloon, dan telt het uurloon nog niet mee: vul de uren per eenheid in. Arbeid in uren met een uurloon krijgt vanzelf 1; stond er al een prijs, dan vraagt de app eerst of die mag vervallen | rekenregel |
| **Uren** | Arbeidsuren, zie hieronder | regel **+** |
| **Uurloon** | Groep A, B of C (de cel toont ook het bedrag, bijv. C · 82), een eigen bedrag per uur, of leeg; groepstarieven in [Uren en opslagen](help:hours-and-markups) | rekenregel |
| **Loon** t/m **Onderaann.** | Het bedrag, verdeeld naar soort | — |
| **Kosten e/d** | Bedrag ÷ aantal, voor regel en post | — |
| **Subtotaal** | Regel: het bedrag. Begrotingspost: bedrag ÷ aantal. Bewakingspost: som van de regels. **+**: som van Loon t/m Onderaann. | — |
| **Totaal** | Post: het bedrag. **+**: het bedrag van het hoofdstuk. Leeg op een rekenregel | — |

## Loon, Materiaal, Materieel, Stelpost en Onderaann.

Elke rekenregel verdeelt zijn bedrag over deze kolommen:

- **Loon** is Aantal × loon per eenheid. Bij soort **Arbeid** staat ook de prijs in Loon.
- Bij soort **Materieel** gaat de prijs naar Materieel, bij **Stelpost** naar Stelpost. Bij **Materiaal** en bij een regel zonder soort gaat hij naar Materiaal.
- Bij soort **Onderaannemer** gaat het hele bedrag naar Onderaann.

De soort kies je in de kolom **Soort**, zie [Kolommen en berekeningen](help:columns). Een dubbelklik op een rekenregel in een van deze kolommen kan ook: **Loon** maakt er Arbeid van, **Materiaal** Materiaal, **Materieel** Materieel, **Stelpost** Stelpost en **Onderaann.** Onderaannemer.

## Kosten e/d

Op een rekenregel is **Kosten e/d** de prijs plus het loon per eenheid. Heeft de regel een norm en geen loon, dan is het norm ÷ capaciteit × prijs. Aantal × Kosten e/d is altijd het bedrag bij **Subtotaal**.

## Uren

| Rekenregel | Uren |
|---|---|
| met norm en een tariefgroep (welke soort ook; de groep geeft het loon) | Aantal × norm ÷ capaciteit |
| met norm, zonder tariefgroep, soort **Arbeid** | Aantal × norm ÷ capaciteit |
| zonder norm, eenheid uur, soort **Arbeid** (of een tariefgroep en geen soort) | het aantal |
| alle andere regels (Materiaal, Materieel, Onderaannemer of Stelpost zonder groep; een norm zonder soort en zonder groep, zoals kg per m² uit UI-1; Arbeid in m² zonder norm) | leeg |
| post en de regel **+** | som van de uren eronder, binnen de actieve variant |

Op een rekenregel of post typ je geen uren: je verandert **Aantal** of **Per eenheid**. Op de regel **+** van een hoofdstuk typ je wel uren; de normen eronder schalen dan naar rato mee. Hoe dat werkt, staat bij [Uren en opslagen](help:hours-and-markups).

## Waarom is mijn getal zo?

- **Uren op een post zijn niet het aantal van de post.** Een post van 28 m² met 6 arbeidsuren eronder toont 6 bij Uren; de 28 staat bij Aantal.
- **Per eenheid typen in UI-2** op een regel zonder soort en zonder tariefgroep maakt er Arbeid van; het bedrag staat dan onder Loon. Heeft de regel een prijs, dan rekent hij Aantal × norm × prijs.
- **Eenheid uur maakt een regel niet vanzelf Arbeid.** Huur je materieel in uren, kies dan soort **Materieel**. Kies je **Arbeid** op een regel in uren zonder prijs en zonder norm, dan krijgt hij tariefgroep A en norm 1 en rekent hij met het tarief van groep A.
- **Per eenheid is anders dan de norm in UI-1.** UI-1 heeft naast de norm een kolom Prod.cap.; de regel rekent met norm ÷ capaciteit. UI-2 heeft die kolom niet en toont daarom de uitkomst: norm 1 en capaciteit 10 is 0,1 per eenheid. Typ je in UI-2 een nieuw getal op zo'n regel, dan vraagt hij eerst of de capaciteit weg mag.
- **Σ bij Aantal.** Het aantal van de post komt uit zijn [meetregels](help:measurement); de uren komen uit de rekenregels.
