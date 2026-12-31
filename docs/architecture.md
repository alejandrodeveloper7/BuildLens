# Architecture

```
Unity Editor ──writes──▶ %LOCALAPPDATA%\Unity\Editor\Editor.log  (+ Editor-prev.log)
                                   │
           Rust watcher thread (1.5 s stat) ──event "log-changed"──▶ app.js pollLog()
                                   │                                       │
           read_log(path, offset) ◀────────────────────────────────────────┘
                                   │ appended text
                       report.js feedLog / parseEditorLog ──▶ builds
                                   │
               history.js mergeIndex ──▶ write_text: BuildLens_data/history/index.json
                                                     BuildLens_data/history/builds/build-<id>.json
                                   │ selected build
     assets.js classify / filterByKinds / buildTree / analyzeTextures / duplicates
     compare.js diffAssets / annotateTree (when a base build is chosen, base loaded from history)
           ──▶ tree view (flattenTree, DOM) · sunburst (sunburstLayout, canvas) · treemap (layoutTree, canvas)
                                   │ project root found?
     read_texts(.meta) + read_heads(image headers) + project_stats + hash_files ──▶ refined checks
                                   │
                         export.js toCSV / toHTML ──▶ write_text

Optional: Unity Editor script BuildLensReport.cs ──JSON──▶ %LOCALAPPDATA%\BuildLens\reports
           list_dir + read_text (every 5 s) ──▶ buildreport.js parseReport / matchReport
           ──▶ applyReport on the Editor.log build (or reportToBuild) ──▶ history
           addr-*.json (Addressables layout) ──▶ addressablesToBuild ──▶ history (kind 'addressables')
Open › AssetBundles folder: list_dir + read_text(.manifest) ──▶ parseManifest / assetBundlesToBuild (kind 'assetbundles')
```

## Layers
| Layer | Files | Rules |
|---|---|---|
| Pure logic | `src/report.js`, `src/assets.js`, `src/treemap.js`, `src/history.js`, `src/compare.js`, `src/buildreport.js`, `src/export.js` | No DOM, no Tauri, no globals. Tested with `node --test`. |
| Common base | `src/common/`, `src/setup.js`, `src/i18n.js` | Settings, languages, colors, new versions. Knows nothing about builds; never edited for one app. |
| UI | `src/app.js`, `src/index.html`, `src/styles.css` | Owns state `S` and the DOM. Calls pure modules and Rust commands. |
| Native | `src-tauri/src/main.rs` | File access, watcher thread, tray, autostart, single instance. |
| Build / release | `.github/workflows/build-release.yml`, `src-tauri/build.rs`, `windows-app-manifest.xml`, `packaging/README.txt` | Windows runner, MSVC, rcedit for FileDescription. |

## Data
- Build (as parsed, stored as JSON): `{id, target, platform, result, editorVersion, projectPath, time,
  durationMs, processId, steps[{name,ms}], categories{kind:bytes}, totalUser, completeSize,
  assets[{size,pct,path}], errors[string]}`. Ids: `<utp time>-<pid>` or `h<hash>` without utp.
- Index: `{version, builds:[summary], deleted:[id]}` newest first; games are derived from `project` (normalized path).
- Settings `BuildLens_data/settings.json`: `closeToTray, roots{projectKey: folder}, groupBy, split, showUnlisted, view, treeCols`
  (`tree` | `sunburst` | `treemap`).
- Settings of the common base (language, color, new versions): `localStorage` of the webview.
- Webview data: `BuildLens_data/webview`. Lock: `BuildLens_data/instance.lock`; a second launch writes
  `show.request` and exits.

## File layout
```
src/            UI + pure modules (served as-is, no bundler)
src/common/     common base, copied as it is to several apps
src-tauri/      Rust app, icons, manifest, Tauri config
tests/          node:test suites, UI scenarios (ui/) + fixtures (trimmed real logs)
packaging/      README shipped in the zip
scripts/        license notices for the zip, cross-compile config for emergency local builds
docs/           this harness
```
