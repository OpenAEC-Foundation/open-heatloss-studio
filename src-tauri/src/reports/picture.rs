//! The charts of a report: the SVG that the screen shows too, as a PNG. In the fonts of the report itself, so a report is the same
//! on every computer, and also without a window.
use super::fonts;
use base64::{engine::general_purpose::STANDARD, Engine};
use resvg::{tiny_skia, usvg};
use serde::{Deserialize, Serialize};
use std::sync::{Arc, OnceLock};

const FONT: &str = "Liberation Sans";

#[derive(Deserialize)]
pub struct Drawing {
    svg: String,
    scale: f32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Png {
    data: String,
    width_px: u32,
    height_px: u32,
}

fn fontdb() -> Arc<usvg::fontdb::Database> {
    static FONTS: OnceLock<Arc<usvg::fontdb::Database>> = OnceLock::new();
    FONTS
        .get_or_init(|| {
            let mut all = usvg::fontdb::Database::new();
            for font in [fonts::REGULAR, fonts::BOLD, fonts::ITALIC, fonts::BOLD_ITALIC] {
                all.load_font_data(font.to_vec());
            }
            all.set_sans_serif_family(FONT);
            // usvg appends the generic serif family when none of the requested fonts match.
            all.set_serif_family(FONT);
            Arc::new(all)
        })
        .clone()
}

/// On white, as on the paper.
pub fn png(drawing: &Drawing) -> Result<Png, String> {
    let options = usvg::Options { font_family: FONT.into(), fontdb: fontdb(), ..Default::default() };
    let tree = usvg::Tree::from_str(&drawing.svg, &options).map_err(|e| e.to_string())?;
    let size = tree.size().to_int_size().scale_by(drawing.scale).ok_or("The drawing has no size.")?;
    let mut picture = tiny_skia::Pixmap::new(size.width(), size.height()).ok_or("The drawing is too big.")?;
    picture.fill(tiny_skia::Color::WHITE);
    resvg::render(&tree, tiny_skia::Transform::from_scale(drawing.scale, drawing.scale), &mut picture.as_mut());
    let data = picture.encode_png().map_err(|e| e.to_string())?;
    Ok(Png { data: STANDARD.encode(data), width_px: size.width(), height_px: size.height() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn draws_shapes_and_text() {
        let dark = |svg: &str| {
            let png = png(&Drawing { svg: svg.into(), scale: 2.0 }).unwrap();
            assert_eq!((png.width_px, png.height_px), (200, 80));
            let picture = image::load_from_memory(&STANDARD.decode(png.data).unwrap()).unwrap().to_luma8();
            picture.pixels().filter(|p| p.0[0] < 128).count()
        };
        let text = |family: &str| format!(r#"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="40"><text x="5" y="30" font-size="24" font-family="{family}">Φθλ₂→</text></svg>"#);
        assert_eq!(dark(r#"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="40"/>"#), 0);
        assert!(dark(&text("Liberation Sans")) > 300);
        // A font that is not there, and what the charts ask for.
        assert_eq!(dark(&text("Nowhere")), dark(&text("Liberation Sans")));
        assert_eq!(dark(&text("system-ui, -apple-system, sans-serif")), dark(&text("Liberation Sans")));
    }
}
