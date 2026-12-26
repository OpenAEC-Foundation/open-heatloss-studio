//! End-to-end smoke test: minimal ReportData -> valid PDF bytes.
use isso51_desktop_lib::reports::{generator, schema::*};

#[test]
fn generates_valid_pdf_for_minimal_input() {
    let data = ReportData {
        template: "standaard_rapport".into(),
        format: PaperFormat::A4,
        orientation: Orientation::Portrait,
        project: "Test Project".into(),
        project_number: None,
        client: None,
        author: "tester".into(),
        date: Some("2026-05-09".into()),
        version: "1.0".into(),
        status: ReportStatus::CONCEPT,
        cover: Some(Cover {
            subtitle: Some("Warmteverliesberekening".into()),
            image: None,
        }),
        colofon: None,
        toc: None,
        sections: vec![Section {
            title: "Uitgangspunten".into(),
            level: 1,
            content: vec![
                Block::Paragraph {
                    text: "Hello".into(),
                },
                Block::Spacer { height_mm: 4.0 },
                Block::Table {
                    title: Some("Klimaat".into()),
                    headers: vec!["Param".into(), "Waarde".into()],
                    rows: vec![
                        vec!["theta_e".into(), "-10".into()],
                        vec!["theta_b".into(), "17".into()],
                    ],
                },
            ],
        }],
        backcover: Some(BackcoverConfig { enabled: true }),
        footer: None,
        header: None,
        style: None,
    };

    let bytes = generator::generate_pdf(&data).expect("generate succeeds");

    assert!(
        bytes.len() > 1000,
        "PDF should be at least 1KB, got {}",
        bytes.len()
    );
    assert_eq!(&bytes[0..4], b"%PDF", "missing PDF magic header");

    // Try parse with lopdf to confirm structural validity
    let doc = lopdf::Document::load_mem(&bytes).expect("lopdf parses output");
    let pages = doc.get_pages();
    assert!(!pages.is_empty(), "expected at least one page");
}

#[test]
fn square_cover_and_footer_leave_the_date_on_the_cover() {
    let image = serde_json::json!({
        "media_type": "image/png",
        "data": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAASsJTYQAAAAASUVORK5CYII="
    });
    let data: ReportData = serde_json::from_value(serde_json::json!({
        "template": "standaard_rapport",
        "format": "A3",
        "orientation": "landscape",
        "project": "Huis",
        "date": "2026-01-31",
        "cover": { "subtitle": "Warmteverliesberekening", "image": image },
        "footer": { "image": image },
        "sections": [{ "title": "Invoer", "level": 1, "content": [
            { "type": "paragraph", "text": "Test" }
        ] }]
    })).unwrap();
    let bytes = generator::generate_pdf(&data).unwrap();
    let pdf = lopdf::Document::load_mem(&bytes).unwrap();
    assert_eq!(pdf.get_pages().len(), 2, "one cover and one content page");
}
