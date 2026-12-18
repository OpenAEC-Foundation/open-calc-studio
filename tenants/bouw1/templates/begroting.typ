// Bouw 1 Begroting Report Template
// Rendered via typst-as-lib from Open Calc Studio
// Voorbeeld-huisstijl (Bouw 1) voor Open Calc Studio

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

#set page(
  page-size,
  flipped: is-landscape,
  margin: (left: 10mm, right: 10mm, top: 37mm, bottom: 14mm),
  header: context {
    set text(font: "Liberation Sans", size: 6pt, fill: rgb("#000"))
    v(15mm)
    block(width: 100%, {
      grid(
        columns: (60pt, 1fr, 60pt),
        align: (start, center, end),
        image("logo-left.png", width: 60pt),
        {
          set text(size: 6.5pt)
          grid(
            columns: (auto, auto),
            column-gutter: 3pt,
            row-gutter: 1.5pt,
            align: (end, start),
            text(L("meta.sequenceNo", "Volgnr.") + ":"), text(data.project_number),
            text(L("meta.forAttentionOf", "T.b.v.") + ":"), text(data.client),
            text(L("meta.project", "Project") + ":"), text(data.project_name),
            text(L("meta.author", "Auteur") + ":"), text(data.author),
          )
          v(2pt)
          text(size: 10pt, weight: "bold", L("views.budget", "Begroting"))
        },
        image("logo-right.png", width: 60pt),
      )
    })
    v(2pt)
  },
  footer: context {
    set text(size: 6pt, fill: rgb("#000"), font: "Liberation Sans")
    line(length: 100%, stroke: 0.3pt + rgb("#b0b0b0"))
    v(2pt)
    text(size: 6pt, L("footer.terms", "Op al onze offertes zijn de algemene voorwaarden van toepassing. Deze voorwaarden zijn bij dit document als bijlage bijgesloten."))
    linebreak()
    text(size: 6pt, L("footer.sampleBrand", "Bouw 1 - Open Calc Studio voorbeeld huisstijl"))
    h(1fr)
    set text(size: 7pt)
    [#counter(page).display() - #counter(page).final().at(0)]
  },
)

// Default text style
#set text(font: "Liberation Sans", size: 6pt, fill: rgb("#000"))

// Right-align helper
#let rcell(content) = align(end, content)

// Column widths: use fractional units matching reference proportions.
// De Memo-kolom is verwijderd (was altijd leeg) en het Nr-veld is verbreed,
// zodat hiërarchische codes niet in de omschrijving overlopen.
// Hst(10) Par(10) Nr(22) Omschrijving(168) AantalEh(40) Norm(18) Uren(18) Tar(8) Loon(40) Prijs(34) Materiaal(34) Materieel(36) Stelpost(32) Ond.aann(36) Kosten/eh(38) Subtotaal(46) Totaal(60)
#let col-widths = (10fr, 10fr, 22fr, 168fr, 40fr, 18fr, 18fr, 8fr, 40fr, 34fr, 34fr, 36fr, 32fr, 36fr, 38fr, 46fr, 60fr)

// Table headers
#let headers = (
  L("columns.chapterShort", "Hst"),
  L("columns.paragraphShort", "Par"),
  L("columns.nr", "Nr"),
  L("columns.description", "Omschrijving"),
  L("columns.countUnit", "Aantal Eh."),
  L("columns.norm", "Norm"),
  L("columns.hours", "Uren"),
  L("columns.rateShort", "Tar."),
  L("columns.labour", "Loon"),
  L("columns.price", "Prijs"),
  L("columns.material", "Materiaal"),
  L("columns.equipment", "Materieel"),
  L("columns.provisionalSum", "Stelpost"),
  L("columns.subcontract", "Ond.aann."),
  L("columns.costPerUnit", "Kosten/eh"),
  L("columns.subtotal", "Subtotaal"),
  L("columns.total", "Totaal"),
)

// Right-aligned column indices (0-based): Loon(8), Prijs(9), Materiaal(10), Materieel(11), Stelpost(12), Ond.aann(13), Kosten/eh(14), Subtotaal(15), Totaal(16)
#let right-cols = (8, 9, 10, 11, 12, 13, 14, 15, 16)

