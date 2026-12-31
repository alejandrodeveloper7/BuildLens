#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! BuildLens native side: only what the webview cannot do (file access, tray, autostart,
//! single instance). All parsing and analysis lives in the JS modules under src/.

use std::fs::{File, OpenOptions};
use std::hash::Hasher;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use serde::Serialize;
use tauri::ipc::Response;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

const APP: &str = "BuildLens";
const REPO: &str = "https://github.com/alejandrodeveloper7/BuildLens";
static CLOSE_TO_TRAY: AtomicBool = AtomicBool::new(true);
static DATA_DIR: OnceLock<PathBuf> = OnceLock::new();
static INSTANCE_LOCK: OnceLock<File> = OnceLock::new();
static WATCHED: Mutex<Option<PathBuf>> = Mutex::new(None);

// ---------------- files ----------------

/// Open for reading while Unity keeps the file open for writing (and may delete/rename it).
fn open_shared(path: &Path) -> std::io::Result<File> {
    let mut o = OpenOptions::new();
    o.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        o.share_mode(0x1 | 0x2 | 0x4); // FILE_SHARE_READ | WRITE | DELETE
    }
    o.open(path)
}

#[derive(Serialize)]
struct LogPaths { current: String, previous: String, reports: String }

/// Default Editor.log locations on Windows (%LOCALAPPDATA%\Unity\Editor), and the folder where the
/// optional Unity Editor script saves its reports (%LOCALAPPDATA%\BuildLens\reports).
#[tauri::command]
fn log_paths() -> LogPaths {
    let local = std::env::var("LOCALAPPDATA").map(PathBuf::from).unwrap_or_default();
    let base = local.join("Unity").join("Editor");
    LogPaths {
        current: base.join("Editor.log").to_string_lossy().into_owned(),
        previous: base.join("Editor-prev.log").to_string_lossy().into_owned(),
        reports: local.join("BuildLens").join("reports").to_string_lossy().into_owned(),
    }
}

/// size in bytes; mtime / ctime (creation) in ms since 1970. A new ctime means Unity replaced the file.
#[derive(Serialize, PartialEq, Clone, Copy)]
struct Stat { size: u64, mtime: u64, ctime: u64 }

fn ms(t: std::io::Result<std::time::SystemTime>) -> u64 {
    t.ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn stat_of(path: &Path) -> Option<Stat> {
    let m = std::fs::metadata(path).ok()?;
    if !m.is_file() { return None; }
    Some(Stat { size: m.len(), mtime: ms(m.modified()), ctime: ms(m.created()) })
}

#[tauri::command]
fn file_stat(path: String) -> Option<Stat> { stat_of(Path::new(&path)) }

#[derive(Serialize)]
struct LogChunk { text: String, next: u64, reset: bool }

/// Read a log from `offset` to its last complete line. If the file is now shorter than `offset`
/// (Unity started a new session and rewrote it), read from the start and set `reset`.
#[tauri::command]
async fn read_log(path: String, offset: u64) -> Result<LogChunk, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<LogChunk, String> {
        let mut f = open_shared(Path::new(&path)).map_err(|e| format!("{}: {}", path, e))?;
        let len = f.metadata().map_err(|e| e.to_string())?.len();
        let reset = len < offset;
        let start = if reset { 0 } else { offset };
        f.seek(SeekFrom::Start(start)).map_err(|e| e.to_string())?;
        let mut buf = Vec::with_capacity((len - start) as usize);
        f.take(len - start).read_to_end(&mut buf).map_err(|e| e.to_string())?;
        let end = buf.iter().rposition(|&b| b == b'\n').map(|i| i + 1).unwrap_or(0);
        buf.truncate(end);
        Ok(LogChunk { text: String::from_utf8_lossy(&buf).into_owned(), next: start + end as u64, reset })
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn read_text(path: String) -> Result<String, String> {
    let mut s = String::new();
    open_shared(Path::new(&path)).and_then(|mut f| f.read_to_string(&mut s)).map_err(|e| format!("{}: {}", path, e))?;
    Ok(s)
}

/// Write a text file, creating folders. Writes to a temp file first so a crash never leaves half a file.
#[tauri::command]
fn write_text(path: String, text: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if let Some(dir) = p.parent() { let _ = std::fs::create_dir_all(dir); }
    let tmp = p.with_extension("tmp");
    std::fs::write(&tmp, text).map_err(|e| format!("{}: {}", path, e))?;
    std::fs::rename(&tmp, &p).map_err(|e| format!("{}: {}", path, e))
}

/// Delete a file inside the app data folder (stored builds). Refuses any other path.
#[tauri::command]
fn delete_data_file(path: String) -> Result<(), String> {
    let dir = DATA_DIR.get().ok_or("no data folder")?;
    let p = PathBuf::from(&path);
    let inside = p.parent().and_then(|d| d.canonicalize().ok()).zip(dir.canonicalize().ok()).map(|(d, root)| d.starts_with(root)).unwrap_or(false);
    if !inside { return Err(format!("{}: outside the data folder", path)); }
    match std::fs::remove_file(&p) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("{}: {}", path, e)),
    }
}

