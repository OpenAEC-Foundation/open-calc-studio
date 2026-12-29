# Headless rekenservice: REST en HTTP-MCP

Deze service gebruikt `src/lib/core.ts`, dezelfde pure rekenlogica als de
app en de embedbibliotheek. Er draait geen Tauri-venster. De lokale desktop
API op 9742 is een ander productoppervlak: zie [desktop API](api/README.md).

## Contract

| Route | Authenticatie | Resultaat |
| --- | --- | --- |
| `GET /v1/health` | publiek | status en productversie |
| `GET /v1/openapi.json` | publiek | OpenAPI 3.1 uit de tooldefinities |
| `GET /v1/tools` | Bearer | tools en JSON-inputschema's |
| `POST /v1/tools/calculate_project` | Bearer | herberekend project en totalen |
| `POST /v1/tools/get_project_totals` | Bearer | totalen |
| `POST /v1/tools/list_cost_recipes` | Bearer | de meegeleverde kostenrecepten |
| `POST /v1/tools/evaluate_cost_recipe` | Bearer | kosten van één bouwdeel uit zijn maten |
| `POST /v1/tools/compare_cost_variants` | Bearer | varianten op volgorde van kosten, met de goedkoopste die voldoet |
| `POST /mcp` | Bearer | stateless MCP Streamable HTTP met JSON-responses (`GET` en `DELETE`: 405) |

`calculate_project` en `get_project_totals` nemen `{ "project": <native-project-object> }` aan: de inhoud van
een `.ifcCalc`. `get_project_totals` neemt ook de inhoud van een `.ifcx` met een
Calc-begroting erin. `calculate_project` weigert een `.ifcx` (`IFCX_TOTALS_ONLY`),
omdat gegevens van andere software anders verloren gaan bij het bewaren. Een
`.ifcx` waarvan de onderdelen te vaak naar elkaar verwijzen, geeft
`INPUT_TOO_COMPLEX`. Ze lezen
geen serverpaden, benaderen geen desktop en bewaren geen bestanden. MCP biedt
dezelfde tools; desktopmutaties en bestandsconversie horen bij de aparte
stdio-server. Er is geen claim dat alle desktopfunctionaliteit via deze
cloudservice beschikbaar is.

De dienst schrijft nergens heen: hij geeft alleen een resultaat terug. Bewaren
doet de aanroeper, in de SuperCloud pas na bevestiging door de gebruiker.
Cellen lezen of wijzigen doet de aanroeper in het projectobject zelf, waarna
`calculate_project` het opnieuw doorrekent. Zet bij een cel met een getal `value`
én `computed`. Formules in hetzelfde blad, gekoppelde aantallen en gekoppelde
meetregels gaan dan mee; een formule die Calc niet kent, houdt haar oude uitkomst.
Een blad als PDF of xlsx maken kan
deze dienst nog niet.

### Zelfde uitkomst als de app

`src/test/apiServiceParity.test.ts` opent en wijzigt voorbeeldbegrotingen in de
app en legt de bedragen naast die van de dienst. Is er een variant gekozen, dan
zijn `totals` en de bedragen van de regels die van de gekozen variant, zoals de
app ze toont. Regels van andere varianten blijven in het project staan.

`totals` is het totaal van de begroting. Is er meer- en minderwerk vastgelegd bij
de uitvoering, dan toont de app bovenin de aanneemsom met die wijzigingen; die
rekent de dienst niet uit.

De dienst rekent met de regels zoals ze zijn meegestuurd. De app zet een bestand
in een ouder formaat bij het openen eerst om, en vult dan ook ontbrekende
standaardopslagen en btw aan. Een project zonder `version` geldt als het oudste
formaat; stuur dus `version` mee. Komt de app daardoor op een ander totaal, dan
staat in het antwoord `warnings: [{ code: "OLD_FILE_FORMAT", message }]`. Open en
bewaar het bestand dan eerst in de app. `UNSUPPORTED_FORMAT` betekent dat de app
van deze versie het bestand niet kan openen.

### Voorbeeld met curl

```sh
curl http://127.0.0.1:8080/v1/health
curl -H "Authorization: Bearer $SLEUTEL" http://127.0.0.1:8080/v1/tools

curl -H "Authorization: Bearer $SLEUTEL" -H 'Content-Type: application/json' \
  -d '{"project":{"version":"2.4.0","schedule":{"tarieven":{"A":64}},"items":[
        {"id":"post","rowType":"begrotingspost","quantity":10},
        {"id":"regel","parentId":"post","rowType":"regel","quantity":10,"normQuantity":0.5,"normFactor":1,"tariefGroep":"A"}]}}' \
  http://127.0.0.1:8080/v1/tools/get_project_totals

# Een opgeslagen begroting doorrekenen
jq '{project: .}' begroting.ifcCalc | curl -H "Authorization: Bearer $SLEUTEL" \
  -H 'Content-Type: application/json' --data-binary @- http://127.0.0.1:8080/v1/tools/calculate_project

# Dezelfde bewerkingen via MCP
curl -H "Authorization: Bearer $SLEUTEL" -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' http://127.0.0.1:8080/mcp
```

