# Progress

## State (v0.10.0, 2026-12-31)
v0.10: background color, besides the accent, also in the treemap and the sunburst (D-033). Addressables confirmed again with the current Unity script.
v0.9: common base (settings, English and Spanish, app color, notice of new versions, link for bugs and ideas), MIT with the
Commons Clause, licenses of the libraries in the zip, content policy for the window, UI scenarios in headless Chromium.
To check by hand on Windows: the tray menu in Spanish, opening the download page, a build picked up under the new content policy.
v0.8.1: first real Addressables test (package 5.0.0) saved a layout with no groups. The script now takes the layout
from Addressables' own `LayoutCompleted` event, reads a copy of the file as fallback, logs group / bundle / asset
counts and warns instead of saving an empty layout. BuildLens offers "update the Unity script" when the installed one
is older (script version line). Retest on Addressables 5.0.0 with the new script: 3 groups, 3 bundles, 12 assets,
Shared.png flagged as duplicate. Bundle names lose the 32-character hash in paths (`bundleLabel`).
v0.8: Addressables (through the Unity script) and classic AssetBundle folders. **Not tested on a real bundle build yet.**
v0.7.1: package files are looked up in Library/PackageCache (the "N listed files no longer exist" warning counted every package file, M-011).
v0.7: optional Unity Editor script for exact sizes from Unity's BuildReport. 0.6 tested on Windows (tray, autostart, builds while hidden, project scan).
v0.6: history cleanup (keep the last N builds per game), build step times in the comparison, comparison export.
v0.5: comparison easier to read (a bare +224 MB took a moment to decode) and a clickable "Compared with" card.
v0.4: build comparison. "vs" selector next to the build list: no comparison, previous build, or a specific build of the same game.
v0.3: resizable tree view columns and removing builds from the history (after using 0.2 on a 4K monitor).
v0.2: three views (Tree, Sunburst, Treemap) and a type filter, because treemap navigation was slow.
v0.1 (2026-12-20): first version. Builds on GitHub Actions (Windows, MSVC). Parser tested against real Unity 6000.0.23f1 logs
(Windows and Android, including a log written by two Editors at once and two failed builds).
UI checked in Chromium with a mocked Tauri backend, those two logs and a fake project folder.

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
- Automatic release: a new version on main creates tag + GitHub Release (D-015).

## Repository
- Public on GitHub. README rewritten for it (features, layout, releases, building, tests) with `docs/screenshot.png`:
  the real UI with a mocked backend and the Windows test log (second build edited), at 2× scale.
- `docs/hero.gif` opens the README: Editor.log → treemap (real layout from `treemap.js`) → what changed, from the
  demo data. The screenshot moved below the intro.
- The GIF uses a fictional demo game ("Outpost"): the test builds with renamed paths, compressed texture
  sizes and a few planted problems (one uncompressed texture, one 4096 px texture, one duplicate).
  Generator: `make-demo-data.py` in the project files (`BuildLens/hero-source`).
- MIT with the Commons Clause (`LICENSE`, D-030), explained at the end of the README.
- README: five highlights (same as the portfolio page) above "All features".
- Test logs and fixtures use made-up game names (Outpost, PocketHero, TowerSquad) and asset folder names;
  sizes and log structure are untouched.
- Test logs and fixtures use neutral local paths (`C:\Projects\<game>`, user `dev`); README is for users,
  without the internal docs and release process.

## Done in 0.9
- `src/common/`, `src/setup.js`, `src/i18n.js`; the settings of the app and the common ones share one window (D-029).
- Exported HTML pages follow the language; CSV stays in English.
- Tray menu and tooltip in the language of the app (`set_tray_texts`).
- The toolbar fits from 1040 px with the "New version" button; the bars of "By type" and "Build time" are visible (M-013).
- README image made by `tests/ui/run.mjs` from the test log.

## Done in 0.8.1
- Unity script version 2: Addressables layout from the `BuildLayoutGenerationTask.LayoutCompleted` event (reflection),
  file fallback reads a temp copy, counts in the console, no empty `addr-*.json`.
- `scriptVersion(text)`; script state `outdated` with an update link (also on bundle builds).
- Empty bundle builds say so instead of "No size report".
- `bundleLabel(name)`: Addressables paths use the bundle name without its hash (shorter, comparable across builds).

