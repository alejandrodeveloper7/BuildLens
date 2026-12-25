# BuildLens

See what takes space in your Unity builds. BuildLens reads Unity's `Editor.log` after each build and shows a
tree, sunburst or treemap view of the build, the largest assets, heavy textures (uncompressed or oversized) and duplicate files,
with a history of builds per game.

- Portable Windows 11 app (Tauri 2, ~5 MB), dark theme, no install.
- Keeps watching `Editor.log` from the tray, so every build is recorded.
- Works with Unity 6 (tested with 6000.0 logs for Windows and Android builds).
- Optional Unity Editor script (`src/unity/BuildLensReport.cs`, installed from the app) for exact sizes of every
  asset from Unity's BuildReport, and Addressables groups / bundles.
- Classic AssetBundle folders (Open › AssetBundles folder).

Download the latest `BuildLens-X.Y.Z-portable-win64.zip` from Releases. Usage notes: `packaging/README.txt`.

Development: `npm test` (Node 22, no install). Project rules: `CLAUDE.md`. Docs: `docs/`.
