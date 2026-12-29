---
title: Van planning naar calculatie
section: files
order: 25
keywords: Open Planner Studio, Planner, planning, taken, fasen, mijlpalen, uren, duur, werkdagen, middelen, ploeg, tarief, IFC, CSV
---

Heb je een planning gemaakt in Open Planner Studio, dan open je die hier als begroting. De fasen en taken worden de opbouw van je begroting, en de mensen en middelen die op een taak staan worden regels met uren en tarief.

## Een planning openen

1. Sla de planning in Open Planner Studio op. Dat geeft een .ifc-bestand.
2. Kies hier **Bestand › Openen** en kies dat bestand. **Bestand › Importeren › Uit IFC-bestand** werkt ook.
3. Lees het venster **Importmeldingen**: daar staat wat er is ingelezen en wat niet.

De planning opent als nieuwe begroting, met de opslagregels op 0% en de btw van je land. Een begroting die je open had, blijft zoals hij is.

## Wat er van de planning overkomt

| In de planning | In de begroting |
| --- | --- |
| Fase | Hoofdstuk, met dezelfde nummering |
| Taak | Begrotingspost met hoeveelheid 1 post |
| Mijlpaal | Tekstregel "Mijlpaal: …" met de datum |
| Mensen, ploeg, onderaannemer, materieel | Regel met uren × tarief |
| Materiaal | Regel met hoeveelheid per dag × werkdagen |
| Vast bedrag | Regel met dat bedrag |

De uren rekent Calc zoals de planner: aantal per dag × werkdagen × uren per werkdag uit de kalender van de planning. Twee mensen op een taak van 5 werkdagen van 8 uur geven dus 80 uur, niet 5 × 24. Hoe een regel is uitgerekend, en de duur en datums van de taak, zie je bij **Notities** in het paneel **Eigenschappen**.

Het tarief staat op de regel zelf. Heeft iemand in de planning geen tarief, dan is het bedrag van die regel 0 tot je een prijs invult. Een taak zonder toegewezen mensen of middelen blijft een lege post.

## Wat je zelf nog doet

Een planning zegt hoe lang iets duurt, niet hoeveel je maakt. Vul daarom zelf aan:

- de hoeveelheden van het werk, zoals m² of m³;
- materiaalprijzen;
- de percentages van de opslagen, bij [Uren en opslagen](help:hours-and-markups). Ze staan op 0%, zodat het totaal exclusief btw gelijk is aan dat van de planning. Kijk daar ook of de btw klopt.

Relaties tussen taken, kalenders, voorwaarden, baselines en voortgang komen niet over. Heeft de planning al voortgang, dan zijn de uren de geplande uren van de hele taak.

## Alleen een CSV

Een CSV-export uit Open Planner Studio kun je inlezen met **Bestand › Importeren › Excel / CSV**. Calc herkent het bestand en slaat het koppelen van kolommen over. Een CSV heeft alleen de taken, zonder mensen, uren of tarieven; open daarom liever het .ifc-bestand.
