# Kostenrecepten

Een kostenrecept is de kostenopbouw van één bouwdeel als functie van zijn
maten. Je geeft de maten van een ontwerp, je krijgt de regels (materiaal,
arbeid, materieel, onderaanneming), de uren, het bedrag en de kosten per
eenheid. Geef je meerdere varianten, dan krijg je ze op volgorde van kosten
terug, met de goedkoopste die voldoet.

Het is bedoeld voor gebruik zonder scherm: uit een constructieberekening, een
script of een assistent. Er hoeft geen begroting open te staan.

## Meegeleverde recepten

| Id | Bouwdeel | Kosten per | Belangrijkste maten |
|---|---|---|---|
| `houten-balklaag` | Balken, bevestiging en naar keuze vloerbeplating | m² vloer | overspanning `L`, vloerbreedte `B`, balk `b` × `h`, `hoh`, `sterkteklasse` |
| `prefab-betonpaal` | Paal leveren, heien, koppen snellen | paal | `schacht`, lengte `L`, aantal `n` |
| `stalen-buispaal` | Buis, voetplaat, koppellas, inbrengen, naar keuze betonvulling | paal | diameter `D`, wanddikte `t`, lengte `L`, aantal `n`, `vulling` |

**De prijzen en arbeidsnormen in deze recepten zijn richtwaarden zonder bron,
in euro's.** Ze zijn bruikbaar om varianten van hetzelfde bouwdeel onderling te
vergelijken. Een regel die een richtwaarde gebruikt heeft `indicative: true`:
een prijs uit het recept, een referentieprijs uit de prijsbibliotheek (geen
eigen prijs), of bij arbeid de uren per eenheid uit het recept. Dan krijgt de
uitkomst ook de melding `INDICATIVE_PRICE`. Voor een aanbieding geef je eigen
prijzen mee.

## Als library

```ts
import { compareRecipeVariants, evaluateRecipe, getRecipe } from '@openaec/open-calc-studio/core';

const recept = getRecipe('houten-balklaag')!;

const uitkomst = evaluateRecipe(recept, { L: 4.2, B: 6, b: 71, h: 221, hoh: 600 }, {
  prices: { balken: 610, 'NL.BOUW.H.002': 15.5 }, // per onderdeel of per artikelcode
  tarieven: { A: 68 },
  amountDecimals: 2,
});
// uitkomst.valid, uitkomst.total, uitkomst.costPerUnit, uitkomst.lines, uitkomst.labourHours

const vergelijking = compareRecipeVariants(recept, [
  { name: '71×196 h.o.h. 400', parameters: { b: 71, h: 196, hoh: 400 }, feasible: true },
  { name: '71×221 h.o.h. 600', parameters: { b: 71, h: 221, hoh: 600 }, feasible: true },
  { name: '59×171 h.o.h. 600', parameters: { b: 59, h: 171, hoh: 600 }, feasible: false },
]);
// vergelijking.cheapest: de naam van de goedkoopste variant die voldoet
```

De meegeleverde recepten zijn Nederlands. `getRecipe(id, 'en')` en
`listRecipes('en')` geven ze met Engelse teksten (elke taal behalve `nl` krijgt
voorlopig Engels); het rekenen blijft gelijk. Met `language: 'nl'` in de
context zijn de meldingen Nederlands, anders Engels.

`/core` werkt in Node.js, een worker of een server: geen DOM, geen React, geen
Tauri. `evaluateRecipe` verandert het recept en de parameters niet.

`uitkomst.items` is dezelfde uitkomst als begrotingspost met regels, in het
model van de begroting, om in een begroting te zetten.

## Wat een uitkomst betrouwbaar maakt

- **Een fout wordt geen nul.** Een onbekende prijs, een formule die niet rekent,
  een maat buiten het bereik of een voorwaarde die niet voldoet geeft
  `valid: false` en `costPerUnit: null`, met de reden in `issues`.
