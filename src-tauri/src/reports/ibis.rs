//! IBIS-style PDF report generation using Typst.
//! Template: tenants/bouw1/templates/ibis.typ (landscape A4, IBIS-TRAD style layout).
//!
//! Generates an IBIS-TRAD lookalike budget report:
//! - Landscape A4 with project header block (links) + logo (rechts)
//! - Hoofdtabel: Stabucode | S | Omschrijving | Hoeveelheid | Eh | Uurnorm | Uren |
//!   Materiaal | Materieel | Onderaanneming | Eenheidsprijs | TOTAAL
//! - Hoofdstukrijen (blauwe achtergrond), subkoprijen (lichter), subtotaalrijen (vet)
//! - Footer-cascade: Alle kosten -> AK% -> W&R% -> CAR% -> Transport -> Afronding ->
//!   Totaal excl BTW -> Grondslag BTW hoog/laag -> Totaal BTW -> Totaal incl BTW
//!
//! The staart (footer) cascade reuses the same item-driven computation as bouw1.rs:
//! percentages and amounts come from the live staart_* CostItems, never hardcoded.

use super::{CostItem, NumberFormat, ReportRequest};

static IBIS_TEMPLATE: &str = include_str!("../../../tenants/bouw1/templates/ibis.typ");
// Logos are user-supplied via CompanyInfo.logoLeft/logoRight (PNG base64).
// Valid 8-bit gray+alpha 1x1 transparent PNG (68 bytes) — no third-party logos bundled.
static EMPTY_PNG: &[u8] = &[
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D,
    0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x04, 0x00, 0x00, 0x00, 0xB5, 0x1C, 0x0C, 0x02, 0x00, 0x00, 0x00,
    0x0B, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x60, 0x60, 0x00, 0x00,
    0x00, 0x03, 0x00, 0x01, 0xB8, 0xAD, 0x3A, 0x63, 0x00, 0x00, 0x00, 0x00,
    0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
];

#[derive(serde::Serialize)]
struct IbisReportData {
    document_name: String,
    project_name: String,
    project_number: String,
    client: String,
    author: String,
    expert: String,
    report_date: String,
    chapters: Vec<IbisChapter>,
    totalen: Option<IbisTotalen>,
    #[serde(default)]
    page_size: String,
    #[serde(default)]
    page_orientation: String,
    /// Stijlvariant: "ibis" (default) of "directie" (STABU-directiebegroting).
    #[serde(default)]
    style: String,
    /// Optionele rapporttitel (bv. "Bouwkundige directiebegroting").
    #[serde(default)]
    report_title: String,
    /// Of gewijzigde regels in de PDF gemarkeerd worden.
    #[serde(default)]
    report_show_changes: bool,
    /// Rapportteksten in de rapporttaal (platte keys); het sjabloon valt per
    /// key terug op de Nederlandse tekst.
    labels: std::collections::HashMap<String, String>,
    /// Taalcode van de rapporttaal voor `text(lang: …)` in het sjabloon.
    lang: String,
}

#[derive(serde::Serialize)]
struct IbisChapter {
    title: String,
    /// Blok met losse regels zonder hoofdstuk: geen kop en geen subtotaal.
    loose: bool,
    rows: Vec<IbisRow>,
}

/// A single budget line in the IBIS table.
/// `level`: 0 = hoofdstuk (blauw), 1 = subgroep (lichter), 2 = regel (normaal).
#[derive(serde::Serialize)]
struct IbisRow {
    stabucode: String,
    s: String,          // soort-kolom (S) — verrekenbaar/markering
    omschrijving: String,
    hoeveelheid: String,
    eh: String,
    uurnorm: String,
    uren: String,
    materiaal: String,
    materieel: String,
    onderaan: String,
    eenheidsprijs: String,
    totaal: String,
    level: u8,
    is_subtotal: bool,
    #[serde(default)]
    changed: bool,
}

#[derive(serde::Serialize)]
struct IbisTotalen {
    rows: Vec<IbisTotalenRow>,
}

/// A row in the footer cascade. `symbol` is the IBIS marker column (@, %, +, $, *, GH, GL, %H, BT).
#[derive(serde::Serialize)]
struct IbisTotalenRow {
    symbol: String,
    label: String,
    percentage: String,
    bedrag: String,   // grondslag / basisbedrag for this row
    post: String,     // amount this row adds (post-bedrag)
    totaal: String,   // cumulative running total (totaal generaal)
    is_bold: bool,
}