## Done in 0.8
- Unity script: `BuildLensAddressables` hooks `BuildScript.buildCompleted` by reflection (compiles without the package),
  turns on "Debug Build Layout", opens the newest `buildlayout*.json` with `BuildLayout.Open` + `ReadFull` and saves
  `addr-*.json` (groups, bundles with file size / compression / dependencies, explicit and implicit assets with
  serialized + streamed size). Checked here with mcs + mono against fake Addressables types only.
- App: Addressables reports become builds of kind `addressables` (paths `<group>/<bundle>/<asset>`); same source
  asset in several bundles = confirmed duplicate; implicit assets flagged. Comparison only between builds of the same kind.
- "Open" › "AssetBundles folder": reads `.manifest` files + bundle sizes → build of kind `assetbundles`
  (one entry per bundle, typed by its main asset kind; no per-asset sizes exist for classic bundles).
- Project and texture checks are skipped for bundle builds.

## Done in 0.7.1
- Project scan resolves `Packages/<name>/…` to `Library/PackageCache/<name>@<version>/…` unless embedded, so
  texture checks and duplicates also cover package files. Clearer wording for files missing since the build,
  and a separate note for package files that can't be located.

## Done in 0.7
- `src/unity/BuildLensReport.cs` (IPostprocessBuildWithReport): after each Player build, reads the final report
  with `BuildReport.GetLatestReport()` (reflection, falls back to the in-build report) and saves JSON v1 to
  `%LOCALAPPDATA%\BuildLens\reports` (assets summed per source path, packed files, steps, output files; keeps 100 files).
  Compiled against API stubs with mcs here; **not yet run inside Unity**.
- App scans that folder every 5 s and after each log poll; a report is attached to the matching Editor.log build
  (same game, platform, within 10 min) or, after 3 min without a match, becomes a build of its own (D-025).
- "Exact sizes" badge; "Get exact sizes: install the Unity script" link copies the script into the project.
- Comparison warns when one build has exact sizes and the other log sizes.

## Done in 0.6
- Settings › History per game: keep every build (default) or the last 5 / 10 / 20 / 50 / 100. Applied when new
  builds arrive and when the setting changes; the build on screen and its comparison build are never removed (D-023).
- Comparing: Build steps tab shows both builds' times and the change per step; the card shows the build time change.
- Export while comparing: "Comparison HTML" (totals, by type, changed files, step times) and "Comparison CSV".
- Durations under 10 s show tenths (0.4s) instead of rounding to 0s.

## Done in 0.5
- Changes always read from the older build to the newer one, whichever build is selected (D-022).
- Size columns are named by build date (older first, the viewed build in bold) instead of Size / Before.
- Change shown as ▲ (grew, red) / ▼ (shrank, green); the card says "Grew / Shrank X MB (±%)" and "from <date> to <date>".
- Click the "Compared with" card: only changes, in the tree and the Assets table (same state as the
  "Only changes" checkbox). Click a type in the card: only that type's changes (Ctrl+click for several).

## Done in 0.4
- Compare a build with the previous successful build of the same game, or one picked in the "vs" list (saved
  as `settings.compare`; the picked id only for the session). Failed builds are never compared.
- Tree view gets Before and Change columns, "By size / By change" sort and "Only changes" (removed files
  stay in the tree, struck through). Assets table shows Size / Before / Change, removed files included,
  sorted by change. Side card "Compared with": total change, counts, top type changes.
- Picking a comparison while in Sunburst / Treemap switches to the Tree view (they show current sizes only).

## Done in 0.3
- Tree view columns: drag the header edges to resize, double-click an edge to reset; saved in settings.
- Trash button next to the build list: remove this build, or all failed builds of the game. Removed ids are
  kept in `index.deleted`, so re-reading Editor.log never brings them back. Files deleted via `delete_data_file`.

## Done in 0.2
- View selector Tree / Sunburst / Treemap (saved). Tree is the default: WizTree-like expandable list, largest
  first, share-of-folder bar, size, files, share of build; arrows / Enter / double-click; virtualized.
- Sunburst: rings per folder level, click to zoom, center to go back, list of the first ring on the right.
- Type filter: click a type in "By type" (Ctrl+click for several, "Show all" to clear). Filters the three views,
  the table and the tab counts.

## Next steps
- On a project with bundles: an Addressables build (check the `addr-*.json` appears and the field
  names still match the Addressables version) and an AssetBundles folder. Fix from real data.
- Install the script in a real project, make a Windows and an Android build, check that both get "Exact sizes" and
  how much of "Not itemized" is left. Adjust matching if a report stays unmatched.
- UX notes from real use.
- Project scan speed on big projects.
