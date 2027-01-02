---
title: Prijsbibliotheken
section: estimate
order: 40
keywords: middelen, materialen, prijzen, catalogus, leverancier, prijslijst, artikel, middel toevoegen, eigen bibliotheek, eigen prijs, prijs aanpassen, eigen artikel, prijzen verhogen, indexeren, percentage, prijzen per middel, prijs overal wijzigen
---

Een prijsbibliotheek is een lijst met middelen (arbeid, materiaal, materieel, onderaanneming) met een eenheid en een prijs. Je gebruikt hem als je een bekend middel in de begroting wilt zetten in plaats van het zelf in te typen, of als je met de prijslijst van een leverancier wilt werken.

## Een middel opzoeken en in de begroting zetten

1. Klik op de begrotingspost waar het middel onder hoort.
2. Klik op het tabblad **Begroting** op **Prijsbibliotheek**.
3. Typ een deel van de code, naam of categorie in het zoekvak, of kies links een categorie.
4. Selecteer het middel en klik op **Toevoegen**, of dubbelklik op de omschrijving. `Enter` voegt het geselecteerde middel toe; `Esc` sluit het venster.

Het middel komt als rekenregel onder de post. Onderin het venster zie je bij **Wordt toegevoegd aan:** welke post dat wordt. Heb je geen post geselecteerd, dan komt er een nieuwe begrotingspost.

Lange omschrijvingen: sleep de rand naast **Omschrijving** om de kolom breder te maken, of dubbelklik erop voor de langste tekst in beeld.

Een middel zonder prijs toont **Invullen**. Klik erop om je eigen prijs in te vullen. Doe je dat niet, dan wordt het zonder prijs toegevoegd, met een notitie dat je een gecontroleerde prijs moet invullen.

## Welke bibliotheken je ziet

Links, onder **Prijsbibliotheken**, zet je bibliotheken aan of uit voor deze begroting:

- **Landbibliotheek**: een basisbibliotheek voor het land dat je kiest. Controleer prijs en peildatum voordat je ze gebruikt. Voor een land zonder eigen bibliotheek krijg je een Engelse bibliotheek met gangbare middelen zonder prijzen.
- Je eigen bibliotheken: prijslijsten die je hebt geïmporteerd. Ze worden op deze computer bewaard, zodat elke begroting ze kan gebruiken.

Naast een eigen bibliotheek kun je hem hernoemen, een **Nieuwe versie…** van dezelfde lijst inlezen of hem **Verwijderen**. Regels die al in een begroting staan, houden hun prijs.

## Je eigen prijs invullen

Je kunt de prijzen in de lijst aanpassen, ook in de Engelse bibliotheek en in je eigen prijslijsten.

1. Klik in het venster van de prijsbibliotheek op de prijs, of op **Invullen** als er geen prijs is.
2. Typ je prijs en druk op `Enter`; je gaat dan door naar de prijs eronder. Met `Esc` annuleer je.

Onder je eigen prijs staat een stippellijn. Wijs hem aan om de prijs uit de bibliotheek te zien. Wil je die terug, klik dan op je prijs, maak het vak leeg en druk op `Enter`.

De soort en de eenheid pas je op dezelfde manier aan: klik erop in de lijst. De prijs blijft gelijk, dus kijk of hij klopt bij de nieuwe eenheid. Regels die al in een begroting staan, houden hun eenheid; **Prijsupdates beoordelen** laat hun prijs dan met rust.

- Je eigen prijzen, soorten en eenheden worden op deze computer bewaard, voor al je begrotingen. Ze staan niet in het begrotingsbestand.
- Een eigen prijs geldt voor één valuta. Een prijs in euro's zie je niet in een begroting in dollars.
- Een nieuwe versie van de bibliotheek of prijslijst verandert je eigen prijs niet.
- Regels die al in een begroting staan, veranderen niet vanzelf. Klik op **Prijsupdates beoordelen** om de nieuwe prijs daar over te nemen. Zie [Prijsbronnen en updates](help:price-sources).

## Een eigen artikel toevoegen

Staat een middel in geen enkele bibliotheek, voeg het dan zelf toe.

1. Klik onderaan de lijst op **Eigen artikel**.
2. Vul de omschrijving, het type en de eenheid in. De code en de prijs mag je leeg laten.
3. Klik op **Opslaan**.

Het komt in de bibliotheek **Eigen artikelen**, die voor deze begroting aan gaat. Het wordt op deze computer bewaard, dus je kunt het ook in andere begrotingen gebruiken: zet **Eigen artikelen** daar aan. Wil je er een verwijderen, selecteer het dan en klik onderin op **Eigen artikel verwijderen**. Regels in begrotingen houden hun prijs.

## Een eigen prijslijst importeren

1. Klik in het venster van de prijsbibliotheek op **Bibliotheek importeren…** (na de eerste import is dat de knop **+**).
2. Kies het bestand: Excel, CSV, JSON, BC3, een ZSX-prijslijst, een BMEcat-catalogus of een artikelbericht van Ketenstandaard (XML).
3. Koppel bij een tabel de kolommen. Een kolom **Code** en een kolom **Omschrijving** zijn nodig.
4. Staat er geen soort in het bestand, dan komen de artikelen binnen als materiaal. Staat er geen valuta in, dan zijn de prijzen in de valuta van je begroting.

Geldt een prijs voor meer dan één stuk, bijvoorbeeld per 100? Koppel die kolom dan aan **Prijs geldt per (aantal)**. Calc rekent de prijs terug naar één eenheid.

Staat er geen getal bij een prijs, zoals "op aanvraag", dan komt het artikel zonder prijs in de lijst. De melding na het importeren noemt die artikelen, en ook de eenheden die Calc niet kent.