/// IBIS Stabucode: the original code as-is (e.g. "00", "0001", "1032").
fn build_ibis_row(request: &ReportRequest, item: &CostItem, level: u8, all_items: &[&CostItem]) -> IbisRow {
    let nf = &request.number_format;
    let qty_s = item.quantity.map(|q| nf.opt_number(Some(q))).unwrap_or_default();
    let unit = request.unit(item.unit.as_deref().unwrap_or(""));

    let price_s = if item.unit_price != 0.0 { nf.currency(item.unit_price) } else { String::new() };
    let total_s = if item.total != 0.0 { nf.currency(item.total) } else { String::new() };
    // Uurnorm = norm per eenheid (normQuantity). Uren = hoeveelheid x uurnorm.
    let uurnorm_s = item.norm_quantity
        .filter(|n| *n != 0.0)
        .map(|n| nf.number(n, 3))
        .unwrap_or_default();
    // Uren = aantal × norm ÷ productiecapaciteit (normFactor is een deler,
    // zoals in calculator.ts en urenProrate.ts; leeg of 0 telt als 1).
    let cap = item.norm_factor.filter(|c| *c != 0.0).unwrap_or(1.0);
    // De app stuurt de uren mee (alleen arbeid telt, ook arbeid direct in uren);
    // zonder dat veld de oude berekening.
    let uren = match (item.hours, item.quantity, item.norm_quantity) {
        (Some(h), _, _) => nf.opt_number(Some(h)),
        (None, Some(q), Some(n)) if q != 0.0 && n != 0.0 => nf.opt_number(Some(q * n / cap)),
        _ => String::new(),
    };

    // Resource breakdown (materiaal / materieel / onderaanneming columns).
    // Minder dan een halve cent is rekenruis van de splitsing.
    let bd = super::staart::rij_kolommen(item, all_items);
    let amount = |v: f64| if v.abs() < 0.005 { String::new() } else { nf.currency(v) };
    // IBIS heeft geen aparte stelpost-kolom: tel stelpost (overig) bij materiaal.
    let materiaal_amt = bd.materiaal + bd.stelpost;

    // "S" markering: 'S' bij stelpost-regels, 'exc'/'inc' uit verrekenbaar indien aanwezig.
    let s_mark = item.verrekenbaar.clone().unwrap_or_default();

    IbisRow {
        stabucode: item.code.clone(),
        s: s_mark,
        omschrijving: item.description.clone(),
        hoeveelheid: qty_s,
        eh: unit,
        uurnorm: uurnorm_s,
        uren,
        materiaal: amount(materiaal_amt),
        materieel: amount(bd.materieel),
        onderaan: amount(bd.onderaanneming),
        eenheidsprijs: price_s,
        totaal: total_s,
        level,
        is_subtotal: false,
        changed: false,
    }
}

fn subtotal_row(label: &str, subtotal: &str) -> IbisRow {
    IbisRow {
        stabucode: String::new(),
        s: String::new(),
        omschrijving: label.to_string(),
        hoeveelheid: String::new(),
        eh: String::new(),
        uurnorm: String::new(),
        uren: String::new(),
        materiaal: String::new(),
        materieel: String::new(),
        onderaan: String::new(),
        eenheidsprijs: String::new(),
        totaal: subtotal.to_string(),
        level: 2,
        is_subtotal: true,
        changed: false,
    }
}

/// Sluit het blok af waar `rows` bij hoort: een hoofdstuk met zijn subtotaal,
/// of zonder hoofdstuk een blok losse regels.
fn close_block(nf: &NumberFormat, chapter: Option<&CostItem>, rows: &mut Vec<IbisRow>, chapters: &mut Vec<IbisChapter>) {
    let mut rows = std::mem::take(rows);
    match chapter {
        Some(ch) if !rows.is_empty() || ch.total != 0.0 => {
            let title = if ch.code.is_empty() { ch.description.clone() } else { format!("{}  {}", ch.code, ch.description) };
            rows.push(subtotal_row(&ch.description, &nf.currency(ch.total)));
            chapters.push(IbisChapter { title, loose: false, rows });
        }
        None if !rows.is_empty() => chapters.push(IbisChapter { title: String::new(), loose: true, rows }),
        _ => {}
    }
}

