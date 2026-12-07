//! Termijnstaat (#142): wat de opdrachtgever voor één termijn betaalt. Van de
//! waarde van het werk t/m deze termijn gaan de vorige termijnen af; van wat
//! overblijft de inhouding en de verrekening van het voorschot; daarbovenop
//! komt de btw.
//!
//! De app rekent alles uit (src/services/execution/paymentCertificate.ts) en
//! stuurt het resultaat mee als `ReportRequest.payment_certificate`. Hier
//! wordt alleen getekend. Dezelfde regels als de HTML-print
//! (src/services/print/paymentCertificateHtml.ts).

use openaec_layout::*;
use serde::Deserialize;

use super::progress::{self, ProgressReport};
use super::ReportRequest;

/// JSON maakt van NaN/oneindig `null`; dat mag de hele PDF niet laten mislukken.
fn null_as_zero<'de, D: serde::Deserializer<'de>>(d: D) -> Result<f64, D::Error> {
    Ok(Option::<f64>::deserialize(d)?.unwrap_or(0.0))
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentCertificate {
    #[serde(default)]
    pub term_number: u32,
    #[serde(default)]
    pub term_name: String,
    /// Periode van de termijn, ISO JJJJ-MM-DD.
    #[serde(default)]
    pub period_start: Option<String>,
    #[serde(default)]
    pub period_end: Option<String>,
    /// De dag waarop de termijn is vastgezet; `None` zolang hij open staat.
    #[serde(default)]
    pub locked_date: Option<String>,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub contract_sum: f64,
    /// Aandeel gereed t/m deze termijn, 1 = gereed; `None` als er niets begroot is.
    #[serde(default)]
    pub share: Option<f64>,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub value_to_date: f64,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub previous: f64,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub this_term: f64,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub retention_percent: f64,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub retention: f64,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub advance: f64,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub payable_excl_vat: f64,
    /// Het btw-tarief in procenten, als de begroting één tarief heeft.
    #[serde(default)]
    pub vat_percent: Option<f64>,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub vat: f64,
    /// Posten met geboekte hoeveelheden die niet meer in de begroting staan.
    #[serde(default)]
    pub missing: u32,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub payable_incl_vat: f64,
}

/// Kolommen: (key in de `report`-namespace, Nederlandse standaard, breedte in mm; 0 = rest).
const COLUMNS: [(&str, &str, f64); 3] = [
    ("columns.description", "Omschrijving", 0.0),
    ("progress.share", "% gereed", 24.0),
    ("columns.amount", "Bedrag", 36.0),
];

/// Een percentage zonder teken, met zo weinig decimalen als het nodig heeft (hoogstens twee).
fn percent_number(request: &ReportRequest, value: f64) -> String {
    let nf = &request.number_format;
    let decimals = if (value - value.round()).abs() < 1e-9 {
        0
    } else if (value * 10.0 - (value * 10.0).round()).abs() < 1e-9 {
        1
    } else {
        2
    };
    nf.number(value, decimals)
}

/// De regels van de staat: (omschrijving, aandeel, bedrag, vet). Inhouding,
/// voorschot en btw staan er alleen als ze spelen.
pub(crate) fn lines(request: &ReportRequest, certificate: &PaymentCertificate) -> Vec<(String, String, f64, bool)> {
    let nf = &request.number_format;
    let mut out: Vec<(String, String, f64, bool)> = vec![
        (request.lbl("totals.contractSumExclVat", "Aanneemsom excl. BTW").to_string(), String::new(), certificate.contract_sum, false),
        (
            request.lbl("certificate.valueToDate", "Waarde van het werk t/m deze termijn").to_string(),
            progress::fmt_share(nf, certificate.share),
            certificate.value_to_date,
            false,
        ),
        (request.lbl("certificate.lessPrevious", "Af: vorige termijnen").to_string(), String::new(), certificate.previous, false),
        (request.lbl("progress.thisTerm", "Deze termijn").to_string(), String::new(), certificate.this_term, true),
    ];
    if certificate.retention_percent > 0.0 {
        let percent = percent_number(request, certificate.retention_percent);
        out.push((
            request.lbl_fmt("certificate.lessRetention", "Af: inhouding {{percent}}%", &[("percent", &percent)]),
            String::new(),
            certificate.retention,
            false,
        ));
    }
    if certificate.advance != 0.0 {
        out.push((request.lbl("certificate.lessAdvance", "Af: verrekening voorschot").to_string(), String::new(), certificate.advance, false));
    }
    out.push((request.lbl("certificate.payableExcl", "Te betalen excl. BTW").to_string(), String::new(), certificate.payable_excl_vat, true));
    if certificate.vat != 0.0 {
        let label = match certificate.vat_percent {
            Some(rate) => {
                let pct = percent_number(request, rate);
                request.lbl_fmt("totals.vatPct", "BTW {{pct}}%", &[("pct", &pct)])
            }
            None => request.lbl("certificate.vat", "BTW").to_string(),
        };
        out.push((label, String::new(), certificate.vat, false));
        out.push((request.lbl("certificate.payableIncl", "Te betalen incl. BTW").to_string(), String::new(), certificate.payable_incl_vat, true));
    }
    out
}

/// Of de cijfers vaststaan: de dag van vastzetten, of dat de termijn nog open staat.
pub(crate) fn note(request: &ReportRequest, certificate: &PaymentCertificate) -> String {
    match certificate.locked_date.as_deref().filter(|s| !s.is_empty()) {
        Some(iso) => {
            let date = request.number_format.date(iso);
            request.lbl_fmt("certificate.lockedOn", "Vastgezet op {{date}}.", &[("date", &date)])
        }
        None => request.lbl("certificate.provisional", "Voorlopig: deze termijn is nog niet vastgezet.").to_string(),
    }
}

/// Posten die uit de begroting zijn gevallen tellen niet mee: dezelfde regel als op de stand van het werk.
pub(crate) fn missing_note(request: &ReportRequest, certificate: &PaymentCertificate) -> Option<String> {
    if certificate.missing == 0 {
        return None;
    }
    let number = certificate.missing.to_string();
    Some(request.lbl_fmt(
        "progress.missing",
        "{{number}} post(en) met geboekte hoeveelheden staan niet meer in de begroting en tellen niet mee.",
        &[("number", &number)],
    ))
}

/// "Termijn 3 · 01-10-2026 – 31-10-2026 · ruwbouw gereed": dezelfde regel als op de stand van het werk.
pub(crate) fn term_line(request: &ReportRequest, certificate: &PaymentCertificate) -> String {
    progress::term_line(request, &ProgressReport {
        term_number: certificate.term_number,
        term_name: certificate.term_name.clone(),
        period_start: certificate.period_start.clone(),
        period_end: certificate.period_end.clone(),
        ..Default::default()
    })
}

/// Voeg de termijnstaat toe aan `flowables`.
pub(crate) fn push_flowables(
    request: &ReportRequest,
    flowables: &mut Vec<Box<dyn Flowable>>,
    content_width_mm: f64,
    style: TableStyleConfig,
) {
    let Some(certificate) = request.payment_certificate.as_ref() else {
        flowables.push(Box::new(Paragraph::plain(request.lbl(
            "progress.none",
            "Er is nog geen termijn om te rapporteren.",
        ))));
        return;
    };
    flowables.push(Box::new(Paragraph::new(&term_line(request, certificate), ParagraphStyle {
        font_size: Pt(9.0),
        leading: Pt(12.0),
        bold: true,
        space_after: Pt(6.0),
        ..Default::default()
    })));

    let nf = &request.number_format;
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut overrides: Vec<Option<RowOverride>> = Vec::new();
    for (label, share, amount, strong) in lines(request, certificate) {
        rows.push(vec![label, share, nf.number(progress::tidy(amount), 2)]);
        overrides.push(if strong { Some(RowOverride { top_rule: true, ..progress::bold() }) } else { None });
    }
    rows.push(vec![note(request, certificate), String::new(), String::new()]);
    overrides.push(Some(progress::italic()));
    if let Some(text) = missing_note(request, certificate) {
        rows.push(vec![text, String::new(), String::new()]);
        overrides.push(Some(progress::italic()));
    }

    // De staat is smal: een tabel over de hele breedte van een liggend vel leest slecht.
    let width = content_width_mm.min(170.0);
    let fixed: f64 = COLUMNS.iter().map(|c| c.2).sum();
    let widths: Vec<f64> = COLUMNS
        .iter()
        .map(|c| if c.2 == 0.0 { (width - fixed).max(40.0) } else { c.2 })
        .collect();
    let headers: Vec<String> = COLUMNS.iter().map(|c| request.lbl(c.0, c.1).to_string()).collect();
    let alignments = vec![Alignment::Left, Alignment::Right, Alignment::Right];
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

    fn request(certificate: serde_json::Value) -> ReportRequest {
        serde_json::from_value(serde_json::json!({
            "schedule": { "name": "Test", "projectName": "Testproject" },
            "items": [],
            "reportView": "termijnstaat",
            "paymentCertificate": certificate,
        }))
        .expect("ReportRequest parsen")
    }

    fn certificate() -> serde_json::Value {
        serde_json::json!({
            "termNumber": 2, "termName": "", "periodStart": null, "periodEnd": "2026-11-30", "lockedDate": null,
            "contractSum": 8400, "share": 0.6071428,
            "valueToDate": 5100, "previous": 2400, "thisTerm": 2700,
            "retentionPercent": 5, "retention": 135, "advance": 225,
            "payableExclVat": 2340, "vatPercent": 21, "vat": 491.4, "payableInclVat": 2831.4
        })
    }

    #[test]
    fn regels_van_waarde_naar_te_betalen() {
        let req = request(certificate());
        let cert = req.payment_certificate.as_ref().expect("termijnstaat");
        let all = lines(&req, cert);
        let labels: Vec<&str> = all.iter().map(|l| l.0.as_str()).collect();
        assert_eq!(labels, vec![
            "Aanneemsom excl. BTW",
            "Waarde van het werk t/m deze termijn",
            "Af: vorige termijnen",
            "Deze termijn",
            "Af: inhouding 5%",
            "Af: verrekening voorschot",
            "Te betalen excl. BTW",
            "BTW 21%",
            "Te betalen incl. BTW",
        ]);
        assert_eq!(all[1].1, "60,7%");
        assert_eq!(all[1].2, 5100.0);
        assert_eq!(all[8].2, 2831.4);
        // Vet: deze termijn en de twee te-betalen-regels.
        let strong: Vec<bool> = all.iter().map(|l| l.3).collect();
        assert_eq!(strong, vec![false, false, false, true, false, false, true, false, true]);
        assert_eq!(term_line(&req, cert), "Termijn 2 · t/m 30-11-2026");
        assert_eq!(note(&req, cert), "Voorlopig: deze termijn is nog niet vastgezet.");
        assert_eq!(missing_note(&req, cert), None);
    }

    #[test]
    fn zonder_inhouding_voorschot_en_btw_vallen_die_regels_weg() {
        let mut value = certificate();
        for key in ["retentionPercent", "retention", "advance", "vat"] {
            value[key] = serde_json::json!(0);
        }
        value["vatPercent"] = serde_json::Value::Null;
        value["lockedDate"] = serde_json::json!("2026-12-01");
        let req = request(value);
        let cert = req.payment_certificate.as_ref().expect("termijnstaat");
        let all = lines(&req, cert);
        assert_eq!(all.len(), 5);
        assert_eq!(all[4].0, "Te betalen excl. BTW");
        assert_eq!(note(&req, cert), "Vastgezet op 01-12-2026.");
    }

    #[test]
    fn twee_btw_tarieven_hebben_geen_percentage_in_de_regel() {
        let mut value = certificate();
        value["vatPercent"] = serde_json::Value::Null;
        value["retentionPercent"] = serde_json::json!(2.5);
        let req = request(value);
        let all = lines(&req, req.payment_certificate.as_ref().expect("termijnstaat"));
        assert_eq!(all[4].0, "Af: inhouding 2,5%");
        assert_eq!(all[7].0, "BTW");
    }

    #[test]
    fn pdf_met_en_zonder_termijn() {
        for value in [certificate(), serde_json::Value::Null] {
            let pdf = super::super::generator::generate_bytes(&request(value)).expect("PDF");
            assert_eq!(&pdf[0..4], b"%PDF");
        }
    }
}
