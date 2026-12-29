# Open Calc Studio MCP Server

MCP (Model Context Protocol) server for interacting with Open Calc Studio budget files.

The same MCP server now exposes the live desktop through `app_list_actions`,
`app_action`, `app_get_state`, `app_open_budget`, `app_save_budget`,
`app_open_pdf` and `app_open_ifc`. This includes the JSON-callable store actions,
plus file operations, PDF measurement editing and IFC-Lite selection/takeoff.
Use [the desktop MCP guide](../docs/mcp-desktop.md) for exact workflows.
The existing unprefixed tools operate on a separate in-memory file project;
use `app_*` consistently when working on the live desktop document.
Unsupported vendor formats and GAEB exports other than the X84 bid remain unsupported.

The server also offers the twelve `calc_*` tools of the SuperCloud assistant
(`window.__OPDS_APP__` in the hosted build) under the same names:
`calc_get_budget_summary`, `calc_get_items`, `calc_new_budget`,
`calc_create_budget_structure`, `calc_preview`, `calc_apply`, `calc_undo`,
`calc_list_actions`, `calc_action`, `calc_command_search`, `calc_command_list` and
`calc_command_run`. Their definitions come from
`src/services/mcp/siteAppTools.json`, the file the platform build ships as
`mcp-tools.json`; `src/calcTools.ts` registers them and forwards each call as
the app command `calc.tool` with `{ name, args }` to the running desktop app,
where the same code runs as in the browser. On the desktop the export,
recovery and second-screen actions are not refused. A prompt or skill written
for the site therefore works unchanged against the desktop. The older tool
names keep working. `calc_command_search` and `calc_command_run` give every
[command](../docs/commands.md) of the app under a fixed name; the search also works
while the app is closed. See [the desktop MCP guide](../docs/mcp-desktop.md#de-calc_-tools-van-de-supercloud-assistent).

## Setup

```bash
cd mcp-server
npm install
```

## Usage

```bash
npm start
```

Or via Claude Desktop / claude code config:

```json
{
  "mcpServers": {
    "open-calc-studio": {
      "command": "npx",
      "args": ["tsx", "src/index.ts"],
      "cwd": "<path-to-repo>/mcp-server"
    }
  }
}
```

## Tools

### Exchange files

- `get_capabilities`: machine-readable list of supported formats and gaps.
- `open_budget`: native `.ifcCalc`/`.ocs`/`.ifcx`/`.json`, IBIS `.xtb`,
  WpCalc `.calc`/`.mdb`, FIEBDC `.bc3`, CUF `.cuf`, RAW `.rsx`, ÖNORM
  `.onlv`/`.onlb`, and GAEB DA XML `.x81`/`.x82`/`.x83`/`.x86`/`.x87`.
  A file without markups, tax or rounding gets those rows, markups at 0 %, and a
  warning says so. `grandTotal` includes tax: set the tax row to 0 if
  the prices already include it.
- `apply_gaeb_x84`: apply prices from an X84 offer to matching positions in
  an open X83 budget; unmatched or ambiguous positions fail without edits.
- `export_gaeb_x84`: write a priced X84 bid on the X83 the open budget was
  imported from (same item numbers, IDs and structure; markups spread over the
  unit prices; alternatives and contingency items out of the totals). The bidder
  comes from the company details unless passed. Never overwrites a file.
- `export_exchange_file`: write a **new** `.bc3`, `.onlv`, `.cuf`, TRADXML or
  `.rsx` file. Existing output files are never overwritten.
- `save_budget`: save the working project as native JSON, or as IFCX for an
  `.ifcx` path. In an `.ifcx` everything other software put there stays. Opening
  another exchange format never causes a save to overwrite that source.

GAEB import currently covers the BoQ hierarchy, item descriptions, units,
quantities and unit prices. It warns about fields it cannot preserve; it is
not a certified GAEB round-trip implementation. An imported X84 is a price-only
overlay, not a standalone budget. `export_gaeb_x84` writes a bid on the X83 of
the open budget (GAEB DA XML 3.1, 3.2 or 3.3) with its item numbers, IDs and
structure; discounts, a markup rate and lots (`LotGrp`) are not supported. Proprietary `.ost`/`.osp`, `.dcf` and `.xpwe` files
are not supported.

### Cost recipes

`list_cost_recipes`, `evaluate_cost_recipe` and `compare_cost_variants` calculate the direct cost of one
building element (timber joist floor, precast concrete pile, steel tube pile, or an own recipe) from its
dimensions, and rank design variants by cost. No budget needs to be open. A variant passed with
`"feasible": false` is never the cheapest. The built-in prices and labour norms are indicative; pass own
`prices`. See [docs/kostenrecepten.md](../docs/kostenrecepten.md).

### `export_pdf`

Generate a PDF report from the standalone server's current project. Call
`open_budget` first. This does not export the live desktop document.

**Input:**

| Parameter    | Type   | Required | Description |
|-------------|--------|----------|-------------|
| `outputPath`| string | Yes      | Output PDF path, resolved against the server's working directory |
| `reportView`| string | No       | `werkbeschrijving`, `hoofdaanneming`, `onderaanneming`, `inschrijfstaat`, `nacalculatie`, `bouw1` (default), or `offerte` |

**Output:**

```json
{
  "success": true,
  "pdfPath": "/path/to/output.pdf"
}
```

**How it works:**

The tool looks for `gen_pdf` in this repository's `src-tauri/target/release`
or `debug` directory. Build it first:

```bash
cd src-tauri
cargo build --release --bin gen_pdf
```

The binary accepts: `gen_pdf <input.ifcx> <output.pdf>`

The standalone tool does not currently discover the generator from an installed
app or a relocated server bundle. For the running desktop document, use its
[`POST /api/v1/export/pdf`](../docs/api/README.md) endpoint. The separate
headless HTTP service provides calculation tools; it does not expose PDF export.

## Development

```bash
npm run build   # Compile TypeScript
npm start       # Run with tsx (dev)
```

## Shared calculation core

MCP now uses the application's calculator and native project reader, also
available as `@openaec/open-calc-studio/core`. This keeps markups, hourly rates,
rounding and VAT consistent between the UI and server.

From the repository root:

```sh
npm run build:lib
npm --prefix mcp-server ci
npm --prefix mcp-server run test:calculator
npm --prefix mcp-server run test:exchange
npm --prefix mcp-server run bundle
```

The integration test runs the real stdio server, edits temporary budgets, and
compares all line totals and the complete summary against the built library
for the sample, direct hourly rates and mixed VAT.

`calc_command_list` remains available with its released `{ total, commands, note? }` response and parameter-name search. New clients should use `calc_command_search`; both discovery tools work with the desktop app closed.