fn build_ibis_data(request: &ReportRequest) -> IbisReportData {
    let nf = &request.number_format;
    // Alleen hoofdstuktotalen: alleen de getoonde rijen filteren; de staart
    // rekent over alle regels (request.items).
    let visible: Vec<&CostItem> = request.items.iter()
        .filter(|i| !i.row_type.starts_with("staart_") && i.row_type != "witregel")
        .filter(|i| request.shows_row(i))
        .collect();
    // Kolomverdeling per rij over álle regels, ook als alleen hoofdstukken getoond
    // worden; anders valt een paragraaf zonder kinderen onder Ond.aann.
    let breakdown_rows: Vec<&CostItem> = request.items.iter()
        .filter(|i| !i.row_type.starts_with("staart_") && i.row_type != "witregel")
        .collect();

    // Wijzigingsmarkering: alleen tonen als de gebruiker het aanzet én er een baseline is.
    let show_changes = request.schedule.report_show_changes;
    let since = request.schedule.change_tracking_since.clone();

    let mut chapters: Vec<IbisChapter> = Vec::new();
    let mut cur_ch: Option<&CostItem> = None;
    let mut ch_rows: Vec<IbisRow> = Vec::new();

    // Begrotingspost/bewakingspost mét kinderen zijn redundant: kinderen tonen we wel.
    // Leveren de kinderen samen 0 op (alleen een tekstregel), dan blijft de post staan.
    let redundant_parents: std::collections::HashSet<&str> = visible.iter()
        .filter(|item| item.row_type == "begrotingspost" || item.row_type == "bewakingspost")
        .filter(|item| super::staart::kinderen_totaal(item, &visible) != 0.0)
        .map(|item| item.id.as_str())
        .collect();

    for item in &visible {
        if item.row_type == "chapter" && item.depth == 0 {
            close_block(nf, cur_ch, &mut ch_rows, &mut chapters);
            cur_ch = Some(item);
            continue;
        }
        if cur_ch.is_some() && super::is_loose_row(item) {
            close_block(nf, cur_ch, &mut ch_rows, &mut chapters);
            cur_ch = None;
        }
        if redundant_parents.contains(item.id.as_str()) {
            continue;
        } else {
            // level: chapter(>0)=0 blue, begrotings/bewakingspost=1 lighter, regel=2 normal
            let level: u8 = match item.row_type.as_str() {
                "chapter" => 0,
                "begrotingspost" | "bewakingspost" => 1,
                _ => 2,
            };
            let mut row = build_ibis_row(request, item, level, &breakdown_rows);
            row.changed = show_changes && item.changed_since(&since);
            ch_rows.push(row);
        }
    }
    close_block(nf, cur_ch, &mut ch_rows, &mut chapters);

    let totalen = build_ibis_totalen(request);

    let report_date = match request.schedule.report_date.as_deref() {
        Some(s) if !s.is_empty() => nf.date_short_year(s),
        _ => nf.date_short_year(&chrono::Local::now().format("%Y-%m-%d").to_string()),
    };

    let is_directie = request.report_view == "directie";
    IbisReportData {
        document_name: request.schedule.name.clone(),
        project_name: request.schedule.project_name.clone(),
        project_number: request.schedule.project_number.clone(),
        client: request.schedule.client.clone(),
        author: request.schedule.author.clone(),
        expert: String::new(),
        report_date,
        chapters,
        totalen,
        page_size: String::new(),
        page_orientation: String::new(),
        style: if is_directie { "directie".into() } else { "ibis".into() },
        report_title: if is_directie {
            request.lbl("views.directieTitle", "Bouwkundige directiebegroting").into()
        } else {
            String::new()
        },
        report_show_changes: show_changes,
        labels: request.labels.clone(),
        lang: request.typst_lang(),
    }
}

