# Progress

## State (v0.1.0, 2026-12-20)
First version. Builds on GitHub Actions (Windows, MSVC). Parser tested against real Unity 6000.0.23f1 logs
(Windows and Android, including a log written by two Editors at once and two failed builds).
UI checked in Chromium with a mocked Tauri backend, those two logs and a fake project folder. Not yet run on Windows by the user.

## Done
- Editor.log parser: Build Report (categories, complete size, asset list), build target, result,
  Unity version, project path (command line, WorkingDir, layout lines), utp build steps and duration,
  errors of the build, incremental reading for watch mode.
- History per game in `BuildLens_data/history` (index + one JSON per build), deduplicated by build id.
- Watch: Rust thread checks Editor.log every 1.5 s and emits `log-changed`; JS reads only the appended part.
  Handles Unity rewriting the log (reads Editor-prev.log on reset).
- Tray mode (close keeps running), start with Windows (HKCU Run, `--tray`), single instance.
- Treemap (squarified, nested, Folders / Types, drill-down, tooltip, flagged outline), "Not itemized" toggle.
- Table (virtualized): assets, heavy textures, duplicates, build steps, errors; filter and sort.
- Checks: textures via .meta (per-platform override) + image header size + measured bytes/pixel;
  duplicates by name+size, confirmed by content hash when the project folder exists.
- Export HTML (static SVG treemap) and CSV.
- Exe metadata + full Windows manifest, CI checks versions and metadata.

## Next steps
- User: create the v0.1.0 release (tag on main, see M-007); the workflow attaches the zip.
- User test on Windows: tray, autostart, a real build while the app is hidden, project scan speed on big projects.
- v2: compare two builds (what grew and why). History already keeps every build.
- Extensions: Addressables / AssetBundles reports; optional Unity Editor script that exports the
  BuildReport (exact compressed sizes, no log needed).
- Possible: a "keep last N builds per game" cleanup setting.
