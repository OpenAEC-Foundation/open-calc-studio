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
    /// Akkoord gegeven meer- en minderwerk t/m deze termijn; 0 zonder.
    #[serde(default, deserialize_with = "null_as_zero")]
    pub variations: f64,
    /// Aanneemsom plus het akkoord gegeven meer- en minderwerk.
    #[serde(default, deserialize_with = "null_as_zero")]
    pub contract_sum_after: f64,
    /// Diezelfde opdrachten bij naam; leeg als een oude vastgezette termijn ze niet bewaarde.
    #[serde(default)]
    pub orders: Vec<CertificateOrder>,
    /// Aandeel gereed t/m deze termijn, 1 = gereed; `None` als er niets begroot is.
    #[serde(default)]
    pub share: Option<f64>,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub value_to_date: f64,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub previous: f64,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub this_term: f64,
    /// Bij een mijlpalenregeling: het deel van de waarde dat van meer- en minderwerk komt.
    #[serde(default, deserialize_with = "null_as_zero")]
    pub variation_work: f64,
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
    /// "work" (gemeten stand van het werk) of "milestones" (mijlpalenregeling).
    #[serde(default)]
    pub basis: String,
    /// Bij een mijlpalenregeling: alle mijlpalen, met de termijn waarin ze bereikt zijn.
    #[serde(default)]
    pub milestones: Vec<CertificateMilestone>,
    /// Contractnummer, vóór de termijn gedrukt; leeg als er geen is.
    #[serde(default)]
    pub contract_number: String,
    /// Plaats, datum en de twee partijen die tekenen; `None` zonder ondertekening.
    #[serde(default)]
    pub signing: Option<Signing>,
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

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CertificateOrder {
    #[serde(default)]
    pub number: String,
    #[serde(default)]
    pub description: String,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub amount: f64,
    /// Hoeveel van het meerwerk afgerekend is; `None` bij wat eraf gaat.
    #[serde(default)]
    pub share: Option<f64>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CertificateMilestone {
    #[serde(default)]
    pub description: String,
    /// Aandeel van de aanneemsom, in procenten.
    #[serde(default, deserialize_with = "null_as_zero")]
    pub percent: f64,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub amount: f64,
    /// Nummer van de termijn waarin hij bereikt is; `None` zolang hij nog moet komen.
    #[serde(default)]
    pub term: Option<u32>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Signing {
    #[serde(default)]
    pub place: String,
    /// ISO JJJJ-MM-DD.
    #[serde(default)]
    pub date: String,
    #[serde(default)]
    pub contractor: String,
    #[serde(default)]
    pub client: String,
}

/// De regels van de staat: (omschrijving, aandeel, bedrag, vet). Inhouding,
/// voorschot en btw staan er alleen als ze spelen.
pub(crate) fn lines(request: &ReportRequest, certificate: &PaymentCertificate) -> Vec<(String, String, f64, bool)> {
    let nf = &request.number_format;
    let mut out: Vec<(String, String, f64, bool)> =
        vec![(request.lbl("totals.contractSumExclVat", "Aanneemsom excl. BTW").to_string(), String::new(), certificate.contract_sum, false)];
    // Akkoord gegeven meer- en minderwerk verandert de som waartegen het werk wordt gemeten.
    if certificate.variations != 0.0 || !certificate.orders.is_empty() {
        // Elke opdracht bij naam, zodat de opdrachtgever ze naast de afspraken kan leggen.
        for order in &certificate.orders {
            let label = request.order_label(order.amount, &[&order.number, &order.description]);
            out.push((label, progress::fmt_share(nf, order.share), order.amount, false));
        }
        if certificate.orders.is_empty() {
            out.push((request.lbl("certificate.variations", "Meer- en minderwerk, akkoord").to_string(), String::new(), certificate.variations, false));
        }
        out.push((
            request.lbl("certificate.contractSumAfter", "Aanneemsom na wijzigingen").to_string(),
            String::new(),
            certificate.contract_sum_after,
            false,
        ));
    }
    out.push((
        if certificate.basis == "milestones" {
            request.lbl("certificate.milestonesToDate", "Bereikte mijlpalen t/m deze termijn").to_string()
        } else {
            request.lbl("certificate.valueToDate", "Waarde van het werk t/m deze termijn").to_string()
        },
        progress::fmt_share(nf, certificate.share),
        certificate.value_to_date - certificate.variation_work,
        false,
    ));
    // Naast mijlpalen is het meer- en minderwerk een eigen regel: dan past het percentage bij het bedrag.
    if certificate.variation_work != 0.0 {
        out.push((
            request.lbl("certificate.variationsToDate", "Meer- en minderwerk t/m deze termijn").to_string(),
            String::new(),
            certificate.variation_work,
            false,
        ));
    }
    out.extend([
        (request.lbl("certificate.lessPrevious", "Af: vorige termijnen").to_string(), String::new(), certificate.previous, false),
        (request.lbl("progress.thisTerm", "Deze termijn").to_string(), String::new(), certificate.this_term, true),
    ]);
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

/// Bij een open termijn: dat de bedragen nog kunnen wijzigen. `None` als hij vastgezet is: dat
/// zegt de opdrachtgever niets, zonder melding is de staat definitief.
pub(crate) fn note(request: &ReportRequest, certificate: &PaymentCertificate) -> Option<String> {
    if certificate.locked_date.as_deref().is_some_and(|s| !s.is_empty()) {
        return None;
    }
    Some(request.lbl("certificate.provisional", "Voorlopig, bedragen kunnen nog wijzigen.").to_string())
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

/// Bij een mijlpalenregeling: elke mijlpaal met de termijn waarin hij bereikt is, of dat hij nog moet
/// komen: (omschrijving, aandeel, bedrag, bereikt in deze termijn). Leeg als de termijn de gemeten stand volgt.
pub(crate) fn milestone_lines(request: &ReportRequest, certificate: &PaymentCertificate) -> Vec<(String, String, f64, bool)> {
    if certificate.basis != "milestones" {
        return Vec::new();
    }
    let nf = &request.number_format;
    certificate
        .milestones
        .iter()
        .map(|m| {
            let when = match m.term {
                Some(number) => request.lbl_fmt("progress.term", "Termijn {{number}}", &[("number", &number.to_string())]),
                None => request.lbl("certificate.milestoneOpen", "nog niet bereikt").to_string(),
            };
            let name = m.description.trim();
            let label = if name.is_empty() { when } else { format!("{} · {}", name, when) };
            (label, progress::fmt_share(nf, Some(m.percent / 100.0)), m.amount, m.term == Some(certificate.term_number))
        })
        .collect()
}

/// "Contract 2026-014 · Termijn 3 · 01-10-2026 – 31-10-2026 · ruwbouw gereed": de termijn als op de
/// stand van het werk, met het contractnummer ervoor als dat er is.
pub(crate) fn term_line(request: &ReportRequest, certificate: &PaymentCertificate) -> String {
    let term = progress::term_line(request, &ProgressReport {
        term_number: certificate.term_number,
        term_name: certificate.term_name.clone(),
        period_start: certificate.period_start.clone(),
        period_end: certificate.period_end.clone(),
        ..Default::default()
    });
    let number = certificate.contract_number.trim().to_string();
    if number.is_empty() {
        return term;
    }
    let contract = request.lbl_fmt("certificate.contractNumber", "Contract {{number}}", &[("number", &number)]);
    format!("{} · {}", contract, term)
}

/// "Deventer, 02-12-2026": plaats en datum boven de handtekeningen; wat ontbreekt valt weg.
pub(crate) fn place_date(request: &ReportRequest, signing: &Signing) -> String {
    let date = if signing.date.trim().is_empty() { String::new() } else { request.number_format.date(&signing.date) };
    let parts: Vec<&str> = [signing.place.trim(), date.as_str()].into_iter().filter(|s| !s.is_empty()).collect();
    parts.join(", ")
}

/// Voeg de termijnstaat toe aan `flowables`.
pub(crate) fn push_flowables(
    request: &ReportRequest,
    flowables: &mut Vec<Box<dyn Flowable>>,
    content_width_mm: f64,
    style: TableStyleConfig,
) {
    // De handtekeningen krijgen dezelfde letter, zonder vlak in de kop.
    let sign_style = TableStyleConfig { header_background: None, header_rule: true, ..style.clone() };
    let Some(certificate) = request.payment_certificate.as_ref() else {
        flowables.push(Box::new(Paragraph::plain(request.lbl(
            "progress.none",
            "Er is nog geen termijn om te rapporteren.",
        ))));
        return;
    };
    flowables.push(Box::new(Paragraph::new(crate::reports::literal(&term_line(request, certificate)), ParagraphStyle {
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
    if let Some(text) = note(request, certificate) {
        rows.push(vec![text, String::new(), String::new()]);
        overrides.push(Some(progress::italic()));
    }
    if let Some(text) = missing_note(request, certificate) {
        rows.push(vec![text, String::new(), String::new()]);
        overrides.push(Some(progress::italic()));
    }

    let milestones = milestone_lines(request, certificate);
    if !milestones.is_empty() {
        rows.push(vec![String::new(), String::new(), String::new()]);
        overrides.push(None);
        rows.push(vec![request.lbl("certificate.milestones", "Mijlpalen").to_string(), String::new(), String::new()]);
        overrides.push(Some(progress::bold()));
    }
    for (label, share, amount, now) in milestones {
        rows.push(vec![label, share, nf.number(progress::tidy(amount), 2)]);
        overrides.push(if now { Some(progress::bold()) } else { None });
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

    // Ondertekening: plaats en datum, ruimte om te tekenen, en onder de lijn wie tekent.
    // De lege koprij met een lijn eronder is de lijn waarop getekend wordt.
    if let Some(signing) = certificate.signing.as_ref() {
        flowables.push(Box::new(Spacer::from_mm(8.0)));
        let line = place_date(request, signing);
        if !line.is_empty() {
            flowables.push(Box::new(Paragraph::plain(line.as_str())));
        }
        flowables.push(Box::new(Spacer::from_mm(14.0)));
        let sign_rows = vec![
            vec![
                request.lbl("certificate.signContractor", "Opdrachtnemer").to_string(),
                request.lbl("certificate.signClient", "Opdrachtgever").to_string(),
            ],
            vec![signing.contractor.clone(), signing.client.clone()],
        ];
        let signs = Table::new(vec![String::new(), String::new()], sign_rows)
            .with_col_widths_mm(vec![width / 2.0, width / 2.0])
            .with_style(sign_style)
            .with_row_overrides(vec![Some(progress::bold()), None])
            .with_col_alignments(vec![Alignment::Left, Alignment::Left]);
        flowables.push(Box::new(signs));
    }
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
        assert_eq!(note(&req, cert).as_deref(), Some("Voorlopig, bedragen kunnen nog wijzigen."));
        assert_eq!(missing_note(&req, cert), None);
        assert!(milestone_lines(&req, cert).is_empty());
        assert!(cert.signing.is_none());
    }

    #[test]
    fn meer_en_minderwerk_komt_onder_de_aanneemsom() {
        let mut value = certificate();
        value["variations"] = serde_json::json!(1200);
        value["contractSumAfter"] = serde_json::json!(9600);
        let req = request(value);
        let cert = req.payment_certificate.as_ref().expect("termijnstaat");
        let all = lines(&req, cert);
        assert_eq!(all[1].0, "Meer- en minderwerk, akkoord");
        assert_eq!(all[1].2, 1200.0);
        assert_eq!(all[2].0, "Aanneemsom na wijzigingen");
        assert_eq!(all[2].2, 9600.0);
        assert_eq!(all[3].0, "Waarde van het werk t/m deze termijn");
    }

    #[test]
    fn opdrachten_staan_bij_naam_onder_de_aanneemsom() {
        let mut value = certificate();
        value["variations"] = serde_json::json!(800);
        value["contractSumAfter"] = serde_json::json!(9200);
        value["orders"] = serde_json::json!([
            { "number": "VO-01", "description": "Extra wand", "amount": 1200, "share": 0.5 },
            { "number": "VO-02", "description": "Vloer", "amount": -400, "share": null }
        ]);
        let req = request(value);
        let all = lines(&req, req.payment_certificate.as_ref().expect("termijnstaat"));
        assert_eq!((all[1].0.as_str(), all[1].1.as_str(), all[1].2), ("Meerwerk VO-01 Extra wand", "50%", 1200.0));
        assert_eq!((all[2].0.as_str(), all[2].1.as_str(), all[2].2), ("Minderwerk VO-02 Vloer", "", -400.0));
        assert_eq!((all[3].0.as_str(), all[3].2), ("Aanneemsom na wijzigingen", 9200.0));
    }

    #[test]
    fn mijlpalen_contractnummer_en_ondertekening() {
        let mut value = certificate();
        value["basis"] = serde_json::json!("milestones");
        value["milestones"] = serde_json::json!([
            { "description": "Ruwbouw gereed", "percent": 30, "amount": 2520, "term": 2 },
            { "description": " ", "percent": 12.5, "amount": 1050, "term": null }
        ]);
        value["contractNumber"] = serde_json::json!("2026-014");
        value["signing"] = serde_json::json!({ "place": "Deventer", "date": "2026-12-02", "contractor": "De Wit, J. de Wit", "client": "Woonstichting Oost" });
        let req = request(value.clone());
        let cert = req.payment_certificate.as_ref().expect("termijnstaat");
        assert_eq!(lines(&req, cert)[1].0, "Bereikte mijlpalen t/m deze termijn");
        assert_eq!(milestone_lines(&req, cert), vec![
            ("Ruwbouw gereed · Termijn 2".to_string(), "30%".to_string(), 2520.0, true),
            ("nog niet bereikt".to_string(), "12,5%".to_string(), 1050.0, false),
        ]);
        assert_eq!(term_line(&req, cert), "Contract 2026-014 · Termijn 2 · t/m 30-11-2026");
        let signing = cert.signing.as_ref().expect("ondertekening");
        assert_eq!(place_date(&req, signing), "Deventer, 02-12-2026");
        assert_eq!(signing.client, "Woonstichting Oost");

        // Een plaats zonder datum.
        value["signing"] = serde_json::json!({ "place": "Deventer", "date": "" });
        let req = request(value);
        let cert = req.payment_certificate.as_ref().expect("termijnstaat");
        assert_eq!(place_date(&req, cert.signing.as_ref().expect("ondertekening")), "Deventer");
    }

    #[test]
    fn meer_en_minderwerk_is_naast_mijlpalen_een_eigen_regel() {
        let mut value = certificate();
        value["basis"] = serde_json::json!("milestones");
        value["share"] = serde_json::json!(0.6);
        value["variations"] = serde_json::json!(1000);
        value["contractSumAfter"] = serde_json::json!(9400);
        value["valueToDate"] = serde_json::json!(6040);
        value["variationWork"] = serde_json::json!(1000);
        value["previous"] = serde_json::json!(2520);
        value["thisTerm"] = serde_json::json!(3520);
        let req = request(value.clone());
        let all = lines(&req, req.payment_certificate.as_ref().expect("termijnstaat"));
        // 60% van 8400 is 5040; met het meerwerk erbij en de vorige termijnen eraf komt de termijn uit.
        assert_eq!((all[3].0.as_str(), all[3].1.as_str(), all[3].2), ("Bereikte mijlpalen t/m deze termijn", "60%", 5040.0));
        assert_eq!((all[4].0.as_str(), all[4].1.as_str(), all[4].2), ("Meer- en minderwerk t/m deze termijn", "", 1000.0));
        assert_eq!(all[5].0, "Af: vorige termijnen");
        assert_eq!(all[3].2 + all[4].2 - all[5].2, all[6].2);

        // Zonder meer- of minderwerk in de waarde is die regel er niet.
        value["valueToDate"] = serde_json::json!(5040);
        value["variationWork"] = serde_json::json!(0);
        let req = request(value);
        let all = lines(&req, req.payment_certificate.as_ref().expect("termijnstaat"));
        assert_eq!(all[3].2, 5040.0);
        assert_eq!(all[4].0, "Af: vorige termijnen");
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
        assert_eq!(note(&req, cert), None);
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
