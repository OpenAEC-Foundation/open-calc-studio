//! What the page may read and write on Linux and macOS, asked of the real file plugin with the real capability file
//! (issue 218). There the app-data folder is also the folder that `fs:default` closes, and on Linux it is a hidden one.

use std::path::{Path, PathBuf};
use tauri::{
    ipc::{CallbackFn, InvokeBody},
    test::{get_ipc_response, mock_builder, MockRuntime, INVOKE_KEY},
    webview::InvokeRequest,
    WebviewWindow, WebviewWindowBuilder,
};

fn call(page: &WebviewWindow<MockRuntime>, command: &str, body: InvokeBody, path: Option<&Path>) -> Result<(), String> {
    let mut headers = tauri::http::HeaderMap::new();
    if let Some(path) = path {
        headers.insert("path", path.to_str().unwrap().parse().unwrap());
    }
    let request = InvokeRequest {
        cmd: format!("plugin:fs|{command}"),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: "tauri://localhost".parse().unwrap(),
        body,
        headers,
        invoke_key: INVOKE_KEY.to_string(),
    };
    get_ipc_response(page, request).map(|_| ()).map_err(|error| error.to_string())
}

fn exists(page: &WebviewWindow<MockRuntime>, path: &Path) -> Result<(), String> {
    call(page, "exists", InvokeBody::Json(serde_json::json!({ "path": path })), None)
}

fn make_folder(page: &WebviewWindow<MockRuntime>, path: &Path) -> Result<(), String> {
    call(page, "mkdir", InvokeBody::Json(serde_json::json!({ "path": path, "options": { "recursive": true } })), None)
}

/// Write a file and read it back.
fn round_trip(page: &WebviewWindow<MockRuntime>, path: &Path) -> Result<(), String> {
    call(page, "write_text_file", InvokeBody::Raw(b"{}".to_vec()), Some(path))?;
    call(page, "read_text_file", InvokeBody::Json(serde_json::json!({ "path": path })), None)
}

#[test]
fn the_page_reaches_its_own_files_in_the_app_data_folder() {
    let home: PathBuf = std::env::temp_dir().join(format!("ocs-file-access-{}", std::process::id()));
    std::fs::create_dir_all(&home).unwrap();
    let home = home.canonicalize().unwrap();
    std::env::remove_var("XDG_DATA_HOME");
    std::env::set_var("HOME", &home);

    let app = mock_builder()
        .plugin(tauri_plugin_fs::init())
        .build(tauri::generate_context!(test = true))
        .unwrap();
    let page = WebviewWindowBuilder::new(&app, "window-1", Default::default()).build().unwrap();
    let data = tauri::Manager::path(&app).app_data_dir().unwrap();
    assert!(data.starts_with(&home));

    // Own price libraries, as src/services/pricing/ownLibraries.ts does it: look, make the folder, write.
    let libraries = data.join("price-libraries.json");
    assert_eq!(exists(&page, &libraries), Ok(()));
    assert_eq!(make_folder(&page, &data), Ok(()));
    assert_eq!(round_trip(&page, &libraries), Ok(()));
    assert_eq!(round_trip(&page, &data.join("price-libraries.json.bak")), Ok(()));

    // "Open in new window" for an estimate that was never saved (FileTabBar.tsx).
    let folder = data.join("temp").join("1790000000000");
    assert_eq!(make_folder(&page, &folder), Ok(()));
    assert_eq!(round_trip(&page, &folder.join("New budget 2.ifcCalc")), Ok(()));

    // An ordinary folder works as before. What the web view stores and other hidden folders stay closed on Linux.
    assert_eq!(round_trip(&page, &home.join("estimate.ifcCalc")), Ok(()));
    #[cfg(target_os = "linux")]
    for closed in [data.join("localstorage/page.localstorage"), home.join(".config/other/settings.json")] {
        assert!(exists(&page, &closed).is_err(), "{} is open to the page", closed.display());
    }

    std::fs::remove_dir_all(home).unwrap();
}
