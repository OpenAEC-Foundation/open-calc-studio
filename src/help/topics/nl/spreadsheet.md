---
title: Rekenbladen en Excel-koppelingen
section: models
order: 25
keywords: spreadsheet, werkblad, subblad, rekenblad, cel, formule, excel, xlsx, hoeveelheid koppelen, hoeveelheid linken, excel bijwerken, nevenberekening
---

Soms heb je voor een hoeveelheid een nevenberekening nodig die niet in meetregels past: een wapeningsstaat, een mengverhouding, een telling uit een tabel. Daarvoor heeft de begroting eigen rekenbladen, en een hoeveelheid kun je koppelen aan een cel in zo'n blad of in een Excel-bestand.

## Rekenbladen in de begroting

De bladen worden met de begroting opgeslagen.

- Open ze met **Rekenbladen** in het menu links, of met **Nieuw blad** op het tabblad **Spreadsheet**.
- Elk blad heeft onderin een eigen tab. Klik op **+** om er een toe te voegen; klik met de rechtermuisknop op een tab om te **Hernoemen** of te **Verwijderen**.
- Een verwijderd blad haal je terug met `Ctrl+Z`. Regels die hun hoeveelheid uit dat blad haalden, houden het laatste getal; de vraag vooraf noemt ze.
- Typ waarden of formules in de cellen. Het tabblad **Spreadsheet** heeft knoppen voor vet, uitlijning, getalnotatie, decimalen en tekstgrootte.
- Met **Terug naar begroting** ga je terug naar de begroting.

## Een hoeveelheid aan een cel koppelen

1. Klik in de begroting met de rechtermuisknop op de post of regel waarvan je de hoeveelheid wilt koppelen.
2. Kies **🔗 Hoeveelheid linken (spreadsheet/PDF/IFC)...**.
3. Kies op het tabblad **Spreadsheet** van het venster het **Werkblad** en typ de **Celreferentie**, bijvoorbeeld A5.
4. Controleer de **Waarde** die je ziet en klik op **Link cel**.

De hoeveelheid neemt de waarde van de cel over, en in de hoeveelheidskolom verschijnt een koppelingsicoon. Verander je de cel later, dan verandert de hoeveelheid mee. Waar een hoeveelheid vandaan komt, lees je bij [Herkomst van een hoeveelheid](help:quantity-origin).

Om de koppeling weg te halen, klik je met de rechtermuisknop op de regel en kies je **Verwijder hoeveelheid-link**.

## Een hoeveelheid aan een Excel-bestand koppelen

1. Klik met de rechtermuisknop op de regel en kies **Link naar Excel...**.
2. Klik op **Bestand kiezen...** en kies een Excel-bestand (.xlsx, .xls, .ods of .csv).
3. Kies het werkblad, klik op de cel en klik op **Selecteren**.

De waarde van de cel wordt de hoeveelheid. Een cel met een Excel-fout, of een formule die nooit in Excel is berekend, heeft geen bruikbare waarde: open het bestand in Excel, sla het op en kies opnieuw.

Is het Excel-bestand veranderd, klik dan op het tabblad **Begroting** op **Update Excel** om alle gekoppelde cellen opnieuw in te lezen. Die knop verschijnt zodra de begroting een Excel-koppeling heeft, en het opnieuw inlezen werkt in de desktop-app.

> Meetregels en een gekoppelde hoeveelheid gaan niet samen: een koppeling haalt de meetregels van die post weg, nadat je dat hebt bevestigd.
