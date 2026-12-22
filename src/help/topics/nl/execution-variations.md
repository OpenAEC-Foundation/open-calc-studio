---
title: Meer- en minderwerk bijhouden in Uitvoering
section: estimate
order: 85
keywords: meerwerk, minderwerk, meer- en minderwerk, opdracht, wijziging, wijzigingsopdracht, akkoord, akkoord opdrachtgever, aanneemsom na wijzigingen, contractbegroting, afwijking, termijnstaat
---

Tijdens de bouw komt er werk bij of gaat er werk af. In **Uitvoering** leg je dat vast als meer- en minderwerk. Alleen wat de opdrachtgever akkoord gaf, telt mee in de termijnstaat.

## Meer- of minderwerk toevoegen

1. Open **Uitvoering** en klik op een termijn. Is er nog geen, klik dan op **Nieuwe termijn**.
2. Klik in het paneel **Termijnstaat** rechts op de kop **Meer- en minderwerk** als dat deel dicht is.
3. Klik op **Meerwerk** als er werk bij komt, of op **Minderwerk** als er werk vervalt. Er komt een regel bij, met de gegevens eronder.
4. Typ een omschrijving.
5. Kies onder **Werk in begroting** om welk werk het gaat, of laat **geen, bedrag in één keer** staan en typ het bedrag.
6. Vink de regel aan zodra de opdrachtgever akkoord is. Pas dan telt het mee.

Met het pijltje voor een regel klap je de gegevens open of dicht. Daar pas je ook het nummer en de soort aan, en zie je bij **Telt mee** of en vanaf wanneer het meetelt. **Meer-/minderwerk verwijderen** staat er ook; is er al akkoord, dan vraagt het programma het eerst.

Bij het aanvinken vult het programma vandaag in als datum. Was het akkoord eerder, verander dan de datum bij **Akkoord opdrachtgever**.

Kies je werk uit de begroting, dan stelt het programma het bedrag voor. Met het akkoord ligt dat bedrag vast. Is er een andere prijs afgesproken, typ die dan in het bedrag. Haal je het vinkje weer weg, dan komt het voorgestelde bedrag weer los; een prijs die je zelf typte blijft staan.

### Meerwerk: zet het in een eigen hoofdstuk

Staat het meerwerk ook in de begroting? Zet het daar in een eigen hoofdstuk en kies dat hoofdstuk, anders telt het dubbel. De voortgang vul je in de termijnen in zoals bij elk ander werk. Heeft het hoofdstuk geen prijzen, dan telt het afgesproken bedrag in één keer mee.

Zolang er geen termijn is vastgezet, weet het programma nog niet wat contractwerk is. Het vraagt dan bij elk hoofdstuk dat je kiest of het meerwerk is. Staat er alleen meerwerk in, bevestig dan met OK. Is de eerste termijn vastgezet, dan staan de hoofdstukken die **Nieuw sinds het contract** zijn bovenaan in de lijst, en vraagt het programma het alleen nog bij **Contractwerk**: dat telt als meerwerk boven op de aanneemsom.

### Minderwerk: wijs het werk aan dat vervalt

Kies bij minderwerk de post of het hoofdstuk dat vervalt. Na akkoord gaat dat werk er precies één keer af, wat je daarna ook met de post doet: laten staan, verkleinen of verwijderen. Een bedrag bij minderwerk is altijd een aftrek, met of zonder minteken.

Was een deel van het werk al gedaan? Vul dat in de termijn in **vóórdat** je het akkoord aanvinkt. Dan gaat er alleen af wat nog niet gedaan was.

Blijft er na de aftrek werk over, dan heet het **deels vervallen**. De rest wordt betaald naar de voortgang, en die kun je blijven invullen. Is alles **vervallen**, dan kun je er niets meer op invullen.

## Wat je in de termijn ziet

- Achter de naam van een hoofdstuk of post staat bij welk meer- of minderwerk het hoort, bijvoorbeeld **MW-01 · akkoord**. Meerwerk zonder akkoord is grijs: **nog geen akkoord, telt niet mee**.
- Bij minderwerk staat **vervalt na akkoord**, en daarna **vervallen** of **deels vervallen**.
- In het paneel staat op elke regel met akkoord vanaf welke termijn hij meetelt. Wat nog geen akkoord heeft, staat opgeteld onder de lijst.
- Onder **Berekening** in het paneel staan twee regels extra: **Meer- en minderwerk, akkoord** en **Aanneemsom na wijzigingen**.

## Wat de termijnstaat doet

| Met akkoord | Wat er in de termijn telt |
| --- | --- |
| Meerwerk met een hoofdstuk | Het vaste bedrag, naar de voortgang van het hoofdstuk |
| Minderwerk met werk dat vervalt | Alleen wat overblijft, naar de voortgang; is de post verwijderd, dan in één keer |
| Bedrag in één keer | Het hele bedrag |

Het telt mee vanaf de termijn waarin de datum van akkoord valt; de laatste dag van de periode hoort daar nog bij. Een termijn zonder periode neemt alles mee wat akkoord is. Valt de datum na de termijn die je open hebt, dan staat er **Akkoord na deze termijn, telt later mee**.

Het voorschot wordt verrekend in de pas met het contractwerk, zonder het werk dat vervalt; meerwerk verandert daar niets aan. Zie [Termijnstaat: wat de opdrachtgever voor een termijn betaalt](help:execution-certificate).

Betaalt de opdrachtgever in mijlpalen, dan komt meer- en minderwerk met akkoord daar bovenop of gaat het eraf: meerwerk met een hoofdstuk naar de voortgang, al het andere in één keer. Is de aftrek voor vervallen werk groter dan wat de termijn oplevert, dan gaat de rest van de volgende termijn af.

## Afwijkingen van het contract

Bij het vastzetten van de eerste termijn bewaart het programma de begroting van dat moment: alle posten met hun hoeveelheid en prijs. Wijkt de begroting daar later van af zonder dat er meer- of minderwerk bij hoort, dan staat er een melding boven de tabel. Met de knop **Meer- en minderwerk** erachter ga je naar dat deel van het paneel.

Klik daar op de regel met het aantal posten om ze te zien: een nieuwe post, een andere hoeveelheid, een andere prijs, of een post die niet meer in de begroting staat. Daar staat ook op welke dag de contractbegroting bewaard is.

Een ingevulde aanneemsom verandert daar niet door: die verdeelt zich over de posten die er nu staan. Is er meer- of minderwerk afgesproken, voeg het dan toe.

Is er geen aanneemsom ingevuld, dan rekent het programma met het totaal van de begroting zonder de hoofdstukken van meerwerk.

## Vastgezette termijnen

Een vastgezette termijn rekent met het meer- en minderwerk zoals het die dag stond, en toont alleen wat erin meetelt. Wat je later toevoegt of wijzigt, telt pas vanaf de eerste open termijn. Zie [Een termijn vastzetten in Uitvoering](help:execution-lock).
