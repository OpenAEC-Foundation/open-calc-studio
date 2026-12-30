# Open Calc Studio

Open-source construction cost estimating for desktop, browser and embedded applications.

[![License](https://img.shields.io/badge/license-LGPL--3.0--only-blue)](LICENSE)
[![Release](https://img.shields.io/github/v/release/OpenAEC-Foundation/open-calc-studio)](https://github.com/OpenAEC-Foundation/open-calc-studio/releases/latest)
[![Build](https://github.com/OpenAEC-Foundation/open-calc-studio/actions/workflows/build.yml/badge.svg)](https://github.com/OpenAEC-Foundation/open-calc-studio/actions/workflows/build.yml)

**[Download the latest release](https://github.com/OpenAEC-Foundation/open-calc-studio/releases/latest)** · **[Try the browser app](https://open-calc-studio.open-aec.com/)** · [User guide](docs/user-guide.md) · [Nederlandse handleiding](docs/gebruikershandleiding.md)

Build an estimate, bring in spreadsheet/PDF/IFC quantities, review the sources
and prices, and prepare reports. Use the full editor or follow the guided
workflow; both work on the same project.

## Screenshots

Estimate editor with the public single-family-house example (screenshots from 2026.45.0):

[![Open Calc Studio 2026.45.0 estimate editor with workspace navigation, cost lines and live project total](docs/screenshots/2026.45.0/estimate.jpg)](docs/screenshots/2026.45.0/estimate.jpg)

<details>
<summary>More screenshots: guided estimate, review center and Prompt &amp; Estimate</summary>

### Guided estimate

Choose **Guided estimate** in the sidebar to work through project details,
quantities, costs, surcharges/VAT and review. Return with **Open full editor**.

[![Guided estimate with five steps and the quantities workspace](docs/screenshots/2026.45.0/guided-estimate.jpg)](docs/screenshots/2026.45.0/guided-estimate.jpg)

### Review center

Choose **Review center** to inspect price, quantity-source and unit checks.
The same workspace opens catalogue-price updates and source-revision comparisons.

[![Review center with price, source and unit filters and revision and price-update actions](docs/screenshots/2026.45.0/review-center.jpg)](docs/screenshots/2026.45.0/review-center.jpg)

### Prompt & Estimate

Off by default: switch it on under **File › Extensions**. **Prompt & Estimate** then
keeps the estimating assistant beside the grid.
Review a financial proposal before applying it. Free questions need an AI model of
your own, set in the desktop app under **Preferences › AI model**. The screenshot shows the interface without sending a prompt.

[![Prompt and Estimate workspace with assistant examples beside the open estimate](docs/screenshots/2026.45.0/prompt-estimate.jpg)](docs/screenshots/2026.45.0/prompt-estimate.jpg)

</details>

Captured from the live web app on **5 November 2026**, version **2026.45.0**,
using public sample data. [Screenshot sources](docs/screenshots/2026.45.0/README.md).

## Start with a sample

1. Open the [browser app](https://open-calc-studio.open-aec.com/) or install a desktop package below.
2. Use **Projects & files** to open an estimate or the example project.
3. Edit in **Estimate**, or choose **Guided estimate** for the five-step route.
4. Use **Review center** to inspect sources, units and prices before delivery.
5. Save the project; a new one becomes an `.ifcx` file. In a standalone browser, saving downloads a copy;
   a hosted session saves through its site's storage contract.

## New in 2026.53.0

**Execution** tracks progress by payment period, with extra and omitted work and
a payment certificate. The order list adds up the material of an estimate.
Measure DXF drawings, count items on PDFs, fill prices in a client's Excel
workbook and keep your own prices. New estimates default to `.ifcx`.
**Check VAT after importing tax-inclusive prices** to avoid counting tax twice.
[Release notes and known limits](docs/release-notes/v2026.53.0.md).

## New in 2026.52.1

The AppImage uses the system display libraries to fix a blank window with
recent Linux graphics drivers. [Linux fix](docs/release-notes/v2026.52.1.md).

## New in 2026.52.0

Five tutorials in Help show how to make an estimate, measure, use the price
library, set hours and markups, and print a quotation. Markups can be renamed,
reordered, added and removed. Cost recipes work out one building element from
its dimensions, with indicative prices. **Save as** can write a complete
estimate as `.ifcx`; `.ifcCalc` stays the normal working file. Spain and Mexico
have eight project documents. This release also fixes saving, undo, amounts and
exports. Removing a variant now moves its rows to the variant above it.
[Release notes and remaining limitations](docs/release-notes/v2026.52.0.md).

## New in 2026.51.0

Use contextual Help/F1, ranked button search and a short screen tour. Review
hours and markups with per-line hourly wages, inspect the total breakdown, and
assign selected estimate rows to variants. Measurement sheets support own
columns, formulas/references and PDF export; supported Open Planner Studio IFC
files can supply an estimate structure.

Reports now remember A4, A3, Letter or Tabloid. Tax captions follow the project
country, including GST and IVA, and live MCP can select the project country.
Country selection applies the available currency/tax presets; it does not convert
prices. Existing price-library and import features remain available.
[Release notes and remaining limitations](docs/release-notes/v2026.51.0.md) ·
[Price library format](docs/price-library-format.md).

[![Own price library with two synthetic articles, including one without a price](docs/screenshots/2026.48.0/price-library.jpg)](docs/screenshots/2026.48.0/price-library.jpg)

Actual web UI, 24 November 2026. The articles are synthetic test data.
[Capture details](docs/screenshots/2026.48.0/README.md).

Project-country captions, taken with 2026.51.0 (public example set to Australia):

[![Hours and markups with GST captions for an Australian project](docs/screenshots/2026.51.0/hours-gst.jpg)](docs/screenshots/2026.51.0/hours-gst.jpg)

Actual browser UI, 15 December 2026.
[Capture details and acceptance boundaries](docs/screenshots/2026.51.0/README.md).

## Downloads

**Upgrade note:** production capacity now divides both hours and labour cost on
rate-group lines. Existing estimates with capacity other than 1 may show lower
labour totals. [Calculation changes](docs/release-notes/v2026.46.0.md).

The signed **2026.53.0** release is available for all three desktop platforms:

| Platform | Packages | Verification |
| --- | --- | --- |
| Windows x64 | [EXE](https://github.com/OpenAEC-Foundation/open-calc-studio/releases/download/v2026.53.0/Open.Calc.Studio_2026.53.0_x64-setup.exe), [MSI](https://github.com/OpenAEC-Foundation/open-calc-studio/releases/download/v2026.53.0/Open.Calc.Studio_2026.53.0_x64_en-US.msi) | Authenticode; installed app, uninstaller and native DLL checked in CI |
| macOS Intel + Apple Silicon | [Universal DMG](https://github.com/OpenAEC-Foundation/open-calc-studio/releases/download/v2026.53.0/Open.Calc.Studio_2026.53.0_universal.dmg) | Developer ID, Apple notarization, Gatekeeper and stapled ticket |
| Linux x64 | [AppImage](https://github.com/OpenAEC-Foundation/open-calc-studio/releases/download/v2026.53.0/Open.Calc.Studio_2026.53.0_amd64.AppImage), [DEB](https://github.com/OpenAEC-Foundation/open-calc-studio/releases/download/v2026.53.0/Open.Calc.Studio_2026.53.0_amd64.deb), [RPM](https://github.com/OpenAEC-Foundation/open-calc-studio/releases/download/v2026.53.0/Open.Calc.Studio-2026.53.0-1.x86_64.rpm) | Detached OpenPGP signatures and the public key accompany the packages |

The [release page](https://github.com/OpenAEC-Foundation/open-calc-studio/releases/tag/v2026.53.0)
also includes checksums, updater signatures/manifest, the signed Windows DLL
archive, and SDK, hosted-web and headless-API packages. Snap and updater
metadata carry separate checksum files. The [Snap Store](https://snapcraft.io/open-calc-studio) also offers 2026.53.0 for amd64.
The project remains in public testing.

[Signature verification](docs/desktop-builds.md) · [macOS startup help](docs/macos-startup.md) · [Release notes](docs/release-notes/v2026.53.0.md)

## Run from source

For a local web application, install Node.js 22.18 or newer and run:

```sh
git clone --recurse-submodules https://github.com/OpenAEC-Foundation/open-calc-studio.git
cd open-calc-studio
npm ci
npm run dev
```

Open [localhost:4200](http://localhost:4200/). To package the desktop application, install Rust and the [Tauri system prerequisites](https://v2.tauri.app/start/prerequisites/), then run:

```sh
npm --prefix mcp-server ci
npm --prefix mcp-server run bundle
npm run tauri -- build
```

For the mobile browser, serve a web build over HTTPS. Android and iPhone use the same project format and calculator. Native-only reporting and IFC/PDF workspaces remain in the desktop interface. [Mobile guide](docs/mobiele-webapp.md).

## Features

- Navigable structure tree with synchronized selection, drag-and-drop, context-menu moves and depth controls.
- Per-estimate currency and explicit number notation; changing currency never converts amounts.
- [Shared OpenAEC IFCX import](docs/ifcx-interoperability.md), retaining model references, source rates and rounded amounts while keeping everything other tools put in the file.
- Hierarchical estimates with chapters, cost items, production norms, hourly rates, resource classifications, overhead, profit, mixed VAT and rounding.
- Editable grid, spreadsheets, variants, snapshots, reports, quantities from IFC-Lite and persisted PDF measurements.
- General Excel/CSV column mapping, including Spanish headers, hierarchical chapter codes and labour/material/equipment cost splits.
- Catalogue price provenance, selective price updates and source-revision review with undo; multi-document recovery and native saves with a previous-version backup.
- Optional five-step **calculation wizard** sharing the editor's project and calculator, with a direct return to the full editor.
- **Prompt & Begroot** with financial previews, changed-row details and assumptions; approve or undo a complete proposal as one transaction.
- Save task workspaces for measuring, estimating and review, including panel widths, zoom and columns. Open PDF drawings or quantity origins on a synchronized, read-only second screen.
- Inspect quantity provenance from PDF, IFC or spreadsheet sources, with saved source identity, page/object references, calculation and missing-source/unit warnings.
- **Review center** in the sidebar: live price, source and unit checks for the active variant, with category filters, exact row navigation and a return button. Also available on mobile, through desktop MCP and as the pure SDK function `reviewBudget`.
- Import/export for native `.ifcCalc`, BC3, ÖNORM A 2063, CUF/RSX and IFC; GAEB X83 import with priced X84 bid export (GAEB DA XML 3.1–3.3; limits in [docs/wereldwijde-uitwisseling.md](docs/wereldwijde-uitwisseling.md#gaeb-da-xml)); importers for legacy Dutch tools, IBIS-TRAD and spreadsheets.
- Open a planning from [Open Planner Studio](https://github.com/OpenAEC-Foundation/open-planner-studio) (its IFC file) as an estimate: phases become chapters, tasks become items, and assigned resources become lines with hours × rate, worked out the way the planner does. See [format support and limitations](docs/wereldwijde-uitwisseling.md).
- A workspace with persistent navigation, a project header and live estimate total, using official [OpenAEC Blueprint](docs/blueprint-alignment.md) typography, local fonts and five themes. Project files open in a drawer; spreadsheet tabs stay beside the estimate.
- Hosted platform build with optional `window.openaecHost` storage, file versions and conflict protection; no own accounts, user extensions or personal AI keys in this build.
- React/JavaScript SDK, isolated iframe embedding, standalone stdio MCP, desktop automation API, and a separate authenticated headless REST/HTTP-MCP calculation service.

The application includes **File → Help** and contextual **F1** help,
with topic search and a button finder. English and Dutch guides are generated
from the same bundled help topics, including a measurement-to-cost example and
an explanation of transferring planning data. See [release notes](docs/release-notes/v2026.53.0.md).

[NL gebruikershandleiding](docs/gebruikershandleiding.md) · [English user guide](docs/user-guide.md) · [Wiki sources](wiki/Home.md) · [Wizard](docs/calculation-wizard.md) · [Prompt & Begroot](docs/prompt-begroot.md) · [IFC-Lite](docs/ifc-lite-splitview.md) · [PDF integration](docs/pdf-studio-integration.md).

## Versions and delivery status

The published release is **2026.53.0**, using `year.ISOweek.patch`.
[Published releases and installers](https://github.com/OpenAEC-Foundation/open-calc-studio/releases/latest)
are listed separately from source changes. Product packages, Cargo and MCP
share the version. The published MSI uses `26.53.0` to fit the Windows major-version limit.
The `.ifcCalc` **file format is 2.4.0**, with its own compatibility policy.

Release CI runs the frontend and platform tests, builds the SDK and hosted/API
archives, and verifies signed installers for Windows, macOS and Linux before
creating a draft release. Publication follows review of those results.
Version 2026.52.0 passed 4,026 frontend tests, six platform-isolation tests and native
checks on all three OSes. [Verified artifacts and remaining blockers](docs/release-verification/2026.52.0.md).
An SDK release archive does not assert publication to the npm registry.

Real Android/iPhone acceptance, clean-machine installation and AWS deployment
remain open. Standalone production account sign-in requires a registered account
configuration. The DynLex work is a small research prototype, not a rewrite.
[Release notes](docs/release-notes/v2026.53.0.md) · [Issue acceptance matrix](docs/issue-readiness.md).

| Distribution | Interface and boundary | Documentation |
| --- | --- | --- |
| Desktop | Tauri 2; Windows x64, Linux x64, universal macOS installer workflows | [Build/signing](docs/desktop-builds.md) |
| Hosted web/mobile | Static platform build; host-owned storage and authentication | [SuperCloud contract](docs/supercloud.md) |
| React/JS SDK | `@openaec/open-calc-studio`, `/core`, `/isolated`, `/importers`, `/converters` | [Library integration](docs/library-integration.md) |
| Native library | Public ABI 1; Windows DLL, Linux .so, macOS .dylib build matrix; runs the desktop UI | [C/C# examples](packages/native/README.md) |
| Headless service | Five calculation tools (project totals and cost recipes) over REST and HTTP-MCP; no desktop or server file access | [Cloud API / AWS template](docs/cloud-api.md) |
| Standalone MCP | stdio; budget files, converters and an optional desktop bridge | [MCP setup](mcp-server/README.md), [desktop automation](docs/mcp-desktop.md) |

A native UI library is not the headless calculation API. An MCP server is not by itself an interactive Claude connector. See the acceptance matrix for what has actually been verified.

## Recovery, catalogue updates and source revisions

Open the **Review center** to compare catalogue prices or source revisions.
Projects retain the applied price source, date and catalogue version. Price
updates and IFC revision relinks are previewed, explicitly selected and undoable;
manual overrides, incompatible units/currencies and inactive variants are preserved.
PDF measurement exchange verifies `sourceHash`; legacy exports need explicit
approval and remain visibly unverified. IFC comparisons cover identity and named
quantities, not geometry-only changes.

A separate IndexedDB journal retains all open documents and snapshots when work
is modified. Recovery opens new estimates, without overwriting original files.
Native saves keep the previous version as `.bak` and replace the destination
through a temporary file. See the [user guide](docs/user-guide.md) and
[validation and performance evidence](docs/research/project-safeguards-2026-10-30/README.md).


## Account sign-in

Public builds keep standalone OpenAEC sign-in disabled. Hosted sessions use the
site's authentication. An explicitly enabled desktop build requires a registered
OIDC client and `OPENAEC_ACCOUNTS_CONFIG`; it no longer falls back to developer
hosts. See [account configuration and verification](docs/accounts-sign-in.md).

## Developers

```sh
npm run version:check
npm run test:version
npm run check:blueprint
npx tsc --noEmit
npm test -- --maxWorkers=2 --testTimeout=20000
npm run build
npm run build:platform -- --base /assets/open_aec/open-calc-studio/ --outDir dist-platform
npm run build:lib
npm run test:server
```

Use `npm run pack:lib` for the npm archive. Use `npm run build:server` for a standalone Node.js service; it refuses to start without configured key digests. Web, SDK, API and native distributions include notices and build metadata. [Library integration](docs/library-integration.md) explains independent instances and compatibility. [File format](docs/ifccalc-formaat.md) and [model/API reference](docs/API.md) describe the data boundary.

Prepare a calendar version with `node scripts/version.mjs next` or `node scripts/version.mjs set 2026.53.0`. The **Prepare calendar release** GitHub workflow creates a version PR. Before tagging, run `node scripts/check-ifcx-schema.mjs --strict` and resolve any differences with the published shared schema. Release CI checks `v<version>` against all packages, runs mandatory type/tests, builds platform/API/embed artifacts and requires verified desktop signing. It publishes a draft release on successful tagged builds. It does not deploy AWS.

## Docker

The graphical Linux app has a container build alongside the separate headless
API image. The desktop image is prepared from the release's exact `.deb`, tested
before release creation, and configured for publication after a stable release.

The **2026.53.0** image is published and signed, with provenance and an SBOM.
Anonymous access to its manifest was verified after publication. Run:

```sh
docker run --rm -p 127.0.0.1:3000:3000 -v /path/to/files:/openaec -v calc-config:/config \
  -e OPENAEC_LANGUAGE=nl -e OPENAEC_THEME=light \
  ghcr.io/openaec-foundation/open-calc-studio:2026.53.0
```

Open `http://localhost:3000`. With this command only your own computer can
reach the app; put a login in front of it before opening it to others.
The app runs as UID 1000, without FUSE,
root privileges or a GPU. Mounted folders must be writable by UID 1000.
`/config` persists settings; `/openaec` contains user files. Optional environment
variables: `OPENAEC_START_FILE` (a file under `/openaec`), `OPENAEC_RESOLUTION`
(default `1440x900`), `OPENAEC_LANGUAGE` (interface language code), and
`OPENAEC_THEME` (`light`, `dark`, `blueprint`, `high-contrast-dark`,
`high-contrast-light`, `system`). Existing preferences remain when no override is given.

Health: `GET /gezond`; it fails when the app/display/MCP process is unavailable.
The full MCP server listens at port **9743**, path `/mcp`, for the private container
network. Do not publish that port with `-p`; optionally set `OCS_MCP_TOKEN` for
Bearer authentication. REST/WS remain on container loopback. Optional analytics,
account, feedback and release-fetch services are disabled; no outbound service is
required for normal startup. The stream has no built-in account login: the
SuperCloud reverse proxy supplies authentication and TLS.

Runtime logs, an app screenshot and measured idle memory are uploaded as
`open-calc-studio-desktop-container-evidence`. The release-event workflow verifies
publication, cosign signatures and provenance/SBOM. These checks do not replace
an anonymous-pull check or acceptance in the actual SuperCloud environment.

## Contributing

Please use [Issues](https://github.com/OpenAEC-Foundation/open-calc-studio/issues) for reproducible bugs and proposals, and submit focused pull requests with relevant verification. Preserve calculator totals, native-file compatibility and host isolation. Use the pinned Blueprint assets and `--oa-*` roles; retain upstream license notices. Keep client estimates, credentials and generated build directories out of Git.

## License

Open Calc Studio code: **LGPL-3.0-only**, see [LICENSE](LICENSE) and [COPYING](COPYING). Blueprint CSS: **CC-BY-SA-4.0**; bundled fonts: **OFL-1.1**. Other bundled dependencies retain their respective licenses. [NOTICE.md](NOTICE.md) records attribution and distribution requirements. The Blueprint B2 icons have not been imported pending a clear license.

The embed npm package includes `LICENSE`, `COPYING` and `NOTICE.md` at its root;
web distributions also provide the product, Blueprint and font notices in `licenses/`.
