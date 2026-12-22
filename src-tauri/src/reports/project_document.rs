//! Spaanse projectdocumenten (#161): Mediciones, Presupuesto (y mediciones),
//! Resumen, de Cuadros de precios nº 1 en nº 2, Justificación de precios en
//! Listado de recursos.
//!
//! De app bepaalt de hele inhoud, tot en met de getalnotatie en het bedrag in
//! letters (src/services/report/projectDocuments.ts), en stuurt die mee als
//! `ReportRequest.project_document`. Hier wordt alleen de tabel getekend,
//! zoals bij de afmetingenstaat; de HTML-print tekent dezelfde rijen.

use openaec_layout::*;
use serde::Deserialize;

use super::ReportRequest;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDocument {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub columns: Vec<ProjectDocumentColumn>,
    #[serde(default)]
    pub rows: Vec<ProjectDocumentRow>,
    /// Tekst als er niets te tonen is.
    #[serde(default)]
    pub empty: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDocumentColumn {
    #[serde(default)]
    pub key: String,
    #[serde(default)]
    pub label: String,
    /// Breedte in mm; 0 = de rest (de omschrijving).
    #[serde(default)]
    pub width_mm: f64,
    /// "left" of "right".
    #[serde(default)]
    pub align: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDocumentRow {
    /// chapter, item, text, line, subtotal, part, words, itemTotal,
    /// chapterTotal, grandTotal of spacer.
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub depth: u32,
    #[serde(default)]
    pub cells: Vec<String>,
}

/// Kleinste breedte van de omschrijving; zijn de vaste kolommen te breed
/// (staand papier), dan krimpen die naar rato.
const MIN_DESCRIPTION_MM: f64 = 40.0;

/// Kolombreedtes in mm die samen de inhoudsbreedte vullen.
pub(crate) fn column_widths(columns: &[ProjectDocumentColumn], content_width_mm: f64) -> Vec<f64> {
    let fixed: f64 = columns.iter().map(|c| c.width_mm.max(0.0)).sum();
    let rest_count = columns.iter().filter(|c| c.width_mm <= 0.0).count().max(1) as f64;
    let scale = if content_width_mm - fixed < MIN_DESCRIPTION_MM * rest_count && fixed > 0.0 {
        ((content_width_mm - MIN_DESCRIPTION_MM * rest_count) / fixed).max(0.1)
    } else {
        1.0
    };
    let rest = ((content_width_mm - fixed * scale) / rest_count).max(MIN_DESCRIPTION_MM.min(content_width_mm));
    columns
        .iter()
        .map(|c| if c.width_mm <= 0.0 { rest } else { c.width_mm * scale })
        .collect()
}

fn row_style(kind: &str) -> Option<RowOverride> {
    let font = |name: &str| Some(name.to_string());
    match kind {
        "chapter" => Some(RowOverride { font_name: font("LiberationSans-Bold"), top_rule: true, ..Default::default() }),
        "item" => Some(RowOverride { font_name: font("LiberationSans-Bold"), ..Default::default() }),
        "subtotal" | "words" => Some(RowOverride { font_name: font("LiberationSans-Italic"), ..Default::default() }),
        "itemTotal" => Some(RowOverride { font_name: font("LiberationSans-Bold"), top_rule: true, ..Default::default() }),
        "chapterTotal" | "grandTotal" => Some(RowOverride { font_name: font("LiberationSans-Bold"), top_rule_sum: true, ..Default::default() }),
        _ => None,
    }
}

/// Rijen en rij-opmaak van de tabel; los van het tekenen, zodat te testen.
/// De omschrijving springt in met de diepte, zoals in de HTML-print.
pub(crate) fn table_rows(doc: &ProjectDocument) -> (Vec<Vec<String>>, Vec<Option<RowOverride>>) {
    let description = doc.columns.iter().position(|c| c.key == "description");
    let width = doc.columns.len();
    let mut rows = Vec::with_capacity(doc.rows.len());
    let mut overrides = Vec::with_capacity(doc.rows.len());
    for row in &doc.rows {
        let mut cells: Vec<String> = (0..width).map(|i| row.cells.get(i).cloned().unwrap_or_default()).collect();
        if let Some(d) = description {
            if row.depth > 0 && !cells[d].is_empty() {
                cells[d] = format!("{}{}", "  ".repeat(row.depth as usize), cells[d]);
            }
        }
        rows.push(cells);
        overrides.push(row_style(&row.kind));
    }
    (rows, overrides)
}

/// Voeg het document toe aan `flowables`.
pub(crate) fn push_flowables(
    doc: &ProjectDocument,
    request: &ReportRequest,
    flowables: &mut Vec<Box<dyn Flowable>>,
    content_width_mm: f64,
    style: TableStyleConfig,
) {
    let (rows, overrides) = table_rows(doc);
    if rows.is_empty() || doc.columns.is_empty() {
        let text = doc.empty.clone().unwrap_or_else(|| {
            request.lbl("headings.noItems", "Geen items gevonden voor deze rapportage view.").to_string()
        });
        flowables.push(Box::new(Paragraph::plain(text)));
        return;
    }
    let headers: Vec<String> = doc.columns.iter().map(|c| c.label.clone()).collect();
    let alignments: Vec<Alignment> = doc
        .columns
        .iter()
        .map(|c| if c.align == "right" { Alignment::Right } else { Alignment::Left })
        .collect();
    let table = Table::new(headers, rows)
        .with_col_widths_mm(column_widths(&doc.columns, content_width_mm))
        .with_style(style)
        .with_row_overrides(overrides)
        .with_col_alignments(alignments)
        .with_repeat_header(true);
    flowables.push(Box::new(table));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(doc: serde_json::Value) -> ReportRequest {
        serde_json::from_value(serde_json::json!({
            "schedule": { "name": "Test", "projectName": "Obra" },
            "items": [],
            "reportView": "cuadroPrecios1",
            "projectDocument": doc,
        }))
        .expect("ReportRequest parsen")
    }

    fn doc() -> serde_json::Value {
        serde_json::json!({
            "view": "cuadroPrecios1",
            "title": "Cuadro de precios nº 1",
            "columns": [
                { "key": "code", "label": "Código", "widthMm": 20, "align": "left" },
                { "key": "unit", "label": "Unidad", "widthMm": 11, "align": "left" },
                { "key": "description", "label": "Descripción", "widthMm": 0, "align": "left" },
                { "key": "price", "label": "Precio", "widthMm": 24, "align": "right" }
            ],
            "rows": [
                { "kind": "chapter", "depth": 0, "cells": ["01", "", "MOVIMIENTO DE TIERRAS", ""] },
                { "kind": "item", "depth": 1, "cells": ["01.01", "m³", "Excavación en zanja", "18,45"] },
                { "kind": "words", "depth": 1, "cells": ["", "", "DIECIOCHO EUROS CON CUARENTA Y CINCO CÉNTIMOS", ""] }
            ],
            "empty": null
        })
    }

    #[test]
    fn rijen_volgen_het_document() {
        let req = request(doc());
        let parsed = req.project_document.as_ref().expect("document");
        let (rows, overrides) = table_rows(parsed);
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0][2], "MOVIMIENTO DE TIERRAS");
        // Inspringing met de diepte, alleen in de omschrijving
        assert_eq!(rows[1][0], "01.01");
        assert_eq!(rows[1][2], "  Excavación en zanja");
        assert_eq!(rows[1][3], "18,45");
        assert!(rows[2][2].ends_with("CÉNTIMOS"));
        assert!(overrides[0].as_ref().is_some_and(|o| o.top_rule));
        assert!(overrides[2].as_ref().is_some_and(|o| o.font_name.as_deref() == Some("LiberationSans-Italic")));
    }

    #[test]
    fn korte_rij_wordt_aangevuld() {
        let mut value = doc();
        value["rows"] = serde_json::json!([{ "kind": "item", "depth": 0, "cells": ["01.01"] }]);
        let req = request(value);
        let (rows, _) = table_rows(req.project_document.as_ref().unwrap());
        assert_eq!(rows[0].len(), 4);
        assert_eq!(rows[0][3], "");
    }

    #[test]
    fn breedtes_vullen_de_pagina() {
        let req = request(doc());
        let columns = &req.project_document.as_ref().unwrap().columns;
        let widths = column_widths(columns, 273.0);
        assert!((widths.iter().sum::<f64>() - 273.0).abs() < 1e-6);
        assert_eq!(widths[0], 20.0);
        // Te smal papier: de vaste kolommen krimpen, de omschrijving houdt 40 mm.
        let narrow = column_widths(columns, 80.0);
        assert!((narrow[2] - 40.0).abs() < 1e-6, "{narrow:?}");
        assert!((narrow.iter().sum::<f64>() - 80.0).abs() < 1e-6, "{narrow:?}");
    }

    #[test]
    fn pdf_met_en_zonder_rijen() {
        let mut empty = doc();
        empty["rows"] = serde_json::json!([]);
        empty["empty"] = serde_json::json!("No hay partidas.");
        for value in [doc(), empty, serde_json::Value::Null] {
            let pdf = super::super::generator::generate_bytes(&request(value)).expect("PDF");
            assert_eq!(&pdf[0..4], b"%PDF");
        }
    }
}
