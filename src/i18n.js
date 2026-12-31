// Every text of the interface, [English, Spanish] side by side. `TEXTS` has the shape that the common base expects.
// Words of Unity (Editor.log, BuildReport, Addressables, AssetBundles, manifest) stay as they are.
const s = (n) => (n === 1 ? '' : 's');
const ALL = {
  locale: ['en-GB', 'es-ES'], build: ['Build', 'Build'], ready: ['Ready.', 'Listo.'], cancel: ['Cancel', 'Cancelar'], close: ['Close', 'Cerrar'], none: ['None', 'Ninguno'],
  // the app keeps running in the tray, so closing the window is not enough to replace the .exe
  'base.keep': [(exe) => ['Right-click the icon next to the clock and choose Quit.', 'Download the new version and unzip it.', `Put the new ${exe} in the place of the old one.`],
    (exe) => ['Haz clic derecho en el icono junto al reloj y elige Salir.', 'Descarga la versión nueva y descomprímela.', `Pon el ${exe} nuevo en el lugar del antiguo.`]],
  'base.keepData': [(dir) => `Your history and settings are in the "${dir}" folder, next to the app. Leave it where it is.`, (dir) => `Tu historial y tus ajustes están en la carpeta "${dir}", junto a la app. Déjala donde está.`],

  // toolbar
  game: ['Game', 'Juego'], gameTip: ['Game (Unity project)', 'Juego (proyecto de Unity)'], buildsTip: ['Builds of this game, newest first', 'Builds de este juego, de la más nueva a la más antigua'],
  delTip: ['Remove builds from the history', 'Quitar builds del historial'], baseTip: ['Compare this build with another build of the same game', 'Comparar esta build con otra del mismo juego'],
  open: ['Open', 'Abrir'], openTip: ['Open an Editor.log or an AssetBundles folder (Ctrl+O opens a log)', 'Abrir un Editor.log o una carpeta de AssetBundles (Ctrl+O abre un log)'],
  projectFolder: ['Project folder', 'Carpeta del proyecto'], projectFolderTip: ['Project folder of this game, used for texture and duplicate checks', 'Carpeta del proyecto de este juego, para revisar texturas y duplicados'],
  export: ['Export', 'Exportar'], exportTip: ['Export this build (Ctrl+E)', 'Exportar esta build (Ctrl+E)'],
  noGames: ['No games yet', 'Aún no hay juegos'], noBuilds: ['No builds', 'Sin builds'], noDate: ['No date', 'Sin fecha'], unknownGame: ['Unknown project', 'Proyecto desconocido'],
  noComparison: ['No comparison', 'Sin comparar'], previousBuild: ['Previous build', 'Build anterior'], comparingWith: [(b) => `Comparing with ${b}`, (b) => `Comparando con ${b}`],

  // Editor.log
  'watch.start': ['Starting…', 'Iniciando…'], 'watch.on': ['Watching Editor.log', 'Vigilando Editor.log'], 'watch.off': ['Editor.log not found', 'No se encuentra Editor.log'],
  'watch.missing': ['Editor.log not found yet. BuildLens keeps checking.', 'Aún no se encuentra Editor.log. BuildLens sigue mirando.'], 'watch.path': [(p) => `Watching ${p}`, (p) => `Vigilando ${p}`],
  reading: [(f) => `Reading ${f}…`, (f) => `Leyendo ${f}…`], readDone: [(n, f, k) => `${n} build${s(n)} in ${f}, ${k} new.`, (n, f, k) => `${n} build${s(n)} en ${f}, ${k} nueva${s(k)}.`],
  readNone: [(f) => `No builds in ${f}.`, (f) => `No hay builds en ${f}.`], fileMissing: [(p) => `File not found: ${p}`, (p) => `No se encuentra el archivo: ${p}`],
  newBuild: [(p, g, w) => `New ${p} build of ${g} · ${w}`, (p, g, w) => `Nueva build de ${g} para ${p} · ${w}`], failedWord: ['failed', 'fallida'],
  waiting: ['No builds yet. Waiting for Unity…', 'Aún no hay builds. Esperando a Unity…'],
  noBuildsInFile: ['No builds found in that file. Unity writes the size report only for finished builds.', 'Ese archivo no tiene builds. Unity solo escribe el informe de tamaños en las builds terminadas.'],
  buildMissing: ['That build is missing from the history folder.', 'Esa build no está en la carpeta del historial.'],
  exactNow: ['Exact sizes from the Unity BuildReport.', 'Tamaños exactos del BuildReport de Unity.'],
  'tray.open': ['Open BuildLens', 'Abrir BuildLens'], 'tray.quit': ['Quit', 'Salir'], 'tray.watching': ['BuildLens · watching Editor.log', 'BuildLens · vigilando Editor.log'],
  'tray.last': [(g, p, w) => `BuildLens · last build: ${g} ${p} (${w})`, (g, p, w) => `BuildLens · última build: ${g} ${p} (${w})`],

  // errors
  'fail.saveBuild': [(e) => `Couldn't save the build: ${e}`, (e) => `No se ha podido guardar la build: ${e}`], 'fail.saveHistory': [(e) => `Couldn't save the history: ${e}`, (e) => `No se ha podido guardar el historial: ${e}`],
  'fail.script': [(e) => `Couldn't install the script: ${e}`, (e) => `No se ha podido instalar el script: ${e}`], 'fail.bundles': [(e) => `Couldn't read the AssetBundles: ${e}`, (e) => `No se han podido leer los AssetBundles: ${e}`],
  'fail.log': [(e) => `Couldn't read the log: ${e}`, (e) => `No se ha podido leer el log: ${e}`], 'fail.export': [(e) => `Export failed: ${e}`, (e) => `No se ha podido exportar: ${e}`],
  'fail.start': [(e) => `Startup failed: ${e}`, (e) => `Error al iniciar: ${e}`], 'fail.autostart': ["Couldn't change the Windows startup setting.", 'No se ha podido cambiar el inicio con Windows.'],

  // summary
  noBuildSelected: ['No build selected.', 'Ninguna build elegida.'], buildFailed: ['Build failed', 'Build fallida'], dateUnknown: ['Date unknown', 'Fecha desconocida'],
  'result.Success': ['Success', 'Correcta'], 'result.Failure': ['Failed', 'Fallida'], 'result.Cancelled': ['Cancelled', 'Cancelada'], 'result.Unknown': ['Unknown', 'Desconocido'],
  took: [(v, d) => `Unity ${v} · took ${d}`, (v, d) => `Unity ${v} · tardó ${d}`], bundlesOnDisk: [(n, size) => `${n} bundle${s(n)} · ${size} on disk`, (n, size) => `${n} bundle${s(n)} · ${size} en disco`],
  groups: [(n) => `${n} group${s(n)}`, (n) => `${n} grupo${s(n)}`], sizesAddressables: ['Sizes are uncompressed (serialized + streamed data).', 'Los tamaños son sin comprimir (datos serializados y en streaming).'],
  sizesBundles: ['Bundle file sizes. Unity does not record sizes per asset for classic AssetBundles.', 'Tamaños de los archivos. Unity no guarda el tamaño de cada asset en los AssetBundles clásicos.'],
  'script.exact': ['Exact sizes', 'Tamaños exactos'], 'script.exactTip': ["Sizes from Unity's BuildReport, saved by the BuildLens script", 'Tamaños del BuildReport de Unity, guardados por el script de BuildLens'],
  'script.installed': ['Unity script installed: the next build will have exact sizes.', 'Script de Unity instalado: la próxima build tendrá tamaños exactos.'],
  'script.missing': ['Get exact sizes: install the Unity script', 'Tamaños exactos: instalar el script de Unity'], 'script.outdated': ['A newer Unity script is available: update it', 'Hay un script de Unity más nuevo: actualizarlo'],
  'script.noproject': ['Exact sizes: pick the project folder, then install the Unity script.', 'Tamaños exactos: elige la carpeta del proyecto e instala el script de Unity.'],
  'script.pickFirst': ['Pick the project folder first.', 'Elige antes la carpeta del proyecto.'],
  'script.done': ['Unity script installed. Unity compiles it when you go back to the Editor; your next build will have exact sizes.', 'Script de Unity instalado. Unity lo compila al volver al Editor; tu próxima build tendrá tamaños exactos.'],

  // comparison
  comparedWith: ['Compared with', 'Comparada con'], 'cmp.onlyTag': [' · only changes', ' · solo cambios'], 'cmp.showAll': ['Showing only what changed · click to show everything', 'Se ve solo lo que ha cambiado · clic para verlo todo'],
  'cmp.showOnly': ['Click to show only what changed', 'Clic para ver solo lo que ha cambiado'], 'cmp.grew': [(b) => `Grew ${b}`, (b) => `Creció ${b}`], 'cmp.shrank': [(b) => `Shrank ${b}`, (b) => `Bajó ${b}`], 'cmp.same': ['Same size', 'Mismo tamaño'],
  'cmp.span': [(a, b) => `from ${a} to ${b}`, (a, b) => `del ${a} al ${b}`], 'cmp.viewingOlder': [' (you are viewing the older one)', ' (estás viendo la más antigua)'],
  'cmp.counts': [(a, r, g, k) => `${a} new · ${r} removed · ${g} bigger · ${k} smaller`, (a, r, g, k) => `${a} nuevo${s(a)} · ${r} quitado${s(r)} · ${g} más grande${s(g)} · ${k} más pequeño${s(k)}`],
  'cmp.noKinds': ['No size changes by type.', 'Ningún tipo cambia de tamaño.'], 'cmp.kindTip': ['Click a type to show only its changes · Ctrl+click to pick several', 'Clic en un tipo para ver solo sus cambios · Ctrl+clic para elegir varios'],
  'cmp.mixed': ['One build has exact sizes (Unity script), the other sizes from Editor.log, so some files differ only by source.', 'Una build tiene tamaños exactos (script de Unity) y la otra los de Editor.log, así que algunos archivos cambian solo por el origen del dato.'],
  'cmp.treeOnly': ['Changes are shown in the Tree view and the Assets table.', 'Los cambios se ven en la vista Árbol y en la tabla de assets.'],
  'delta.new': ['new', 'nuevo'], 'delta.newTip': ['Not in the older build', 'No está en la build antigua'], 'delta.gone': ['removed', 'quitado'], 'delta.goneTip': ['Not in the newer build', 'No está en la build nueva'],
  'delta.grewTip': ['Grew from the older build to the newer one', 'Creció de la build antigua a la nueva'], 'delta.shrankTip': ['Shrank from the older build to the newer one', 'Bajó de la build antigua a la nueva'],

  // side panel
  byType: ['By type', 'Por tipo'], showAll: ['Show all', 'Ver todo'], kindTip: ['Click a type to show only that type · Ctrl+click to pick several', 'Clic en un tipo para ver solo ese · Ctrl+clic para elegir varios'],
  yourAssets: [(b) => `your assets: ${b}`, (b) => `tus assets: ${b}`], kindBarTip: [(k, b, p) => `${k}: ${b} (${p} of the build)`, (k, b, p) => `${k}: ${b} (${p} de la build)`],
  noBundlesHere: ['No bundles in this build.', 'Esta build no tiene bundles.'], noSizeReport: ['No size report (the build did not finish).', 'Sin informe de tamaños (la build no terminó).'],
  checks: ['Checks', 'Revisión'], heavyTextures: ['Heavy textures', 'Texturas pesadas'], heavyFound: ['Heavy textures: uncompressed or oversized', 'Texturas pesadas: sin comprimir o demasiado grandes'], heavyNone: ['No heavy textures found', 'No hay texturas pesadas'],
  duplicates: ['Duplicates', 'Duplicados'], wasted: [(b) => `${b} wasted`, (b) => `${b} de más`], dupIdentical: ['Identical files at different paths', 'Archivos idénticos en rutas distintas'], dupMaybe: ['Same name and size (not verified yet)', 'Mismo nombre y tamaño (sin comprobar aún)'], dupNone: ['No duplicate files found', 'No hay archivos duplicados'],
  errorsInLog: ['Errors in the log', 'Errores en el log'], 'scan.busy': ['scanning project…', 'revisando proyecto…'], 'scan.done': ['project checked', 'proyecto revisado'], 'scan.none': ['estimates only', 'solo estimaciones'], 'scan.error': ['scan failed', 'revisión fallida'],
  buildTime: ['Build time', 'Tiempo de build'], noSteps: ['Unity did not log build steps.', 'Unity no ha registrado los pasos.'], project: ['Project', 'Proyecto'],
  dupBundles: ['Duplicates: assets packed into more than one bundle.', 'Duplicados: assets metidos en más de un bundle.'], noProjectChecks: ['Project checks do not apply to bundle files.', 'Los archivos de bundles no se revisan con el proyecto.'],
  folderMissing: ['Folder not found:', 'No se encuentra la carpeta:'], unknown: ['unknown', 'desconocida'],
  folderHint: ['Use “Project folder” to point to it. Texture and duplicate checks are estimates until then.', 'Indícala con “Carpeta del proyecto”. Hasta entonces, las texturas y los duplicados son estimaciones.'],
  filesGone: [(n) => `${n} file${s(n)} of this build ${n === 1 ? 'is' : 'are'} no longer in the project (moved or deleted since the build).`, (n) => (n === 1 ? '1 archivo de esta build ya no está en el proyecto (movido o borrado después).' : `${n} archivos de esta build ya no están en el proyecto (movidos o borrados después).`)],
  filesPackages: [(n) => `${n} file${s(n)} from packages not in this project's package cache ${n === 1 ? 'was' : 'were'} not checked.`, (n) => (n === 1 ? '1 archivo de paquetes que no están en la caché del proyecto no se ha revisado.' : `${n} archivos de paquetes que no están en la caché del proyecto no se han revisado.`)],
  historyCount: [(g, b) => `${g} game${s(g)} · ${b} build${s(b)} in history`, (g, b) => `${g} juego${s(g)} · ${b} build${s(b)} en el historial`],

  // views
  view: ['View', 'Vista'], 'view.tree': ['Tree', 'Árbol'], 'view.sunburst': ['Sunburst', 'Anillos'], 'view.treemap': ['Treemap', 'Bloques'], sortTree: ['Sort the tree', 'Ordenar el árbol'], bySize: ['By size', 'Por tamaño'], byChange: ['By change', 'Por cambio'],
  onlyChanges: ['Only changes', 'Solo cambios'], unlistedTip: ['Engine, scripts and native libraries that Unity counts in the build size but does not list per file', 'Motor, scripts y librerías nativas que Unity cuenta en el tamaño pero no detalla por archivo'],
  grouping: ['Grouping', 'Agrupar'], folders: ['Folders', 'Carpetas'], types: ['Types', 'Tipos'], resize: ['Drag to resize', 'Arrastra para cambiar el tamaño'],
  'empty.none': ['No builds yet', 'Aún no hay builds'], 'empty.noneText': ['Make a build in Unity and BuildLens picks it up from Editor.log automatically, even with this window closed (it keeps running in the tray).', 'Haz una build en Unity y BuildLens la recoge sola de Editor.log, también con esta ventana cerrada (sigue abierto junto al reloj).'],
  'empty.noneHint': ['You can also open or drop any Editor.log.', 'También puedes abrir o soltar aquí cualquier Editor.log.'], 'empty.bundles': ['No bundles in this build', 'Esta build no tiene bundles'],
  'empty.bundlesText': ['The saved layout lists no groups. If the Unity script asks for an update, update it and build the content again.', 'El informe guardado no tiene grupos. Si el script de Unity pide actualizarse, actualízalo y vuelve a construir el contenido.'],
  'empty.report': ['No size report', 'Sin informe de tamaños'], 'empty.reportText': ['Unity did not write a Build Report for this build.', 'Unity no escribió el Build Report de esta build.'], 'empty.failed': ['This build failed', 'Esta build ha fallado'],
  'empty.failedText': ['Unity only writes the size report for builds that finish. See the Errors tab for what went wrong.', 'Unity solo escribe el informe de tamaños en las builds terminadas. Mira en la pestaña Errores qué ha pasado.'],
  'empty.kind': ['Nothing of this type', 'Nada de este tipo'], 'empty.kindText': ['This build has no assets of the selected type. Click it again in “By type” to show everything.', 'Esta build no tiene assets del tipo elegido. Vuelve a pulsarlo en “Por tipo” para verlo todo.'],
  clickBack: ['click to go back', 'clic para volver'], ofBuild: [(b, p) => `${b} · ${p} of the build`, (b, p) => `${b} · ${p} de la build`], fileCount: [(n) => `${n} file${s(n)}`, (n) => `${n} archivo${s(n)}`],
  zoomTip: ['Click to zoom in · right-click to go back', 'Clic para entrar · clic derecho para volver'], viewedBuild: ['The build you are viewing', 'La build que estás viendo'], otherBuild: ['The build you compare with', 'La build con la que comparas'], changeTip: ['From the older build to the newer one', 'De la build antigua a la nueva'],
  bundleOf: [(b, n) => `${b} · ${n} asset${s(n)}`, (b, n) => `${b} · ${n} asset${s(n)}`], bundleTitle: [(b, implicit) => `Bundle: ${b}${implicit ? ' (implicit: pulled in as a dependency)' : ''}`, (b, implicit) => `Bundle: ${b}${implicit ? ' (implícito: entra como dependencia)' : ''}`], address: [(a) => `Address: ${a}`, (a) => `Dirección: ${a}`],

  // kinds, flags and reasons (ids from assets.js and export.js)
  'kind.texture': ['Textures', 'Texturas'], 'kind.mesh': ['Meshes', 'Mallas'], 'kind.audio': ['Audio', 'Audio'], 'kind.shader': ['Shaders', 'Shaders'], 'kind.animation': ['Animation', 'Animación'], 'kind.font': ['Fonts', 'Fuentes'],
  'kind.material': ['Materials', 'Materiales'], 'kind.scene': ['Scenes', 'Escenas'], 'kind.data': ['Data & prefabs', 'Datos y prefabs'], 'kind.other': ['Other', 'Otros'], 'kind.unlisted': ['Not itemized', 'Sin detallar'],
  'node.builtin': ['Built-in', 'Integrados'], 'node.rest': ['Not itemized by Unity (engine, code, native libraries)', 'Sin detallar por Unity (motor, código, librerías nativas)'],
  'flag.uncompressed': ['Uncompressed', 'Sin comprimir'], 'flag.oversized': ['Oversized', 'Muy grande'], 'flag.heavy': ['Heavy', 'Pesada'], 'flag.duplicate': ['Duplicate', 'Duplicado'], 'flag.maybe': ['Possible duplicate', 'Posible duplicado'], 'flag.implicit': ['Implicit', 'Implícito'],
  'why.noCompression': ['No compression in import settings', 'Sin compresión en los ajustes de importación'], 'why.bytes': [(n) => `~${n} bytes per pixel in the build`, (n) => `~${n} bytes por píxel en la build`], 'why.size': [(w, h) => `${w}×${h} in the build`, (w, h) => `${w}×${h} en la build`],
  'why.noSettings': [(mb) => `${mb} MB in the build (no import settings found)`, (mb) => `${mb} MB en la build (sin ajustes de importación)`], 'why.noProject': ['Very large (link the project folder for details)', 'Muy grande (indica la carpeta del proyecto para más detalle)'],

  // table
  'tab.assets': ['Assets', 'Assets'], 'tab.steps': ['Build steps', 'Pasos'], 'tab.errors': ['Errors', 'Errores'], onlyFlagged: ['Only flagged', 'Solo marcadas'], filterHint: ['Filter by path…  (Ctrl+F)', 'Filtrar por ruta…  (Ctrl+F)'],
  'col.name': ['Name', 'Nombre'], 'col.folderShare': ['Share of folder', 'Parte de la carpeta'], 'col.size': ['Size', 'Tamaño'], 'col.files': ['Files', 'Archivos'], 'col.ofBuild': ['Of build', 'De la build'], 'col.share': ['Share', 'Parte'], 'col.type': ['Type', 'Tipo'], 'col.path': ['Path', 'Ruta'], 'col.flags': ['Flags', 'Marcas'],
  'col.change': ['Change', 'Cambio'], 'col.inBuild': ['In build', 'En la build'], 'col.format': ['Format', 'Formato'], 'col.texture': ['Texture', 'Textura'], 'col.why': ['Why', 'Motivo'], 'col.wasted': ['Wasted', 'De más'], 'col.step': ['Step', 'Paso'], 'col.time': ['Time', 'Tiempo'], 'col.message': ['Message', 'Mensaje'],
  copies: [(n, same) => `${n} copies · ${same ? 'identical content' : 'same name and size (not verified)'}`, (n, same) => `${n} copias · ${same ? 'contenido idéntico' : 'mismo nombre y tamaño (sin comprobar)'}`],
  'rows.heavy': ['No heavy textures. Untick “Only flagged” to see every texture.', 'No hay texturas pesadas. Desmarca “Solo marcadas” para verlas todas.'], 'rows.textures': ['No textures in this build.', 'Esta build no tiene texturas.'], 'rows.duplicates': ['No duplicate files found.', 'No hay archivos duplicados.'],
  'rows.errors': ['No errors logged during this build.', 'No hubo errores en esta build.'], 'rows.filter': ['Nothing matches the filter.', 'Nada coincide con el filtro.'], 'rows.none': ['Nothing to show.', 'Nada que mostrar.'],

  // settings
  setTray: ['Keep running in the tray when the window is closed', 'Seguir abierto junto al reloj al cerrar la ventana'], setTrayHint: ['BuildLens keeps watching Editor.log, so builds made while the window is closed are not lost.', 'BuildLens sigue vigilando Editor.log, así no se pierden las builds hechas con la ventana cerrada.'],
  setAutostart: ['Start with Windows (in the tray)', 'Abrir con Windows (junto al reloj)'], setKeep: ['History per game', 'Historial de cada juego'], keepAll: ['Keep every build', 'Guardar todas las builds'], keepLast: [(n) => `Keep the last ${n} builds`, (n) => `Guardar las últimas ${n} builds`],
  keepHintSome: ['Older builds of each game are removed when a new one arrives (failed builds count too). The build on screen is never removed.', 'Al llegar una build nueva se quitan las más antiguas de ese juego (las fallidas también cuentan). La que estás viendo no se quita nunca.'], keepHintAll: ['Every build stays in the history until you remove it.', 'Todas las builds se quedan en el historial hasta que las quites.'],
  setReports: ['Unity script reports', 'Informes del script de Unity'], setReportsHint: ["The optional BuildLens script in your project saves Unity's BuildReport here after each build, for exact sizes.", 'El script opcional de BuildLens en tu proyecto guarda aquí el BuildReport de Unity tras cada build, para tener tamaños exactos.'], setData: ['History is saved in', 'El historial se guarda en'], quit: ['Quit BuildLens', 'Salir de BuildLens'],

  // removing builds
  delHint: ['Removed builds are not imported again, even if they are still in Editor.log.', 'Las builds quitadas no se vuelven a importar, aunque sigan en Editor.log.'], delOne: ['This build', 'Esta build'], delFailed: [(g) => `All failed builds of ${g}`, (g) => `Todas las builds fallidas de ${g}`],
  delFailedText: [(n) => `${n} build${s(n)} that did not finish.`, (n) => (n === 1 ? '1 build que no terminó.' : `${n} builds que no terminaron.`)], removed: [(n) => `Removed ${n} build${s(n)} from the history.`, (n) => (n === 1 ? 'Se ha quitado 1 build del historial.' : `Se han quitado ${n} builds del historial.`)],
  pruned: [(n, keep) => `Removed ${n} old build${s(n)} (keeping the last ${keep} per game).`, (n, keep) => `Builds antiguas quitadas: ${n} (se guardan las últimas ${keep} de cada juego).`],

  // opening
  openLog: ['Read the player builds in a Unity log file (Ctrl+O).', 'Lee las builds de un log de Unity (Ctrl+O).'], bundlesFolder: ['AssetBundles folder', 'Carpeta de AssetBundles'],
  openBundles: ['A folder built with BuildPipeline.BuildAssetBundles: every bundle with its size and assets. Addressables builds come in on their own through the Unity script.', 'Una carpeta creada con BuildPipeline.BuildAssetBundles: cada bundle con su tamaño y sus assets. Las builds de Addressables llegan solas con el script de Unity.'],
  bundlesNone: ['No AssetBundles found there. Pick the folder with the bundles and their .manifest files.', 'Ahí no hay AssetBundles. Elige la carpeta con los bundles y sus archivos .manifest.'], bundlesRead: [(n, g) => `Read ${n} AssetBundle${s(n)}${g ? ` into ${g}` : ''}.`, (n, g) => `${n} AssetBundle${s(n)} leído${s(n)}${g ? ` en ${g}` : ''}.`],
  unityLog: ['Unity log', 'Log de Unity'], allFiles: ['All files', 'Todos los archivos'], dropHere: ['Drop an Editor.log to read its builds', 'Suelta un Editor.log para leer sus builds'], noAssetsFolder: ['That folder has no “Assets” folder. Pick the root of the Unity project.', 'Esa carpeta no tiene dentro la carpeta “Assets”. Elige la raíz del proyecto de Unity.'],

  // exporting
  exHtml: ['HTML report', 'Informe HTML'], exHtmlText: ['Treemap, checks and the largest assets in one page you can share.', 'Mapa de bloques, revisión y los assets más grandes en una página para compartir.'], exCsvText: ['Every asset with size, type and flags, for Excel or Sheets.', 'Todos los assets con tamaño, tipo y marcas, para Excel o Sheets.'],
  comparison: ['Comparison', 'Comparación'], exCmpHtml: ['Comparison HTML', 'Comparación en HTML'], exCmpHtmlText: ['Total change, changes by type, every changed file and build step times.', 'Cambio total, cambios por tipo, los archivos que cambian y el tiempo de cada paso.'], exCmpCsv: ['Comparison CSV', 'Comparación en CSV'], exCmpCsvText: ['Every file with its size in both builds and the change.', 'Todos los archivos con su tamaño en las dos builds y el cambio.'],
  exported: [(f) => `Exported ${f}`, (f) => `Exportado: ${f}`],

  // exported pages (export.js)
  'html.comparison': ['comparison', 'comparación'], 'html.span': [(a, b) => `From ${a} to ${b}. ▲ grew, ▼ shrank, always from the older build to the newer one.`, (a, b) => `Del ${a} al ${b}. ▲ creció, ▼ bajó, siempre de la build antigua a la nueva.`],
  'html.buildSize': ['Build size', 'Tamaño de la build'], 'html.newGone': [(a, r) => `${a} new · ${r} removed`, (a, r) => `${a} nuevo${s(a)} · ${r} quitado${s(r)}`], 'html.bigSmall': [(g, k) => `${g} bigger · ${k} smaller`, (g, k) => `${g} más grande${s(g)} · ${k} más pequeño${s(k)}`],
  'html.older': ['Older', 'Antigua'], 'html.newer': ['Newer', 'Nueva'], 'html.changed': [(all) => `Changed files${all ? '' : ' (largest 500 changes)'}`, (all) => `Archivos que cambian${all ? '' : ' (los 500 cambios más grandes)'}`], 'html.file': ['File', 'Archivo'], 'html.noChanges': ['No file changed size.', 'Ningún archivo cambia de tamaño.'],
  'html.yourAssets': ['Your assets', 'Tus assets'], 'html.flagged': ['Flagged textures', 'Texturas marcadas'], 'html.notVerified': ['same name and size, not verified', 'mismo nombre y tamaño, sin comprobar'],
  'html.largest': [(n, all) => `Largest assets${all > n ? ` (top ${n} of ${all})` : ''}`, (n, all) => `Assets más grandes${all > n ? ` (${n} de ${all})` : ''}`], 'html.asset': ['Asset', 'Asset'],
  'html.foot': ['Sizes are uncompressed, as Unity reports them in Editor.log. Generated by BuildLens.', 'Los tamaños son sin comprimir, como los da Unity en Editor.log. Generado con BuildLens.'],
};
const pick = (i) => Object.fromEntries(Object.entries(ALL).map(([k, v]) => [k, v[i]]));
export const TEXTS = { en: pick(0), es: pick(1) };
