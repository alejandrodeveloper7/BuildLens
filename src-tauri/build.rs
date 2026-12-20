fn main() {
    // Full Windows manifest (asInvoker, Windows 10/11, per-monitor DPI, long paths).
    // Version info (name, version, publisher, copyright) comes from tauri.conf.json.
    let windows = tauri_build::WindowsAttributes::new().app_manifest(include_str!("windows-app-manifest.xml"));
    tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(windows))
        .expect("failed to run tauri-build");
}