Veel Nederlandse bouwmaterialenhandels geven hun prijslijst als **artikelbericht van Ketenstandaard** (XML, SALES005 of INSBOU003). Daarbij hoef je geen kolommen te koppelen. Calc neemt de nettoprijs; staat die er niet in, dan de brutoprijs. De melding na het importeren noemt hoeveel artikelen dat zijn. Kortingen en toeslagen voor aantal of levering zitten niet in de prijs. Staan er vervallen artikelen in, of alleen gewijzigde, dan meldt Calc dat. Een bestand met alleen wijzigingen vervangt een volledige lijst pas nadat je dat bevestigt.

Dit kan ook via **Bestand › Importeren**, onder **Prijsbibliotheek**.

## Alle prijzen met een percentage verhogen of verlagen

1. Klik op het tabblad **Begroting** op **Prijzen per middel**.
2. Typ het percentage bij **Alle prijzen**. De nieuwe prijzen staan meteen in de lijst. Een negatief getal verlaagt de prijzen, bijvoorbeeld -5.
3. Pas zo nodig losse prijzen aan. Die worden vet en gaan niet meer met het percentage mee; maak het vak leeg om dat terug te draaien. Zet **Ook uurlonen** aan als de lonen ook mee moeten.
4. Klik op **Toepassen**.

Dit verandert de prijzen van alle middelen en de prijzen op posten. De staartpercentages blijven gelijk, en je kunt het ongedaan maken.

## De prijs van één middel overal wijzigen

Staat hetzelfde middel in veel posten, klik dan op het tabblad **Begroting** op **Prijzen per middel**. Elk middel staat één keer in de lijst, de middelen met de meeste regels bovenaan, met het aantal regels, de totale hoeveelheid en de prijs. Typ een **Nieuwe prijs**, bekijk het nieuwe totaal onder de lijst en klik op **Toepassen**: alle regels met dat middel en die prijs veranderen, en je maakt het in één stap ongedaan. Regels met dezelfde code, omschrijving en eenheid maar een andere prijs zijn een eigen middel. Een prijs uit een bibliotheek wordt je eigen prijs, net als bij typen in het raster. Bij een regel met een prijs én loon verandert alleen de prijs; het loon blijft staan. Regels met alleen loon staan er niet bij: de tarieven van de groepen wijzig je bij **Uren & opslagen**, een eigen uurloon op de regel zelf. Een prijs op de begrotingspost zelf staat er ook niet bij. Met varianten veranderen alleen de regels van de gekozen variant; een regel die andere varianten ook gebruiken, verandert daar mee.

## Een bouwdeel uitrekenen met een kostenrecept

Een kostenrecept rekent de kosten van één bouwdeel uit zijn maten, bijvoorbeeld een houten balklaag of een paal.

1. Zet de cursor in het hoofdstuk waar de post moet komen.
2. Klik op het tabblad **Begroting** op **Kostenrecept**.
3. Kies een recept en vul de maten in. De kostenopbouw rekent mee terwijl je typt.
4. Klik op **In begroting zetten**. Je krijgt één begrotingspost met de regels van het recept eronder, als één ongedaan-stap. Daarna zijn het gewone regels.

Wil je ontwerpen vergelijken, klik dan bij elke set maten op **Deze maten als variant toevoegen**. De lijst toont ze op volgorde van kosten. Met **Varianten als begrotingsvarianten zetten** krijgt elke variant zijn eigen variant in de begroting.

Een regel met een * gebruikt een richtwaarde: een prijs of arbeidsnorm uit het recept, of een referentieprijs uit de bibliotheek. Geef je eigen prijs in de prijsbibliotheek. De meegeleverde recepten rekenen in euro's; is de begroting in een andere valuta, dan zegt het venster dat. Het recept rekent alleen kosten; het toetst niet of een ontwerp sterk genoeg is.

Wil je weten of een nieuwere catalogus andere prijzen heeft, kijk dan bij [Prijsbronnen en updates](help:price-sources).

### Een eigen recept maken van een post

Heb je een post die je vaker gebruikt, bijvoorbeeld in een moederbegroting, bewaar die dan als recept.

1. Klik met rechts op de post en kies **Bewaren als recept…**. Dit staat er alleen bij een post met regels.
2. Kies per regel of hij meerekent. **Per m** (de eenheid van de post) rekent mee met het aantal; **Vast** blijft gelijk, zoals een eenmalige aanvoer.
3. Klik op **Opslaan**. Het recept staat nu bij **Eigen recepten** in het venster **Kostenrecept**. Een recept met dezelfde naam wordt vervangen.

Eigen recepten staan alleen op deze computer, niet in het begrotingsbestand. Op een andere computer gebruiken? Exporteer het recept en importeer het daar.

De prijzen staan vast op de dag waarop je het recept bewaart; het venster toont die datum. Wijzigt een prijs later, bewaar de post dan opnieuw onder dezelfde naam. Alleen arbeid met een tariefgroep rekent met het uurtarief van de begroting waarin je het recept zet. Een procentregel gaat mee als bedrag. Codes, notities, tekstregels en een laag btw-tarief gaan niet mee; controleer het btw-tarief na het invoegen.

Zet je het recept in een begroting, dan volgen de regels het aantal van de post. Ze hebben een pijltje ↑. Verander je 25 m in 50 m, dan verdubbelen ze; regels op **Vast** blijven gelijk. Typ je zelf een ander aantal in een regel, dan volgt die regel niet meer. De regels van de meegeleverde recepten volgen niet; voeg zo'n recept opnieuw in als de maten veranderen.

Onder **Eigen recepten** kun je een recept als JSON-bestand importeren en exporteren. Hetzelfde bestand werkt in de library, de rekenservice en de MCP-server.