- **Een variant die niet voldoet is nooit de goedkoopste.** Geef per variant
  `feasible` mee: de uitkomst van de constructieve toetsing. `false` doet niet
  mee in de rangorde. Laat je het weg, dan rekent de variant wel mee en staat
  `allChecked` op `false`.
- **Het bedrag is dat van de begroting.** De regels worden door dezelfde
  rekenkern gerekend. Het zijn directe kosten: zonder opslagen en zonder btw.

## Prijzen

Per onderdeel wordt de prijs in deze volgorde gezocht:

1. `prices[<id van het onderdeel>]`
2. `prices[<priceRef>]`, daarna `priceLibrary` (artikelen met `code`;
   `defaultUnitPrice`, anders `referenceUnitPrice`)
3. de prijs in het recept

Arbeid rekent met het uurloon van de tariefgroep uit `tarieven` (standaard die
van een nieuwe begroting), tenzij het onderdeel een eigen uurloon heeft.

Elke regel zegt in `priceSource` waar zijn prijs vandaan komt: `override`,
`priceList`, `recipe` of `tariff`.

## Een eigen recept

Een recept is gegevens (JSON), geen code:

```json
{
  "id": "stalen-ligger",
  "version": "1",
  "name": "Stalen ligger",
  "unit": "st",
  "outputQuantity": "n",
  "parameters": [
    { "key": "G", "label": "Massa per meter", "type": "number", "unit": "kg/m", "default": 42.2 },
    { "key": "L", "label": "Lengte", "type": "number", "unit": "m", "default": 6 },
    { "key": "n", "label": "Aantal", "type": "number", "default": 1, "min": 1 }
  ],
  "derived": [{ "key": "G_tot", "formula": "G * L * n" }],
  "components": [
    { "id": "staal", "description": "Staal geleverd", "resourceType": "materiaal", "unit": "kg", "quantity": "G_tot", "wastePct": 3, "price": 1.85 },
    { "id": "montage", "description": "Monteren", "resourceType": "arbeid", "unit": "uur", "quantity": "G_tot / 1000", "labour": { "hoursPerUnit": 6, "tariefGroep": "A" } }
  ],
  "constraints": [{ "expression": "L <= 18", "message": "Langer dan 18 m is niet in één stuk te vervoeren." }]
}
```

- `parameters`: getal (`min`, `max`) of keuze (`options`). Een keuze kan
  waarden meegeven die in formules bruikbaar zijn (`values`), zoals de m³-prijs
  bij een sterkteklasse.
- `derived`: tussenwaarden, in volgorde gerekend.
- `components`: `quantity` is een formule; `wastePct` komt er bovenop (niet bij
  arbeid); `condition` laat een onderdeel alleen meedoen als de formule waar is.
  Arbeid heeft `labour` met `hoursPerUnit` en een `tariefGroep` of `rate`.
- `followsOutput`: `true` als de hoeveelheid recht evenredig is met
  `outputQuantity`. In de begroting volgt de regel dan het aantal van zijn post.
  Laat het weg bij een vaste hoeveelheid of bij afronden op hele stuks.
- `constraints`: moet waar zijn, anders is de variant ongeldig.
- `currency`: valuta van de prijzen in het recept (`EUR` als je het weglaat).
  De app meldt het als de begroting een andere valuta heeft; omrekenen doet
  het recept niet.

Controleer een recept van buiten met `validateRecipe(recept)`: een lege lijst
betekent bruikbaar.

### Van een post een recept maken

`recipeFromPost(items, postId, { id, quantityLabel, fixedIds })` rekent de regels
van een begrotingspost om naar één eenheid van die post: bij 25 m balk met 15 m²
bekisting wordt dat 0,6 m² per m. De regels krijgen `followsOutput`; de regels in
`fixedIds` (eenmalige aanvoer) houden hun aantal. Bewakingsposten gaan op in
hun regels, tekstregels gaan niet mee, en een procentuele opslagregel wordt een
bedrag in plaats van een percentage (`frozenPercentages`). Codes, notities en het
btw-tarief gaan niet mee.

