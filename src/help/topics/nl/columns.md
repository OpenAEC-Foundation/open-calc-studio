---
title: Kolommen en berekeningen
section: estimate
order: 15
keywords: kolom, kolommen, weergave, UI-1, simple, norm, productienorm, capaciteit, hoeveelheid, aantal, prijs/middel, eenheidsprijs, bedrag, loon per eenheid, tariefgroep, formule, berekening, klopt niet, nummer, code, STABU, NL-SfB
---

Lees deze pagina als je wilt weten hoe het bedrag van een regel ontstaat, of wat een kolom in **UI-1** of **Simple** betekent. **UI-2** en de uren staan in [Kolommen in UI-2 en uren](help:columns-ui2).

Een begroting heeft één set getallen. De weergaven **UI-1**, **UI-2** en **Simple** tonen die met andere kolommen. Je wisselt onder **Begroting › Weergave**. Een kolom verbergen doe je met de rechtermuisknop op de kolomkop.

## Rekenregel en post

Het loon per eenheid bepaalt hoe een rekenregel rekent:

| Rekenregel | Bedrag |
|---|---|
| zonder norm, of met loon per eenheid | Aantal × (prijs + loon per eenheid) |
| met norm, zonder loon | Aantal × norm ÷ capaciteit × prijs |

Met een norm en een tariefgroep is het loon per eenheid norm ÷ capaciteit × tarief van de groep. Zonder norm houdt een regel zijn eigen loon, ook als het groepstarief verandert. Dat loon komt uit een import, de voorbeeldbegroting of het veld **Loon per eenheid** in [Begeleid begroten](help:calculation-wizard). Een lege capaciteit telt als 1.

Een begrotingspost telt de bedragen van de regels eronder op. Zonder regels, of als die samen niets opleveren, rekent hij met zijn eigen prijs: Aantal × prijs. De eenheidsprijs van een post is bedrag ÷ aantal; een ander aantal op een post met regels verandert dus alleen de eenheidsprijs.

### Voorbeeld

In de voorbeeldbegroting heeft de post **Ontgraven bouwput** (92 m³) twee regels:

| Regel | Berekening | Bedrag |
|---|---|---|
| Graafmachine, materieel | 18 uur × € 80 | € 1.440,00 |
| Grondwerker, arbeid, groep B, zonder norm | 14 uur × € 60 eigen loon | € 840,00 |
| De post | € 1.440 + € 840 | € 2.280,00 |

De eenheidsprijs van de post is € 2.280 ÷ 92 = € 24,78 per m³. De grondwerker heeft geen norm en houdt dus zijn € 60, ook als groep B een ander tarief heeft.

## Kolommen in elke weergave

| Kolom | Wat je ziet | Bewerkbaar op |
|---|---|---|
| **ID** | Volgnummer van de rij | — |
| **Type** | Soort regel, afgekort (niet in Simple) | — |
| **Nr** | Nummer volgens de opbouw (01, 01.01); een hoofdstuk bovenaan toont zijn code. Dubbelklik om een STABU- of NL-SfB-code voor **Code** te kiezen | — |
| **Omschrijving** | De tekst van de regel | elke regel |
| **Aantal** | Getypt, uit meetregels (**Σ**) of uit een koppeling | rekenregel, post |
| **Eenheid** | m², uur, st enzovoort | rekenregel, post, tekstregel |
| **Soort** | Arbeid, Materiaal, Materieel, Onderaannemer of Stelpost: bepaalt in welke kolom het bedrag valt en of er uren zijn. Aan en uit met **Begroting › Weergave › Soort**. Eenheid uur maakt een regel niet vanzelf Arbeid | rekenregel |
| **Variant** | Alleen als [varianten](help:variants) aan staan | — |

## UI-1

UI-1 laat zien hoe een regel uit norm en capaciteit rekent.

| Kolom | Wat je ziet | Bewerkbaar op |
|---|---|---|
| **Code** | Eigen code, bijvoorbeeld uit een import | elke regel |
| **Prod.norm** | Norm per eenheid, bijvoorbeeld uren per m² | rekenregel |
| **Prod.cap.** | Capaciteit, de deler van de norm | rekenregel |
| **Hoeveelheid** | Regel: Aantal × norm ÷ capaciteit. Post: het aantal | post (wijzigt het aantal) |
| **Verrekenbaarheid** | V verrekenbaar, A aanbod, N niet verrekenbaar, F fictief | hoofdstuk |
| **Prijs/middel** | Prijs per eenheid middel; op een post de eigen prijs | rekenregel, post |
| **Eenheidsprijs** | Regel: het bedrag van de regel. Begrotingspost: bedrag ÷ aantal. Bewakingspost: som van de regels | — |
| **Bedrag** | Post en hoofdstuk: som van alles eronder; leeg op een rekenregel | — |

De knop **Hoeveelheid** onder **Begroting › Weergave** toont of verbergt de kolom Hoeveelheid.

## Simple

Simple heeft naast de gewone kolommen alleen **Code**, **Prijs**, **Eenheidsprijs** en **Totaal**, met dezelfde betekenis als hierboven. Ook de kolom **Soort** staat hier: kies **Arbeid**, dan telt het bedrag als loon en niet als materiaal. Een norm of loon zie je hier niet, maar een regel rekent er wel mee. Is Aantal × Prijs niet gelijk aan de Eenheidsprijs, kijk dan in UI-1 (norm en capaciteit) of UI-2 (loon).

De inschrijfstaat is geen weergave van het grid maar een rapport: **Rapportage › Inschrijfstaat**. Zie [Rapporten, afdrukken en PDF](help:reports).
