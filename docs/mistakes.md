# Mistakes already made (do not repeat)

**M-001 · One Editor.log can contain two Editors**
The Android test log starts with a Unity 6000.3 session (project A) and continues with a 6000.0 session
(project B) without a new command-line header. Taking the project and version from the first header gives
the wrong game. Fixed by tracking hints line by line (D-003) and the utp `EditorInfo` version.

**M-002 · `WorkingDir:` can point inside Library**
Android Gradle steps log `WorkingDir: <project>/Library/Bee/Android/Prj/IL2CPP/Gradle/launcher`. Taken as-is,
the build got a "new game". Fixed by cutting `\Library\...` and `\Temp\...` (only with something after them).

**M-003 · Local Windows compile check needs mingw**
`cargo check --target x86_64-pc-windows-gnu` fails in tauri-winres without `x86_64-w64-mingw32-windres` and
`x86_64-w64-mingw32-gcc` (`apt-get install gcc-mingw-w64-x86-64`). Release builds use MSVC on CI anyway.

**M-004 · Folders cut by the depth limit looked empty**
Folders that the nested layout did not expand were drawn as dark containers with nothing inside. Fixed:
`layoutTree` marks `expanded`, other folders are drawn as a colored block of their dominant kind.

**M-005 · "Not itemized" filled the whole Android treemap**
631 of 652 MB. Made it opt-in (D-011).

**M-006 · Unrealistic test sizes**
A "small" 512² texture of 1 MB is ~3 bytes/pixel, i.e. really uncompressed. Pick test sizes from real formats
(DXT5/BC7 ≈ 1 B/px, RGBA32 = 4 B/px, ×4/3 with mips).

**M-007 · Tags cannot be pushed from the cloud dev environment**
`git push origin v0.1.0` is refused there, and so is creating the ref through the API. Don't rely on
tags pushed from there: the workflow creates the tag itself when a new version reaches `main` (D-015).

**M-008 · Comparing hover objects across redraws**
Sunburst arcs (and treemap cells) are rebuilt on every draw, so `S.hover === cell` is never true after a redraw.
Compare by `trail` (names from the shown node) instead.

**M-009 · Positional settings for optional UI columns**
Saving column widths as an array broke as soon as columns became conditional (compare mode). Key such settings
by a stable id and migrate the old shape on read.

**M-010 · `String.trim()` removes a BOM**
A CSV test split `csv.trim()` and then looked for `\ufeff` at the start, which `trim()` had already removed.
Check the raw text for the BOM.

**M-011 · Package files are not in `<project>/Packages`**
Build paths like `Packages/com.unity.render-pipelines.universal/…` live in `Library/PackageCache/<name>@<version>/…`
unless the package is embedded. The scan looked for them under the project root, so the 1,950 URP files of the
Windows log showed up as "no longer exist". Resolve with `packageResolver` (lists both folders first).

**M-012 · Addressables 5.0: reading the layout file back gave no groups**
The first real test saved `addr-*.json` with 0 groups and 0 duration, although Unity's own report showed 3 bundles.
The file is read with `BuildLayout.Open` + `ReadFull` right after the build; with 5.0 that came back empty (likely the
Addressables Report window holding the file, or the read failing silently). Fix: take the in-memory layout from the
internal `LayoutCompleted` event, read a temp copy as fallback, and never save an empty layout. Bump
"BuildLens script version" whenever the Unity script changes, so BuildLens offers the update.

**M-013 · Bars without a fill**
`.bar .fill` is a `span` inside a `span`: as inline text it ignores width and height, so the bars were always empty. It needs
`display: block`. Look at the screenshot of a change, not only at whether the element exists.

**M-014 · A toolbar that only fits by chance**
At 1440 px, the default width, one more button pushed the toolbar out of the window. The lists shrink first, and a scenario
measures the toolbar at 1440 and 1040 px.
