---
title: Opslaan, openen en herstellen
section: files
order: 10
keywords: opslaan, opslaan als, openen, bestand, bestandstype, ifcCalc, ifcx, recent, reservekopie, back-up, bak, vastgelopen, crash, herstel, kwijt, niet opgeslagen, sluiten
---

Op deze pagina lees je hoe je begroting wordt bewaard, hoe je hem weer opent en wat het programma doet om je werk te beschermen.

## Opslaan

- **Opslaan** (`Ctrl+S`) schrijft de begroting naar zijn bestand. Je vindt het onder **Bestand**, in de titelbalk en boven het grid.
- **Opslaan als** (`Ctrl+Shift+S`) vraagt altijd om een map en een naam, bijvoorbeeld om een kopie als nieuwe versie te bewaren.

Sla je een nieuwe begroting voor het eerst op, dan vraagt ook **Opslaan** om een naam.

Boven het grid zie je of de begroting is opgeslagen: **Niet-opgeslagen wijzigingen**, **Opgeslagen** of **Lokaal document** (nog niet als bestand bewaard). In de titelbalk betekent een stip voor de naam dat er niet-opgeslagen wijzigingen zijn.

## Het bestandstype

Een nieuwe begroting wordt opgeslagen als `.ifcx`-bestand. Een begroting die al als `.ifcCalc` op je computer staat, blijft een `.ifcCalc`. Met **Opslaan als** kies je zelf een van beide bestandstypen; dat kan in de desktop-app en in Chrome en Edge. **Openen** leest ook oudere `.ocs`-bestanden, plus de importformaten.

Ook andere OpenAEC-programma's lezen `.ifcx`; het bestandstype heet **IFCX (IFC5)**. Daarin staat het hele project, en het programma opent het weer met alles erin. Heeft een ander programma iets in dat bestand gezet, dan blijft dat bij **Opslaan** staan: het programma verandert alleen wat jij veranderde. Staat er in een `.ifcx` van een ander programma nog geen begroting, dan krijg je daar een melding van en komt jouw begroting naast de rest in hetzelfde bestand. Bij **Recente bestanden** staat achter een `.ifcx`-bestand de versie van het IFCX-schema; de versie die het programma zelf gebruikt staat onder **Bestand › Over**. Is een bestand met een nieuwere versie gemaakt, dan vraagt het programma eerst of je het toch wilt openen.

Komt een begroting uit een ander bestand, zoals Excel of een uitwisselformaat, dan schrijft het programma nooit terug in dat bestand. **Opslaan** vraagt dan om een nieuwe naam en bewaart een `.ifcx`-bestand.

## Openen en recente bestanden

- **Bestand › Openen** (`Ctrl+O`) toont een bestandsvenster en de lijst **Recente bestanden**.
- Ook het startpaneel (**Projecten & bestanden**) toont de recente bestanden.

Is een recent bestand verplaatst of verwijderd, dan lukt openen niet; het programma meldt dat en haalt het uit de lijst.

Je kunt meerdere begrotingen tegelijk open hebben; elke begroting krijgt een tabblad boven het grid.

## Veilig opslaan

Sla je op over een bestaand bestand, dan schrijft het programma eerst het complete nieuwe bestand en vervangt het pas daarna het oude. Gaat er halverwege iets mis, dan blijft het oude bestand heel. De vorige versie blijft ernaast bewaard als kopie die eindigt op `.bak`. Wil je die terug, kopieer dat bestand dan en haal `.bak` uit de naam.

Is een bestand alleen-lezen, dan stopt het opslaan met een melding; bewaar het dan met **Opslaan als** ergens anders.

## Sluiten met niet-opgeslagen wijzigingen

Sluit je een tabblad of het programma terwijl er nog wijzigingen niet zijn opgeslagen, dan krijg je de vraag of je ze wilt opslaan:

- **Opslaan** slaat eerst op en sluit dan.
- **Niet opslaan** sluit en gooit de wijzigingen weg.
- **Annuleren** laat de begroting open.

## Herstel na een crash

Terwijl je werkt, houdt het programma een herstelkopie bij van je open begrotingen, een paar seconden na elke wijziging. Dat vervangt opslaan niet, maar vangt een crash of stroomstoring op.

Na zo'n crash staat bovenin een balk **Herstelbare begrotingen:** met de namen en het tijdstip.

1. Klik op **Herstellen als nieuwe begrotingen** om je werk terug te halen. De begrotingen openen als nieuwe, nog niet opgeslagen begrotingen.
2. Sla ze op met **Opslaan als**.

Heb je ze niet nodig? Klik dan op **Herstelgegevens verwijderen**. Staat in de balk **Herstel kon niet worden opgeslagen. Sla je begroting op.**, sla dan meteen op.
