# Decisions

Format: **ID · date · title** – decision, why, alternatives rejected. Never delete; mark superseded.

**D-001 · 2026-12-20 · Tauri 2 + vanilla JS, same base as HueGroups**
Small portable exe using the system WebView2; reuses HueGroups' CI (windows-latest, MSVC, static WebView2
loader), manifest, rcedit metadata step and doc harness. Electron (100+ MB) and .NET (60–80 MB) rejected.

**D-002 · 2026-12-20 · Read Editor.log instead of Unity's BuildReport API**
Works with any project without adding code to it, and every Unity version writes it.
Trade-off: sizes are uncompressed and Unity only logs player builds. A Unity Editor script that exports
the BuildReport stays as a later extension (with Addressables / AssetBundles).

**D-003 · 2026-12-20 · Project path from several log hints**
Order of strength: `-projectpath` / "Successfully changed project path", `WorkingDir:` lines (written by the
build's own compile steps), `[LAYOUT] ... UserSettings` lines. Inside a build the strongest hint seen wins.
Paths under `<project>\Library\...` or `\Temp\...` are cut back to the project root. Needed because a log
can mix two Editors (M-001).

**D-004 · 2026-12-20 · History = index.json + one JSON per build, next to the exe**
`BuildLens_data/history` keeps the app portable and each build small to load. Builds are deduplicated by id
(`<utp time>-<pid>`, else a content hash), so re-reading Editor.log / Editor-prev.log is harmless.
A database (SQLite) rejected: new dependency, nothing to query that the index can't do.

**D-005 · 2026-12-20 · Incremental log reading**
Rust `read_log(path, offset)` returns text up to the last complete line plus the next offset. The parser
returns `consumed`; an unfinished build stays in `reader.pending` and is parsed again when more text arrives.
A replaced log (new creation time or smaller than the offset) restarts from 0 and re-reads Editor-prev.log.

**D-006 · 2026-12-20 · Watch Editor.log from a Rust thread, by polling**
A 1.5 s `metadata()` poll in a Rust thread emits `log-changed`; JS then reads the new part. Runs in Rust
because a hidden webview (tray mode) throttles JS timers. Polling rejected `notify` crate: new dependency and
Unity's frequent appends would fire constantly anyway. A 15 s JS interval stays as a safety net.

**D-007 · 2026-12-20 · Single instance with a lock file, no plugin**
`BuildLens_data/instance.lock` opened with share mode 0; a second launch can't open it, writes
`show.request` and exits; the watcher thread shows the window. `tauri-plugin-single-instance` rejected
(dependency). Autostart + a manual launch would otherwise run two watchers.

**D-008 · 2026-12-20 · Start with Windows via `reg.exe` (HKCU Run)**
Current user only, no admin rights, `"<exe>" --tray` starts hidden. Uses `reg.exe` with CREATE_NO_WINDOW.
`winreg` / `tauri-plugin-autostart` rejected: dependencies for three registry calls. Off by default.

**D-009 · 2026-12-20 · Texture checks**
Uncompressed = import settings say so (format in the uncompressed set, or Automatic + compression None, using
the platform override when `overridden: 1`), or, without a .meta, ≥ 2.9 bytes/pixel measured from the build
size and image size (÷ 4/3 for mips). Oversized = long side in the build > 2048 (`OVERSIZE`). Without any
project data, ≥ 8 MB in the build is flagged as heavy (`HEAVY_BYTES`). Image sizes come from file headers
parsed in JS (PNG, JPEG, GIF, BMP, TGA, PSD, EXR, HDR, TIFF): no image library needed.

**D-010 · 2026-12-20 · Duplicates in two steps**
Without disk access: same file name + same build size at different paths ("not verified"). With the project:
stat every listed file, hash only files whose disk size matches another (std SipHash + size, enough to spot
copies, not security). Wasted = group total − largest copy.

**D-011 · 2026-12-20 · Treemap on canvas, squarified, "Not itemized" hidden by default**
Squarified layout (Bruls et al.) nested 4 levels, folders that can't be expanded drawn as a colored block.
The unlisted remainder (engine, code, native libs) is 96 % of the Android test build and hides the assets,
so it is opt-in in the treemap; the "By type" bars always show it.

**D-012 · 2026-12-20 · Exports: static HTML + CSV with BOM**
HTML report has no scripts (safe to share), includes an SVG treemap from the same layout code. CSV starts
with a UTF-8 BOM so Excel reads accents in paths correctly.

**D-013 · 2026-12-20 · First commit straight to main**
The repo was empty; CI and releases run from main. Later work goes through branches and PRs.

**D-014 · 2026-12-20 · Tests use trimmed real logs**
`tests/fixtures/*.log` keep the lines the parser uses (header, hints, utp, build markers, reports, errors)
plus a little noise, cut from real build logs (370 KB + 210 KB instead of 13 MB).
Game, folder and asset names were later replaced with made-up ones (the repo is public); sizes and log lines
kept as Unity wrote them.

**D-015 · 2026-12-20 · Release when a new version reaches main (same as HueGroups)**
On a push to `main`, CI reads the version from `tauri.conf.json`; if tag `v<version>` doesn't exist it creates
the tag and the GitHub Release with the zip. Hand-pushed tags still work. Manual tagging rejected: the cloud dev
environment can't push tags (M-007) and the project rule asks for automatic releases.

**D-016 · 2026-12-23 · Three views, tree view by default**
Drilling through the treemap was slow; a pie chart and a browser like Unity's Project window were wanted.
Tree view (like WizTree): expandable rows sorted by size with a share-of-folder bar, so it browses like the
Project window but still compares sizes; virtualized, so big projects stay fast. Pie chart → sunburst, because a
plain pie is unreadable with thousands of assets; rings keep the hierarchy. The squarified treemap stays as a
third mode. One tree (`buildTree`) feeds all three, so filters and grouping apply everywhere.

**D-017 · 2026-12-23 · Type filter semantics**
Click = only that type (click again = all); Ctrl+click adds/removes. "Not itemized" can be picked like a type
(shows only that block). Filter lives in `S.kinds`, applied by `filterByKinds` when building the tree and in
`tableRows`; the "By type" totals stay unfiltered so you always see the whole build.

**D-018 · 2026-12-23 · Removed builds are remembered, not just deleted**
Editor.log and Editor-prev.log are re-read on every start, so deleting a build's file alone would bring it
back. `removeBuilds` drops it from the index and appends its id to `index.deleted` (last 5000), which
`mergeIndex` treats as known. The Rust side gets one small command, `delete_data_file`, that refuses paths
outside the data folder.

**D-019 · 2026-12-23 · Tree view columns in px plus a filler**
Columns are `name bar size files share` in px followed by `minmax(0,1fr)`, so shrinking Name pulls the bars
left on wide monitors instead of the name column absorbing all the space. Widths in `settings.treeCols`.

**D-020 · 2026-12-23 · Comparison lives in the Tree view and the Assets table**
A comparison is shown as Before / Change columns on the tree (diff entries fed to `buildTree`, removed files with
size 0) rather than a new view. Sunburst and treemap stay current-size only: areas can't show negative change,
and a "delta treemap" was judged harder to read than a sorted list. Default base = previous successful build
of the same game; failed builds are skipped since they have no asset list.

**D-021 · 2026-12-23 · Tree column widths keyed by column**
`settings.treeCols` is now an object (`{name, bar, size, other, change, files, pct}`) because the compare columns
come and go. The 0.3 array is migrated on read (`treeWidths`).

**D-022 · 2026-12-24 · Comparison always reads older → newer**
A change such as +224 MB was hard to read, partly because comparing an old build against a newer one flipped the
sign and put the newer build in a "Before" column. Now `delta` is always newer − older, the size columns carry
the build dates (older left), and change is shown as ▲ / ▼ with "Grew / Shrank" words in the card.
Rejected: keeping "selected minus other" (direction depends on which build you clicked first) and plain
+/− signs (need a moment to decode).

**D-023 · 2026-12-24 · History cleanup by count per game**
`settings.keepBuilds` (0 = keep all, default) keeps the newest N builds of each game, failed ones included, so
the list stays short without manual deletes. Pruned builds go through the same path as manual deletes
(`dropBuilds`, ids kept in `index.deleted`) so re-reading Editor.log does not bring them back. The build on
screen and its comparison base are protected. Rejected: age-based cleanup (builds come in bursts) and keeping
only successful builds (failed ones are useful while debugging and can be removed by hand).

**D-024 · 2026-12-24 · Step diff reuses the asset diff shape**
`diffSteps` returns `{size, before, delta, status}` with ms in `size` / `before`, so `orientDiff` and the table
code work unchanged. Steps are matched by name because Unity numbers them differently between builds.

**D-025 · 2026-12-25 · Unity Editor script for exact sizes, Editor.log stays the backbone**
An optional `IPostprocessBuildWithReport` script saves Unity's BuildReport as JSON; BuildLens attaches it to the
Editor.log build it belongs to. The log stays required: failed builds, errors and build steps come from it, and
the app keeps working without the script. Details:
- The report passed to `OnPostprocessBuild` is not final (result Unknown, wrong times; Unity "won't fix"), so the
  script reads `BuildReport.GetLatestReport()` on `delayCall` / `quitting`, via reflection so it compiles on
  older Unity versions, and falls back to the data collected during the build.
- Assets are summed per source path in C#, so the JSON stays small (no per-object list).
- Reports go to `%LOCALAPPDATA%\BuildLens\reports`, not the project, so nothing new is committed with the game.
- Matching: same project key and platform, successful, closest within 10 min of `writtenAt` (log build time may be
  the start or the end). Unmatched after 3 min → a build of its own (`r-<guid>`).
Rejected: reading `Library/LastBuild.buildreport` from BuildLens (binary Unity asset), a UPM package (more setup
for one file), replacing the log parser (would lose failed builds).

**D-026 · 2026-12-25 · Bundles as builds of another kind**
Addressables layouts and AssetBundle folders become entries in the same history (`kind` 'addressables' /
'assetbundles') with asset paths `<group>/<bundle>/<asset>`, so tree, sunburst, treemap, table, comparison and
export work unchanged. Details:
- Addressables data is read inside Unity through the public `BuildLayout` API by reflection, not by parsing
  `buildlayout.json` in BuildLens: that file uses `[SerializeReference]` ids and changes between package versions.
  Reflection keeps the script compiling in projects without Addressables.
- The script turns on "Debug Build Layout" because the layout is not written otherwise (slightly slower builds).
- Classic AssetBundles have no per-asset sizes anywhere, so each bundle is one entry; reading the folder's
  `.manifest` files needs no Unity script.
Rejected: a separate "bundles" screen (duplicated UI), estimating per-asset sizes for classic bundles (misleading).

**D-027 · 2026-12-25 · MIT license** (superseded by D-030)
The repo is public and anyone may reuse the code, as long as the copyright notice stays. The holder is the GitHub
user, not a personal name. Rejected: no license (code visible but not reusable) and copyleft licenses (GPL).

**D-028 · 2026-12-31 · Addressables layout from the in-memory event, script version line**
`BuildLayoutGenerationTask.LayoutCompleted` (internal, reached by reflection) hands over the finished layout, so the
script no longer depends on reading the file back. Older packages without the event keep the file path. The script's
first line carries "BuildLens script version N"; BuildLens compares it with the bundled script and offers an update.
Rejected: auto-overwriting the installed script (it lives in the user's project, so the user decides) and a hash
comparison (any local edit would show as outdated).

**D-029 · 2026-12-31 · Common base inside the settings window of the app**
`src/common/` is copied unchanged and has a version number. BuildLens has settings of its own, so it shows
`base.settingsBody()` at the end of its window instead of a second one. Language and color stay in `localStorage`, inside
`BuildLens_data/webview`, like in the other apps. Rejected: a package or a submodule (one repository should be enough to build).

**D-030 · 2026-12-31 · MIT with the Commons Clause**
Anyone can use, read and change the app, also at work, but not sell it. It is "source available", not open source. Plain MIT
was replaced because it allows reselling the app.

**D-031 · 2026-12-31 · Language of exports**
HTML pages are read by people, so they follow the language of the app. CSV files are read by sheets and scripts, so their
columns and values stay in English.

**D-032 · 2026-12-31 · Content policy for the window**
The window had no limits (`csp: null`). Now it loads only its own files and can only contact `api.github.com`. Inline styles
stay allowed, because the bars and the grid columns are drawn with them.

**D-033 · 2026-12-31 · The background takes the hue of a color, never its light**
The person chooses among six backgrounds, besides the original colors. Only their hue is used: every grey keeps its place between dark
and light and gets a bit more light, so the hue is seen and the text stays readable. The greys are variables of `:root`, listed in
`GREYS` (`setup.js`). A free color was rejected: a light or strong one would leave text that cannot be read.
The treemap and the sunburst read their greys from the same variables (`UI` in `app.js`). The colors of the types do not change,
except the grey of "Not itemized", which would be lost on a lighter bar. Exported HTML keeps the original colors.
