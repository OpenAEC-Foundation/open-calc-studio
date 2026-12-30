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
#let col-fr = (10, 10, 22, 168, 40, 18, 18, 8, 40, 34, 34, 36, 32, 36, 38, 46, 60)

// ── Kolombreedtes die meegroeien met het breedste bedrag ──
// De verhoudingen hieronder passen bij bedragen in euro's. Een bedrag in een
// valuta met een lang teken of veel cijfers paste niet in zijn kolom: het brak
// af over twee regels of liep de kolom ernaast in. Daarom krijgt elke
// getalkolom minstens de breedte van zijn breedste waarde (vet gemeten); de
// ruimte komt van de omschrijving, die een minimum houdt, en daarna van
// getalkolommen die over hebben.

// De langste waarde per kolom (op lengte; één meting per kolom is genoeg).
#let widest-values(rows-vals, n) = {
  let widest = range(n).map(_ => "")
  for vals in rows-vals {
    for (i, v) in vals.enumerate() {
      if v.len() > widest.at(i).len() { widest.at(i) = v }
    }
  }
  widest
}

// Breedtes in pt voor een tabel van `avail` breed. Alleen binnen `context`.
// Een kolom die te smal is, krijgt eerst ruimte van de omschrijving en daarna
// van getalkolommen die over hebben (bijvoorbeeld een kolom zonder bedragen).
#let fit-widths(avail, fr, grow, desc, widest, heads, inset-x, min-desc: 70pt) = {
  let total = fr.sum()
  let widths = fr.map(f => avail * f / total)
  let short = fr.map(_ => 0pt)
  let spare = fr.map(_ => 0pt)
  for idx in grow {
    let need = calc.max(
      measure(text(weight: "bold", widest.at(idx))).width,
      measure(text(size: 5pt, weight: "bold", heads.at(idx))).width,
    ) + 2 * inset-x + 0.5pt
    if need > widths.at(idx) { short.at(idx) = need - widths.at(idx) }
    else { spare.at(idx) = widths.at(idx) - need }
  }
  let wanted = short.sum(default: 0pt)
  if wanted > 0pt {
    let from-desc = calc.min(wanted, calc.max(0pt, widths.at(desc) - min-desc))
    let pool = spare.sum(default: 0pt)
    let from-spare = calc.min(wanted - from-desc, pool)
    let share = (from-desc + from-spare) / wanted
    widths.at(desc) -= from-desc
    for idx in grow {
      widths.at(idx) += short.at(idx) * share
      if pool > 0pt { widths.at(idx) -= spare.at(idx) * (from-spare / pool) }
    }
  }
  widths
}

#let row-vals(row) = (row.hst, row.par, row.nr, row.omschrijving, row.aantal_eh, row.norm, row.uren, row.tar, row.loon, row.prijs, row.materiaal, row.materieel, row.stelpost, row.ond_aann, row.kosten_eh, row.subtotaal, row.totaal)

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
#let render-chapter(chapter, col-widths) = {
  // Chapter title; sticky houdt de kop bij de tabel eronder, zodat hij niet
  // los onderaan een pagina blijft staan. Losse regels hebben geen kop.
  if not chapter.loose {
    block(sticky: true, text(size: 10pt, chapter.title))
    v(2pt)
  }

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
      let vals = row-vals(row)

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

  let tot-fr = (160, 30, 50, 50, 50, 50, 50, 50, 50, 60)
  let tot-vals(row) = (row.label, row.percentage, row.loon, row.materiaal, row.materieel, row.stelpost, row.ond_aann, row.bedrag, row.post, row.totaal)
  let tot-widest = widest-values(totalen.rows.map(tot-vals), tot-fr.len())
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

  layout(size => context table(
    columns: fit-widths(size.width, tot-fr, range(2, tot-fr.len()), 0, tot-widest, tot-headers, 2pt),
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
      let vals = tot-vals(row)
      (
        ..vals.enumerate().map(((idx, v)) => table.cell({
            let content = if row.is_bold { text(weight: "bold", v) } else { v }
            if idx >= 2 { align(end, content) } else { content }
          },
        )),
        table.hline(stroke: 0.5pt + rgb("#b0b0b0")),
      )
    }).flatten()
  ))
}

// === Main document ===

// Rapportdatum (alleen op eerste pagina, rechtsboven in body)
#align(end)[#text(size: 7pt, weight: "bold")[#(L("meta.date", "Datum") + ":") #data.at("report_date", default: "")]]
#v(2pt)

// Chapters
#let widest = widest-values(data.chapters.map(c => c.rows.map(row-vals)).fold((), (a, b) => a + b), col-fr.len())
#layout(size => context {
  let widths = fit-widths(size.width, col-fr, right-cols, 3, widest, headers, 1pt)
  for chapter in data.chapters {
    render-chapter(chapter, widths)
  }
})

// Totalen
#if data.totalen != none {
  render-totalen(data.totalen)
}
