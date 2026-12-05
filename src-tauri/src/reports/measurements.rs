//! Afmetingenstaat (#45): per post met meetregels de regels met hun
//! uitkomst, onder de hoofdstukken waarin de post staat.
//!
//! De app rekent de regels uit (regelformules, tussentotalen; zie
//! src/services/measurement/measurementSheet.ts) en stuurt het resultaat mee
//! als `ReportRequest.measurement_sheet`. Hier wordt alleen getekend, zodat er
//! geen tweede rekenkern naast die van het grid ontstaat. Dezelfde opbouw als
//! de HTML-print (src/services/print/measurementSheetHtml.ts).

use openaec_layout::*;
use serde::Deserialize;

use super::{NumberFormat, ReportRequest};

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum MeasurementSheetEntry {
    #[serde(rename_all = "camelCase")]
    Chapter {
        #[serde(default)]
        depth: u32,
        #[serde(default)]
        code: String,
        #[serde(default)]
        description: String,
    },
    #[serde(rename_all = "camelCase")]
    Post {
        #[serde(default)]
        depth: u32,
        #[serde(default)]
        code: String,
        #[serde(default)]
        description: String,
        #[serde(default)]
        unit: String,
        #[serde(default)]
        quantity: Option<f64>,
        #[serde(default, deserialize_with = "null_as_zero")]
        sum: f64,
        #[serde(default = "default_true")]
        quantity_matches: bool,
        /// Decimalen van de afmetingenstaat (#139); ontbreekt hij, dan 3.
        #[serde(default = "default_decimals")]
        decimals: u32,
        #[serde(default)]
        lines: Vec<MeasurementSheetLine>,
    },
}

