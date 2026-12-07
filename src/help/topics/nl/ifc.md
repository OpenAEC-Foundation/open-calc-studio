---
title: Hoeveelheden uit een bouwmodel (IFC)
section: models
order: 10
keywords: ifc, bim, 3d, model, uittrekken, hoeveelheden uittrekken, elementen, wanden, revit, archicad
---

Deze pagina is voor als je een bouwmodel als IFC-bestand hebt en daar hoeveelheden uit wilt halen, zoals de oppervlakte van alle wanden of het aantal deuren.

## De 3D-weergave

Open **3D & hoeveelheden** onder **Tekeningen & gegevens** in de navigatie links. Links staat het model, rechts je begroting. Zo kies je een regel en vul je die direct vanuit het model. Met de schuif **Verdeling** geef je het model of de begroting meer ruimte.

1. Klik op **IFC openen** en kies het bestand, of sleep het bestand op het modelvlak. Een bestand mag maximaal 100 MB zijn.
2. Wacht tot het model geladen is. **Alles in beeld** zet het hele model weer in beeld.
3. Klik op een element om het te selecteren. Houd `Ctrl` ingedrukt en klik om elementen toe te voegen of weg te halen.

Je kunt ook kiezen uit de lijst in het modelvlak: typ een naam of IFC-type in het zoekveld (bijvoorbeeld "IfcWall") en klik op **Alle resultaten selecteren**, of vink elementen één voor één aan. Met **Selectie wissen** begin je opnieuw. **Selectie isoleren** verbergt de rest.

## Een hoeveelheid overnemen in de begroting

1. Selecteer de elementen die je wilt tellen of meten.
2. Klik rechts in de begroting op de begrotingspost of rekenregel die de hoeveelheid moet krijgen.
3. Kies onderaan het model een hoeveelheid, bijvoorbeeld een oppervlakte of inhoud. **Aantal elementen** telt gewoon de geselecteerde elementen. Je ziet alleen hoeveelheden die alle geselecteerde elementen hebben.
4. Controleer het totaal naast de keuzelijst en klik op **Overnemen in geselecteerde post**.

De regel haalt zijn hoeveelheid nu uit het model. De hoeveelheden komen uit de quantitysets in het IFC-bestand; let dus op of het model bruto of netto maten geeft.

> De koppeling met het model wordt met de begroting opgeslagen, de 3D-vormen niet. Open na het heropenen van de begroting hetzelfde IFC-bestand opnieuw om de elementen gemarkeerd te zien.

Hoe je later terugziet waar een hoeveelheid vandaan komt, lees je in [Waar komt een hoeveelheid vandaan](help:quantity-origin).

## De weergave IFC-gegevens

**IFC-gegevens** laat iets anders zien: je eigen begroting uitgeschreven als IFC-kostenbegroting. Onder **Structuur** zie je de objecten van de begroting, onder **IFC-code** dezelfde begroting als IFC 4x3-tekst en als IfcX. Met **Download .ifc**, **Download** of **Kopieer** geef je die gegevens door aan iemand die met IFC werkt. Voor het begroten zelf heb je deze weergave niet nodig.
