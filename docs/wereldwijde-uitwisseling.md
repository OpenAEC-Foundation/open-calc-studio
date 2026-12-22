# Internationale bestandsuitwisseling

Open Calc Studio leest momenteel native projecten, Nederlandse CUF/RAW/IBIS,
Spaanse BC3, Oostenrijkse ÖNORM A 2063, Italiaanse XPWE, Tsjechische XC4 en een
afgebakend deel van Duitse GAEB DA XML. CSV/Excel kan via kolomtoewijzing worden geïmporteerd. PDF en IFC zijn
bronnen voor metingen en hoeveelheden; zij zijn niet automatisch een volledige
begroting met bewerkbare prijsopbouw.

## GAEB DA XML

Importeer een `.x83`-bestek via **Importeren → GAEB DA XML**. De import leest
hoofdstukken, posten, omschrijving, eenheid, hoeveelheid en eventueel
eenheidsprijs. Een `.x84` is meestal slechts een aanbieding met prijzen:
importeer eerst het bijbehorende X83-bestek en kies daarna **GAEB-aanbieding
(.x84)** om de prijzen op exact overeenkomende positienummers toe te passen.
Ontbrekende of dubbele positienummers veroorzaken een fout voordat iets wijzigt.
Bewaar het oorspronkelijke GAEB-bestand: bijlagen, alternatieven en sommige
vrije tekstvelden worden niet volledig meegenomen. De importer is niet
BVBS-gecertificeerd.

### Eigen aanbieding: X84-export (#197)

Een geïmporteerde X83 gaat mee in het `.ifcx`-bestand (`schedule.gaebSource` in het projectmodel).
**Exporteren → GAEB-aanbieding (.x84)** schrijft daarop een geprijsde aanbieding
(fase 84):

| Wat | Hoe |
| --- | --- |
| Structuur, OZ (`RNoPart`, `RNoIndex`), ID's, volgorde, `BoQBkdn`, valuta | Ongewijzigd uit de X83 |
| Versie en namespace | Zoals de X83: 3.1 (`200407`), 3.2 of 3.3 (`DA84/3.x`) |
| Eenheidsprijs (`UP`), bedrag (`IT`) | Uit de begroting; de staart zonder btw (AK, W&R, afronding) naar rato erin |
| Hoeveelheid (`Qty`) | Alleen bij een freie Menge (`QtyTBD`), uit de begroting; anders telt de X83-hoeveelheid |
| Teksten, eenheden, kenmerken | Niet in de X84 (volgens "Regeln für DA84") |
| Alternatieven (`ALNSerNo` ≠ 0), Bedarfspositionen ohne GB, vervallen posten (`NotAppl`) | Wel een prijs, niet in de totalen |
| Toeslagposten (`MarkupItem`) | Grondslag (`ITMarkup`) volgens `MarkupType`; geen toeslagsatz |
| Totalen | Per `BoQCtgy` en in `BoQInfo` (`Totals/Total`, netto) |
| Inschrijver (`CTR`) | Uit je bedrijfsgegevens (Voorkeuren of Projectgegevens); bij de export bevestigd of aangevuld |

Grenzen: geen kortingen, geen toeslagsatz, geen percelen (`LotGrp` wordt
geweigerd), geen bijlagen of bieterteksten. Een begroting met een andere valuta
dan de X83 wordt geweigerd. Een begroting die vóór #197 is geïmporteerd heeft
geen X83 in zich: de export vraagt dan om het bestand en koppelt op positienummer.

Controle: `src/test/gaebX84Export.test.ts` (eigen schema-geldig X83 3.3 met
meerdere niveaus en bijzondere posten, en round-trip X83 → X84 → prijsovername)
en `python scripts/validate-gaeb.py BESTAND --xsd-dir MAP` tegen de officiële
XSD's (niet in de repo; met `GAEB_XSD_DIR` draait de schematest mee). Uitvoer is
geldig bevonden tegen de X84-schema's 3.2 en 3.3, en tegen 3.1 met het officiële
GAEB-voorbeeld 2008-001; de bedragen kwamen overeen met de X84 van dat voorbeeld,
op kortingen en toeslagsätze na.

De MCP-server biedt dezelfde volgorde via `open_budget` en `apply_gaeb_x84`, en
`export_gaeb_x84` voor de eigen aanbieding. Gebruik `save_budget` met een nieuw
`.ifcx`-pad om het resultaat als complete begroting te bewaren.
`export_exchange_file` biedt BC3, ONLV, CUF, TRADXML en RSX aan.

## Grenzen van de koppelingen

De Nederlandse CUF/RAW, Spaanse BC3 en Oostenrijkse ONLV-formaten worden door
de app geïmporteerd en geëxporteerd. Een praktisch uitwisselproces vraagt nog
steeds om testbestanden van de ontvangende software; het eigen round-trip-testen
bewijst geen leverancierscertificering. XPWE en XC4 worden in de app
geïmporteerd en terug naar het ingebedde bronbestand geëxporteerd (zie
[begrotingsconverters](begroting-converters.md)); via MCP kan dat nog niet.
SIA 451/CRBX, Italiaanse DCF en Amerikaanse OST/OSP zijn nog niet geïmplementeerd. Hun semantiek en eventuele
licenties moeten worden vastgesteld voordat er een betrouwbare converter kan
worden uitgebracht.

Bronnen: [GAEB versies en schema's](https://www.gaeb.de/de/service/downloads/gaeb-datenaustausch/),
[BVBS proefbestanden en certificering](https://www.bvbs.de/en/zertifizierungen/),
[FIEBDC/BC3](https://www.fiebdc.es/format-fiebdc/),
[ÖNORM A 2063](https://www.abk.at/support),
[SIA 451/CRBX](https://www.crb.ch/de/aktuelles/einheitlicher-datenaustausch-damit-wir-uns-besser-verstehen).