/// Build the IBIS footer cascade from the live staart_* items.
///
/// Order mirrors the IBIS-TRAD uitdraai:
///   @  Alle kosten
///   %  <opslag>      (AK / W&R / CAR / verzekering — % over cumulatief)
///   +  (Transport)
///   $  Afronding
///   *  Totaal excl BTW
///   GH/GL Grondslag BTW hoog/laag  +  %H/%L
///   BT Totaal BTW
///   *  Totaal incl BTW
///
/// Percentages and amounts come from the staart items (never hardcoded). BTW splitting
/// hoog/laag: each staart_btw item becomes one "Grondslag BTW <desc>" + computed BTW.
fn build_ibis_totalen(request: &ReportRequest) -> Option<IbisTotalen> {
    let nf = &request.number_format;
    let staart_items: Vec<&CostItem> = request.items.iter()
        .filter(|i| i.row_type.starts_with("staart_"))
        .collect();
    if staart_items.is_empty() {
        // Zonder staart: alleen de regels van het meer- en minderwerk, als die er zijn.
        let rows: Vec<IbisTotalenRow> = request.contract_change_lines_after(f64::INFINITY).into_iter().map(|line| change_row(nf, line)).collect();
        return if rows.is_empty() { None } else { Some(IbisTotalen { rows }) };
    }

    // Grondslag per opslag zoals in de app (computeStaartItemBreakdowns) en
    // de Bouw 1-PDF: AK onderaanneming over de onderaanneming; ABK, garanties
    // en WV/PM alleen over loon + materiaal + materieel; risico/winst/
    // verzekering over het cumulatief; een vlakke staart (BasCalc,
    // staartBasis 'kostprijs') over de directe kosten.
    let kp = super::staart::kostprijs_kolommen(&request.items);
    // Alle kosten (@) = totaal van de kostprijskolommen, het startpunt van de
    // cascade in de app — inclusief losse regels buiten een hoofdstuk.
    let alle_kosten = kp.totaal();
    let mut cascade = super::staart::Cascade::new(kp, alle_kosten);

    let mut rows: Vec<IbisTotalenRow> = Vec::new();
    let mut cumulative = alle_kosten;

    // @ Alle kosten
    rows.push(IbisTotalenRow {
        symbol: "@".into(),
        label: request.lbl("staart.allCosts", "Alle kosten").into(),
        percentage: String::new(),
        bedrag: String::new(),
        post: String::new(),
        totaal: nf.currency(alle_kosten),
        is_bold: true,
    });

    let btw_items: Vec<&&CostItem> = staart_items.iter()
        .filter(|i| i.row_type.starts_with("staart_btw"))
        .collect();

    // (Transport): cumulatief vóór de (eerste) afronding — markeerregel zoals IBIS.
    let transport_row = |totaal: f64| IbisTotalenRow {
        symbol: "+".into(),
        label: request.lbl("staart.transport", "(Transport)").into(),
        percentage: String::new(),
        bedrag: String::new(),
        post: String::new(),
        totaal: nf.currency(totaal),
        is_bold: false,
    };
    let mut transport_getoond = false;

    // Opslagen (%) en afronding ($) in staartvolgorde, zoals de app; de btw
    // volgt daarna over het excl-eindbedrag.
    for si in staart_items.iter().filter(|i| !i.row_type.starts_with("staart_btw")) {
        if si.row_type == "staart_afronding" {
            if !transport_getoond {
                rows.push(transport_row(cumulative));
                transport_getoond = true;
            }
            // Doelbedrag: precies op het gewenste excl-bedrag; anders het
            // bedrag dat de app op de regel heeft gezet.
            let af_post = cascade.apply(si).post;
            cumulative = cascade.cumulatief;
            rows.push(IbisTotalenRow {
                symbol: "$".into(),
                label: request.lbl("staart.rounding", "Afronding").into(),
                percentage: String::new(),
                bedrag: String::new(),
                post: nf.currency(af_post),
                totaal: String::new(),
                is_bold: false,
            });
            continue;
        }

        let pct = si.staart_percentage.unwrap_or(0.0);
        let pct_str = if si.staart_percentage.is_some() {
            nf.percent(pct, 2)
        } else {
            String::new()
        };

        let stap = cascade.apply(si);
        let (base, post) = (stap.bedrag, stap.post);
        cumulative = cascade.cumulatief;

        rows.push(IbisTotalenRow {
            symbol: "%".into(),
            label: clean_label(&si.description),
            percentage: pct_str,
            bedrag: nf.currency(base),
            post: nf.currency(post),
            totaal: nf.currency(cumulative),
            is_bold: false,
        });
    }
    if !transport_getoond {
        rows.push(transport_row(cumulative));
    }

    // * Totaal excl BTW
    let excl_btw = cumulative;
    rows.push(IbisTotalenRow {
        symbol: "*".into(),
        label: request.lbl("staart.totalExclVat", "Totaal excl BTW").into(),
        percentage: String::new(),
        bedrag: String::new(),
        post: String::new(),
        totaal: nf.currency(excl_btw),
        is_bold: true,
    });

    // BTW-fase. IBIS toont grondslag hoog/laag apart: staart_btw_laag rekent
    // over de per-onderdeel markering (btw_tarief, pro rata) of anders over
    // de ingevulde grondslag (staart_btw_basis); staart_btw over de rest.
    let laag_direct = crate::reports::btw_laag_direct(&request.items);
    let dir_totaal = crate::reports::direct_totaal(&request.items);
    let markering_actief = laag_direct > 0.0 && dir_totaal > 0.0;
    let laag_raw: f64 = if markering_actief {
        (laag_direct / dir_totaal) * excl_btw
    } else {
        btw_items.iter()
            .filter(|i| i.row_type == "staart_btw_laag")
            .map(|i| i.staart_btw_basis.unwrap_or(0.0).max(0.0))
            .sum::<f64>()
    };
    let laag_grondslag_totaal: f64 = laag_raw.max(0.0).min(excl_btw.max(0.0));
    let mut laag_resterend = laag_grondslag_totaal;
    let mut total_btw = 0.0;
    for bi in &btw_items {
        let pct = bi.staart_percentage.unwrap_or(0.0);
        let pct_frac = pct / 100.0;
        let pct_str = nf.percent(pct, 2);
        let grondslag = if bi.row_type == "staart_btw_laag" {
            let basis = if markering_actief {
                laag_resterend
            } else {
                bi.staart_btw_basis.unwrap_or(0.0).max(0.0).min(laag_resterend)
            };
            laag_resterend -= basis;
            basis
        } else {
            excl_btw - laag_grondslag_totaal
        };
        // Laag-regel zonder grondslag: niet tonen (draagt € 0 bij).
        if bi.row_type == "staart_btw_laag" && grondslag <= 0.0 {
            continue;
        }
        let btw_amt = grondslag * pct_frac;
        total_btw += btw_amt;

        // Symbol GH for "hoog", GL for "laag", G otherwise. Detect from description.
        let desc_lc = bi.description.to_lowercase();
        let (g_sym, b_sym, kind) = if desc_lc.contains("hoog") {
            ("GH", "%H", "hoog")
        } else if desc_lc.contains("laag") {
            ("GL", "%L", "laag")
        } else {
            ("G", "%", "")
        };

        rows.push(IbisTotalenRow {
            symbol: g_sym.into(),
            label: match kind {
                "hoog" => request.lbl("staart.vatBaseHigh", "Grondslag BTW hoog").into(),
                "laag" => request.lbl("staart.vatBaseLow", "Grondslag BTW laag").into(),
                _ => request.lbl("staart.vatBase", "Grondslag BTW").into(),
            },
            percentage: pct_str,
            bedrag: nf.currency(grondslag),
            post: String::new(),
            totaal: String::new(),
            is_bold: false,
        });
        rows.push(IbisTotalenRow {
            symbol: b_sym.into(),
            label: match kind {
                "hoog" => request.lbl("staart.vatHigh", "BTW hoog").into(),
                "laag" => request.lbl("staart.vatLow", "BTW laag").into(),
                _ => clean_label(&bi.description),
            },
            percentage: String::new(),
            bedrag: String::new(),
            post: nf.currency(btw_amt),
            totaal: String::new(),
            is_bold: false,
        });
    }

    // BT Totaal BTW
    rows.push(IbisTotalenRow {
        symbol: "BT".into(),
        label: request.lbl("staart.totalVat", "Totaal BTW").into(),
        percentage: String::new(),
        bedrag: String::new(),
        post: nf.currency(total_btw),
        totaal: nf.currency(total_btw),
        is_bold: false,
    });

    // * Totaal incl BTW
    let incl_btw = excl_btw + total_btw;
    rows.push(IbisTotalenRow {
        symbol: "*".into(),
        label: request.lbl("staart.totalInclVat", "Totaal incl BTW").into(),
        percentage: String::new(),
        bedrag: String::new(),
        post: String::new(),
        totaal: nf.currency(incl_btw),
        is_bold: true,
    });

    // Meer- en minderwerk met akkoord, met de aanneemsom erna (#46).
    rows.extend(request.contract_change_lines().into_iter().map(|line| change_row(nf, line)));

    Some(IbisTotalen { rows })
}