// Format a cell value, right-aligning numeric columns
#let fmt-cell(idx, val, bold: false) = {
  let content = if bold { text(weight: "bold", val) } else { val }
  if idx in right-cols { align(end, content) } else { content }
}

// === Header is now rendered via page header (repeats on every page) ===

// Render a chapter section
#let render-chapter(chapter) = {
  // Chapter title; sticky houdt de kop bij de tabel eronder, zodat hij niet
  // los onderaan een pagina blijft staan.
  block(sticky: true, text(size: 10pt, chapter.title))
  v(2pt)

  // Chapter table
  table(
    columns: col-widths,
    stroke: none,
    inset: (x: 1pt, y: 1.5pt),
    align: start,

    // Header row (repeats on page breaks)
    table.header(
      table.hline(stroke: 0.5pt + rgb("#000")),
      ..headers.enumerate().map(((idx, h)) => table.cell({
          set text(size: 5pt)
          if idx in right-cols { align(end, h) } else { h }
        },
      )),
      table.hline(stroke: 0.5pt + rgb("#000")),
    ),

    // Data rows
    ..chapter.rows.map(row => {
      let vals = (row.hst, row.par, row.nr, row.omschrijving, row.aantal_eh, row.norm, row.uren, row.tar, row.loon, row.prijs, row.materiaal, row.materieel, row.stelpost, row.ond_aann, row.kosten_eh, row.subtotaal, row.totaal)

      if row.is_subtotal {
        (
          table.hline(stroke: 0.5pt + rgb("#808080")),
          ..vals.enumerate().map(((idx, v)) => table.cell(
            fill: rgb("#d3d3d3"),
            fmt-cell(idx, v, bold: true),
          )),
          table.hline(stroke: 0.5pt + rgb("#808080")),
        )
      } else {
        (
          ..vals.enumerate().map(((idx, v)) => table.cell(
            fmt-cell(idx, v, bold: row.is_chapter),
          )),
          table.hline(stroke: 0.5pt + rgb("#b0b0b0")),
        )
      }
    }).flatten()
  )

  v(4pt)
}

// Totalen section
#let render-totalen(totalen) = {
  text(size: 10pt, weight: "bold", L("summary.totalsTitle", "TOTALEN"))
  v(3pt)

  let tot-widths = (160fr, 30fr, 50fr, 50fr, 50fr, 50fr, 50fr, 50fr, 50fr, 60fr)
  let tot-headers = (
    L("columns.description", "Omschrijving"),
    "%",
    L("columns.labour", "Loon"),
    L("columns.material", "Materiaal"),
    L("columns.equipment", "Materieel"),
    L("columns.provisionalSum", "Stelpost"),
    L("columns.subcontract", "Ond.Aann."),
    L("columns.amount", "Bedrag"),
    L("columns.post", "Post"),
    L("columns.total", "Totaal"),
  )

  table(
    columns: tot-widths,
    stroke: none,
    inset: (x: 2pt, y: 2pt),

    table.header(
      table.hline(stroke: 0.5pt + rgb("#000")),
      ..tot-headers.enumerate().map(((idx, h)) => table.cell({
          set text(size: 5pt)
          if idx >= 2 { align(end, h) } else { h }
        },
      )),
      table.hline(stroke: 0.5pt + rgb("#000")),
    ),

    ..totalen.rows.map(row => {
      let vals = (row.label, row.percentage, row.loon, row.materiaal, row.materieel, row.stelpost, row.ond_aann, row.bedrag, row.post, row.totaal)
      (
        ..vals.enumerate().map(((idx, v)) => table.cell({
            let content = if row.is_bold { text(weight: "bold", v) } else { v }
            if idx >= 2 { align(end, content) } else { content }
          },
        )),
        table.hline(stroke: 0.5pt + rgb("#b0b0b0")),
      )
    }).flatten()
  )
}

// === Main document ===

// Rapportdatum (alleen op eerste pagina, rechtsboven in body)
#align(end)[#text(size: 7pt, weight: "bold")[#(L("meta.date", "Datum") + ":") #data.at("report_date", default: "")]]
#v(2pt)

// Chapters
#for chapter in data.chapters {
  render-chapter(chapter)
}

// Totalen
#if data.totalen != none {
  render-totalen(data.totalen)
}