De sleutels worden door de beheerder verstrekt. `OPENAEC_API_SLEUTELS` of
`API_KEY_SHA256` bevat uitsluitend SHA-256-digests, gescheiden door komma,
puntkomma of witruimte. De twee namen betekenen hetzelfde; staan ze allebei
ingesteld, dan gelden de sleutels uit beide.
De client stuurt de oorspronkelijke sleutel als `Authorization: Bearer ...`.
De server vergelijkt hashes met een timingbestendige vergelijking en weigert
zonder geldige digestconfiguratie te starten. Gebruik minstens 32 willekeurige
bytes voor sleutels en zet TLS op de load balancer. Logboeken bevatten alleen
request-id, methode, bekend pad (anders `(unknown)`), status en foutcode; geen
headers of begrotingsinhoud.

Voor een lokale rooktest met een tijdelijke sleutel:

```sh
npm ci
npm run build:server
node --input-type=module -e 'import fs from "node:fs"; import {randomBytes,createHash} from "node:crypto"; const key=randomBytes(32).toString("hex"); fs.writeFileSync("/tmp/ocs-api-key",key,{mode:0o600}); console.log(createHash("sha256").update(key).digest("hex"));'
# Zet de afgedrukte hash in OPENAEC_API_SLEUTELS voordat je start.
OPENAEC_API_SLEUTELS=<SHA256_DIGEST> npm run start:server
```

Gebruik in een tweede terminal `curl http://127.0.0.1:8080/v1/health`. Stuur
daarna het voorbeeldproject ingepakt in `{"project": ...}` naar de rekentool.
`npm run test:server` voert dit automatisch uit, inclusief een externe officiële
MCP SDK-client en exacte vergelijking met de pure kern. Deel nooit de
tijdelijke sleutel; verwijder `/tmp/ocs-api-key` na de test.

De drie recept-tools staan beschreven in [kostenrecepten.md](kostenrecepten.md).

## Limieten en fouten

Standaard: 2 MiB requestbody, 20.000 regels, maximaal 256 niveaus, twee
gelijktijdige workerthreads van hoogstens 320 MB en 300 seconden per
berekening. Twee gewone begrotingen tegelijk blijven zo ruim binnen 1 GB geheugen.
Een `compare_cost_variants` met honderden varianten van een groot recept kan veel
meer vragen (gemeten: 866 MB voor één verzoek). Tot en met 2026.52.1 was
dat 5 MiB en vier tegelijk. Instellen kan met:

| Variabele | Standaard |
| --- | --- |
| `OPENAEC_API_MAX_BODY_BYTES` | `2097152` |
| `OPENAEC_API_MAX_CONCURRENT` | `2` |
| `OPENAEC_API_TIMEOUT_MS` | `300000` |
| `PORT` en `HOST` | `8080` en `0.0.0.0` |

Een volle service retourneert direct 503 met `Retry-After: 1`; er is geen
onbegrensde wachtrij. Een timeout termineert de worker. Ongeldige JSON geeft
400, te grote input 413 en een timeout 504. Onvolledige of onjuiste invoer geeft
422, met in `melding` welk veld het betreft (tot en met 2026.52.1 was dat 400;
de `error_code` is gelijk gebleven). REST-fouten bevatten `error_code`, `melding`, `remedie` en
`request_id`. MCP-toolfouten hebben `isError: true` met dezelfde foutinhoud;
protocolfouten volgen de MCP SDK.

Browser-origins worden standaard geweigerd. `OPENAEC_ALLOWED_ORIGINS` is een
optionele komma-gescheiden toelating voor de origincontrole, geen algemene
CORS-proxy. De bedoelde route is server-naar-server via SuperCloud.

## Container en AWS

`Dockerfile` levert een Node.js 22-container met twee gebundelde modules,
notices, healthcheck en de niet-rootgebruiker `node`. De CI bouwt de container
voor `linux/amd64` en `linux/arm64` en test beide met een alleen-lezen
bestandssysteem, 1 GB geheugen en 2 cpu. Op een releasetag pusht zij
het geteste image naar
`ghcr.io/openaec-foundation/open-calc-studio-api:<jaar.week.patch>`, één tag
voor beide architecturen (vanaf de eerste release na 2026.52.1), en bewaart
de registrydigest plus commit als releasebewijs. OCI-labels bevatten versie,
commit, bron en licentie. Lokaal kan dit met `docker build -t ocs-api .`;
zonder ingestelde digests stopt de container.

`deploy/aws/fargate.json` beschrijft ECS/Fargate, private taken zonder publiek
IP, HTTPS-ALB met ACM-certificaat, healthcheck, beperkte security groups,
CloudWatch-retentie, Secrets Manager en een taakrol zonder extra bevoegdheden.
De execution role krijgt alleen het genoemde secret naast de ECS-execution
rechten. Lever bestaande VPC/subnets, een certificaat, een digest-pinned
image-URI en een secret-ARN met de digestlijst aan. Private subnets vereisen
uitgaand registry-/Secrets Manager-/loggingverkeer via NAT of endpoints;
gebruik een openbaar containerimage of spiegel het image naar ECR. Privé-GHCR
vereist extra registrycredentials, die dit template niet instelt. Een eigen
KMS-key voor het secret vereist aanvullende, gericht ingestelde
decryptrechten. De ALB-hostnaam moet bij het certificaat en je DNS passen.

Dit is geen automatische productiedeploy. Het template slaagt voor
`cfn-lint deploy/aws/fargate.json`; een echte AWS-uitrol, TLS/DNS-configuratie,
IAM-controle en rooktest op de AWS-URL staan nog open. Docker en AWS CLI waren
hier lokaal niet beschikbaar; containeruitvoering moet door CI worden
bevestigd. Zie [acceptatiestatus](issue-readiness.md).