/// Een regel van het meer- en minderwerk in de staart.
fn change_row(nf: &NumberFormat, (label, value, strong): (String, f64, bool)) -> IbisTotalenRow {
    IbisTotalenRow {
        symbol: if strong { "*".into() } else { String::new() },
        label,
        percentage: String::new(),
        bedrag: String::new(),
        post: if strong { String::new() } else { nf.currency(value) },
        totaal: if strong { nf.currency(value) } else { String::new() },
        is_bold: strong,
    }
}

/// Strip trailing colon and whitespace from a staart label for the cascade.
fn clean_label(s: &str) -> String {
    s.trim().trim_end_matches(':').trim().to_string()
}

pub fn generate_ibis_typst(request: &ReportRequest) -> Result<Vec<u8>, String> {
    use typst_as_lib::TypstEngine;

    let mut data = build_ibis_data(request);
    data.page_size = request.page_size.to_lowercase();
    data.page_orientation = request.page_orientation.clone();
    let json_bytes = serde_json::to_vec_pretty(&data).map_err(|e| e.to_string())?;

    // Logo's van de gebruiker; zie bouw1.rs — ze worden als "logo-*.png"
    // geregistreerd, dus een JPEG moet eerst omgezet worden.
    let logo_left_bytes: Vec<u8> = request.company_info.as_ref()
        .and_then(|ci| ci.logo_left.as_ref())
        .filter(|s| !s.is_empty())
        .and_then(|b64| super::generator::logo_as_png(b64))
        .unwrap_or_else(|| EMPTY_PNG.to_vec());

    let logo_right_bytes: Vec<u8> = request.company_info.as_ref()
        .and_then(|ci| ci.logo_right.as_ref())
        .filter(|s| !s.is_empty())
        .and_then(|b64| super::generator::logo_as_png(b64))
        .unwrap_or_else(|| EMPTY_PNG.to_vec());

    let engine = TypstEngine::builder()
        .main_file(IBIS_TEMPLATE)
        .with_static_file_resolver([
            ("data.json", json_bytes.as_slice()),
            ("logo-left.png", logo_left_bytes.as_slice()),
            ("logo-right.png", logo_right_bytes.as_slice()),
        ])
        // Built-in fonts only, as in bouw1.rs (issue #99).
        .fonts(super::fonts::typst_fonts())
        .build();

    let compiled = engine.compile();
    let doc = compiled.output.map_err(|errs| {
        format!("Typst compile errors: {:?}", errs)
    })?;
    super::fonts::reject_missing_fonts(compiled.warnings.iter().map(|w| w.message.as_str()))?;

    let options = typst_pdf::PdfOptions::default();
    let pdf = typst_pdf::pdf(&doc, &options)
        .map_err(|errs| format!("Typst PDF errors: {:?}", errs))?;

    Ok(pdf)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(view: &str, labels: serde_json::Value) -> ReportRequest {
        serde_json::from_value(serde_json::json!({
            "schedule": { "name": "Test", "projectName": "Testproject" },
            "items": [
                { "id": "ch1", "code": "10", "description": "GRONDWERK", "rowType": "chapter",
                  "depth": 0, "parentId": null, "total": 800.0 },
                { "id": "r1", "code": "1000", "description": "graven", "rowType": "regel",
                  "depth": 1, "parentId": "ch1", "quantity": 10.0, "unit": "uur",
                  "unitPrice": 80.0, "total": 800.0, "resourceType": "arbeid" },
                { "id": "s1", "code": "", "description": "Algemene kosten:", "rowType": "staart_ak",
                  "depth": 0, "parentId": null, "staartPercentage": 6.0, "total": 48.0 },
                { "id": "s2", "code": "", "description": "Btw hoog:", "rowType": "staart_btw",
                  "depth": 0, "parentId": null, "staartPercentage": 21.0, "total": 178.08 }
            ],
            "reportView": view,
            "labels": labels,
        }))
        .expect("ReportRequest parsen")
    }

    fn en_labels() -> serde_json::Value {
        serde_json::json!({
            "staart.allCosts": "All costs",
            "staart.transport": "(Carried forward)",
            "staart.totalExclVat": "Total excl. VAT",
            "staart.vatBaseHigh": "VAT base high",
            "staart.vatHigh": "VAT high",
            "staart.totalVat": "Total VAT",
            "staart.totalInclVat": "Total incl. VAT",
            "staart.title": "Markups",
            "views.directieTitle": "Client budget estimate",
            "columns.description": "Description",
            "footer.pageOf": "Page: {{page}} of {{total}}",
            "units.uur": "h"
        })
    }

    fn totalen_labels(data: &IbisReportData) -> Vec<String> {
        data.totalen.as_ref().unwrap().rows.iter().map(|r| r.label.clone()).collect()
    }

    #[test]
    fn zonder_labels_nederlands() {
        let data = build_ibis_data(&request("directie", serde_json::json!({})));
        let labels = totalen_labels(&data);
        assert!(labels.iter().any(|l| l == "Alle kosten"), "{:?}", labels);
        assert!(labels.iter().any(|l| l == "Grondslag BTW hoog"), "{:?}", labels);
        assert!(labels.iter().any(|l| l == "Totaal incl BTW"), "{:?}", labels);
        assert_eq!(data.report_title, "Bouwkundige directiebegroting");
        assert_eq!(data.chapters[0].rows[0].eh, "uur");
    }

    /// Losse regels vóór en na een hoofdstuk, en een begroting zonder
    /// hoofdstukken (knownbug 304).
    #[test]
    fn losse_regels_in_een_eigen_blok() {
        let mut req = request("ibis", serde_json::json!({}));
        let los = |id: &str| -> CostItem {
            serde_json::from_value(serde_json::json!({
                "id": id, "description": id, "rowType": "regel", "parentId": null, "depth": 0, "total": 5.0,
            })).unwrap()
        };
        req.items.insert(0, los("voor"));
        req.items.insert(3, los("na"));
        let blokken = |req: &ReportRequest| -> Vec<(bool, Vec<String>)> {
            build_ibis_data(req).chapters.iter()
                .map(|c| (c.loose, c.rows.iter().map(|r| r.omschrijving.clone()).collect()))
                .collect()
        };
        let blok = |loose: bool, rows: &[&str]| (loose, rows.iter().map(|r| r.to_string()).collect::<Vec<_>>());
        assert_eq!(blokken(&req), vec![
            blok(true, &["voor"]),
            blok(false, &["graven", "GRONDWERK"]), // de laatste is de subtotaalregel
            blok(true, &["na"]),
        ]);
        let pdf = generate_ibis_typst(&req).expect("Bouw 2 met losse regels");
        assert_eq!(&pdf[0..4], b"%PDF");

        req.items.retain(|i| i.id == "voor" || i.id == "na");
        assert_eq!(blokken(&req), vec![blok(true, &["voor", "na"])]);
        let pdf = generate_ibis_typst(&req).expect("Bouw 2 zonder hoofdstukken");
        assert_eq!(&pdf[0..4], b"%PDF");
    }

    #[test]
    fn labels_vertalen_staart_titel_en_eenheden() {
        let data = build_ibis_data(&request("directie", en_labels()));
        let labels = totalen_labels(&data);
        assert!(labels.iter().any(|l| l == "All costs"), "{:?}", labels);
        assert!(labels.iter().any(|l| l == "VAT base high"), "{:?}", labels);
        assert!(labels.iter().any(|l| l == "Total incl. VAT"), "{:?}", labels);
        // Staartomschrijvingen zijn gebruikersdata en blijven zoals ingevoerd
        assert!(labels.iter().any(|l| l == "Algemene kosten"), "{:?}", labels);
        assert_eq!(data.report_title, "Client budget estimate");
        assert_eq!(data.chapters[0].rows[0].eh, "h");
        assert_eq!(data.labels.get("columns.description").map(String::as_str), Some("Description"));
    }

    fn ak_oa_abk_request(view: &str, abk_basis: Option<&str>) -> ReportRequest {
        let mut abk = serde_json::json!({ "id": "s2", "description": "ABK:", "rowType": "staart_abk",
            "parentId": null, "staartPercentage": 6.0 });
        if let Some(b) = abk_basis {
            abk["staartBasis"] = serde_json::json!(b);
        }
        serde_json::from_value(serde_json::json!({
            "schedule": { "name": "Test", "projectName": "Testproject" },
            "items": [
                { "id": "ch1", "code": "10", "description": "WERK", "rowType": "chapter",
                  "depth": 0, "parentId": null, "total": 2000.0 },
                { "id": "r1", "description": "arbeid", "rowType": "regel", "depth": 1,
                  "parentId": "ch1", "total": 1000.0, "resourceType": "arbeid" },
                { "id": "r2", "description": "onderaanneming", "rowType": "regel", "depth": 1,
                  "parentId": "ch1", "total": 1000.0, "resourceType": "onderaannemer" },
                { "id": "s1", "description": "AK OA:", "rowType": "staart_ak_oa",
                  "parentId": null, "staartPercentage": 9.0 },
                abk,
                { "id": "s3", "description": "Btw hoog:", "rowType": "staart_btw",
                  "parentId": null, "staartPercentage": 21.0 }
            ],
            "reportView": view,
        }))
        .expect("ReportRequest parsen")
    }

    fn row<'a>(data: &'a IbisReportData, label: &str) -> &'a IbisTotalenRow {
        data.totalen.as_ref().unwrap().rows.iter().find(|r| r.label == label)
            .unwrap_or_else(|| panic!("rij {label} ontbreekt"))
    }

    #[test]
    fn abk_alleen_over_loon_materiaal_materieel() {
        // Bug 140: 1000 arbeid + 1000 onderaanneming, AK OA 9 %, ABK 6 %:
        // ABK 60 (niet 125,40), totaal incl. btw 2.601,50 (zoals app en Bouw 1).
        for view in ["ibis", "directie"] {
            let data = build_ibis_data(&ak_oa_abk_request(view, None));
            assert_eq!(row(&data, "AK OA").post, "€ 90,00");
            assert_eq!(row(&data, "ABK").post, "€ 60,00");
            assert_eq!(row(&data, "ABK").bedrag, "€ 1.000,00");
            assert_eq!(row(&data, "Totaal excl BTW").totaal, "€ 2.150,00");
            assert_eq!(row(&data, "Totaal incl BTW").totaal, "€ 2.601,50");
        }
    }

    #[test]
    fn vlakke_staart_over_de_kostprijs() {
        // staartBasis 'kostprijs' (BasCalc): winst over de directe kosten.
        let mut req = ak_oa_abk_request("ibis", Some("kostprijs"));
        req.items.insert(5, serde_json::from_value(serde_json::json!({
            "id": "s4", "description": "Winst:", "rowType": "staart_winst",
            "parentId": null, "staartPercentage": 10.0, "staartBasis": "kostprijs"
        })).unwrap());
        let data = build_ibis_data(&req);
        assert_eq!(row(&data, "Winst").post, "€ 200,00");
        assert_eq!(row(&data, "Totaal excl BTW").totaal, "€ 2.350,00");
    }

    #[test]
    fn afronding_naar_doelbedrag() {
        let mut req = ak_oa_abk_request("ibis", None);
        req.items.push(serde_json::from_value(serde_json::json!({
            "id": "s9", "description": "Afronding", "rowType": "staart_afronding",
            "parentId": null, "staartDoelbedrag": 2200.0, "total": 50.0
        })).unwrap());
        let data = build_ibis_data(&req);
        assert_eq!(row(&data, "Afronding").post, "€ 50,00");
        assert_eq!(row(&data, "Totaal excl BTW").totaal, "€ 2.200,00");
        assert_eq!(row(&data, "Totaal incl BTW").totaal, "€ 2.662,00");
    }

    fn staart_request(chapter_totals_only: bool, items: serde_json::Value) -> ReportRequest {
        serde_json::from_value(serde_json::json!({
            "schedule": { "name": "Test", "reportChapterTotalsOnly": chapter_totals_only },
            "items": items,
            "reportView": "ibis",
        }))
        .expect("ReportRequest parsen")
    }

    #[test]
    fn alleen_hoofdstuktotalen_rekent_over_alle_regels() {
        // Review f5c6cb0: met "alleen hoofdstuktotalen" kregen ABK en winst
        // grondslag € 0. App: ABK 60, excl. 1.113, incl. 1.346,73.
        let items = serde_json::json!([
            { "id": "ch1", "code": "10", "description": "WERK", "rowType": "chapter",
              "depth": 0, "parentId": null, "total": 1000.0 },
            { "id": "r1", "description": "metselen", "rowType": "regel", "depth": 1,
              "parentId": "ch1", "total": 1000.0, "resourceType": "arbeid" },
            { "id": "s1", "description": "ABK:", "rowType": "staart_abk",
              "parentId": null, "staartPercentage": 6.0 },
            { "id": "s2", "description": "Winst:", "rowType": "staart_winst",
              "parentId": null, "staartPercentage": 5.0 },
            { "id": "s3", "description": "Btw hoog:", "rowType": "staart_btw",
              "parentId": null, "staartPercentage": 21.0 }
        ]);
        for only in [true, false] {
            let data = build_ibis_data(&staart_request(only, items.clone()));
            let rows = &data.chapters[0].rows;
            assert_eq!(rows.iter().any(|r| r.omschrijving == "metselen"), !only);
            assert_eq!(row(&data, "Alle kosten").totaal, "€ 1.000,00");
            assert_eq!(row(&data, "ABK").bedrag, "€ 1.000,00");
            assert_eq!(row(&data, "ABK").post, "€ 60,00");
            assert_eq!(row(&data, "Winst").post, "€ 53,00");
            assert_eq!(row(&data, "Totaal excl BTW").totaal, "€ 1.113,00");
            assert_eq!(row(&data, "Totaal incl BTW").totaal, "€ 1.346,73");
        }
    }

    #[test]
    fn post_met_alleen_een_tekstregel_houdt_zijn_rij() {
        let data = build_ibis_data(&staart_request(false, serde_json::json!([
            { "id": "h", "description": "ALGEMEEN", "rowType": "chapter", "depth": 0,
              "parentId": null, "total": 550.0 },
            { "id": "p", "description": "V&G-plan", "rowType": "begrotingspost", "depth": 1,
              "parentId": "h", "quantity": 1.0, "materialPrice": 550.0,
              "unitPrice": 550.0, "total": 550.0 },
            { "id": "t", "description": "volgens bestek", "rowType": "tekstregel", "depth": 2,
              "parentId": "p" }
        ])));
        let row = data.chapters[0].rows.iter().find(|r| r.omschrijving == "V&G-plan").expect("rij V&G-plan");
        assert_eq!(row.totaal, "€ 550,00");
        assert_eq!(row.materiaal, "€ 550,00");
    }

    #[test]
    fn loon_van_een_materiaalregel_staat_niet_onder_materiaal() {
        // 10 × (20 + 0,5 uur × 64) = 200 materiaal + 320 loon.
        let data = build_ibis_data(&staart_request(false, serde_json::json!([
            { "id": "h", "description": "METSELWERK", "rowType": "chapter", "depth": 0,
              "parentId": null, "total": 520.0 },
            { "id": "r", "description": "Stenen", "rowType": "regel", "depth": 1,
              "parentId": "h", "quantity": 10.0, "normUnitPrice": 20.0, "normQuantity": 0.5,
              "normFactor": 1.0, "laborPrice": 32.0, "unitPrice": 520.0, "total": 520.0,
              "resourceType": "materiaal" }
        ])));
        let row = data.chapters[0].rows.iter().find(|r| r.omschrijving == "Stenen").expect("rij Stenen");
        assert_eq!(row.materiaal, "€ 200,00");
        assert_eq!(row.totaal, "€ 520,00");
    }

    #[test]
    fn losse_regel_buiten_hoofdstuk_telt_mee() {
        // Hoofdstuk 1000 + losse top-level regel 500, ABK 6 %: app 1.590.
        let data = build_ibis_data(&staart_request(false, serde_json::json!([
            { "id": "ch1", "code": "10", "description": "WERK", "rowType": "chapter",
              "depth": 0, "parentId": null, "total": 1000.0 },
            { "id": "r1", "rowType": "regel", "depth": 1, "parentId": "ch1",
              "total": 1000.0, "resourceType": "arbeid" },
            { "id": "r2", "rowType": "regel", "depth": 0, "parentId": null,
              "total": 500.0, "resourceType": "arbeid" },
            { "id": "s1", "description": "ABK:", "rowType": "staart_abk",
              "parentId": null, "staartPercentage": 6.0 },
            { "id": "s3", "description": "Btw hoog:", "rowType": "staart_btw",
              "parentId": null, "staartPercentage": 21.0 }
        ])));
        assert_eq!(row(&data, "Alle kosten").totaal, "€ 1.500,00");
        assert_eq!(row(&data, "ABK").post, "€ 90,00");
        assert_eq!(row(&data, "Totaal excl BTW").totaal, "€ 1.590,00");
        assert_eq!(row(&data, "Totaal incl BTW").totaal, "€ 1.923,90");
    }

    #[test]
    fn afronding_volgt_de_staartvolgorde() {
        // Afronding (doel 850) vóór winst 10 %: winst over 850 → 935, zoals
        // de app (eerste ronde in arrayvolgorde).
        let data = build_ibis_data(&staart_request(false, serde_json::json!([
            { "id": "ch1", "code": "10", "description": "WERK", "rowType": "chapter",
              "depth": 0, "parentId": null, "total": 800.0 },
            { "id": "r1", "rowType": "regel", "depth": 1, "parentId": "ch1",
              "total": 800.0, "resourceType": "arbeid" },
            { "id": "s1", "description": "Afronding", "rowType": "staart_afronding",
              "parentId": null, "staartDoelbedrag": 850.0, "total": 50.0 },
            { "id": "s2", "description": "Winst:", "rowType": "staart_winst",
              "parentId": null, "staartPercentage": 10.0 },
            { "id": "s3", "description": "Btw hoog:", "rowType": "staart_btw",
              "parentId": null, "staartPercentage": 21.0 }
        ])));
        assert_eq!(row(&data, "Afronding").post, "€ 50,00");
        assert_eq!(row(&data, "Winst").bedrag, "€ 850,00");
        assert_eq!(row(&data, "Totaal excl BTW").totaal, "€ 935,00");
        assert_eq!(row(&data, "Totaal incl BTW").totaal, "€ 1.131,35");
        let labels = totalen_labels(&data);
        let pos = |l: &str| labels.iter().position(|x| x == l).unwrap();
        assert!(pos("(Transport)") < pos("Afronding"));
        assert!(pos("Afronding") < pos("Winst"));
        assert_eq!(labels.iter().filter(|l| *l == "(Transport)").count(), 1);
    }

    #[test]
    fn rapporttaal_gaat_mee_naar_het_sjabloon() {
        let mut req = request("ibis", serde_json::json!({}));
        assert_eq!(build_ibis_data(&req).lang, "nl");
        req.language = Some("he".to_string());
        assert_eq!(build_ibis_data(&req).lang, "he");
        let pdf = generate_ibis_typst(&req).expect("Typst-compilatie");
        assert_eq!(&pdf[0..4], b"%PDF");
    }

    #[test]
    fn sjabloon_compileert_met_en_zonder_labels() {
        for labels in [serde_json::json!({}), en_labels()] {
            let pdf = generate_ibis_typst(&request("ibis", labels)).expect("Typst-compilatie");
            assert_eq!(&pdf[0..4], b"%PDF");
        }
    }
}
