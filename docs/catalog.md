# Catalog

Check here before creating anything. Keep it in sync with the code (same commit).

## Dependencies
| Where | Dependency | Why |
|---|---|---|
| Rust | `tauri` 2 (`custom-protocol`, `tray-icon`) | Window, IPC, tray (D-001) |
| Rust | `tauri-plugin-dialog` 2 | Open/save/folder dialogs |
| Rust | `serde`, `serde_json` | Command results |
| Rust build | `tauri-build` 2 | Version info + manifest (`build.rs`) |
| JS | none | Zero dependencies on purpose. Tests use `node:test`. |
| CI | `actions/checkout`, `setup-node`, `dtolnay/rust-toolchain`, `Swatinem/rust-cache`, `upload-artifact`, `softprops/action-gh-release`, `rcedit` 2.0.0 | Build & release |

## `src/report.js` (pure) – Editor.log parsing
| Export | What |
|---|---|
| `parseEditorLog(text, ctx?)` | → `{builds, ctx, consumed}`. Build shape in `architecture.md`. |
| `createLogReader()`, `feedLog(reader, chunk)` | Incremental reading for watch mode (D-005). |
| `newContext()` | Parse context (Unity version, project path). |
| `parseSize(num, unit)` | "21.3", "mb" → bytes (1024-based). |
| `projectKey(path)`, `projectName(path)` | Normalized key / display name of a game. |
| `buildId(build)` | `<utp time>-<pid>` or content hash. |
| `BUILD_TARGETS`, `CATEGORIES` | BuildTarget enum → label; report categories → keys. |

## `src/assets.js` (pure) – analysis and formatting
`packageResolver(embedded, cached)` → build path → path on disk (package cache, M-011). `duplicatesBySource(assets)` (same `src` in several bundles). `classify` keeps a preset `kind`.
| Export | What |
|---|---|
| `KINDS`, `KIND_LABEL` | Asset kinds in display order (colors: CSS `--k-<kind>`). |
| `kindOf(path)`, `classify(assets)`, `extOf`, `baseName`, `parseBuiltin`, `isProjectFile` | Classification. |
| `unlistedBytes(build)`, `sizeByKind(build)` | Not itemized remainder; totals per kind. |
| `buildTree(assets, groupBy, unlisted, name)`, `nodePath(root, names)` | Folder/kind tree for all views. |
| `filterByKinds(assets, kinds)` | Type filter (empty set = all). |
| `flattenTree(root, expanded)`, `countFiles(node)` | Visible rows of the tree view; file count of a node. |
| `parseTextureMeta(text)`, `effectiveTextureSettings(meta, platform)`, `metaPlatform(platform)` | TextureImporter .meta. |
| `isUncompressedFormat(fmt, compression)`, `TEXTURE_FORMATS`, `formatName` | Texture formats. |
| `importedSize(w, h, max)`, `analyzeTextures(assets, platform, info)`, `OVERSIZE`, `HEAVY_BYTES` | Texture checks (D-009). |
| `imageSize(bytes, ext)`, `headBytes(ext)` | Image header dimensions (PNG, JPEG, GIF, BMP, TGA, PSD, EXR, HDR, TIFF). |
| `duplicateCandidates`, `pathsToHash`, `duplicatesByHash` | Duplicates (D-010). |
| `fmtBytes`, `fmtDuration`, `fmtPct` | Formatting helpers. Use these, don't write new ones. |

## `src/treemap.js` (pure)
| Export | What |
|---|---|
| `squarify(items, rect)` | Squarified layout of one level. |
| `layoutTree(node, rect, opts)` | Nested layout; cells `{x,y,w,h,node,depth,folder,expanded,trail}`. |
| `hitTest(cells, x, y)` | Deepest cell under a point. |
| `treemapSVG(node, colors, fmt)` | Static SVG (HTML export). |
| `sunburstLayout(node, opts)`, `sunburstHit(arcs, dx, dy, r0, ring)` | Sunburst arcs `{a0,a1,depth,node,trail}` and hit test (`'center'` inside). |

## `src/history.js` (pure)
`summarize(build)`, `mergeIndex(index, builds)` → `{index, fresh}` (skips `index.deleted`), `emptyIndex()`,
`removeBuilds(index, ids)`, `pruneIds(index, keep, protect)`, `failedBuilds(index, project)`, `MAX_DELETED`, `projects(index)`, `buildFile(id)`.

