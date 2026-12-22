//! Stand van het werk (#142): de uitvoeringsstaat van één termijn als
//! document. Per hoofdstuk en post wat begroot is, wat in vorige termijnen en
//! in deze termijn is uitgevoerd, het totaal en het percentage gereed.
//!
//! De app rekent alles uit (src/services/execution/progressReport.ts) en
//! stuurt het resultaat mee als `ReportRequest.progress_report`. Hier wordt
//! alleen getekend, zodat er geen tweede rekenkern naast die van het scherm
//! Uitvoering ontstaat. Dezelfde opbouw als de HTML-print
//! (src/services/print/progressReportHtml.ts).

use openaec_layout::*;
use serde::Deserialize;

use super::{NumberFormat, ReportRequest};

/// JSON maakt van NaN/oneindig `null`; dat mag de hele PDF niet laten mislukken.
fn null_as_zero<'de, D: serde::Deserializer<'de>>(d: D) -> Result<f64, D::Error> {
    Ok(Option::<f64>::deserialize(d)?.unwrap_or(0.0))
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressAmounts {
    #[serde(default, deserialize_with = "null_as_zero")]
    pub budget_amount: f64,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub previous_amount: f64,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub term_amount: f64,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub to_date_amount: f64,
    /// Aandeel gereed t/m deze termijn, 1 = gereed; `None` als er niets begroot is.
    #[serde(default)]
    pub share: Option<f64>,
}

/// Een meetregel van de termijn onder zijn post: de factoren zoals getypt en de uitkomst.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressLine {
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub count: Option<f64>,
    #[serde(default)]
    pub length: Option<f64>,
    #[serde(default)]
    pub width: Option<f64>,
    #[serde(default)]
    pub height: Option<f64>,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub value: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressRow {
    /// "chapter" of "post".
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub code: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub depth: u32,
    /// "extra" of "less": de rij van een opdracht voor meer- of minderwerk; leeg bij gewoon werk.
    #[serde(default)]
    pub change: String,
    /// Vervallen door een opdracht voor minderwerk.
    #[serde(default)]
    pub omitted: bool,
    /// Posten: eenheid en hoeveelheid gereed t/m deze termijn.
    #[serde(default)]
    pub unit: String,
    #[serde(default)]
    pub quantity: Option<f64>,
    /// Posten: de meetregels van deze termijn.
    #[serde(default)]
    pub lines: Vec<ProgressLine>,
    #[serde(flatten)]
    pub amounts: ProgressAmounts,
}

fn default_decimals() -> usize {
    3
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressReport {
    #[serde(default)]
    pub term_number: u32,
    #[serde(default)]
    pub term_name: String,
    /// Periode van de termijn, ISO JJJJ-MM-DD.
    #[serde(default)]
    pub period_start: Option<String>,
    #[serde(default)]
    pub period_end: Option<String>,
    /// "direct" (directe kosten) of "contract" (op het niveau van de aanneemsom).
    #[serde(default)]
    pub level: String,
    #[serde(default)]
    pub rows: Vec<ProgressRow>,
    #[serde(default)]
    pub totals: ProgressAmounts,
    /// Meerwerk met akkoord, per opdracht, bij een rapport in directe kosten; in geen van de regels erboven.
    #[serde(default)]
    pub orders: Vec<ProgressRow>,
    /// Dezelfde voortgang op contractniveau, bij een rapport in directe kosten.
    #[serde(default)]
    pub contract_totals: Option<ProgressAmounts>,
    /// Er is meer- en minderwerk met akkoord: de som op contractniveau is die na wijzigingen.
    #[serde(default)]
    pub variations: bool,
    /// Posten met geboekte hoeveelheden die niet meer in de begroting staan.
    #[serde(default)]
    pub missing: u32,
    /// Decimalen van meetregels en hoeveelheden, zoals voor het project ingesteld.
    #[serde(default = "default_decimals")]
    pub decimals: usize,
}

/// Kolommen: (key in de `report`-namespace, Nederlandse standaard, breedte in mm; 0 = rest).
const COLUMNS: [(&str, &str, f64); 9] = [
    ("columns.code", "Code", 15.0),
    ("columns.description", "Omschrijving", 0.0),
    ("progress.budgeted", "Begroot", 23.0),
    ("progress.quantityDone", "Hoev. gereed", 18.0),
    ("columns.unitShort", "Eh.", 10.0),
    ("progress.previous", "Vorige termijnen", 23.0),
    ("progress.thisTerm", "Deze termijn", 23.0),
    ("progress.toDate", "Totaal gereed", 23.0),
    ("progress.share", "% gereed", 14.0),
];
const DESC: usize = 1;
const QTY: usize = 3;
const UNIT: usize = 4;

/// Een halve cent afronding is niets; "-0,00" op papier leest als een fout.
pub(crate) fn tidy(value: f64) -> f64 {
    if value.abs() < 0.005 { 0.0 } else { value }
}

/// Aandeel als percentage met hoogstens één decimaal; leeg bij `None`.
pub(crate) fn fmt_share(nf: &NumberFormat, share: Option<f64>) -> String {
    let Some(share) = share else { return String::new() };
    let pct = tidy(share * 100.0);
    let whole = ((pct * 10.0).round() / 10.0 - pct.round()).abs() < 1e-9;
    nf.percent(pct, if whole { 0 } else { 1 })
}

/// Getal met minstens `min` en hoogstens `max` decimalen: "5", "3,25", "65,00".
pub(crate) fn trimmed(nf: &NumberFormat, value: f64, min: usize, max: usize) -> String {
    let mut s = nf.number(value, max);
    if max > min {
        if let Some(pos) = s.rfind(nf.decimal.as_str()) {
            let keep = pos + nf.decimal.len() + min;
            while s.len() > keep && s.ends_with('0') {
                s.pop();
            }
            if s.ends_with(nf.decimal.as_str()) {
                s.truncate(s.len() - nf.decimal.len());
            }
        }
    }
    s
}

/// "As 1–4 · 1 × 5 × 3": naam van de meetregel en zijn factoren.
pub(crate) fn line_text(nf: &NumberFormat, line: &ProgressLine, decimals: usize) -> String {
    let factors = [line.count, line.length, line.width, line.height]
        .iter()
        .flatten()
        .map(|v| trimmed(nf, *v, 0, decimals))
        .collect::<Vec<_>>()
        .join(" × ");
    [line.description.trim().to_string(), factors]
        .into_iter()
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" · ")
}

pub(crate) fn bold() -> RowOverride {
    RowOverride { font_name: Some("LiberationSans-Bold".to_string()), ..Default::default() }
}

pub(crate) fn italic() -> RowOverride {
    RowOverride { font_name: Some("LiberationSans-Italic".to_string()), ..Default::default() }
}

/// "Termijn 3 · 01-10-2026 – 31-10-2026 · ruwbouw gereed": over welke termijn het rapport gaat.
pub(crate) fn term_line(request: &ReportRequest, report: &ProgressReport) -> String {
    let nf = &request.number_format;
    let date = |iso: &Option<String>| iso.as_deref().filter(|s| !s.is_empty()).map(|s| nf.date(s));
    let period = match (date(&report.period_start), date(&report.period_end)) {
        (Some(from), Some(to)) => format!("{from} – {to}"),
        (None, Some(to)) => request.lbl_fmt("progress.upTo", "t/m {{date}}", &[("date", &to)]),
        (Some(from), None) => request.lbl_fmt("progress.from", "vanaf {{date}}", &[("date", &from)]),
        (None, None) => String::new(),
    };
    let number = report.term_number.to_string();
    let term = request.lbl_fmt("progress.term", "Termijn {{number}}", &[("number", &number)]);
    [term, period, report.term_name.trim().to_string()]
        .into_iter()
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" · ")
}

