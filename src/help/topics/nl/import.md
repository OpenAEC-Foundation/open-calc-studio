---
title: Bestanden importeren
section: files
order: 20
keywords: bestand openen, inlezen, omzetten, excel, csv, cuf, stabu, ibis, raw, crow, bc3, gaeb, onorm, xpwe, ifc, prijslijst, kolommen koppelen, meldingen, groot bestand
---

Met **Bestand › Importeren** lees je een begroting, bestek of prijslijst in die in een ander programma is gemaakt. Je eigen begrotingen open je met **Bestand › Openen**.

## De groepen in het importpaneel

Het paneel is in groepen verdeeld, en de groep bepaalt wat er met het bestand gebeurt.

**Nieuwe begroting** opent het bestand als nieuwe begroting. De begroting die je open hebt, blijft zoals hij is.

| Keuze | Gebruik je voor |
| --- | --- |
| **Uit IFC-bestand** | Een begroting in een IFC-bestand met IfcCostSchedule (.ifc, .ifcx), of een planning uit Open Planner Studio (.ifc); zie [Van planning naar calculatie](help:planner-transfer) |
| **CUF-XML** | Het Nederlandse uitwisselformaat voor calculaties (.cuf, .xml) |
| **Excel / CSV** | Elke tabel: je koppelt zelf de kolommen (.xlsx, .csv) |
| **STABU-bestek** en **STABU SUFX** | Een STABU-bestek als skeletbegroting (.s01, .sufx) |
| **IBIS-TRAD XML** | Het IBIS Trad-uitwisselformaat (.xml) |
| **RAW RSX (CROW GWW)** en **RAW RSU (legacy)** | RAW-bestekken voor de grond-, weg- en waterbouw (.rsx, .rsu) |
| **FIEBDC-3 (.bc3)** | Spaanse begrotingen |
| **ÖNORM A 2063 (.onlv, .onlb)** | Oostenrijkse bestekken en catalogi met standaardteksten |
| **GAEB DA XML (.x83)** | Duitse bestekken |
| **XPWE / XC4** | Italiaanse en Tsjechische begrotingen; het bronbestand blijft bewaard, zodat je ernaar terug kunt exporteren |

**In de open begroting** voegt toe aan de begroting die je open hebt. **GAEB-aanbieding (.x84)** zet biedprijzen in het geopende X83-bestek, dus open dat eerst. Een geïmporteerde X83 blijft in je begrotingsbestand; die heb je nodig voor je eigen aanbieding, zie [Bestanden exporteren](help:export).

**Hoeveelheden bijwerken (Excel / CSV)** neemt nieuwe hoeveelheden over voor posten die je al hebt; zie **Nieuwe hoeveelheden voor een begroting** hieronder.

**Prijsbibliotheek** bewaart een prijslijst op deze computer voor elke begroting, zonder een begroting te maken: **Prijslijst (Excel / CSV / JSON / BC3)**, **Prijslijst (ZSX)** en **Prijscatalogus (BMEcat/DICO)**. Zie [Prijsbibliotheken](help:price-libraries).

Onder **Overig** leest **Normen (NSX)** een normenbestand in en meldt hoeveel normen erin staan; de normen worden nog niet bewaard.

## De kolommen van een tabel koppelen

Bij **Excel / CSV** toont het venster **Kolommen koppelen** de eerste regels van het bestand. Kies boven elke kolom bij welk begrotingsveld hij hoort, zoals **Code**, **Omschrijving**, **Eenheid**, **Hoeveelheid** of **Eenheidsprijs**. Kolommen op **— negeren —** worden overgeslagen. Een kolom **Omschrijving** is verplicht.

Het venster meldt ook hoeveel getallen uitkomsten van Excel-formules zijn (overgenomen zoals Excel ze het laatst heeft opgeslagen, niet herberekend) en hoeveel cellen geen bruikbare waarde hebben (die komen leeg binnen).

Calc herkent eenheden in het Nederlands, Frans, Spaans, Duits en Engels. Een eenheid die Calc niet kent, zoals kWc, blijft staan zoals in het bestand en staat in **Importmeldingen**. De eenheid **u** is een uur in een Nederlandse tabel en een stuk in een Franse of Spaanse; is dat aan de tabel niet te zien, dan zegt een melding hoe hij is gelezen.

Lijkt de tabel op een prijslijst, met codes en prijzen maar zonder hoeveelheden, dan biedt het venster **Importeer als prijsbibliotheek** aan.

Heeft een Excel-bestand meer bladen met een tabel, kies dan het **Blad** boven de kolommen; er wordt één blad tegelijk geïmporteerd. Regels met alleen een totaal worden overgeslagen.

## Opslagen en btw na het importeren

Veel bestanden bevatten alleen kosten, geen opslagen of btw. Calc zet die regels er dan zelf bij en zegt dat in **Importmeldingen**:

- **Opslagen** op 0%, zodat het totaal exclusief btw gelijk blijft aan het bestand. Vul je percentages in bij [Uren en opslagen](help:hours-and-markups).
- **Btw** van het land van het bestand, bijvoorbeeld Duitsland bij GAEB en Oostenrijk bij ÖNORM; anders van jouw land. Zitten de prijzen al inclusief btw, zet het percentage dan op 0. Voor een land zonder bekend standaardtarief, zoals de Verenigde Staten, staat de btw op 0%.
- **Afronding**, die niets doet tot je een stap kiest.

Staan er wel opslagen of btw in het bestand, dan blijven die zoals ze zijn. Ook de valuta van het bestand blijft staan. Een eigen begroting waaruit je de opslagen hebt weggehaald, opent zonder opslagen.

## Importmeldingen

Kon iets niet precies worden ingelezen, dan zie je in het venster **Importmeldingen** wat er is gebeurd, bijvoorbeeld centverschillen door afronding in een BC3-bestand, of delen van het bestand die niet konden worden overgenomen. Lees ze voordat je verdergaat: de begroting is ingelezen, maar deze punten moet je nalopen. **Kopiëren** zet de lijst op het klembord.

## Nieuwe hoeveelheden voor een begroting

Krijg je uit een tekenprogramma of van een collega een lijst met nieuwe hoeveelheden, kies dan **Hoeveelheden bijwerken (Excel / CSV)**. Koppel de kolommen **Code** en **Hoeveelheid**. Posten worden alleen op code gezocht; de volgorde van de rijen maakt niet uit.

Daarna toont een venster elke wijziging met de oude en de nieuwe hoeveelheid, en het totaal ervoor en erna. Er verandert niets tot je op **Toepassen** klikt, en één keer ongedaan maken draait alles terug.

- Alleen de hoeveelheid verandert. Prijzen, omschrijvingen en opslagen blijven staan. Regels onder een post die dezelfde hoeveelheid hadden als de post gaan mee.
- Een code die meer dan eens voorkomt, een andere eenheid of een rij zonder hoeveelheid wordt getoond en blijft ongemoeid. Een 0 in het bestand is een hoeveelheid en wordt overgenomen.
- Posten die niet in het bestand staan blijven zoals ze zijn, en rijen die niet in de begroting staan worden niet toegevoegd.
- Een post waarvan de hoeveelheid uit meetregels of een koppeling komt, blijft ongemoeid.

## Heel grote bestanden

Een Excel- of CSV-bestand mag hoogstens 64 MB groot zijn, met hoogstens 100.000 rijen, 1.024 kolommen en twee miljoen cellen, en het inlezen mag hoogstens 30 seconden duren. Is het bestand groter, dan krijg je een melding en wordt er niets ingelezen. Splits het bestand, of haal bladen en kolommen weg die je niet nodig hebt.
