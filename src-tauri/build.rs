mod openaec_bundle;

fn main() {
    openaec_bundle::module("../frontend");
    tauri_build::build();
}