/// De naam van een rij, met erachter dat het meerwerk, minderwerk of vervallen is.
fn row_name(request: &ReportRequest, row: &ProgressRow) -> String {
    let mut name = row.description.clone();
    let change = match row.change.as_str() {
        "extra" => request.lbl("certificate.extraWork", "Meerwerk"),
        "less" => request.lbl("certificate.omittedWork", "Minderwerk"),
        _ => "",
    };
    let omitted = if row.omitted { request.lbl("progress.omitted", "vervallen") } else { "" };
    for part in [change, omitted] {
        if !part.is_empty() {
            name = format!("{} · {}", name, part);
        }
    }
    name
}

/// Rijen en rij-opmaak van de tabel; los van het tekenen, zodat te testen.
pub(crate) fn table_rows(request: &ReportRequest, report: &ProgressReport) -> (Vec<Vec<String>>, Vec<Option<RowOverride>>) {
    let nf = &request.number_format;
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut overrides: Vec<Option<RowOverride>> = Vec::new();
    let decimals = report.decimals.min(9);
    let quantity = |value: Option<f64>| value.map(|v| trimmed(nf, v, decimals.min(2), decimals)).unwrap_or_default();
    let line = |code: &str, description: String, amounts: &ProgressAmounts, qty: Option<f64>, unit: &str| {
        vec![
            code.to_string(),
            description,
            nf.number(tidy(amounts.budget_amount), 2),
            quantity(qty),
            unit.to_string(),
            nf.number(tidy(amounts.previous_amount), 2),
            nf.number(tidy(amounts.term_amount), 2),
            nf.number(tidy(amounts.to_date_amount), 2),
            fmt_share(nf, amounts.share),
        ]
    };
    let note = |text: String| {
        let mut r = vec![String::new(); COLUMNS.len()];
        r[DESC] = text;
        r
    };

    for row in &report.rows {
        let description = format!("{}{}", "  ".repeat(row.depth as usize), row_name(request, row));
        rows.push(line(&row.code, description, &row.amounts, row.quantity, &row.unit));
        overrides.push(if row.kind == "chapter" {
            Some(RowOverride { top_rule: row.depth == 0, bottom_rule: row.depth == 0, ..bold() })
        } else {
            None
        });
        // De meetregels van deze termijn, klein onder hun post: waar de hoeveelheid vandaan komt.
        for l in &row.lines {
            let mut r = vec![String::new(); COLUMNS.len()];
            r[DESC] = format!("{}{}", "  ".repeat(row.depth as usize + 1), line_text(nf, l, decimals));
            r[QTY] = quantity(Some(l.value));
            r[UNIT] = row.unit.clone();
            rows.push(r);
            overrides.push(Some(italic()));
        }
    }

    if report.rows.is_empty() {
        rows.push(note(request.lbl("progress.noPosts", "Deze begroting heeft nog geen posten.").to_string()));
        overrides.push(Some(italic()));
    }

    // Met akkoord gegeven meer- en minderwerk is het de som na wijzigingen, en zo heet hij dan.
    let contract_label = if report.variations {
        request.lbl("certificate.contractSumAfter", "Aanneemsom na wijzigingen").to_string()
    } else {
        request.lbl("totals.contractSumExclVat", "Aanneemsom excl. BTW").to_string()
    };
    let at_contract = report.level == "contract";
    let total_label = if at_contract { contract_label.clone() } else { request.lbl("progress.totalDirect", "Totaal · Directe kosten").to_string() };
    rows.push(line("", total_label, &report.totals, None, ""));
    overrides.push(Some(RowOverride { top_rule_sum: true, ..bold() }));
    // Meerwerk staat apart van het werk van het contract, voor de afgesproken bedragen.
    if !report.orders.is_empty() {
        rows.push(note(request.lbl("certificate.variations", "Meer- en minderwerk, akkoord").to_string()));
        overrides.push(Some(bold()));
    }
    for row in &report.orders {
        rows.push(line(&row.code, row_name(request, row), &row.amounts, None, ""));
        overrides.push(None);
    }
    if let Some(contract) = &report.contract_totals {
        rows.push(line("", contract_label, contract, None, ""));
        overrides.push(Some(bold()));
    }

    rows.push(note(if at_contract {
        request.lbl("progress.basisContract", "Bedragen zijn de waarde van het uitgevoerde werk op het niveau van de aanneemsom, excl. btw.").to_string()
    } else {
        request.lbl("progress.basisDirect", "Bedragen zijn de waarde van het uitgevoerde werk tegen begrotingsprijzen, zonder opslagen.").to_string()
    }));
    overrides.push(Some(italic()));
    if report.missing > 0 {
        let number = report.missing.to_string();
        rows.push(note(request.lbl_fmt(
            "progress.missing",
            "{{number}} post(en) met geboekte hoeveelheden staan niet meer in de begroting en tellen niet mee.",
            &[("number", &number)],
        )));
        overrides.push(Some(italic()));
    }
    (rows, overrides)
}