## `src/compare.js` (pure) – build comparison
`diffAssets(base, cur)` → one entry per path `{path, kind, size, before, delta, status}` (status added / removed /
grown / shrunk / same; sizes summed per path) · `diffSummary(base, cur, diffs)` → totals, counts and `byKind` ·
`chronological(a, b)` → [older, newer] · `diffSteps(older, newer)` → step entries in diffAssets shape (`size` / `before` = ms) · `orientDiff(diffs, selectedIsNewer)` → entries with `size` = viewed build,
`other` = compared build, delta / status still older → newer · `annotateTree(node, {byChange})` adds `other` / `delta`
to a `buildTree` result (optionally sorted by |delta|) ·
`onlyChanges(node)` drops unchanged leaves and empty folders (null when nothing changed).

## `src/buildreport.js` (pure) – reports from the Unity script
`REPORT_FORMAT`, `REPORT_VERSION`, `MATCH_WINDOW_MS` · `parseReport(text)` → report or null · `packedTotal(r)` ·
`reportAssets(r, total)` · `reportToBuild(r)` (id `r-<guid>`) · `applyReport(build, r)` (exact assets, keeps log data,
sets `source: 'report'` and `report`) · `matchReport(r, indexBuilds)` → build id or null.
Bundles (D-026): `ADDR_FORMAT`, `ADDR_VERSION`, `BUNDLE_KINDS` · `parseAddressables(text)` · `addressablesToBuild(r)` ·
`bundleLabel(name)` (bundle name without the Addressables hash) · `scriptVersion(text)` ("BuildLens script version N" in the first lines, else 1) · `parseManifest(text)` (null for the main manifest) · `assetBundlesToBuild({folder, projectPath, time, bundles}, kindOf)`.

## `src/unity/BuildLensReport.cs` – optional Unity Editor script
`BuildLens.BuildLensReport : IPostprocessBuildWithReport` and `BuildLens.BuildLensAddressables` ([InitializeOnLoad], reflection only). Writes report JSON v1 (fields mirrored in
`tests/buildreport.test.mjs`). Served by the app (`fetch('unity/BuildLensReport.cs')`) for the install button.

## `src/export.js` (pure)
`whyText(texture, t)`, `toCSV(build, an)`, `toHTML(build, an, tree, colors, t)`, `compareCSV(older, newer, diffs)`, `compareHTML(older, newer, diffs, sum, steps, colors, t)`, `signedBytes(n)`, `assetFlags(an)` (path → flag ids, also used by the UI).

## Common base and texts
| Name | What |
|---|---|
| `src/common/` | The same folder in several apps, see its `README.md`: `core.js` (pure), `texts.js`, `base.js` (`createBase`), `dialog.js` (`wireBase`), `common.css` |
| `src/setup.js` | `GREYS` (variables that follow the background color), `REPO`, `base`, `t(key, ...args)`, `onBaseChange(fn)` |
| `src/i18n.js` | `TEXTS`. One table with [English, Spanish] per key. Families: `kind.*`, `flag.*`, `why.*`, `col.*`, `result.*`, `node.*`, `empty.*`, `rows.*`, `html.*` (exported pages). It replaces `base.keep` / `base.keepData`, because the app stays in the tray |
| `scripts/notices.mjs` | Writes `THIRD-PARTY-NOTICES.txt` for the zip. CI runs it |
| `.github/ISSUE_TEMPLATE/` | Forms for bugs and ideas |

