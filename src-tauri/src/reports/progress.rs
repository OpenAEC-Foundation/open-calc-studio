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
    #[serde(flatten)]
    pub amounts: ProgressAmounts,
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
    /// Dezelfde voortgang op contractniveau, bij een rapport in directe kosten.
    #[serde(default)]
    pub contract_totals: Option<ProgressAmounts>,
    /// Posten met geboekte hoeveelheden die niet meer in de begroting staan.
    #[serde(default)]
    pub missing: u32,
}

/// Kolommen: (key in de `report`-namespace, Nederlandse standaard, breedte in mm; 0 = rest).
const COLUMNS: [(&str, &str, f64); 7] = [
    ("columns.code", "Code", 18.0),
    ("columns.description", "Omschrijving", 0.0),
    ("progress.budgeted", "Begroot", 26.0),
    ("progress.previous", "Vorige termijnen", 26.0),
    ("progress.thisTerm", "Deze termijn", 26.0),
    ("progress.toDate", "Totaal gereed", 26.0),
    ("progress.share", "% gereed", 17.0),
];
const DESC: usize = 1;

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

/// Rijen en rij-opmaak van de tabel; los van het tekenen, zodat te testen.
pub(crate) fn table_rows(request: &ReportRequest, report: &ProgressReport) -> (Vec<Vec<String>>, Vec<Option<RowOverride>>) {
    let nf = &request.number_format;
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut overrides: Vec<Option<RowOverride>> = Vec::new();
    let line = |code: &str, description: String, amounts: &ProgressAmounts| {
        vec![
            code.to_string(),
            description,
            nf.number(tidy(amounts.budget_amount), 2),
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
        let description = format!("{}{}", "  ".repeat(row.depth as usize), row.description);
        rows.push(line(&row.code, description, &row.amounts));
        overrides.push(if row.kind == "chapter" {
            Some(RowOverride { top_rule: row.depth == 0, bottom_rule: row.depth == 0, ..bold() })
        } else {
            None
        });
    }

    let contract_label = request.lbl("totals.contractSumExclVat", "Aanneemsom excl. BTW").to_string();
    let at_contract = report.level == "contract";
    let total_label = if at_contract { contract_label.clone() } else { request.lbl("progress.totalDirect", "Totaal · Directe kosten").to_string() };
    rows.push(line("", total_label, &report.totals));
    overrides.push(Some(RowOverride { top_rule_sum: true, ..bold() }));
    if let Some(contract) = &report.contract_totals {
        rows.push(line("", contract_label, contract));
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
    flowables.push(Box::new(Paragraph::new(&term_line(request, report), ParagraphStyle {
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
        .map(|i| if i <= DESC { Alignment::Left } else { Alignment::Right })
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
                { "kind": "post", "code": "21.10", "description": "Wand beton", "depth": 1,
                  "budgetAmount": 5000, "previousAmount": 2000, "termAmount": 1250, "toDateAmount": 3250, "share": 0.65 },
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
        // hoofdstuk, 2 posten, totaal, aanneemsom, grondslag, ontbrekende posten
        assert_eq!(rows.len(), 7);
        assert_eq!(rows[0][DESC], "BETONWERK");
        assert_eq!(rows[0][2], "7.000,00");
        assert_eq!(rows[0][6], "60,7%");
        assert_eq!(rows[1][0], "21.10");
        assert_eq!(rows[1][DESC], "  Wand beton");
        assert_eq!(rows[1][3], "2.000,00");
        assert_eq!(rows[1][4], "1.250,00");
        assert_eq!(rows[1][5], "3.250,00");
        assert_eq!(rows[1][6], "65%");
        // Niets begroot: geen percentage.
        assert_eq!(rows[2][6], "");
        assert_eq!(rows[3][DESC], "Totaal · Directe kosten");
        assert!(overrides[3].as_ref().is_some_and(|o| o.top_rule_sum));
        assert_eq!(rows[4][DESC], "Aanneemsom excl. BTW");
        assert_eq!(rows[4][2], "8.400,00");
        assert_eq!(rows[4][5], "5.100,00");
        assert!(rows[5][DESC].contains("zonder opslagen"));
        assert!(rows[6][DESC].starts_with("2 post(en)"));
    }

    #[test]
    fn op_contractniveau_is_de_aanneemsom_het_totaal() {
        let mut value = report();
        value["level"] = serde_json::json!("contract");
        value["contractTotals"] = serde_json::Value::Null;
        value["missing"] = serde_json::json!(0);
        let req = request(value);
        let (rows, _) = table_rows(&req, req.progress_report.as_ref().expect("rapport"));
        // hoofdstuk, 2 posten, totaal, grondslag
        assert_eq!(rows.len(), 5);
        assert_eq!(rows[3][DESC], "Aanneemsom excl. BTW");
        assert!(rows[4][DESC].contains("niveau van de aanneemsom"));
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