/// App data folder: "BuildLens_data" next to the exe when writable (portable), else %APPDATA%\BuildLens.
#[tauri::command]
fn data_dir() -> String { DATA_DIR.get().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default() }

fn resolve_data_dir() -> PathBuf {
    let portable = (|| {
        let dir = std::env::current_exe().ok()?.parent()?.join(format!("{APP}_data"));
        std::fs::create_dir_all(&dir).ok()?;
        let probe = dir.join(".write_test");
        std::fs::write(&probe, b"ok").ok()?;
        let _ = std::fs::remove_file(probe);
        Some(dir)
    })();
    portable.unwrap_or_else(|| {
        let d = std::env::var("APPDATA").map(PathBuf::from).unwrap_or_else(|_| std::env::temp_dir()).join(APP);
        let _ = std::fs::create_dir_all(&d);
        d
    })
}

// ---------------- project files (batch) ----------------

fn join(root: &str, rel: &str) -> PathBuf { PathBuf::from(root).join(rel.replace('/', std::path::MAIN_SEPARATOR_STR)) }

/// Size and mtime of many project files at once (paths relative to the project root).
#[tauri::command]
async fn project_stats(root: String, paths: Vec<String>) -> Result<Vec<Option<Stat>>, String> {
    tauri::async_runtime::spawn_blocking(move || paths.iter().map(|p| stat_of(&join(&root, p))).collect())
        .await.map_err(|e| e.to_string())
}

/// Text of many small files (used for .meta files). Missing or unreadable files give null.
#[tauri::command]
async fn read_texts(root: String, paths: Vec<String>) -> Result<Vec<Option<String>>, String> {
    tauri::async_runtime::spawn_blocking(move || paths.iter().map(|p| std::fs::read_to_string(join(&root, p)).ok()).collect())
        .await.map_err(|e| e.to_string())
}

/// First bytes of many files (image headers). Response: for each file [len u32 LE][bytes];
/// len 0xFFFFFFFF = could not read.
#[tauri::command]
async fn read_heads(root: String, paths: Vec<String>, sizes: Vec<u32>) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut out = Vec::new();
        for (i, p) in paths.iter().enumerate() {
            let n = *sizes.get(i).unwrap_or(&64) as u64;
            let mut buf = Vec::new();
            match File::open(join(&root, p)).and_then(|f| f.take(n).read_to_end(&mut buf)) {
                Ok(_) => { out.extend_from_slice(&(buf.len() as u32).to_le_bytes()); out.extend_from_slice(&buf); }
                Err(_) => out.extend_from_slice(&u32::MAX.to_le_bytes()),
            }
        }
        Response::new(out)
    }).await.map_err(|e| e.to_string())
}

/// Content hash of many files (64-bit SipHash + size, enough to spot identical copies).
#[tauri::command]
async fn hash_files(root: String, paths: Vec<String>) -> Result<Vec<Option<String>>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        paths.iter().map(|p| {
            let mut f = File::open(join(&root, p)).ok()?;
            let mut h = std::hash::DefaultHasher::new();
            let mut buf = vec![0u8; 1 << 20];
            let mut total = 0u64;
            loop {
                let n = f.read(&mut buf).ok()?;
                if n == 0 { break; }
                h.write(&buf[..n]);
                total += n as u64;
            }
            Some(format!("{:016x}-{}", h.finish(), total))
        }).collect()
    }).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn dir_exists(path: String) -> bool { Path::new(&path).is_dir() }

#[derive(Serialize)]
struct DirEntry { name: String, size: u64, mtime: u64, dir: bool }

/// Files and folders directly inside a folder (`dir` tells them apart). A missing folder gives an empty list.
#[tauri::command]
fn list_dir(path: String) -> Vec<DirEntry> {
    let Ok(rd) = std::fs::read_dir(&path) else { return Vec::new() };
    rd.filter_map(|e| e.ok())
        .filter_map(|e| {
            let m = e.metadata().ok()?;
            if !m.is_file() && !m.is_dir() { return None; }
            Some(DirEntry { name: e.file_name().to_string_lossy().into_owned(), size: if m.is_file() { m.len() } else { 0 }, mtime: ms(m.modified()), dir: m.is_dir() })
        })
        .collect()
}

// ---------------- window, tray, autostart ----------------

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[tauri::command]
fn set_close_to_tray(enabled: bool) { CLOSE_TO_TRAY.store(enabled, Ordering::Relaxed); }

#[tauri::command]
fn set_tray_tooltip(app: AppHandle, text: String) {
    if let Some(t) = app.tray_by_id("main") { let _ = t.set_tooltip(Some(text)); }
}

/// Entries of the tray menu, kept to change their language.
struct TrayItems { open: MenuItem<tauri::Wry>, quit: MenuItem<tauri::Wry> }

#[tauri::command]
fn set_tray_texts(app: AppHandle, items: tauri::State<TrayItems>, open: String, quit: String, tooltip: String) {
    let _ = items.open.set_text(open);
    let _ = items.quit.set_text(quit);
    set_tray_tooltip(app, tooltip);
}

