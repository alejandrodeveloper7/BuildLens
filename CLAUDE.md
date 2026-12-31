# BuildLens – working rules

Portable Windows 11 desktop app (Tauri 2 + vanilla JS) that reads Unity's Editor.log after each build and
shows what takes space: treemap, asset table, heavy textures, duplicates, build steps and errors, with a
history per game. Keeps watching Editor.log from the tray.

## Before touching code
1. Read `docs/progress.md` (current state, next steps).
2. Read `docs/catalog.md` before creating **any** function, module, command, dependency or UI pattern.
   If something similar exists, reuse or extend it. Do not duplicate.
3. Skim `docs/mistakes.md` so known errors are not repeated.
4. For structural changes, read `docs/architecture.md` and the relevant entries in `docs/decisions.md`.

## After every change (same commit)
- `docs/progress.md`: update state, done items, next steps.
- `docs/catalog.md`: add / change / remove every module, export, command, dependency or reusable helper you touched.
- `docs/decisions.md`: add an entry for any non-obvious choice (what, why, alternatives rejected).
- `docs/mistakes.md`: add any bug or wrong approach worth not repeating, with the fix.
- `docs/architecture.md`: update if layers, data flow or file layout changed.

## Checks and releases
- Run `npm test` (Node 22, no install) before every commit. CI runs it too.
- UI changes: `NODE_PATH=$(npm root -g) node tests/ui/run.mjs [screenshot folder]` (needs Playwright installed globally;
  `ONLY=<part of a name>` runs one scenario). A new flow adds a scenario. After a visible change, remake the README image
  with `IMAGE=docs/screenshot.png`.
- Parser changes: test against real logs. Trimmed real logs live in `tests/fixtures/` (see `docs/catalog.md`).
- Release: bump the version (see below) and merge to `main`. GitHub Actions builds on Windows and, when tag
  `vX.Y.Z` does not exist yet, creates it and publishes `BuildLens-X.Y.Z-portable-win64.zip` (D-015).
  Never hand-build release zips.
- Optional local compile check on Linux: `cargo check --target x86_64-pc-windows-gnu` in `src-tauri`
  (needs `gcc-mingw-w64-x86-64`, see M-003).

## Code rules
- `src/report.js`, `src/assets.js`, `src/treemap.js`, `src/history.js`, `src/export.js` are pure:
  no DOM, no Tauri, no globals. Data in, data out. Everything about parsing and analysis lives there.
- `src/app.js` owns UI state (`S`) and the DOM. It calls the pure modules, never re-implements them.
- Rust (`src-tauri/src/main.rs`) only does what the webview cannot: file access, the log watcher thread,
  tray, autostart, single instance. Keep commands small and generic.
- No new runtime dependency without a decision entry. The JS side has zero dependencies on purpose.
- Every text of the interface lives in `src/i18n.js`, in English and Spanish at the same time. Pure modules give ids (flags,
  reasons, kinds) or receive `t`; they never write a text for the interface. CSV files are always in English.
- `src/common/` is the common base shared by several apps. Never edit it for BuildLens only: read its `README.md` first.
- The only address the app contacts is `api.github.com` (`csp` in `tauri.conf.json`). `open_url` opens only pages of this repository.
- The license is MIT with the Commons Clause: write "source available", never "open source".
- Dark theme only; colors come from the CSS variables in `src/styles.css`. A new grey (surface, line, dim text) is one more variable there and in `GREYS` (`src/setup.js`), or it ignores the background color
  (asset kinds use `--k-<kind>`).
- Bump the version in `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, the root package in `src-tauri/Cargo.lock` and the `assemblyIdentity` in
  `src-tauri/windows-app-manifest.xml` (as X.Y.Z.0) together. CI fails if they differ.