/// Voeg de stand van het werk toe aan `flowables`.
pub(crate) fn push_flowables(
    request: &ReportRequest,
    flowables: &mut Vec<Box<dyn Flowable>>,
    content_width_mm: f64,
    style: TableStyleConfig,
) {
    let Some(report) = request.progress_report.as_ref() else {
        flowables.push(Box::new(Paragraph::plain(request.lbl(
            "progress.none",
            "Er is nog geen termijn om te rapporteren.",
        ))));
        return;
    };
    flowables.push(Box::new(Paragraph::new(crate::reports::literal(&term_line(request, report)), ParagraphStyle {
        font_size: Pt(9.0),
        leading: Pt(12.0),
        bold: true,
        space_after: Pt(6.0),
        ..Default::default()
    })));

    let (rows, overrides) = table_rows(request, report);
    let fixed: f64 = COLUMNS.iter().map(|c| c.2).sum();
    let widths: Vec<f64> = COLUMNS
        .iter()
        .map(|c| if c.2 == 0.0 { (content_width_mm - fixed).max(30.0) } else { c.2 })
        .collect();
    let headers: Vec<String> = COLUMNS.iter().map(|c| request.lbl(c.0, c.1).to_string()).collect();
    let alignments: Vec<Alignment> = (0..COLUMNS.len())
        .map(|i| if i <= DESC || i == UNIT { Alignment::Left } else { Alignment::Right })
        .collect();
    let table = Table::new(headers, rows)
        .with_col_widths_mm(widths)
        .with_style(style)
        .with_row_overrides(overrides)
        .with_col_alignments(alignments)
        .with_repeat_header(true);
    flowables.push(Box::new(table));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(report: serde_json::Value) -> ReportRequest {
        serde_json::from_value(serde_json::json!({
            "schedule": { "name": "Test", "projectName": "Testproject" },
            "items": [],
            "reportView": "standvanhetwerk",
            "progressReport": report,
        }))
        .expect("ReportRequest parsen")
    }

    fn report() -> serde_json::Value {
        serde_json::json!({
            "termNumber": 3, "termName": " ruwbouw gereed ", "periodStart": "2026-10-01", "periodEnd": "2026-10-31",
            "level": "direct", "missing": 2,
            "rows": [
                { "kind": "chapter", "code": "21", "description": "BETONWERK", "depth": 0,
                  "budgetAmount": 7000, "previousAmount": 2000, "termAmount": 2250, "toDateAmount": 4250, "share": 0.6071428 },
                { "kind": "post", "code": "21.10", "description": "Wand beton", "depth": 1, "unit": "m²", "quantity": 65,
                  "budgetAmount": 5000, "previousAmount": 2000, "termAmount": 1250, "toDateAmount": 3250, "share": 0.65,
                  "lines": [
                    { "description": "As 1–4", "count": 1, "length": 5, "width": null, "height": 3, "value": 15 },
                    { "description": "", "count": 2, "length": 2.5, "width": null, "height": 2, "value": 10 }
                  ] },
                { "kind": "post", "code": "21.20", "description": "Vloer beton", "depth": 1,
                  "budgetAmount": 2000, "previousAmount": 0, "termAmount": 1000, "toDateAmount": 1000, "share": null }
            ],
            "totals": { "budgetAmount": 7000, "previousAmount": 2000, "termAmount": 2250, "toDateAmount": 4250, "share": 0.6071428 },
            "contractTotals": { "budgetAmount": 8400, "previousAmount": 2400, "termAmount": 2700, "toDateAmount": 5100, "share": 0.6071428 }
        })
    }

    #[test]
    fn rijen_volgen_de_staat() {
        let req = request(report());
        let rep = req.progress_report.as_ref().expect("rapport");
        let (rows, overrides) = table_rows(&req, rep);
        assert_eq!(rows.len(), overrides.len());
        // hoofdstuk, post met 2 meetregels, post, totaal, aanneemsom, grondslag, ontbrekende posten
        assert_eq!(rows.len(), 9);
        assert!(rows.iter().all(|r| r.len() == COLUMNS.len()));
        assert_eq!(rows[0][DESC], "BETONWERK");
        assert_eq!(rows[0][2], "7.000,00");
        assert_eq!(rows[0][QTY], "");
        assert_eq!(rows[0][8], "60,7%");
        assert_eq!(rows[1][0], "21.10");
        assert_eq!(rows[1][DESC], "  Wand beton");
        assert_eq!(rows[1][QTY], "65,00");
        assert_eq!(rows[1][UNIT], "m²");
        assert_eq!(rows[1][5], "2.000,00");
        assert_eq!(rows[1][6], "1.250,00");
        assert_eq!(rows[1][7], "3.250,00");
        assert_eq!(rows[1][8], "65%");
        // De meetregels van de termijn onder de post.
        assert_eq!(rows[2][DESC], "    As 1–4 · 1 × 5 × 3");
        assert_eq!(rows[2][QTY], "15,00");
        assert_eq!(rows[2][UNIT], "m²");
        assert_eq!(rows[2][6], "");
        assert_eq!(rows[3][DESC], "    2 × 2,5 × 2");
        // Niets begroot: geen percentage.
        assert_eq!(rows[4][8], "");
        assert_eq!(rows[5][DESC], "Totaal · Directe kosten");
        assert!(overrides[5].as_ref().is_some_and(|o| o.top_rule_sum));
        assert_eq!(rows[6][DESC], "Aanneemsom excl. BTW");
        assert_eq!(rows[6][2], "8.400,00");
        assert_eq!(rows[6][7], "5.100,00");
        assert!(rows[7][DESC].contains("zonder opslagen"));
        assert!(rows[8][DESC].starts_with("2 post(en)"));
    }

    #[test]
    fn op_contractniveau_is_de_aanneemsom_het_totaal() {
        let mut value = report();
        value["level"] = serde_json::json!("contract");
        value["contractTotals"] = serde_json::Value::Null;
        value["missing"] = serde_json::json!(0);
        let req = request(value);
        let (rows, _) = table_rows(&req, req.progress_report.as_ref().expect("rapport"));
        // hoofdstuk, post met 2 meetregels, post, totaal, grondslag
        assert_eq!(rows.len(), 7);
        assert_eq!(rows[5][DESC], "Aanneemsom excl. BTW");
        assert!(rows[6][DESC].contains("niveau van de aanneemsom"));
    }

    #[test]
    fn met_akkoord_meerwerk_heet_de_som_die_na_wijzigingen() {
        let mut value = report();
        value["variations"] = serde_json::json!(true);
        let req = request(value.clone());
        let (rows, _) = table_rows(&req, req.progress_report.as_ref().expect("rapport"));
        assert_eq!(rows[5][DESC], "Totaal · Directe kosten");
        assert_eq!(rows[6][DESC], "Aanneemsom na wijzigingen");

        // Op contractniveau is het de totaalregel zelf.
        value["level"] = serde_json::json!("contract");
        value["contractTotals"] = serde_json::Value::Null;
        let req = request(value);
        let (rows, _) = table_rows(&req, req.progress_report.as_ref().expect("rapport"));
        assert_eq!(rows[5][DESC], "Aanneemsom na wijzigingen");
    }

    #[test]
    fn termijnregel_met_en_zonder_periode() {
        let req = request(report());
        assert_eq!(term_line(&req, req.progress_report.as_ref().expect("rapport")), "Termijn 3 · 01-10-2026 – 31-10-2026 · ruwbouw gereed");
        let mut value = report();
        value["periodStart"] = serde_json::Value::Null;
        value["termName"] = serde_json::json!("");
        let req = request(value);
        assert_eq!(term_line(&req, req.progress_report.as_ref().expect("rapport")), "Termijn 3 · t/m 31-10-2026");
        let mut value = report();
        value["periodStart"] = serde_json::Value::Null;
        value["periodEnd"] = serde_json::Value::Null;
        value["termName"] = serde_json::json!("");
        let req = request(value);
        assert_eq!(term_line(&req, req.progress_report.as_ref().expect("rapport")), "Termijn 3");
    }

    #[test]
    fn een_halve_cent_is_geen_min_nul() {
        let nf = NumberFormat::default();
        assert_eq!(nf.number(tidy(-0.004), 2), "0,00");
        assert_eq!(fmt_share(&nf, Some(1.0)), "100%");
        assert_eq!(fmt_share(&nf, Some(0.125)), "12,5%");
        assert_eq!(fmt_share(&nf, None), "");
        assert_eq!(trimmed(&nf, 5.0, 0, 3), "5");
        assert_eq!(trimmed(&nf, 3.25, 0, 3), "3,25");
        assert_eq!(trimmed(&nf, 65.0, 2, 3), "65,00");
        assert_eq!(trimmed(&nf, 15.125, 2, 3), "15,125");
        assert_eq!(trimmed(&nf, 1234.0, 0, 0), "1.234");
    }

    #[test]
    fn null_als_bedrag_wordt_nul() {
        let req = request(serde_json::json!({
            "termNumber": 1, "level": "direct",
            "rows": [{ "kind": "post", "code": "1", "description": "p", "depth": 0, "budgetAmount": null, "toDateAmount": null }],
            "totals": { "budgetAmount": null }
        }));
        let rep = req.progress_report.as_ref().expect("rapport");
        assert_eq!(rep.rows[0].amounts.budget_amount, 0.0);
        assert_eq!(rep.totals.budget_amount, 0.0);
    }

    #[test]
    fn pdf_met_en_zonder_termijn() {
        for value in [report(), serde_json::Value::Null] {
            let pdf = super::super::generator::generate_bytes(&request(value)).expect("PDF");
            assert_eq!(&pdf[0..4], b"%PDF");
        }
    }
}
