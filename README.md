# BuildLens

![From Editor.log to a map of the build and what changed since the previous one](docs/hero.gif)

BuildLens shows what takes space in your Unity builds, and what changed since the last one. It is a portable Windows app that reads Unity's `Editor.log` after every build, and you can explore each build as a tree, a sunburst or a treemap. It also finds heavy textures and duplicate files, and keeps a history of builds for each game. It is a desktop app built with Tauri 2 and vanilla JavaScript.

**Download:** get the latest `BuildLens-<version>-portable-win64.zip` from [Releases](../../releases), unzip it and run `BuildLens.exe`. There is nothing to install and no Unity plugin is required. Build in Unity as usual and the build appears in BuildLens on its own.

To update, right-click the icon next to the clock, choose Quit, and put the new `BuildLens.exe` in the place of the old one. Your history and settings are in the `BuildLens_data` folder next to it, so leave that folder where it is.

![BuildLens comparing two Windows builds of a Unity game in the Tree view](docs/screenshot.png)

## Highlights

- **Automatic:** it waits in the tray, and every build Unity finishes appears on its own, saved in that game's history.
- **See what takes space:** explore a build as a tree (like WizTree), a sunburst or a treemap, by folder or by asset type.
- **Find problems:** heavy or uncompressed textures, and duplicate files with the space they waste.
- **Compare builds:** see what grew, shrank, appeared or disappeared since the previous build, and show only what changed.
- **Private:** your builds stay on your PC, with nothing to install in Unity. An optional script adds exact sizes and Addressables.

## All features

- **Automatic, from the tray:**
  - BuildLens watches `Editor.log` and saves every build Unity finishes, failed ones included, grouped by game (Unity project).
  - Closing the window keeps it in the tray, so builds made while it is hidden are not lost. It can start with Windows.
- **Three views of a build:**
  - **Tree** (the default, like WizTree): folders largest first, with a share bar, size, file count and share of the build. You can move with the keyboard and resize the columns.
  - **Sunburst:** rings per folder level. Click to zoom in, and click the centre to go back.
  - **Treemap:** nested rectangles sized by bytes.
  - Group by folders or by asset type. Each type has its own colour.
- **Type filter:** click a type in "By type" (Textures, Meshes, Audio…) and every view and table shows only that type. Ctrl+click picks several types.
- **Checks:**
  - **Heavy textures:** uncompressed, larger than 2048 px in the build, or simply huge. BuildLens reads the import settings in the project's `.meta` files, including per-platform overrides, and the real image size.
  - **Duplicates:** the same file at several paths, confirmed by content hash, with the space it wastes. Package files are read from `Library/PackageCache`.
  - **Build steps** with their timings, and the **errors** of failed builds.
- **Compare builds:**
  - Pick the previous build, or any earlier build of the same game. Changes always read from the older build to the newer one: ▲ grew, ▼ shrank, plus NEW and REMOVED files.
  - Click the "Compared with" card to see only what changed, in the tree and in the table.
  - The summary shows the total change ("Shrank 36.1 MB"), the counts of new, removed, bigger and smaller files, the types that changed most, and the build time per step.
- **History:**
  - Remove single builds or all failed builds of a game. Removed builds are not imported again.
  - Optionally keep only the last N builds of each game.
- **Exact sizes (optional Unity script):** one click installs `BuildLensReport.cs` in the project. After each build it saves Unity's own BuildReport to `%LOCALAPPDATA%\BuildLens\reports`. BuildLens attaches it to the build, which then lists every asset with its exact size, including what the log leaves "not itemized". Without the script everything still works from the log.
- **Addressables and AssetBundles:**
  - With the script installed, each Addressables build appears with its groups, bundles and assets. Assets packed into more than one bundle are flagged as duplicates.
  - Classic AssetBundles: Open › "AssetBundles folder" shows every bundle with its size and its assets.
- **Export:**
  - A standalone HTML report (treemap, checks, largest assets) or a CSV.
  - A comparison of two builds as HTML or CSV.
- **Interface:** English and Spanish, dark theme, and the background and accent colors of your choice.
- **New versions:** a notice inside the app when there is one. It can be turned off.
- **Private:** everything stays on your PC. The only connection asks GitHub, once a day at most, whether there is a new version. History and settings are saved in `BuildLens_data` next to the exe, or in `%APPDATA%\BuildLens` when that folder is not writable.

Requirements: Windows 10 or 11 with Microsoft Edge WebView2, which Windows 11 already includes. BuildLens is tested with Unity 6 (6000.0) logs for Windows and Android builds, and recognises the other build targets. The .exe is not signed, so SmartScreen may warn the first time. Choose "More info" and then "Run anyway".

Limits: sizes from `Editor.log` are uncompressed, as Unity reports them, and exact sizes need the optional script. Classic AssetBundles show sizes per bundle, not per asset, because Unity records nothing finer. The Addressables support has not been tested on many projects yet.

Something does not work, or you have an idea? [Open an issue](../../issues/new/choose).

## Project layout

- `src/`: the web side, with no JavaScript dependencies.
  - Pure modules (no DOM, no Tauri, tested with Node):
    - `report.js`: the `Editor.log` parser (Build Report, utp lines, project path, incremental reading).
    - `assets.js`: classification, trees, texture checks, duplicates and formatting.
    - `treemap.js`: treemap and sunburst layouts.
    - `history.js`: the build history index.
    - `compare.js`: build comparison.
    - `buildreport.js`: reports from the Unity script, Addressables and AssetBundle manifests.
    - `export.js`: HTML and CSV.
  - `common/`, `setup.js`, `i18n.js`: settings, languages, colors and the notice of new versions.
  - `app.js`, `index.html`, `styles.css`: the interface and its state.
  - `unity/BuildLensReport.cs`: the optional Unity Editor script. Addressables is reached by reflection, so the script compiles in any project.
- `src-tauri/`: the native Rust side. It handles file access, the log watcher thread, the tray, autostart and the single instance. It also holds the Windows manifest and the exe metadata.
- `tests/`: `node:test` suites, with trimmed real Unity logs in `tests/fixtures/`.
- `packaging/README.txt`: the usage notes shipped in the zip.

## Building on Windows

1. Install [Rust](https://rustup.rs) with the Visual Studio Build Tools ("Desktop development with C++" workload).
2. In `src-tauri`, run `cargo run` to start the app, or `cargo build --release` for the final executable (`src-tauri/target/release/buildlens.exe`). The web side in `src/` needs no build step: it is embedded as it is.

A compile check also works on Linux: `cargo check --target x86_64-pc-windows-gnu` in `src-tauri`, which needs `gcc-mingw-w64-x86-64`.

## Tests

- `npm test` (Node 22, nothing to install): the parser against real Windows and Android logs, plus analysis, comparison, history, export, Unity script reports and bundles.
- `node tests/ui/run.mjs`: the interface in headless Chromium. It needs [Playwright](https://playwright.dev) installed globally and `NODE_PATH` set to the output of `npm root -g`.

## License

BuildLens is source available under the [MIT License with the Commons Clause](LICENSE). You can use it for free, also at work and for commercial games, read the code and change it. You cannot sell BuildLens, or a product or service whose value comes mostly from it.

The licenses of every library inside the app are in `THIRD-PARTY-NOTICES.txt` in the download.
