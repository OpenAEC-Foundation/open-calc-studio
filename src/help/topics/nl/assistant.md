---
title: De calculatieassistent
section: review
order: 20
keywords: assistent, aanzetten, extensie, chat, ai, vraag stellen, prompt, voorstel, toepassen, ongedaan maken, kunstmatige intelligentie, claude, openai, chatgpt, ollama, lokaal model, api-sleutel
---

Deze pagina is voor als je de assistent iets wilt vragen over de geopende begroting, of hem regels wilt laten voorstellen die je eerst controleert voordat ze erin komen.

## De assistent aanzetten

De assistent staat standaard uit. Je ziet hem dan nergens in het programma.

1. Open **Bestand › Extensies**.
2. Zet **Prompt & Begroot** aan. Het programma onthoudt dat op deze computer.

Zet je hem weer uit, dan verdwijnt hij van het scherm. Je gekoppelde AI-model blijft bewaard. Op een telefoon, en in een begroting die binnen een andere website open staat, is hij er niet.

## Waar je hem vindt

- **Prompt & Begroot** in de navigatie links zet de assistent links en de begroting rechts, zodat je het effect van elke wijziging meteen ziet.
- De chatknop rechtsonder opent de **OpenAEC calculatieassistent** als paneel over je werk. Die knop zet je aan onder **Voorkeuren › Uiterlijk**.

De assistent werkt altijd in de begroting die open staat. Met **Gesprek wissen** (de prullenbak bovenaan) begin je een nieuw gesprek.

## Wat hij kan zonder AI-model

Open Calc Studio wordt geleverd zonder AI-model. De assistent beantwoordt dan een paar vragen uit de begroting zelf:

- het totaal, met de verdeling per hoofdstuk ("Wat is het totaal?");
- de hoofdstukken met hun bedragen ("Welke hoofdstukken zijn er?");
- de vijf duurste hoofdstukken ("Wat is het duurste hoofdstuk?");
- het totaal aantal arbeidsuren ("Hoeveel uren zitten er in totaal in?");
- de kosten per vierkante meter ("Wat kost het per m²?"). Daarvoor gebruikt hij het kengetal **BVO** bij **Projectkengetallen** in **Projectgegevens** op het tabblad **Begroting**.

Hij kan ook één regel toevoegen als je die zo intypt: "Voeg onder 21.01 een regel toe: 12 m³ Beton C30 à 145". Gebruik het nummer van een bestaande begrotingspost, dan aantal, eenheid, omschrijving en prijs. Uren kun je zo niet toevoegen.

De assistent begrijpt deze vragen in het Nederlands en het Engels. In andere talen begrijpt hij zijn eigen voorbeeldknoppen en vragen waarin "m²" staat; een regel toevoegen gaat alleen met de Nederlandse of Engelse vorm hierboven. De voorbeeldknoppen tonen alleen wat bij jou werkt.

Voor andere vragen en opdrachten, zoals een aantal met 10% verhogen, is een AI-model nodig.

## Een eigen AI-model koppelen

Dit werkt in het bureaubladprogramma. Een browser heeft geen veilige plek voor de sleutel.

1. Open **Voorkeuren › AI-model**, of klik in de assistent op **Instellingen AI-model**.
2. Kies de **Verbinding**: Claude (Anthropic), OpenAI, een **Lokaal model (Ollama)** of een **Ander adres (OpenAI-formaat)**.
3. Vul de **Modelnaam** en de **Sleutel (API-key)** in. De sleutel maak je in je account bij de aanbieder, die je het gebruik in rekening brengt. Een lokaal model heeft geen sleutel nodig.
4. Klik op **Verbinding testen**. In het venster zie je het antwoord, of wat er mis is.
5. Klik op **Opslaan**.

Boven het invoerveld lees je wie je vraag krijgt. Bij een aanbieder op internet gaat elke vraag daarheen, samen met de begroting en de prijzen. Een lokaal model werkt op je eigen computer; er gaat dan niets naar buiten.

De sleutel blijft in de wachtwoordkluis van je computer. Hij staat niet in je begrotingen en het programma toont hem niet opnieuw. Met **Sleutel verwijderen** gaat hij weg zodra je opslaat.

## Een voorstel controleren

De assistent verandert de begroting nooit uit zichzelf. Wil hij iets wijzigen, dan toont hij eerst een voorstel:

1. Lees de lijst met voorgestelde wijzigingen en het **Financieel voorstel**, met de totalen voor en na.
2. Open **Aannames en prijsgrondslag** om te zien waar het voorstel op gebaseerd is.
3. Klik op **Toepassen in begroting** om de wijzigingen door te voeren, of op **Verwerpen** om ze te laten vallen.

Het model krijgt de opdracht om geen prijzen te verzinnen: een regel zonder bekende prijs blijft leeg. Staan er toch prijzen in het voorstel die niet in je vraag of in de begroting staan, dan noemt de assistent ze apart. Controleer die voordat je toepast.

Heb je de begroting intussen zelf gewijzigd, dan kan het voorstel niet meer worden toegepast; stel de vraag dan opnieuw. Na het toepassen draai je met **Gehele voorstel ongedaan maken** alle wijzigingen in één keer terug, zolang je daarna niets anders hebt bewerkt.