/// Open a page of the repository of this app in the browser. Nothing else can be opened.
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    let page = url.strip_prefix(REPO).ok_or("address not allowed")?;
    if !page.starts_with('/') || !page.bytes().all(|c| c.is_ascii_alphanumeric() || b"/-_.".contains(&c)) || page.contains("..") { return Err("address not allowed".into()); }
    open_in_browser(&url)
}

#[cfg(windows)]
fn open_in_browser(url: &str) -> Result<(), String> {
    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(hwnd: *mut std::ffi::c_void, verb: *const u16, file: *const u16, args: *const u16, dir: *const u16, show: i32) -> isize;
    }
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (verb, file) = (wide("open"), wide(url));
    // SAFETY: both strings end in 0 and live until the call returns; the other pointers may be null.
    let r = unsafe { ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), file.as_ptr(), std::ptr::null(), std::ptr::null(), 1) };
    if r > 32 { Ok(()) } else { Err(format!("ShellExecute: {r}")) }
}
#[cfg(not(windows))]
fn open_in_browser(_: &str) -> Result<(), String> { Err("only on Windows".into()) }

#[tauri::command]
fn quit_app(app: AppHandle) { app.exit(0); }

/// File the watcher thread checks (normally Editor.log). Set from JS.
#[tauri::command]
fn watch_file(path: String) { *WATCHED.lock().unwrap() = Some(PathBuf::from(path)); }

/// Background thread: every 1.5 s, emit "log-changed" (payload: Stat or null) when the watched
/// file changes, and show the window if a second BuildLens.exe asked for it. Runs in Rust because
/// a hidden webview throttles its own timers (D-006).
fn start_watcher(app: AppHandle) {
    std::thread::spawn(move || {
        let mut last: Option<Option<Stat>> = None;
        let mut last_path: Option<PathBuf> = None;
        loop {
            std::thread::sleep(Duration::from_millis(1500));
            if let Some(dir) = DATA_DIR.get() {
                if std::fs::remove_file(dir.join("show.request")).is_ok() { show_main(&app); }
            }
            let path = WATCHED.lock().unwrap().clone();
            let Some(path) = path else { continue };
            if last_path.as_ref() != Some(&path) { last = None; last_path = Some(path.clone()); }
            let st = stat_of(&path);
            if last != Some(st) {
                let first = last.is_none();
                last = Some(st);
                if !first { let _ = app.emit("log-changed", st); }
            }
        }
    });
}

const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";

fn reg(args: &[&str]) -> bool {
    let mut c = std::process::Command::new("reg");
    c.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    c.output().map(|o| o.status.success()).unwrap_or(false)
}

/// Start with Windows (HKCU Run key, current user only, no admin rights). Starts in the tray.
#[tauri::command]
fn set_autostart(enabled: bool) -> Result<(), String> {
    let ok = if enabled {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let cmd = format!("\"{}\" --tray", exe.to_string_lossy());
        reg(&["add", RUN_KEY, "/v", APP, "/t", "REG_SZ", "/d", &cmd, "/f"])
    } else {
        reg(&["delete", RUN_KEY, "/v", APP, "/f"]) || !get_autostart()
    };
    if ok { Ok(()) } else { Err("Could not change the Windows startup setting.".into()) }
}

#[tauri::command]
fn get_autostart() -> bool { reg(&["query", RUN_KEY, "/v", APP]) }

/// One BuildLens per data folder. A second launch asks the first to show itself and exits.
/// Uses an exclusively opened lock file, so no extra dependency is needed (D-007).
fn single_instance(dir: &Path) -> bool {
    let mut o = OpenOptions::new();
    o.write(true).create(true).truncate(false);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        o.share_mode(0);
    }
    match o.open(dir.join("instance.lock")) {
        Ok(f) => { let _ = INSTANCE_LOCK.set(f); true }
        Err(_) => { let _ = std::fs::write(dir.join("show.request"), b"1"); false }
    }
}

fn main() {
    let dir = resolve_data_dir();
    if !single_instance(&dir) { return; }
    let _ = DATA_DIR.set(dir.clone());
    let start_hidden = std::env::args().any(|a| a == "--tray");

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            log_paths, file_stat, read_log, read_text, write_text, delete_data_file, data_dir, project_stats, read_texts,
            read_heads, hash_files, dir_exists, list_dir, set_close_to_tray, set_tray_tooltip, quit_app, open_url, set_tray_texts,
            watch_file, set_autostart, get_autostart
        ])
        .setup(move |app| {
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title(APP)
                .inner_size(1440.0, 900.0)
                .min_inner_size(1040.0, 640.0)
                .visible(!start_hidden)
                .drag_and_drop(true)
                .data_directory(dir.join("webview"))
                .build()?;

            let open = MenuItem::with_id(app, "open", "Open BuildLens", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            app.manage(TrayItems { open, quit });
            let mut tray = TrayIconBuilder::with_id("main")
                .tooltip("BuildLens · watching Editor.log")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "open" => show_main(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        show_main(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() { tray = tray.icon(icon.clone()); }
            tray.build(app)?;
            start_watcher(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if CLOSE_TO_TRAY.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running BuildLens");
}
