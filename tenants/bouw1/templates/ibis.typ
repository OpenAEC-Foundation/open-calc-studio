// IBIS-stijl Begroting Report Template
// Rendered via typst-as-lib from Open Calc Studio.
// Lookalike of the IBIS-TRAD calculatie-uitdraai (landscape, blauwe hoofdstukken).
// Brand-neutraal: logos worden meegegeven als bytes (logo-left.png / logo-right.png).

#let data = json("data.json")

// Rapportteksten in de rapporttaal (data.labels, platte keys uit de
// report-namespace). Zonder labels (of bij een lege vertaling) de
// Nederlandse tekst, zodat het sjabloon ook zonder frontend werkt.
#let labels = data.at("labels", default: (:))
#let L(key, nl) = {
  let v = labels.at(key, default: nl)
  if v == none or v == "" { nl } else { v }
}

// Rapporttaal. Typst leidt de leesrichting af uit de taal: Arabisch,
// Perzisch, Urdu en Hebreeuws lopen van rechts naar links. Uitlijning in dit
// sjabloon is daarom `start`/`end` in plaats van links/rechts.
#set text(lang: data.at("lang", default: "nl"))

// Page setup: dynamic size and orientation from data
// Papier: a4, a3, letter of tabloid (de app stuurt de naam in kleine letters).
#let page-size = (a3: "a3", letter: "us-letter", tabloid: "us-tabloid").at(data.at("page_size", default: "a4"), default: "a4")
#let is-landscape = data.at("page_orientation", default: "landscape") == "landscape"

// IBIS colour palette
#let col-chapter = rgb("#bfe3ee")   // hoofdstuk: lichtblauw/cyaan
#let col-subhead = rgb("#e3f2f8")   // subkop: lichter
#let col-subtotal = rgb("#dfe7ea")  // subtotaal: grijsblauw
#let col-line = rgb("#9fb6bf")
#let col-line-light = rgb("#d0dde2")
#let col-changed = rgb("#f8d9c0")   // gewijzigde regel: zacht oranje
#let show-changes = data.at("report_show_changes", default: false)

#set page(
  page-size,
  flipped: is-landscape,
  margin: (left: 8mm, right: 8mm, top: 34mm, bottom: 13mm),
  header: context {
    set text(font: "Liberation Sans", size: 6pt, fill: rgb("#000"))
    v(6mm)
    block(width: 100%, {
      grid(
        columns: (1fr, 70pt),
        align: (start, end),
        // Left: project header block
        {
          grid(
            columns: (auto, auto),
            column-gutter: 4pt,
            row-gutter: 1.2pt,
            align: (start, start),
            text(weight: "bold", L("meta.documentName", "Documentnaam")), text(data.at("document_name", default: "")),
            text(weight: "bold", L("meta.project", "Project")), text(data.project_name),
            text(weight: "bold", L("meta.projectNumber", "Projectnummer")), text(data.project_number),
          )
          v(1.5pt)
          grid(
            columns: (auto, auto, 14pt, auto, auto),
            column-gutter: 4pt,
            row-gutter: 1.2pt,
            align: (start, start, start, start, start),
            text(weight: "bold", L("meta.referenceDate", "Peildatum") + ":"), text(data.at("report_date", default: "")), [],
              text(weight: "bold", L("meta.client", "Opdrachtgever") + ":"), text(data.client),
            text(weight: "bold", L("meta.estimator", "Calculator")), text(data.author), [],
              text(weight: "bold", L("meta.expert", "Expert") + ":"), text(data.at("expert", default: "")),
          )
        },
        // Right: logo
        image("logo-right.png", width: 70pt),
      )
    })
    v(1.5pt)
    line(length: 100%, stroke: 0.5pt + rgb("#000"))
  },
  footer: context {
    set text(size: 6pt, fill: rgb("#000"), font: "Liberation Sans")
    line(length: 100%, stroke: 0.3pt + col-line)
    v(2pt)
    grid(
      columns: (1fr, auto),
      align: (start, end),
      text(size: 6pt, data.at("document_name", default: "")),
      text(size: 7pt, L("footer.pageOf", "Pagina: {{page}} van {{total}}")
        .replace("{{page}}", str(counter(page).get().first()))
        .replace("{{total}}", str(counter(page).final().first()))),
    )
  },
)

// Default text style
#set text(font: "Liberation Sans", size: 6pt, fill: rgb("#000"))

// Rapporttitel (getoond voor de directiebegroting-stijl)
#let report-title = data.at("report_title", default: "")
#if report-title != "" {
  v(2pt)
  align(center, text(size: 11pt, weight: "bold", report-title))
  v(3pt)
}

// ── Hoofdtabel kolommen ──
// Stabucode | S | Omschrijving | Hoeveelheid | Eh | Uurnorm | Uren | Materiaal | Materieel | Onderaan | Eenheidsprijs | TOTAAL
#let is-directie = data.at("style", default: "ibis") == "directie"
// De directiebegroting toont volledige hiërarchische STABU-codes (bv.
// "21.50.10-a.01>a") in de eerste kolom; die krijgt daarom flink meer breedte,
// zodat lange codes niet in de omschrijving overlopen.
#let col-widths = if is-directie {
  (70fr, 8fr, 196fr, 34fr, 20fr, 28fr, 28fr, 46fr, 46fr, 46fr, 48fr, 52fr)
} else {
  (34fr, 8fr, 230fr, 36fr, 22fr, 30fr, 30fr, 46fr, 46fr, 46fr, 48fr, 52fr)
}
// De codekolom draagt de naam van het Nederlandse coderingsstelsel en blijft
// daarom onvertaald.
#let headers = (
  if is-directie { "StabuKalk" } else { "Stabucode" },
  L("columns.verrekenbaarS", "S"),
  L("columns.description", "Omschrijving"),
  L("columns.quantity", "Hoeveelheid"),
  L("columns.unitShort", "Eh"),
  L("columns.hoursNorm", "Uurnorm"),
  L("columns.hours", "Uren"),
  L("columns.material", "Materiaal"),
  L("columns.equipment", "Materieel"),
  L("columns.subcontractLong", "Onderaan."),
  L("columns.unitPrice", "Eenheidsprijs"),
  L("columns.totalUpper", "TOTAAL"),
)