fn default_decimals() -> u32 {
    3
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasurementSheetLine {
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
    #[serde(default)]
    pub expression: Option<String>,
    /// Standaardvorm (#132) als de regelformule er een is: dan staat de naam
    /// van de vorm in het rapport in plaats van de formule.
    #[serde(default)]
    pub shape: Option<String>,
    /// 'partial' of 'cumulative' bij een tussentotaalregel.
    #[serde(default)]
    pub subtotal: Option<String>,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub value: f64,
    /// Ingevulde eigen kolommen van de post (#139), in kolomvolgorde: ze staan
    /// achter de omschrijving, want elke post kan andere kolommen hebben.
    #[serde(default)]
    pub extras: Vec<MeasurementSheetExtra>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MeasurementSheetExtra {
    #[serde(default)]
    pub name: String,
    #[serde(default, deserialize_with = "null_as_zero")]
    pub value: f64,
}

/// Nederlandse naam van een standaardvorm (#132), als het label ontbreekt.
fn shape_default(key: &str) -> &'static str {
    match key {
        "triangle" => "Driehoek",
        "trapezium" => "Trapezium",
        "circle" => "Cirkel",
        "halfCircle" => "Halve cirkel",
        "cylinder" => "Cilinder",
        "cylinderMantle" => "Cilindermantel",
        "cone" => "Kegel",
        "sphere" => "Bol",
        _ => "",
    }
}

/// JSON maakt van NaN/oneindig `null`; dat mag de hele PDF niet laten mislukken.
fn null_as_zero<'de, D: serde::Deserializer<'de>>(d: D) -> Result<f64, D::Error> {
    Ok(Option::<f64>::deserialize(d)?.unwrap_or(0.0))
}

/// Kolommen: (key in de `report`-namespace, Nederlandse standaard, breedte in mm; 0 = rest).
const COLUMNS: [(&str, &str, f64); 9] = [
    ("columns.code", "Code", 18.0),
    ("columns.description", "Omschrijving", 0.0),
    ("measurements.count", "Aant.", 14.0),
    ("measurements.length", "Lengte", 17.0),
    ("measurements.width", "Breedte", 17.0),
    ("measurements.height", "Hoogte", 17.0),
    ("measurements.result", "Uitkomst", 21.0),
    ("measurements.subtotal", "Subtotaal", 21.0),
    ("columns.unit", "Eenheid", 14.0),
];
const DESC: usize = 1;
const RESULT: usize = 6;
const SUBTOTAL: usize = 7;
const UNIT: usize = 8;

/// Getal met `min`..=`max` decimalen, zoals het grid: zo weinig als het
/// getal nodig heeft, maar minstens `min`. Leeg bij `None`.
fn fmt_measure(nf: &NumberFormat, value: Option<f64>, min: usize, max: usize) -> String {
    let Some(v) = value else { return String::new() };
    let decimals = (min..=max)
        .find(|&d| {
            let f = 10f64.powi(d as i32);
            ((v * f).round() / f - v).abs() < 1e-9
        })
        .unwrap_or(max);
    nf.number(v, decimals)
}

/// Decimalen die de afdruk toont (zoals `measurementDisplayDecimals` in
/// measurementLines.ts): maten minstens 2 (minder bij een instelling van 0
/// of 1), hoogstens 3 of het ingestelde aantal als dat meer is.
fn display_decimals(decimals: u32) -> (usize, usize) {
    let d = decimals.min(6) as usize;
    (d.min(2), d.max(3))
}

fn bold() -> Option<RowOverride> {
    Some(RowOverride { font_name: Some("LiberationSans-Bold".to_string()), ..Default::default() })
}

fn italic() -> Option<RowOverride> {
    Some(RowOverride { font_name: Some("LiberationSans-Italic".to_string()), ..Default::default() })
}

fn indent(depth: u32) -> String {
    "  ".repeat(depth as usize)
}

/// Rijen en rij-opmaak van de tabel; los van het tekenen, zodat te testen.
pub(crate) fn table_rows(request: &ReportRequest) -> (Vec<Vec<String>>, Vec<Option<RowOverride>>) {
    let nf = &request.number_format;
    let entries = request.measurement_sheet.as_deref().unwrap_or(&[]);
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut overrides: Vec<Option<RowOverride>> = Vec::new();
    let empty = || vec![String::new(); COLUMNS.len()];

    for entry in entries {
        match entry {
            MeasurementSheetEntry::Chapter { depth, code, description } => {
                let mut r = empty();
                r[0] = code.clone();
                r[DESC] = format!("{}{}", indent(*depth), description);
                rows.push(r);
                overrides.push(Some(RowOverride {
                    font_name: Some("LiberationSans-Bold".to_string()),
                    top_rule: *depth == 0,
                    bottom_rule: *depth == 0,
                    ..Default::default()
                }));
            }
            MeasurementSheetEntry::Post { depth, code, description, unit, quantity, sum, quantity_matches, decimals, lines } => {
                let unit = request.unit(unit);
                let (min, max) = display_decimals(*decimals);
                let measure = |v: Option<f64>| fmt_measure(nf, v, min, max);
                let line_indent = indent(depth + 1);
                let mut r = empty();
                r[0] = code.clone();
                r[DESC] = format!("{}{}", indent(*depth), description);
                r[UNIT] = unit.clone();
                rows.push(r);
                overrides.push(bold());

                for line in lines {
                    let mut r = empty();
                    if line.subtotal.is_some() {
                        let label = if line.description.is_empty() {
                            request.lbl("measurements.subtotal", "Subtotaal").to_string()
                        } else {
                            line.description.clone()
                        };
                        r[DESC] = format!("{line_indent}{label}");
                        r[SUBTOTAL] = measure(Some(line.value));
                        rows.push(r);
                        overrides.push(italic());
                        continue;
                    }
                    let shape = line.shape.as_deref().filter(|s| !shape_default(s).is_empty());
                    r[DESC] = if let Some(shape) = shape {
                        // Standaardvorm: de naam, achter de omschrijving tussen haakjes.
                        let name = request.lbl(&format!("measurements.shapes.{shape}"), shape_default(shape));
                        if line.description.is_empty() {
                            format!("{line_indent}{name}")
                        } else {
                            format!("{line_indent}{}  ({name})", line.description)
                        }
                    } else {
                        let formula = line
                            .expression
                            .as_deref()
                            .filter(|e| !e.is_empty())
                            .map(|e| format!("  [= {e}]"))
                            .unwrap_or_default();
                        format!("{line_indent}{}{formula}", line.description)
                    };
                    // Eigen kolommen (#139): "  · Verlies × 1,05".
                    for extra in &line.extras {
                        r[DESC].push_str(&format!("  · {} × {}", extra.name, measure(Some(extra.value))));
                    }
                    r[2] = fmt_measure(nf, line.count, 0, max);
                    r[3] = measure(line.length);
                    r[4] = measure(line.width);
                    r[5] = measure(line.height);
                    r[RESULT] = measure(Some(line.value));
                    rows.push(r);
                    overrides.push(None);
                }

                let mut r = empty();
                r[DESC] = format!("{line_indent}{}", request.lbl("measurements.total", "Som"));
                r[SUBTOTAL] = measure(Some(*sum));
                r[UNIT] = unit.clone();
                rows.push(r);
                overrides.push(Some(RowOverride {
                    font_name: Some("LiberationSans-Bold".to_string()),
                    top_rule_sum: true,
                    ..Default::default()
                }));

                if !quantity_matches {
                    let q = measure(Some(quantity.unwrap_or(0.0)));
                    let mut r = empty();
                    r[DESC] = format!(
                        "{line_indent}{}",
                        request.lbl_fmt(
                            "measurements.quantityDiffers",
                            "Hoeveelheid in de begroting: {{quantity}} {{unit}}; die wijkt af van het totaal van de meetregels.",
                            &[("quantity", &q), ("unit", &unit)],
                        )
                    );
                    rows.push(r);
                    overrides.push(italic());
                }

                // Witregel tussen de posten
                rows.push(empty());
                overrides.push(None);
            }
        }
    }
    (rows, overrides)
}

/// Voeg de afmetingenstaat toe aan `flowables`.
pub(crate) fn push_flowables(
    request: &ReportRequest,
    flowables: &mut Vec<Box<dyn Flowable>>,
    content_width_mm: f64,
    style: TableStyleConfig,
) {
    let (rows, overrides) = table_rows(request);
    if rows.is_empty() {
        flowables.push(Box::new(Paragraph::plain(request.lbl(
            "measurements.none",
            "Deze begroting heeft geen meetregels.",
        ))));
        return;
    }
    let fixed: f64 = COLUMNS.iter().map(|c| c.2).sum();
    let widths: Vec<f64> = COLUMNS
        .iter()
        .map(|c| if c.2 == 0.0 { (content_width_mm - fixed).max(30.0) } else { c.2 })
        .collect();
    let headers: Vec<String> = COLUMNS.iter().map(|c| request.lbl(c.0, c.1).to_string()).collect();
    let alignments: Vec<Alignment> = (0..COLUMNS.len())
        .map(|i| match i {
            // openaec_layout tekent alleen Left en Right; de eenheid staat links.
            0 | DESC | UNIT => Alignment::Left,
            _ => Alignment::Right,
        })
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

    fn request(sheet: serde_json::Value) -> ReportRequest {
        serde_json::from_value(serde_json::json!({
            "schedule": { "name": "Test", "projectName": "Testproject" },
            "items": [],
            "reportView": "afmetingenstaat",
            "measurementSheet": sheet,
        }))
        .expect("ReportRequest parsen")
    }

    fn sheet() -> serde_json::Value {
        serde_json::json!([
            { "kind": "chapter", "depth": 0, "code": "21", "description": "BETONWERK" },
            { "kind": "post", "depth": 1, "code": "21.10", "description": "Wanden", "unit": "m³",
              "quantity": 13.5, "sum": 12.5, "quantityMatches": false, "lines": [
                { "description": "as A", "count": 2, "length": 10, "width": 0.25, "height": 3,
                  "expression": null, "subtotal": null, "value": 15 },
                { "description": "sparing", "count": -1, "length": 2, "width": 0.25, "height": 2.5,
                  "expression": null, "subtotal": null, "value": -1.25 },
                { "description": "", "count": null, "length": null, "width": null, "height": null,
                  "expression": null, "subtotal": "partial", "value": 13.75 },
                { "description": "driehoek", "count": 1, "length": 2, "width": 1.25, "height": null,
                  "expression": "a*b*c/2", "subtotal": null, "value": 1.25 }
            ]}
        ])
    }

    #[test]
    fn rijen_volgen_de_meetregels() {
        let req = request(sheet());
        let (rows, overrides) = table_rows(&req);
        assert_eq!(rows.len(), overrides.len());
        // hoofdstuk, post, 4 regels, totaal, afwijking, witregel
        assert_eq!(rows.len(), 9);
        assert_eq!(rows[0][DESC], "BETONWERK");
        assert_eq!(rows[1][0], "21.10");
        assert_eq!(rows[1][UNIT], "m³");
        // Regel: aantal zonder decimalen, maten met 2, uitkomst in de uitkomstkolom
        assert_eq!(rows[2][2], "2");
        assert_eq!(rows[2][4], "0,25");
        assert_eq!(rows[2][RESULT], "15,00");
        // Aftrekpost negatief
        assert_eq!(rows[3][2], "-1");
        assert_eq!(rows[3][RESULT], "-1,25");
        // Tussentotaal zonder omschrijving krijgt het label en staat in de subtotaalkolom
        assert!(rows[4][DESC].ends_with("Subtotaal"));
        assert_eq!(rows[4][SUBTOTAL], "13,75");
        assert!(rows[4][RESULT].is_empty());
        // Regelformule zichtbaar achter de omschrijving
        assert!(rows[5][DESC].ends_with("driehoek  [= a*b*c/2]"));
        // Totaal en de afwijkende hoeveelheid
        assert!(rows[6][DESC].ends_with("Som"));
        assert_eq!(rows[6][SUBTOTAL], "12,50");
        assert!(overrides[6].as_ref().is_some_and(|o| o.top_rule_sum));
        assert!(rows[7][DESC].contains("13,50 m³"), "{}", rows[7][DESC]);
        assert!(rows[8].iter().all(|c| c.is_empty()));
    }

    #[test]
    fn drie_decimalen_blijven_staan() {
        let nf = NumberFormat::default();
        assert_eq!(fmt_measure(&nf, Some(1.234), 2, 3), "1,234");
        assert_eq!(fmt_measure(&nf, Some(1.5), 2, 3), "1,50");
        assert_eq!(fmt_measure(&nf, Some(1.5), 0, 3), "1,5");
        assert_eq!(fmt_measure(&nf, Some(1.23456), 2, 3), "1,235");
        assert_eq!(fmt_measure(&nf, None, 2, 3), "");
    }

    #[test]
    fn decimalen_van_de_afmetingenstaat() {
        // #139: ontbreekt "decimals", dan 3 (zoals hierboven); 5 toont tot 5, 0 toont hele getallen zonder ",00".
        assert_eq!(display_decimals(3), (2, 3));
        assert_eq!(display_decimals(5), (2, 5));
        assert_eq!(display_decimals(0), (0, 3));
        let post = |decimals: u32, value: f64| {
            serde_json::json!([{ "kind": "post", "depth": 0, "code": "1", "description": "p", "unit": "m",
              "quantity": value, "sum": value, "quantityMatches": true, "decimals": decimals, "lines": [
                { "description": "x", "count": 1, "length": value, "value": value }
              ]}])
        };
        let (rows, _) = table_rows(&request(post(5, 1.23456)));
        assert_eq!(rows[1][RESULT], "1,23456");
        assert_eq!(rows[2][SUBTOTAL], "1,23456");
        let (rows, _) = table_rows(&request(post(0, 12.0)));
        assert_eq!(rows[1][RESULT], "12");
        assert_eq!(rows[2][SUBTOTAL], "12");
    }

    #[test]
    fn standaardvorm_toont_naam_in_plaats_van_formule() {
        let req = request(serde_json::json!([
            { "kind": "post", "depth": 0, "code": "1", "description": "Kolommen", "unit": "m³",
              "quantity": 1.0, "sum": 1.0, "quantityMatches": true, "lines": [
                { "description": "Ronde kolom", "count": 2, "length": 0.4, "height": 3,
                  "expression": "a*p*b*b/4*d", "shape": "cylinder", "value": 0.754 },
                { "description": "", "count": 1, "length": 0.4, "height": 3,
                  "expression": "a*p*b*b/4*d", "shape": "cylinder", "value": 0.377 },
                { "description": "Eigen", "count": 1, "length": 2,
                  "expression": "a*b^2", "shape": null, "value": 4 }
            ]}
        ]));
        let (rows, _) = table_rows(&req);
        assert!(rows[1][DESC].ends_with("Ronde kolom  (Cilinder)"), "{}", rows[1][DESC]);
        assert!(rows[2][DESC].ends_with("Cilinder"), "{}", rows[2][DESC]);
        assert!(!rows[1][DESC].contains("[="));
        assert!(rows[3][DESC].ends_with("Eigen  [= a*b^2]"), "{}", rows[3][DESC]);
    }

    #[test]
    fn eigen_kolommen_achter_de_omschrijving() {
        let req = request(serde_json::json!([
            { "kind": "post", "depth": 0, "code": "1", "description": "Wand", "unit": "m2",
              "quantity": 29.484, "sum": 29.484, "quantityMatches": true, "lines": [
                { "description": "as A", "count": 2, "length": 5.4, "height": 2.6, "value": 29.484,
                  "extras": [{ "name": "Verlies", "value": 1.05 }] }
            ] }
        ]));
        let (rows, _) = table_rows(&req);
        assert!(rows[1][DESC].ends_with("as A  · Verlies × 1,05"), "{}", rows[1][DESC]);
        assert_eq!(rows[1][RESULT], "29,484");
    }

    #[test]
    fn null_als_uitkomst_wordt_nul() {
        let entry: MeasurementSheetEntry = serde_json::from_value(serde_json::json!({
            "kind": "post", "depth": 0, "code": "1", "description": "p", "unit": "m", "quantity": null,
            "sum": null, "lines": [{ "description": "x", "count": 1, "value": null }],
        }))
        .expect("null mag");
        let MeasurementSheetEntry::Post { sum, lines, .. } = entry else { panic!("geen post") };
        assert_eq!(sum, 0.0);
        assert_eq!(lines[0].value, 0.0);
    }

    #[test]
    fn pdf_met_en_zonder_meetregels() {
        for sheet in [sheet(), serde_json::json!([]), serde_json::Value::Null] {
            let pdf = super::super::generator::generate_bytes(&request(sheet)).expect("PDF");
            assert_eq!(&pdf[0..4], b"%PDF");
        }
    }
}
