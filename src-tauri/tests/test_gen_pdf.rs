/// The `gen_pdf` developer tool must produce a PDF with text on a clean
/// checkout: its default brand may only ask for fonts that ship with the
/// report library, not for fonts that have to be installed or copied first.

#[test]
fn gen_pdf_default_view_has_text() {
    let dir = std::env::temp_dir().join(format!("ocs-gen-pdf-{}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("temp dir");
    let input = dir.join("project.ifcx");
    let output = dir.join("out.pdf");
    let project = serde_json::json!({
        "schedule": { "name": "Test", "projectNumber": "1", "client": "Gemeente", "author": "Calculator" },
        "items": [
            { "id": "ch1", "description": "Grondwerk", "rowType": "chapter", "depth": 0, "parentId": null, "total": 800.0 },
            { "id": "p1", "nr": "1.10", "description": "graven", "rowType": "begrotingspost", "depth": 1,
              "parentId": "ch1", "quantity": 10.0, "unit": "uur", "total": 800.0 }
        ]
    });
    std::fs::write(&input, project.to_string()).expect("write project");

    let status = std::process::Command::new(env!("CARGO_BIN_EXE_gen_pdf"))
        .arg(&input)
        .arg(&output)
        .status()
        .expect("run gen_pdf");
    assert!(status.success(), "gen_pdf failed: {status}");

    let doc = lopdf::Document::load(&output).expect("parse PDF");
    let text_operations: usize = doc
        .get_pages()
        .values()
        .map(|&page| {
            doc.get_and_decode_page_content(page)
                .expect("decode page content")
                .operations
                .iter()
                .filter(|op| matches!(op.operator.as_str(), "Tj" | "TJ" | "'" | "\""))
                .count()
        })
        .sum();
    let _ = std::fs::remove_dir_all(&dir);
    assert!(text_operations > 5, "gen_pdf wrote a PDF without text ({text_operations} text operations)");
}
