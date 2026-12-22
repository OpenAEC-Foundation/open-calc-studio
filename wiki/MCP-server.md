# MCP-server

De Model Context Protocol-server van Open Calc Studio laat een MCP-client een begroting openen, regels toevoegen en aanpassen, berekeningen uitvoeren en geselecteerde bestanden uitwisselen. De `app_*`-tools bedienen de draaiende desktopapp, inclusief PDF-metingen en IFC-Lite. `app_list_actions` geeft 222 store-acties plus bestands- en vieweropdrachten. Gebruik deze tools voor live bediening; de oudere tools zonder dit voorvoegsel werken op een afzonderlijk document in het MCP-proces. Daarnaast zijn de elf `calc_*`-tools van de SuperCloud-assistent (`calc_get_budget_summary`, `calc_get_items`, `calc_new_budget`, `calc_create_budget_structure`, `calc_preview`, `calc_apply`, `calc_undo`, `calc_list_actions`, `calc_action`, `calc_command_list`, `calc_command_run`) onder dezelfde namen beschikbaar; ze draaien in de desktopapp met dezelfde code als op de site, zonder de browserweigering voor export, herstel en tweede scherm. Zie de [complete MCP-handleiding](https://github.com/OpenAEC-Foundation/open-calc-studio/blob/main/docs/mcp-desktop.md) en de [`calc_*`-tools](https://github.com/OpenAEC-Foundation/open-calc-studio/blob/main/docs/mcp-desktop.md#de-calc_-tools-van-de-supercloud-assistent).

## Instellen

Installeer Node.js. Bij het starten van de desktopapp wordt de gebundelde MCP-server opgeslagen in een blijvende gebruikersmap en schrijft de app `~/.claude/open-calc-studio-mcp.json`. Controleer daar de paden naar Node en `ocs-mcp-…mjs`. Voeg die serverconfiguratie toe aan je MCP-client als die het bestand niet automatisch ontdekt. Start de MCP-client daarna opnieuw. Doe dat ook na een update van de app: de app laat alleen programma's toe met een sleutel die bij elke start nieuw is, en de MCP-server zoekt die zelf op.

Ontwikkelaars kunnen de server ook vanuit de broncode starten; zie de [technische MCP-handleiding](https://github.com/OpenAEC-Foundation/open-calc-studio/blob/main/mcp-server/README.md).

## Begroting uitwisselen

1. Gebruik `open_budget` met een absoluut pad naar een `.ifcx`-begroting, een oudere `.ifcCalc` of `.ocs`, of een ondersteund uitwisselbestand.
2. Controleer de teruggegeven waarschuwingen, structuur en totalen.
3. Bewaar een geïmporteerd of ouder bestand met `save_budget` onder een **nieuw** `.ifcx`-pad; een andere extensie wordt geweigerd. De bron wordt niet overschreven.
4. Gebruik desgewenst `export_exchange_file` voor een nieuw BC3-, ONLV-, CUF-, TRADXML- of RSX-bestand. Een bestaand uitvoerbestand wordt niet overschreven.

Voor een Duitse aanbieding: open eerst het passende GAEB X83-bestek met `open_budget`, voer dan `apply_gaeb_x84` uit met het X84-bestand en controleer de gewijzigde prijzen. Pas daarna bewaar je het project als `.ifcx`-bestand. Bij een ontbrekend of dubbel positienummer worden geen gedeeltelijke wijzigingen toegepast. Je eigen aanbieding schrijf je met `export_gaeb_x84` (uitvoerpad, en zo nodig de inschrijver); die gebruikt het X83-bestek dat bij het openen is bewaard.

## Controlecentrum bedienen

Gebruik `app_action` met `review.list` om prijs-, bron- en eenheidsmeldingen
van de actieve variant te lezen. `review.open` opent hetzelfde overzicht in
de app; beide accepteren optioneel `category`: `all`, `price`, `source` of
`unit`. `review.openItem` met een teruggegeven `itemId` selecteert de regel.
Controles wijzigen geen bedragen. Externe Excel-bronnen zijn niet geverifieerd.
Zie de [desktop-MCP-handleiding](https://github.com/OpenAEC-Foundation/open-calc-studio/blob/main/docs/mcp-desktop.md#controlecentrum).

## Huidige grenzen

- GAEB-export is nog niet beschikbaar; import bewaart niet elk GAEB-veld.
- PDF-metingen en IFC-quantitysets zijn via `pdf.*` en `ifc.*` in `app_action` beschikbaar. Ze vereisen de draaiende desktopapp.
- XPWE/XC4 import en export werken alleen in de app, nog niet via MCP. SIA 451/CRBX, DCF en OST/OSP worden niet ondersteund.
- Een MCP-actie op een open desktopbegroting kan gevolgen hebben voor die sessie. Bewaar belangrijk werk voordat je externe automatisering gebruikt.

Meld ontbrekende functies of problemen via de [issues](https://github.com/OpenAEC-Foundation/open-calc-studio/issues), liefst met een geanonimiseerd voorbeeldbestand en het verwachte resultaat.

IFC-resultaten over alle pagina's selecteer je met `ifc.selectFiltered` en
optioneel `search`. De selectie wordt vervangen; een lege zoektekst omvat
het hele geopende model. Wissen kan met `ifc.select` en `elementIds: []`.
