---
title: Meetregels
section: estimate
order: 50
keywords: afmetingen, maten, hoeveelheden uittrekken, hoeveelheid, lengte, breedte, hoogte, aantal, som, aftrek, afmetingenstaat, decimalen, afronden, vorm, formule
---

Met meetregels laat je zien hoe je aan de hoeveelheid van een post komt: een regel per wand, vloer of sparing, met de maten erbij. De hoeveelheid van de post wordt de som van de regels, en de regels kun je als afmetingenstaat bij de begroting afdrukken.

## Meetregels toevoegen

Meetregels horen bij een begrotingspost of een bewakingspost. Je hebt ze in de weergaven **UI-1**, **UI-2** en **Simple**.

1. Klik op de post, of op een rekenregel eronder.
2. Klik op het tabblad **Begroting** op **Meetregel**. Je kunt ook met de rechtermuisknop op de post klikken en **Meetregels toevoegen** kiezen.
3. Onder de post verschijnt een tabelletje. Had de post al een hoeveelheid, dan wordt die het aantal van de eerste regel, zodat de som niet verspringt.
4. Vul **Omschrijving**, **Aant.**, **Lengte**, **Breedte** en **Hoogte** in.
5. Klik op **+ Regel** voor de volgende regel.

## Hoe een regel rekent

- Een regel vermenigvuldigt de vakken die je hebt ingevuld. Lege vakken tellen niet mee. Een regel met alleen een omschrijving telt als 0, dus die kun je als opmerking gebruiken.
- Een regel met één ingevuld vak telt dat getal zoals je het typte.
- Typ een negatief getal voor een aftrek, zoals een kozijnsparing in een wand.
- De **Som** van alle regels wordt de hoeveelheid van de post.
- Onder **Vorm** kies je een driehoek, cirkel, cilinder en andere vormen. Elke vorm telt maal het aantal; bij ronde vormen vul je de diameter in bij **Lengte**.
- Typ een regelformule zoals `=a*b*c/2` in de omschrijving: a is het aantal, b de lengte, c de breedte en d de hoogte.
- Typ `=` in een vak en klik op een vak van deze of een andere post om ernaar te verwijzen.

Je kunt een blok uit Excel in de regels plakken: de kolommen worden gelezen als omschrijving, aantal, lengte, breedte en hoogte.

Verander je de hoeveelheid van de post met de hand, dan zie je een waarschuwing dat die afwijkt van de som van de regels. Klik op **Totaal overnemen** om de som weer te gebruiken.

## Decimalen

Uitkomsten van meetregels en de som worden standaard op 3 decimalen afgerond. Wil je dat anders, ga dan naar **Begroting › Projectgegevens** en open de kaart **Afmetingenstaat**. Wat je zelf typt, blijft zoals het is. De instelling geldt ook voor de afdruk en voor BC3-bestanden.

## De afmetingenstaat

Om de regels als bijlage bij de begroting af te drukken, kies je op het tabblad **Rapportage** voor **Afmetingenstaat**. Zie [Rapporten](help:reports).

Zie het [voorbeeld van een wand](help:measurement-example) om hoeveelheden en kosten stap voor stap te volgen.