### Formules

Getallen met een punt, tekst tussen aanhalingstekens, `+ - * / ^`, haakjes,
`== != < <= > >=`, `and`, `or`, `not`, `pi`, en de functies `min`, `max`,
`abs`, `sqrt`, `ceil`, `floor`, `round(x, decimalen)`, `roundup(x, stap)` en
`if(voorwaarde, dan, anders)`. Een onbekende naam of delen door nul is een
fout. Formules worden niet als code uitgevoerd.

## Via de API en MCP

Dezelfde drie tools in de headless rekenservice (`POST /v1/tools/<naam>` en
`/mcp`, zie [cloud-api.md](cloud-api.md)) en in de MCP-server:

| Tool | Wat |
|---|---|
| `list_cost_recipes` | de meegeleverde recepten met parameters, formules en onderdelen |
| `evaluate_cost_recipe` | één bouwdeel: `recipeId` of `recipe`, `parameters`, `prices`, `tarieven`, `amountDecimals`, `includeItems` |
| `compare_cost_variants` | meerdere varianten: daarbij `variants` (`name`, `parameters`, `feasible`) en `rankBy` (`costPerUnit` of `total`) |

```bash
curl -s -X POST "$API/v1/tools/compare_cost_variants" \
  -H "authorization: Bearer $SLEUTEL" -H "content-type: application/json" \
  -d '{"recipeId":"prefab-betonpaal","variants":[
        {"name":"250","parameters":{"schacht":"250","L":14},"feasible":true},
        {"name":"290","parameters":{"schacht":"290","L":12},"feasible":true}]}'
```

## In de app

Op het tabblad **Begroting** staat de knop **Kostenrecept**. De dialoog toont
links de recepten, in het midden de maten en rechts de kostenopbouw, die
meerekent terwijl je typt.

- **In begroting zetten** maakt één begrotingspost met de regels van het recept
  eronder, in het hoofdstuk van de cursor, als één ongedaan-stap. Daarna zijn
  het gewone regels.
- **Deze maten als variant toevoegen** zet de huidige maten in de lijst
  Varianten, op volgorde van kosten per eenheid. **Varianten als
  begrotingsvarianten zetten** geeft elke geldige variant een eigen variant in
  de begroting, met zijn eigen post. Ongedaan maken haalt de posten weg; de
  aangemaakte varianten blijven in de variantenlijst staan.
- De prijzen komen eerst uit de prijsbibliotheek van de begroting (op
  artikelcode), dan uit het recept. Een regel met een richtprijs uit het recept
  heeft een *.
- **Bewaren als recept…** in het rechtsklikmenu van een post met regels maakt
  er een eigen recept van, met per regel de keuze meerekenen of vast. Na het
  invoegen volgen die regels het aantal van de post.
- **Eigen recepten:** importeer een recept als JSON-bestand en exporteer het
  gekozen recept. Eigen recepten staan op deze computer (in de opslag van de
  browser of de app), niet in het begrotingsbestand. Hetzelfde bestand werkt in
  de library (`recipe`-argument), de rekenservice en de MCP-server.

De dialoog toetst niet of een variant constructief voldoet; dat komt van de
berekening die de variant heeft getoetst (`feasible` in de API).

Voor wie zelf invoegt: `recipeEstimateItems(evaluation, plek, ids)` geeft de
post en regels met eigen id's, en `recipePlacementFor(items, rijId)` de plek in
het hoofdstuk van een rij. Beide staan in `/core`.

## Nog niet

- Een recept in de app bewerken, of er een maken met eigen formules; dat gaat
  via het JSON-bestand. Van een post een recept maken kan wel.
- Eigen recepten in het begrotingsbestand of in een gedeelde bibliotheek.
- De teksten van de meegeleverde recepten in andere talen dan Nederlands.
- Milieukosten naast geld.
