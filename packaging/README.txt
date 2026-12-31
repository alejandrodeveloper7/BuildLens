BuildLens {{VERSION}} - portable
==========================

Run BuildLens.exe. No install needed, nothing else to copy.
History and settings are stored in "BuildLens_data" next to the exe (when the folder is writable,
otherwise in %APPDATA%\BuildLens).

First launch: Windows SmartScreen may say "Windows protected your PC" because the
exe isn't digitally signed. Click "More info" > "Run anyway".

Requires Microsoft Edge WebView2 Runtime (already included in Windows 11). If the app doesn't
open, install it from: https://developer.microsoft.com/microsoft-edge/webview2/

To update without losing your history
1. Right-click the icon next to the clock > Quit.
2. Put the new BuildLens.exe in the place of the old one.
Your history and settings are in "BuildLens_data", next to the exe: leave that folder where it is.

Connections: once a day at most, BuildLens asks GitHub whether there is a new version. It sends nothing about you or
your builds, and you can turn it off in Settings. There are no other connections.

License: free to use, also at work. Selling BuildLens is not allowed. See LICENSE.txt and THIRD-PARTY-NOTICES.txt.

How it works
- BuildLens reads Unity's Editor.log (%LOCALAPPDATA%\Unity\Editor\Editor.log) and Editor-prev.log.
  Every build Unity finishes there is saved to the history, grouped by game (Unity project).
- Leave it running: closing the window keeps it in the tray (notification area), still watching the log.
  New builds appear on their own. Right-click the tray icon > Quit to close it for real.
  Settings (gear): turn that off, or start BuildLens with Windows.
- Views: Tree (default, like WizTree: arrows move, Right/Left open and close, Enter toggles),
  Sunburst and Treemap (click to zoom in, right-click, Backspace or the center to go back).
  Folders / Types switches the grouping. "Not itemized" adds what Unity counts but does not list
  (engine, code, native libraries).
- Tree columns: drag the edges of the column headers to resize them (double-click an edge to reset).
- Trash button next to the build list: remove this build or all failed builds of the game from the
  history. Removed builds are not imported again.
- Click a type in "By type" to show only that type everywhere; Ctrl+click picks several, click again
  or "Show all" to clear.
- Checks: heavy textures (uncompressed or larger than 2048 px in the build) and duplicate files.
  They read the project's .meta files and images, so the project folder must exist on this PC.
  BuildLens finds it from the log; if it moved, use "Project folder".
- Open log (Ctrl+O) or drop any Editor.log to read builds from it.
- Export (Ctrl+E): HTML report or CSV. While comparing, also a comparison report (HTML or CSV).
- Compare: pick a build in "vs". Changes always read from the older build to the newer one.
  Click the "Compared with" card to see only what changed.
- Settings > History per game: keep every build, or only the last N of each game.
- Exact sizes (optional): click "Get exact sizes: install the Unity script" under the build summary.
  It copies BuildLensReport.cs to Assets/Editor/BuildLens in your project. After each build it saves
  Unity's BuildReport to %LOCALAPPDATA%\BuildLens\reports and BuildLens uses it for that build
  ("Exact sizes" badge): every asset listed, including most of what the log leaves "not itemized".
  Delete the file from the project to stop it.
- Addressables: with the Unity script installed, every Addressables build shows up as its own entry
  ("Addressables · Android"): groups, bundles and assets with sizes; assets packed into more than one
  bundle are flagged as duplicates. The script turns on Addressables "Debug Build Layout" for this.
- AssetBundles (BuildPipeline.BuildAssetBundles): Open > AssetBundles folder. Shows every bundle with its
  size; hover a bundle in the tree to see its assets.

Sizes are uncompressed, as Unity reports them. Unity only writes the size report for player builds
that finish (not for Addressables or AssetBundles).
