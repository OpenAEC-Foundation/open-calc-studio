---
title: Varianten
section: estimate
order: 60
keywords: opties, alternatieven, branch, optieset, scenario, keuze, aanbouw, meerwerk, begrotingsvarianten
---

Met varianten zet je alternatieven naast elkaar in één begroting, bijvoorbeeld een versie met en zonder aanbouw, of optie A en optie B voor een gevel. Je kiest welke variant je bekijkt, en de totalen en rapporten volgen die keuze.

## Hoe varianten werken

Elke regel hoort bij een variant. Regels die niet bij een bepaalde variant horen, vallen onder **main**, de basis van de begroting. Varianten vormen een boom: een variant kan zelf weer sub-varianten hebben. Kies je een variant, dan zie je de regels van **main**, van de gekozen variant en van de varianten daarboven in de boom. Regels van de andere varianten vallen weg.

## Varianten aanzetten

1. Klik op het tabblad **Begroting**, in de groep **Project**, op **Varianten**.
2. In de begroting verschijnt een kolom **Variant** met de variant van elke regel.
3. De variantenboom staat onder **Begrotingsvarianten** in het paneel **Eigenschappen** rechts.

Klik nog eens op **Varianten** om ze weer uit te zetten.

## Varianten maken

- Klik in het paneel **Eigenschappen** op **+** naast een variant om een sub-variant toe te voegen, typ de naam en druk op `Enter`.
- Dubbelklik op een naam om die te wijzigen. Met **✕** verwijder je een variant met al zijn sub-varianten.
- **Optieset** op het tabblad **Begroting** maakt in één klik een groep met twee opties, die je daarna een eigen naam geeft.
- **Opnemen** naast een optie maakt die optie definitief: haar rijen gaan naar **main**, en de andere opties van dezelfde set verdwijnen met hun rijen. Bij een optieset zelf staat de knop niet; daar kies je eerst één optie. Ongedaan maken kan met `Ctrl+Z`.

## Een variant kiezen

Kies onderin het venster, in de statusbalk, een variant bij **Variant:**. Bij een sub-variant staat ervoor waar hij bij hoort, bijvoorbeeld **Optieset 1 › Optie A**. Kies **(alle)** om weer alle regels te zien.

## Wat de gekozen variant volgt

- De begroting toont alleen de regels van de gekozen variant, en de totalen tellen alleen die regels, ook het totaal in de statusbalk.
- Rapporten, afdrukken en PDF's volgen de gekozen variant.
- Bij het beoordelen van prijsupdates staan regels van een andere variant op **Andere variant** en blijven ze ongewijzigd.

> Met **(alle)** gekozen tellen alle regels mee, ook die van varianten die elkaar uitsluiten. Kies een variant voordat je een rapport afdrukt of verstuurt.

## Regels aan een variant toewijzen

Schakel varianten in via **Begroting → Varianten** en maak in de variantenboom
je opties aan. Selecteer de gewenste rij(en), klik rechts en kies bij
**Toewijzen aan variant (inclusief onderliggende rijen)** een bestaande variant.
Ook ingeklapte onderliggende rijen gaan mee. Gebruik Ongedaan maken om de hele
zet terug te draaien. Kies de actieve variant in de statusbalk en controleer de
posten en het totaal voordat je exporteert.

De hoofdvariant `main` blijft gemeenschappelijk; een gekozen variant bevat ook
zijn voorouders. Een doelvariant waarin de bovenliggende rij ontbreekt is
uitgeschakeld: selecteer dan ook die bovenliggende rij. Toewijzen verplaatst de
bestaande rijen en maakt geen extra kopieën voor andere varianten.
