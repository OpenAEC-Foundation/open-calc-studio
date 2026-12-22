---
title: Termijnstaat: wat de opdrachtgever voor een termijn betaalt
section: estimate
order: 83
keywords: termijnstaat, termijnfactuur, factuur, termijn, inhouding, voorschot, btw, te betalen, waarde van het werk, afrekenen, betalingstermijn
---

Gebruik de termijnstaat als je een termijn factureert: één pagina die laat zien wat de opdrachtgever voor die termijn betaalt. De cijfers komen uit **Uitvoering** en uit de contractgegevens van het project.

## De termijnstaat maken

1. Vul de termijn in bij **Uitvoering**. Zie [Uitvoering: de stand van het werk per termijn](help:execution).
2. Klik in het paneel **Termijnstaat** rechts op **Termijnstaat openen**. Je vindt het rapport ook op het tabblad **Rapportage**, in de groep **Uitvoering** naast **Export**.
3. Een andere termijn kies je in de balk boven het rapport.
4. Klik op **PDF Export** of **Afdrukken**.

Het paneel staat in **Uitvoering** op de plek van **Eigenschappen** en rekent mee terwijl je de termijn invult. Bovenaan staat altijd wat er te betalen is. Daaronder kies je hoe de opdrachtgever betaalt en staan de onderdelen: **Mijlpalen** als er in vaste delen betaald wordt, **Meer- en minderwerk**, en **Berekening** met dezelfde regels als de termijnstaat. Klik op een kop om dat deel open of dicht te klappen; het programma onthoudt je keuze.

Met de dubbele pijl rechtsboven klap je het hele paneel in tot een balk aan de zijkant; klik op die balk om het weer te openen. Sleep de linkerrand om het breder of smaller te maken.

## Wat de regels betekenen

| Regel | Wat het is |
| --- | --- |
| **Aanneemsom excl. BTW** | De afgesproken som, of het totaal van de begroting als er geen is ingevuld |
| **Meer- en minderwerk, akkoord** en **Aanneemsom na wijzigingen** | Wat er met akkoord bij kwam of af ging, en de som die dan geldt |
| **Waarde van het werk t/m deze termijn** | Het deel van het werk dat gereed is, genomen van de aanneemsom |
| **Af: vorige termijnen** | De waarde van het werk t/m de termijn hiervoor, vóór inhouding en voorschot |
| **Deze termijn** | Het verschil: wat deze termijn erbij komt |
| **Af: inhouding** | Het bedrag dat van deze termijn wordt ingehouden, volgens het percentage uit het contract |
| **Af: verrekening voorschot** | Het deel van het voorschot dat in deze termijn wordt verrekend |
| **Te betalen excl. BTW** | Deze termijn min inhouding en voorschot |
| **BTW** en **Te betalen incl. BTW** | Btw in de verhouding van de begroting, en het bedrag dat betaald moet worden |

Inhouding en voorschot komen uit **Begroting › Projectgegevens**, kaart **Contract**: **Inhouding per termijn (%)** en **Voorschot excl. btw (€)**. Regels die niet spelen, staan er niet. Het voorschot wordt verrekend in de pas met het contractwerk: is daarvan 40% gedaan, dan is 40% van het voorschot verrekend. Vervallen werk telt daarbij niet mee en meerwerk ook niet. De inhouding wordt nog niet terugbetaald: een eindafrekening die de inhouding vrijgeeft, maak je nu nog buiten Open Calc Studio.

Heb je vaste termijnen per mijlpaal afgesproken en in het paneel gekozen voor **In vaste delen (mijlpalen)**, dan rekent de termijnstaat met de regel **Bereikte mijlpalen t/m deze termijn**. Meer- en minderwerk staat er dan onder op een eigen regel: **Meer- en minderwerk t/m deze termijn**. Zie [Mijlpalenregeling: afrekenen per mijlpaal](help:execution-milestones).

## Contractnummer en ondertekening

Een **Contractnummer** uit de kaart **Contract** staat boven de termijnstaat, vóór de termijn. Onder **Ondertekening termijnstaat** in dezelfde kaart vul je in wie tekent en waar: **Namens opdrachtnemer**, **Namens opdrachtgever** en **Plaats**. Vink **Vakken om te tekenen afdrukken** aan voor plaats, datum en twee regels om te tekenen onder de staat. Een vastgezette termijn krijgt de datum van vastzetten, een open termijn die van vandaag.

## Voorlopig of definitief

Zolang de termijn open staat is de termijnstaat voorlopig en beweegt hij mee met elke wijziging in de begroting. Dat staat dan onder de tabel; na het vastzetten verdwijnt die regel. Zet de termijn vast als je de termijnstaat verstuurt; zie [Een termijn vastzetten in Uitvoering](help:execution-lock). De volgende termijn trekt deze dan af zoals hij was, ook als prijzen of de aanneemsom later veranderen.
