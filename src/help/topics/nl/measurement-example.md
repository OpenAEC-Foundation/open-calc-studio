---
title: Voorbeeld: een wand meten en begroten
section: estimate
order: 51
keywords: meetstaat, uittrekstaat, voorbeeld, wand, schilderen, meten
---

Met dit voorbeeld volg je een gemeten hoeveelheid tot aan de directe kosten. Begin met een lege begroting; de bedragen zijn voorbeelden, geen marktprijzen.

1. Maak een hoofdstuk *Schilderwerk* en een begrotingspost *Wanden schilderen*, met eenheid `m²`. Gebruik UI-1, UI-2 of Simple voor meetregels.
2. Selecteer de post en klik in het lint **Meetregel**, of kies die optie met de rechtermuisknop. Er verschijnt een tabel onder de post. Had de post al een hoeveelheid, dan staat die in de eerste regel: vervang die regel voor dit voorbeeld, zodat je de oude hoeveelheid niet dubbel telt.
3. Vul een meetregel in met aantal `1`, lengte `4`, hoogte `3` en omschrijving *Wand noord*. Laat de breedte leeg: het resultaat is `1 × 4 × 3 = 12`.
4. Voeg *Wand oost* toe met aantal `1`, lengte `6`, hoogte `3`: `18`.
5. Voeg *Deuropening* toe met aantal `-1`, lengte `1`, hoogte `2`: `-2`. Controleer de som: `12 + 18 − 2 = 28 m²`. De hoeveelheid van de post volgt de meetregels. Een leeg maatvak wordt overgeslagen; een ingevulde nul telt wel mee.
6. Voeg een rekenregel onder de post toe, met aantal `28` en prijs/middel `5`. Laat norm en loon leeg. Die regel draagt `28 × 5 = € 140` directe kosten bij. De `28` van de post vermenigvuldigt dit niet nogmaals: bij een post met onderliggende regels komt het bedrag uit die regels; de eenheidsprijs is het bedrag gedeeld door de posthoeveelheid. Dit zijn demonstratiewaarden.
7. Klap onder het raster de totaalregel uit en controleer de stap van directe kosten naar opslagen, afronding en btw. Kies **Rapportage › Afmetingenstaat** voor de meetregels. Bewaar de begroting als `.ifcx`-bestand om de regels en koppelingen later te kunnen bewerken.

Onderliggende middelen met hetzelfde aantal als de post schalen mee als de
meetregels veranderen; ze tonen een **↑** in de cel van het aantal. Een `=` in
een cel is alleen een rekenmachine en maakt geen verwijzing. Controleer andere factoren zelf. Een bestaande
PDF-, IFC- of Excel-hoeveelheidskoppeling vervangen door meetregels vereist een
bevestiging. Bewaar vooraf een kopie als je de oude bron wilt behouden.

Voor een uittrekstaat kun je hoeveelheden uit een rekenblad koppelen via de
hoeveelhedenkiezer bij de post, of een Excel/CSV-bestand via **Bestand → Importeren**
inlezen. Controleer de kolomkoppeling, eenheden en totalen in het importvoorbeeld.
Het rekenblad, meetregels en een gekoppelde bron zijn verschillende manieren om
één posthoeveelheid vast te leggen; stapel ze niet als aparte hoeveelheden op.

Zie [Meetregels](help:measurement) voor vormen, formules en afronding, en [Uren & opslagen](help:hours-and-markups) voor de staartberekening.