## `src/app.js` (UI) – main pieces
Texts: `renderTexts` (everything that shows a text), `kindName`, `flagText`, `nodeName`, `gameName`, `resultText`, `colText`, `fileName`.
`S` state · storage (`readJSON`, `writeJSON`, `loadBuild`, `addBuilds`, `saveSettings`) · log (`importFile`,
`pollLog`, `onNewBuilds`, `setWatch`) · analysis (`selectBuild`, `analyze`, `makeTree`, `defaultExpanded`, `rebuildTree`, `toggleKind`, `projectRoot`,
`scanProject`, `resolveBase`) · bundles (`isBundles`, `sameKind`, `assetTitle`, `openBundlesDialog`, `#openModal`) · Unity script (`scanReports`, `scriptState` (incl. `outdated`), `renderScript`, `installScript`, `bundledScript`, `REPORT_WAIT_MS`, `SCRIPT_REL`) · storage also `dropBuilds(ids)` (index + files, used by delete and prune), `pruneHistory()` · `openExport`, `keepHint` · compare (`renderBaseSelect`, `renderCompare`, `setOnlyChanged`, `cmpLabels`, `shortDate`, `deltaHTML`, `signed`, `colsFor`, `sortKey`, `COLS.assetsCmp`, `COLS.stepsCmp`) · render (`renderAll`, `renderSelectors`, `renderSide`, `renderMap` → `renderTreeView` /
`drawSunburst` / `drawTreemap`, `renderCrumbs`, `renderTable`, `drawRows`) · tree view (`drawTreeRows`,
`toggleTreeRow`, `treeKey`, `pickTreeRow`, `TV_H`) · sunburst (`sunburstGeom`, `sunburstList`, `SUN_LIST_W`) · `COLS` table column specs per tab · `selectAsset` · deleting (`openDelete`, `deleteBuilds`) · tree columns (`TV_DEF` keyed specs, `treeWidths` with 0.3 array migration, `treeCols`, `applyTreeCols` builds `#tvHead`,
`wireTreeCols`) · `doExport` · `toast`, `status`.
UI patterns: `.card`, `.bar` (label + value + track; `.bars.kinds` = clickable filter), `.check`, `button.link`,
tree view (`.tree-view`, `.tv-head` with `.rs` resize handles, `.tv-row`, `.tv-tw` chevron, `.tv-bar`), `.ic-trash`, `.seg`, change values (`.d-up` red, `.d-down` green, `.d-same`, `.d-new` / `.d-gone` badges, `.tv-row.gone`), `.cmp-tools`, `.tabs`, virtualized table
(`.thead` / `.tbody` / `.trow`, `ROW_H`), `.modal-back` + `.modal`, `.toast`, `.tip`.

## Rust commands (`src-tauri/src/main.rs`)
| Command | What |
|---|---|
| `log_paths()` | Default Editor.log / Editor-prev.log paths and the Unity script's reports folder. |
| `list_dir(path)` | Files and folders directly in a folder `{name, size, mtime, dir}` (empty when missing). |
| `file_stat(path)` | `{size, mtime, ctime}` or null. |
| `read_log(path, offset)` | `{text, next, reset}` up to the last full line; shared read while Unity writes. |
| `read_text(path)`, `write_text(path, text)` | Text files (write is atomic via .tmp + rename). |
| `data_dir()`, `dir_exists(path)` | Portable data folder; folder check. |
| `delete_data_file(path)` | Delete a file inside the data folder only (stored builds). |
| `project_stats(root, paths)`, `read_texts(root, paths)`, `read_heads(root, paths, sizes)`, `hash_files(root, paths)` | Batch project file access (heads: raw `[len u32][bytes]…`). |
| `watch_file(path)` | File the watcher thread polls; emits event `log-changed`. |
| `set_close_to_tray(enabled)`, `set_tray_tooltip(text)`, `quit_app()` | Tray behaviour. |
| `set_tray_texts(open, quit, tooltip)` | Language of the tray menu (`TrayItems`). |
| `open_url(url)` | Only pages of this repository, in the browser. |
| `set_autostart(enabled)`, `get_autostart()` | HKCU Run key (D-008). |
Internal: `open_shared`, `stat_of`, `resolve_data_dir`, `single_instance`, `start_watcher`, `show_main`, `reg`.

## Repository assets
`docs/hero.gif`: README banner (1320×400 animation). Rendered from an HTML page outside the repo (project files, `BuildLens/hero-source`); retake it
if the treemap look or colours change.
`LICENSE`: MIT with the Commons Clause.
`docs/screenshot.png`: image of the README (Tree view comparing two builds). `IMAGE=docs/screenshot.png node tests/ui/run.mjs` remakes it.

## Tests
`tests/common.test.mjs` (common base, the same file in several apps), `tests/i18n.test.mjs`, `tests/ui/run.mjs` (scenarios with a fake Tauri).
`tests/report.test.mjs` (parser), `tests/assets.test.mjs` (analysis, treemap, history, export), `tests/bundles.test.mjs` (Addressables + AssetBundles, synthetic fixtures `addressables-android.json`, `assetbundles/*.manifest`), `tests/buildreport.test.mjs` (Unity script reports, fixture `tests/fixtures/report-windows.json`, synthetic), `tests/compare.test.mjs` (build comparison on the Windows fixture and a modified copy).
Fixtures: `tests/fixtures/windows-6000.0.log` (Windows build, 3661 assets), `tests/fixtures/android-two-editors.log`
(two Editors, 2 failed + 1 successful Android build).