// Right-aligned numeric columns (0-based): Hoeveelheid(3), Uurnorm(5), Uren(6),
// Materiaal(7), Materieel(8), Onderaan(9), Eenheidsprijs(10), TOTAAL(11)
#let right-cols = (3, 5, 6, 7, 8, 9, 10, 11)
// Centered columns: S(1), Eh(4)
#let center-cols = (1, 4)

#let fmt-cell(idx, val, bold: false) = {
  let content = if bold { text(weight: "bold", val) } else { val }
  if idx in right-cols { align(end, content) }
  else if idx in center-cols { align(center, content) }
  else { content }
}

// Render one chapter section (all rows belonging to one top-level hoofdstuk)
#let render-chapter(chapter) = {
  table(
    columns: col-widths,
    stroke: none,
    inset: (x: 1.5pt, y: 1.4pt),
    align: start,

    // Header row (repeats on page breaks)
    table.header(
      table.hline(stroke: 0.5pt + rgb("#000")),
      ..headers.enumerate().map(((idx, h)) => table.cell(
        fill: rgb("#e8eef0"),
        {
          set text(size: 5pt, weight: "bold")
          if idx in right-cols { align(end, h) }
          else if idx in center-cols { align(center, h) }
          else { h }
        },
      )),
      table.hline(stroke: 0.5pt + rgb("#000")),
    ),

    // Chapter title row (blauwe achtergrond, full width via colspan)
    table.cell(colspan: 12, fill: col-chapter, inset: (x: 2pt, y: 2.5pt),
      text(size: 7.5pt, weight: "bold", chapter.title)),

    // Data rows
    ..chapter.rows.map(row => {
      let vals = (row.stabucode, row.s, row.omschrijving, row.hoeveelheid, row.eh, row.uurnorm, row.uren, row.materiaal, row.materieel, row.onderaan, row.eenheidsprijs, row.totaal)

      if row.is_subtotal {
        (
          table.hline(stroke: 0.5pt + col-line),
          ..vals.enumerate().map(((idx, v)) => table.cell(
            fill: col-subtotal,
            fmt-cell(idx, v, bold: true),
          )),
          table.hline(stroke: 0.5pt + col-line),
        )
      } else if row.level == 0 {
        // hoofdstuk-niveau regel binnen sectie (zelden) — blauw
        (
          ..vals.enumerate().map(((idx, v)) => table.cell(
            fill: col-chapter,
            fmt-cell(idx, v, bold: true),
          )),
          table.hline(stroke: 0.4pt + col-line-light),
        )
      } else if row.level == 1 {
        // subkop — lichter
        (
          ..vals.enumerate().map(((idx, v)) => table.cell(
            fill: col-subhead,
            fmt-cell(idx, v, bold: true),
          )),
          table.hline(stroke: 0.4pt + col-line-light),
        )
      } else {
        // normale regel — gewijzigde regels krijgen een zacht-oranje fill
        let row-fill = if show-changes and row.at("changed", default: false) { col-changed } else { none }
        (
          ..vals.enumerate().map(((idx, v)) => table.cell(
            fill: row-fill,
            fmt-cell(idx, v),
          )),
          table.hline(stroke: 0.4pt + col-line-light),
        )
      }
    }).flatten()
  )

  v(5pt)
}

// ── Footer-cascade (TOTALEN) IBIS-stijl ──
#let render-totalen(totalen) = {
  v(4pt)
  // Header bar
  text(size: 8pt, weight: "bold", L("staart.title", "Staart"))
  v(2pt)

  // Symbol | Omschrijving | % / grondslag | Post (Totaal) | Totaal generaal
  let tot-widths = (16fr, 200fr, 60fr, 70fr, 80fr)
  let tot-headers = ("", L("columns.description", "Omschrijving"), "%", L("columns.total", "Totaal"), L("columns.grandTotal", "Totaal generaal"))

  table(
    columns: tot-widths,
    stroke: none,
    inset: (x: 2pt, y: 2pt),

    table.header(
      table.hline(stroke: 0.5pt + rgb("#000")),
      ..tot-headers.enumerate().map(((idx, h)) => table.cell({
          set text(size: 5pt, weight: "bold")
          if idx >= 2 { align(end, h) } else { h }
        },
      )),
      table.hline(stroke: 0.5pt + rgb("#000")),
    ),

    ..totalen.rows.map(row => {
      // % column shows percentage if present else grondslag (bedrag)
      let pct-or-base = if row.percentage != "" { row.percentage } else { row.bedrag }
      let vals = (row.symbol, row.label, pct-or-base, row.post, row.totaal)
      (
        ..vals.enumerate().map(((idx, v)) => table.cell(
          fill: if row.is_bold { col-subtotal } else { none },
          {
            let content = if row.is_bold { text(weight: "bold", v) } else { v }
            if idx >= 2 { align(end, content) }
            else if idx == 0 { align(center, content) }
            else { content }
          },
        )),
        table.hline(stroke: 0.3pt + col-line-light),
      )
    }).flatten()
  )
}

// === Main document ===

// Chapters
#for chapter in data.chapters {
  render-chapter(chapter)
}

// Staart / Totalen
#if data.totalen != none {
  render-totalen(data.totalen)
}
