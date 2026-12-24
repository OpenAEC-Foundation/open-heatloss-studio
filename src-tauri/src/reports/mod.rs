//! PDF report generation for warmteverlies reports.
//!
//! Implementation pattern mirrors Open Calc Studio's `src-tauri/src/reports/`.
//! See docs/superpowers/specs/2026-05-09-rust-report-integration-design.md.
pub mod blocks;
pub mod brand;
pub mod fonts;
pub mod generator;
pub mod picture;
pub mod schema;
pub mod special_pages;

use serde_json::Value;

/// The PDF of a report. `report` is the JSON that the builders in `frontend/src/lib` make
/// (`reportBuilder.ts`, `rcReportBuilder.ts` and the others).
pub fn generate_report_pdf_bytes(report: Value) -> Result<Vec<u8>, String> {
    let data: schema::ReportData =
        serde_json::from_value(report).map_err(|e| format!("invalid report data: {e}"))?;
    generator::generate_pdf(&data)
}
