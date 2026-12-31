// BuildLens UI. Owns UI state (S) and the DOM. Parsing and analysis live in the pure modules;
// file access goes through the Rust commands in src-tauri/src/main.rs.
import * as R from './report.js';
import * as A from './assets.js';
import * as H from './history.js';
import { layoutTree, hitTest, sunburstLayout, sunburstHit } from './treemap.js';
import { toCSV, toHTML, assetFlags, whyText, compareCSV, compareHTML } from './export.js';
import * as C from './compare.js';
import * as BR from './buildreport.js';
import { base, onBaseChange, t } from './setup.js';
import { wireBase } from './common/dialog.js';

const T = window.__TAURI__;
const inv = (cmd, args, opts) => T.core.invoke(cmd, args, opts);
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const pj = (...p) => p.join('\\');
const ROW_H = 26;
const kindName = (k) => t(`kind.${k}`);
const flagText = (f) => f.map((id) => t(`flag.${id}`)).join(' · ');
/** Names of the tree folders that are not part of a path (buildTree). */
const nodeName = (id) => (id === 'builtin' || id === 'rest' ? t(`node.${id}`) : kindName(id));
const gameName = (path) => (path ? R.projectName(path) : t('unknownGame'));
const resultText = (r) => t(`result.${['Success', 'Failure', 'Cancelled'].includes(r) ? r : 'Unknown'}`);
const fileName = (path) => path.split(/[\\/]/).pop();

const S = {
  dataDir: '',
  logs: { current: '', previous: '', reports: '' },
  reportsBusy: false,
  settings: { closeToTray: true, roots: {}, groupBy: 'folder', split: 0.56, showUnlisted: false, view: 'tree', treeCols: null, compare: 'off', cmpSort: 'size', keepBuilds: 0 },
  index: H.emptyIndex(),
  cache: new Map(),       // build id → parsed build (from disk)
  project: null,          // project key shown
  build: null,            // selected build
  an: null,               // analysis of the selected build (see analyze)
  token: 0,               // invalidates a running project scan when the build changes
  mapPath: [],            // treemap / sunburst zoom (child names from the root)
  cells: [], hover: null, // treemap cells or sunburst arcs, and the one under the mouse
  kinds: new Set(),       // type filter from "By type" (empty = all)
  expanded: new Set(),    // tree view: open folder keys
  treeRows: [], treeSel: null,
  baseId: null,           // build picked in "Compare with" (when settings.compare = 'pick')
  onlyChanged: false,
  tab: 'assets', filter: '', onlyFlagged: true,
  sort: { assetsCmp: ['change', -1], stepsCmp: ['order', 1], assets: ['size', -1], textures: ['size', -1], duplicates: ['wasted', -1], steps: ['order', 1], errors: ['order', 1] },
  rows: [], selPath: null,
  watch: { path: '', offset: 0, reader: R.createLogReader(), stat: null, busy: false, again: false },
};

const KIND_COLORS = {};
/** Colors of the interface that the canvases use, by the name of their CSS variable. */
const UI = {};
function readColors() {
  const cs = getComputedStyle(document.documentElement);
  for (const [k] of A.KINDS) KIND_COLORS[k] = cs.getPropertyValue(`--k-${k}`).trim() || '#666';
  for (const k of ['text', 'dim', 'faint', 'well', 'panel2', 'chip', 'map-bg']) UI[k] = cs.getPropertyValue(`--${k}`).trim();
}

// ---------------- storage ----------------
const histDir = () => pj(S.dataDir, 'history');
async function readJSON(path, fallback) {
  try { return JSON.parse(await inv('read_text', { path })); } catch { return fallback; }
}
async function writeJSON(path, obj) { await inv('write_text', { path, text: JSON.stringify(obj) }); }
async function saveSettings() { try { await writeJSON(pj(S.dataDir, 'settings.json'), S.settings); } catch (e) { console.warn(e); } }

async function loadBuild(id) {
  if (S.cache.has(id)) return S.cache.get(id);
  const b = await readJSON(pj(histDir(), 'builds', H.buildFile(id)), null);
  if (b) S.cache.set(id, b);
  return b;
}

/** Store builds that are not in the history yet. Returns the new ones. */
async function addBuilds(builds) {
  if (!builds.length) return [];
  const { index, fresh } = H.mergeIndex(S.index, builds);
  for (const b of fresh) {
    S.cache.set(b.id, b);
    try { await writeJSON(pj(histDir(), 'builds', H.buildFile(b.id)), b); } catch (e) { toast(t('fail.saveBuild', e), true); }
  }
  if (fresh.length) {
    S.index = index;
    try { await writeJSON(pj(histDir(), 'index.json'), S.index); } catch (e) { toast(t('fail.saveHistory', e), true); }
    await pruneHistory();
  }
  return fresh;
}

/** Remove builds from the index (remembered as deleted) and delete their files. */
async function dropBuilds(ids) {
  if (!ids.length) return false;
  S.index = H.removeBuilds(S.index, ids);
  try { await writeJSON(pj(histDir(), 'index.json'), S.index); } catch (e) { toast(t('fail.saveHistory', e), true); return false; }
  for (const id of ids) {
    S.cache.delete(id);
    inv('delete_data_file', { path: pj(histDir(), 'builds', H.buildFile(id)) }).catch((e) => console.warn(e));
  }
  return true;
}

/** "Keep the last N builds per game": drop older ones. Never the build on screen or the one it is compared with. */
async function pruneHistory() {
  const ids = H.pruneIds(S.index, S.settings.keepBuilds, [S.build?.id, S.an?.base?.id].filter(Boolean));
  if (await dropBuilds(ids)) status(t('pruned', ids.length, S.settings.keepBuilds));
  return ids.length;
}

// ---------------- log reading ----------------
/** Read a whole log file and store its builds (used for Editor-prev.log and opened files). */
async function importFile(path, { quiet = false } = {}) {
  const st = await inv('file_stat', { path });
  if (!st) { if (!quiet) toast(t('fileMissing', path), true); return { builds: [], fresh: [] }; }
  status(t('reading', fileName(path)));
  const chunk = await inv('read_log', { path, offset: 0 });
  const { builds } = R.parseEditorLog(chunk.text);
  const fresh = await addBuilds(builds);
  status(builds.length ? t('readDone', builds.length, fileName(path), fresh.length) : t('readNone', fileName(path)));
  return { builds, fresh };
}

/** Read what was appended to Editor.log since the last time; store finished builds. */
async function pollLog() {
  const w = S.watch;
  if (w.busy) { w.again = true; return; }
  w.busy = true;
  try {
    const st = await inv('file_stat', { path: w.path });
    if (!st) { setWatch('off', () => t('watch.missing')); w.stat = null; return; }
    setWatch('on', () => t('watch.path', w.path));
    if (w.stat && st.size === w.stat.size && st.mtime === w.stat.mtime && st.ctime === w.stat.ctime) return;
    const replaced = w.stat && (st.ctime !== w.stat.ctime || st.size < w.offset);
    w.stat = st;
    if (replaced) {
      // Unity restarted: the old session moved to Editor-prev.log. Pick up anything we missed there.
      w.offset = 0; w.reader = R.createLogReader();
      const { fresh } = await importFile(S.logs.previous, { quiet: true });
      if (fresh.length) onNewBuilds(fresh);
    }
    const chunk = await inv('read_log', { path: w.path, offset: w.offset });
    if (chunk.reset) w.reader = R.createLogReader();
    w.offset = chunk.next;
    const fresh = await addBuilds(R.feedLog(w.reader, chunk.text));
    if (fresh.length && w.started) onNewBuilds(fresh);
    if (w.started) scanReports();
  } catch (e) {
    setWatch('off', () => String(e));
  } finally {
    w.busy = false;
    if (w.again) { w.again = false; pollLog(); }
  }
}

// ---------------- Unity script reports (D-025) ----------------
const REPORT_WAIT_MS = 3 * 60 * 1000;   // a report with no matching log build after this becomes a build of its own
const MAX_SEEN_REPORTS = 2000;
const SCRIPT_REL = ['Assets', 'Editor', 'BuildLens', 'BuildLensReport.cs'];

/** Read new report files from the Unity script and attach them to their Editor.log builds. */
async function scanReports() {
  if (S.reportsBusy || !S.logs.reports) return;
  S.reportsBusy = true;
  try {
    const seen = (S.index.reports ||= {});
    const files = (await inv('list_dir', { path: S.logs.reports }))
      .filter((f) => !f.dir && f.name.endsWith('.json') && !seen[f.name]).sort((a, b) => a.name.localeCompare(b.name));
    let changed = false, touched = null;
    for (const f of files) {
      const text = await inv('read_text', { path: pj(S.logs.reports, f.name) }).catch(() => null);
      const addr = text && BR.parseAddressables(text);
      if (addr) {
        const nb = BR.addressablesToBuild(addr);
        seen[f.name] = nb.id; changed = true;
        if ((await addBuilds([nb])).length) touched = nb.id;
        continue;
      }
      const r = text && BR.parseReport(text);
      if (!r) { seen[f.name] = '-'; changed = true; continue; }
      const id = BR.matchReport(r, S.index.builds);
      if (id) {
        const b = await loadBuild(id);
        if (!b) continue;
        const nb = BR.applyReport(b, r);
        try { await writeJSON(pj(histDir(), 'builds', H.buildFile(id)), nb); } catch (e) { toast(t('fail.saveBuild', e), true); continue; }
        S.cache.set(id, nb);
        S.index.builds = S.index.builds.map((x) => (x.id === id ? H.summarize(nb) : x));
        seen[f.name] = id; changed = true; touched = id;
      } else if (Date.now() - f.mtime > REPORT_WAIT_MS) {
        const nb = BR.reportToBuild(r);
        seen[f.name] = nb.id; changed = true;
        const fresh = await addBuilds([nb]);
        if (fresh.length) touched = nb.id;
      }
    }
    const keys = Object.keys(seen);
    if (keys.length > MAX_SEEN_REPORTS) for (const k of keys.sort().slice(0, keys.length - MAX_SEEN_REPORTS)) delete seen[k];
    if (changed) {
      try { await writeJSON(pj(histDir(), 'index.json'), S.index); } catch (e) { toast(t('fail.saveHistory', e), true); }
      if (touched && (!S.build || touched === S.build.id || !S.index.builds.some((x) => x.id === S.build.id))) {
        const keep = S.tab; await selectBuild(touched); S.tab = keep; renderTable();
        status(t('exactNow'));
      } else renderSelectors();
    }
  } catch (e) { console.warn('reports', e); } finally { S.reportsBusy = false; }
}

/** Unity script state for the current game: 'outdated', 'report' (this build has one), 'installed', 'missing', 'noproject' or 'none'. */
async function scriptState() {
  const b = S.build;
  if (!b) return 'noproject';
  const root = await projectRoot(b);
  const installed = root ? await inv('read_text', { path: pj(root, ...SCRIPT_REL) }).catch(() => null) : null;
  if (installed != null && BR.scriptVersion(installed) < BR.scriptVersion(await bundledScript())) return 'outdated';
  if (isBundles(b)) return 'none';
  if (b.report) return 'report';
  if (!root) return 'noproject';
  return installed != null ? 'installed' : 'missing';
}

let scriptText = null;
/** The Unity script shipped with this BuildLens version. */
async function bundledScript() {
  if (scriptText == null) scriptText = await (await fetch('unity/BuildLensReport.cs')).text();
  return scriptText;
}

async function renderScript() {
  const el = $('sumScript'), id = S.build?.id;
  const st = await scriptState();
  if (id !== S.build?.id) return;
  el.dataset.state = st;
  el.innerHTML = st === 'none' ? '' : st === 'report'
    ? `<span class="badge exact" title="${esc(t('script.exactTip'))}">${esc(t('script.exact'))}</span>`
    : st === 'installed'
      ? `<span class="hint">${esc(t('script.installed'))}</span>`
      : st === 'missing'
        ? `<button class="link" id="btnScript">${esc(t('script.missing'))}</button>`
        : st === 'outdated'
          ? `<button class="link" id="btnScript">${esc(t('script.outdated'))}</button>`
        : `<span class="hint">${esc(t('script.noproject'))}</span>`;
  const btn = $('btnScript');
  if (btn) btn.onclick = installScript;
}

/** Copy BuildLensReport.cs into <project>/Assets/Editor/BuildLens/. */
async function installScript() {
  const root = S.build && (await projectRoot(S.build));
  if (!root) { toast(t('script.pickFirst'), true); return; }
  try {
    await inv('write_text', { path: pj(root, ...SCRIPT_REL), text: await bundledScript() });
    toast(t('script.done'));
  } catch (e) { toast(t('fail.script', e), true); }
  renderScript();
}

function onNewBuilds(fresh) {
  const b = fresh[fresh.length - 1];
  const name = gameName(b.projectPath);
  const what = b.result === 'Success' ? A.fmtBytes(b.completeSize) : t('failedWord');
  toast(t('newBuild', b.platform, name, what));
  inv('set_tray_tooltip', { text: t('tray.last', name, b.platform, what) }).catch(() => {});
  $('watch').classList.remove('pulse'); void $('watch').offsetWidth; $('watch').classList.add('pulse');
  selectBuild(b.id);
}

/** `title` is a function, so the text can be written again when the language changes. */
function setWatch(state, title) {
  S.watch.shown = [state, title];
  $('watch').classList.toggle('on', state === 'on');
  $('watch').classList.toggle('off', state === 'off');
  $('watchText').textContent = t(state === 'on' ? 'watch.on' : 'watch.off');
  $('watch').title = title();
}

// ---------------- selection & analysis ----------------
async function selectBuild(id) {
  const b = await loadBuild(id);
  if (!b) { toast(t('buildMissing'), true); return; }
  if (S.build && R.projectKey(S.build.projectPath) !== R.projectKey(b.projectPath)) S.baseId = null;
  S.build = b;
  S.project = R.projectKey(b.projectPath);
  S.mapPath = []; S.selPath = null; S.hover = null; S.treeSel = null;
  S.an = analyze(b, await resolveBase(b));
  S.expanded = defaultExpanded(S.an.tree);
  if (!b.assets.length && b.result !== 'Success' && b.errors.length) S.tab = 'errors';
  else if (S.tab === 'errors' && !b.errors.length) S.tab = 'assets';
  renderAll();
  scanProject(b, S.an, ++S.token);
}

function analyze(build, base = null) {
  const assets = A.classify(build.assets);
  const b = { ...build, assets };
  const an = {
    build: b, assets,
    textures: build.kind === 'assetbundles' ? [] : A.analyzeTextures(assets, build.platform),   // a whole bundle is not a texture
    duplicates: isBundles(build) ? A.duplicatesBySource(assets) : A.duplicateCandidates(assets),
    scan: { state: 'idle' },
    base: null, diff: null, diffSum: null, newer: true,
  };
  if (base && base.assets.length && b.assets.length) {
    an.base = { ...base, assets: A.classify(base.assets) };
    const [older, newer] = C.chronological(an.base, b);
    an.newer = newer === b;              // changes always read older → newer (D-022)
    an.older = older; an.later = newer;
    const raw = C.diffAssets(older, newer);
    an.diff = C.orientDiff(raw, an.newer);
    an.diffSum = C.diffSummary(older, newer, raw);
    an.rawDiff = raw;
    an.stepDiff = C.orientDiff(C.diffSteps(older, newer), an.newer);
  }
  an.tree = makeTree(an);
  return an;
}

/** Build to compare with, from the "Compare with" choice. Only successful builds of the same game. */
async function resolveBase(build) {
  const mode = S.settings.compare;
  if (mode === 'off' || build.result !== 'Success') return null;
  const key = R.projectKey(build.projectPath);
  const ok = (x) => x && x.project === key && x.id !== build.id && x.result === 'Success' && sameKind(x, build);
  let pick = null;
  if (mode === 'pick') pick = S.index.builds.find((x) => x.id === S.baseId && ok(x));
  if (!pick) {   // 'previous', or the picked build is gone: the newest older successful build
    const older = S.index.builds.filter((x) => ok(x) && (x.time || 0) < (build.time || 0));
    pick = older[0] || null;
  }
  return pick ? loadBuild(pick.id) : null;
}

/** Tree for the views: type filter applied; "Not itemized" when enabled or picked in the filter.
 *  When comparing, the tree is built from the diff (removed files included, size 0) and annotated. */
function makeTree(an) {
  const k = S.kinds;
  const withUnlisted = k.size ? k.has('unlisted') : S.settings.showUnlisted;
  const tree = A.buildTree(A.filterByKinds(an.diff || an.assets, k), S.settings.groupBy, withUnlisted ? A.unlistedBytes(an.build) : 0, nodeName);
  if (!an.diff) return tree;
  const u = tree.children.find((c) => c.kind === 'unlisted' && !c.asset);
  if (u) { u.other = A.unlistedBytes(an.base); u.delta = an.newer ? u.size - u.other : u.other - u.size; }
  C.annotateTree(tree, { byChange: S.settings.cmpSort === 'change' });
  return S.onlyChanged ? C.onlyChanges(tree) || { name: 'Build', size: 0, other: 0, delta: 0, children: [] } : tree;
}

/** Open the biggest folder chain two levels deep, so the tree view starts somewhere useful. */
function defaultExpanded(tree) {
  const set = new Set();
  let n = tree, key = '';
  for (let i = 0; i < 2; i++) {
    const c = n.children?.find((x) => x.children);
    if (!c) break;
    key = key ? `${key}/${c.name}` : c.name;
    set.add(key); n = c;
  }
  return set;
}

function rebuildTree() {
  if (!S.an) return;
  S.an.tree = makeTree(S.an);
  S.mapPath = []; S.hover = null;
  renderMap(); renderCrumbs();
}

/** Type filter: click = only this type (again = all), Ctrl+click = add/remove. */
function toggleKind(kind, multi) {
  const k = S.kinds;
  if (multi) { if (k.has(kind)) k.delete(kind); else k.add(kind); }
  else if (k.size === 1 && k.has(kind)) k.clear();
  else { k.clear(); k.add(kind); }
  rebuildTree(); renderSide(); renderTable();
}

async function projectRoot(build) {
  const key = R.projectKey(build.projectPath);
  for (const p of [S.settings.roots[key], build.projectPath]) {
    if (p && (await inv('dir_exists', { path: p }))) return p;
  }
  return null;
}

/** Read .meta files, image headers and hashes from the project to refine the checks. */
async function scanProject(build, an, token) {
  if (isBundles(build)) { an.scan = { state: 'bundles' }; renderSide(); return; }   // bundle paths aren't project files
  const root = await projectRoot(build);
  if (token !== S.token) return;
  if (!root) { an.scan = { state: 'none' }; renderSide(); return; }
  an.scan = { state: 'busy', root };
  renderSide();
  try {
    // Package files are in Library/PackageCache unless the package is embedded in Packages/ (M-011).
    const [emb, cache] = await Promise.all([inv('list_dir', { path: pj(root, 'Packages') }), inv('list_dir', { path: pj(root, 'Library', 'PackageCache') })]);
    const resolve = A.packageResolver(emb.filter((d) => d.dir).map((d) => d.name), cache.filter((d) => d.dir).map((d) => d.name));
    const disk = new Map();
    for (const a of an.assets) if (A.isProjectFile(a.path)) { const r = resolve(a.path); if (r) disk.set(a.path, r); }
    const files = an.assets.filter((a) => disk.has(a.path));
    const unresolved = an.assets.filter((a) => A.isProjectFile(a.path)).length - files.length;
    const tex = files.filter((a) => a.kind === 'texture');
    const [metas, heads, stats] = await Promise.all([
      inv('read_texts', { root, paths: tex.map((a) => disk.get(a.path) + '.meta') }),
      inv('read_heads', { root, paths: tex.map((a) => disk.get(a.path)), sizes: tex.map((a) => A.headBytes(A.extOf(a.path))) }),
      inv('project_stats', { root, paths: files.map((a) => disk.get(a.path)) }),
    ]);
    if (token !== S.token) return;
    const info = new Map();
    const dv = new DataView(heads);
    let off = 0;
    tex.forEach((a, i) => {
      const len = dv.getUint32(off, true); off += 4;
      let dims = null;
      if (len !== 0xffffffff) { dims = A.imageSize(new Uint8Array(heads, off, len), A.extOf(a.path)); off += len; }
      info.set(a.path, { meta: A.parseTextureMeta(metas[i]), dims });
    });
    const statMap = new Map(files.map((a, i) => [a.path, stats[i]]));
    const toHash = A.pathsToHash(statMap);
    const hashes = toHash.length ? await inv('hash_files', { root, paths: toHash.map((p) => disk.get(p)) }) : [];
    if (token !== S.token) return;
    const hashMap = new Map();
    toHash.forEach((p, i) => { if (hashes[i]) hashMap.set(p, hashes[i]); });
    an.textures = A.analyzeTextures(an.assets, build.platform, info);
    an.duplicates = A.duplicatesByHash(an.assets, hashMap);
    const found = stats.filter(Boolean).length;
    an.scan = { state: 'done', root, found, total: files.length, unresolved };
  } catch (e) {
    if (token !== S.token) return;
    an.scan = { state: 'error', root, error: String(e) };
  }
  renderSide(); renderMap(); renderTable();
}

// ---------------- rendering ----------------
function renderAll() { renderSelectors(); renderSide(); renderCrumbs(); renderMap(); renderTable(); renderStatus(); }

/** Addressables / AssetBundles build (bundle contents), not a player build. */
function isBundles(b) { return !!b && !!BR.BUNDLE_KINDS[b.kind]; }
function sameKind(a, b) { return (a.kind || 'player') === (b.kind || 'player'); }

function buildLabel(b) {
  const d = b.time ? new Date(b.time).toLocaleString(t('locale'), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : t('noDate');
  const kind = BR.BUNDLE_KINDS[b.kind];
  return `${d} · ${kind ? (b.kind === 'addressables' ? `${kind} ${b.platform}` : kind) : b.platform} · ${b.result === 'Success' ? A.fmtBytes(b.completeSize) : '✕ ' + resultText(b.result)}`;
}

function renderSelectors() {
  const projects = H.projects(S.index);
  const sp = $('selProject'), sb = $('selBuild');
  sp.innerHTML = projects.map((p) => `<option value="${esc(p.key)}">${esc(p.key === 'unknown' ? t('unknownGame') : p.name)} (${p.count})</option>`).join('') || `<option>${esc(t('noGames'))}</option>`;
  sp.disabled = !projects.length;
  if (S.project) sp.value = S.project;
  const builds = S.index.builds.filter((b) => b.project === S.project);
  sb.innerHTML = builds.map((b) => `<option value="${esc(b.id)}">${esc(buildLabel(b))}</option>`).join('') || `<option>${esc(t('noBuilds'))}</option>`;
  sb.disabled = !builds.length;
  if (S.build) sb.value = S.build.id;
  renderBaseSelect();
  $('btnExport').disabled = !S.build;
  $('btnDelBuild').disabled = !S.build;
  $('btnProject').disabled = !S.build;
}

function renderBaseSelect() {
  const sel = $('selBase'), b = S.build;
  const others = b ? S.index.builds.filter((x) => x.project === S.project && x.id !== b.id && x.result === 'Success' && sameKind(x, b)) : [];
  sel.disabled = !b || b.result !== 'Success' || !others.length;
  const base = S.an?.base;
  sel.innerHTML = `<option value="off">${esc(t('noComparison'))}</option><option value="previous">${esc(t('previousBuild'))}</option>`
    + others.map((x) => `<option value="id:${esc(x.id)}">${esc(buildLabel(x))}</option>`).join('');
  sel.value = S.settings.compare === 'pick' && base ? `id:${base.id}` : S.settings.compare === 'previous' ? 'previous' : 'off';
  sel.title = base ? t('comparingWith', buildLabel(H.summarize(base))) : t('baseTip');
  $('cmpTools').hidden = !base || S.settings.view !== 'tree';
  for (const x of document.querySelectorAll('#cmpSort button')) x.classList.toggle('on', x.dataset.s === S.settings.cmpSort);
}

/** "▲ 2.1 MB" (grew, older → newer) / "▼ 2.1 MB" (shrank). */
function signed(n, fmt = A.fmtBytes) { return n === 0 ? '0' : `${n > 0 ? '▲' : '▼'} ${fmt(Math.abs(n))}`; }
function deltaHTML(n, status, fmt) {
  if (status === 'added') return `<span class="d-new" title="${esc(t('delta.newTip'))}">${esc(t('delta.new'))}</span>`;
  if (status === 'removed') return `<span class="d-gone" title="${esc(t('delta.goneTip'))}">${esc(t('delta.gone'))}</span>`;
  if (!n) return '<span class="d-same">–</span>';
  return `<span class="${n > 0 ? 'd-up' : 'd-down'}" title="${esc(t(n > 0 ? 'delta.grewTip' : 'delta.shrankTip'))}">${signed(n, fmt)}</span>`;
}
function shortDate(b) {
  return b.time ? new Date(b.time).toLocaleString(t('locale'), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).replace(',', '') : t('noDate');
}
/** Column labels while comparing: dates of the two builds, older first. */
function cmpLabels() {
  const an = S.an;
  return { size: shortDate(S.build), other: shortDate(an.base), olderKey: an.newer ? 'other' : 'size' };
}

function renderCompare() {
  const an = S.an, card = $('cmpCard');
  card.hidden = !an?.diffSum;
  if (card.hidden) return;
  const d = an.diffSum;
  card.classList.toggle('on', S.onlyChanged);
  $('cmpTitle').dataset.on = t('cmp.onlyTag');
  card.title = t(S.onlyChanged ? 'cmp.showAll' : 'cmp.showOnly');
  $('cmpWith').textContent = buildLabel(H.summarize(an.base));
  const pct = d.before ? ` (${d.delta >= 0 ? '+' : '−'}${Math.abs((100 * d.delta) / d.before).toFixed(1)}%)` : '';
  $('cmpTotal').innerHTML = d.delta
    ? `<span class="${d.delta > 0 ? 'd-up' : 'd-down'}">${esc(t(d.delta > 0 ? 'cmp.grew' : 'cmp.shrank', A.fmtBytes(Math.abs(d.delta))))}</span><span class="hint">${pct}</span>`
    : `<span class="d-same">${esc(t('cmp.same'))}</span>`;
  $('cmpSpan').textContent = t('cmp.span', shortDate(an.older), shortDate(an.later)) + (an.newer ? '' : t('cmp.viewingOlder'));
  const o = an.older, l = an.later;
  const dt = o.durationMs != null && l.durationMs != null ? l.durationMs - o.durationMs : null;
  $('cmpTime').innerHTML = dt == null ? '' : `${esc(t('buildTime'))} ${deltaHTML(dt, null, A.fmtDuration)} <span class="hint">${esc(A.fmtDuration(o.durationMs))} → ${esc(A.fmtDuration(l.durationMs))}</span>`;
  const mixed = !!an.base.report !== !!S.build.report;
  $('cmpSrc').hidden = !mixed;
  $('cmpCounts').textContent = t('cmp.counts', d.added, d.removed, d.grown, d.shrunk);
  const kinds = Object.entries(d.byKind).filter(([, v]) => v.delta).sort((x, y) => Math.abs(y[1].delta) - Math.abs(x[1].delta)).slice(0, 5);
  $('cmpKinds').classList.toggle('filtered', S.kinds.size > 0);
  $('cmpKinds').innerHTML = kinds.map(([k, v]) => `<div class="bar${S.kinds.has(k) ? ' on' : ''}" data-k="${esc(k)}"><span class="lab"><i class="sw" style="background:${KIND_COLORS[k]}"></i>${esc(kindName(k))}</span><span class="val">${deltaHTML(v.delta)}</span></div>`).join('')
    || `<span class="hint">${esc(t('cmp.noKinds'))}</span>`;
}

/** Click on "Compared with": only changes on / off (tree and table). A type row also filters by type. */
function setOnlyChanged(on) {
  S.onlyChanged = on;
  $('onlyChanged').checked = on;
  rebuildTree(); renderSide(); renderTable();
}

function renderSide() {
  const b = S.build, an = S.an;
  $('sideEmpty').hidden = !!b; $('sideBody').hidden = !b;
  renderCompare();
  if (!b) return;
  const ok = b.result === 'Success';
  $('sumSize').textContent = ok ? A.fmtBytes(b.completeSize) : t('buildFailed');
  $('sumPlatform').textContent = isBundles(b) ? (b.kind === 'addressables' ? `Addressables · ${b.platform}` : 'AssetBundles') : b.platform;
  $('sumResult').textContent = resultText(b.result);
  $('sumResult').className = 'badge ' + (ok ? 'ok' : 'fail');
  const date = b.time ? new Date(b.time).toLocaleString(t('locale'), { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : t('dateUnknown');
  $('sumMeta').innerHTML = isBundles(b)
    ? `${esc(date)}<br>${esc(t('bundlesOnDisk', b.bundles.length, A.fmtBytes(b.outputSize)))}`
      + (b.kind === 'addressables' ? ` · ${esc(t('groups', new Set(b.bundles.map((x) => x.group)).size))}` : '')
      + `<br><span class="hint">${esc(t(b.kind === 'addressables' ? 'sizesAddressables' : 'sizesBundles'))}</span>`
    : `${esc(date)}<br>${esc(t('took', b.editorVersion || '?', A.fmtDuration(b.durationMs)))}`;
  renderScript();

  // by type
  const kinds = A.sizeByKind(an.build);
  const total = b.completeSize || Object.values(kinds).reduce((s, v) => s + v, 0);
  const max = Math.max(1, ...Object.values(kinds));
  const filtered = S.kinds.size > 0;
  $('userShare').textContent = filtered ? '' : b.totalUser ? t('yourAssets', A.fmtBytes(b.totalUser)) : '';
  $('kindClear').hidden = !filtered;
  $('kindBars').classList.toggle('filtered', filtered);
  $('kindBars').innerHTML = A.KINDS.filter(([k]) => kinds[k]).sort((x, y) => kinds[y[0]] - kinds[x[0]]).map(([k]) => `
    <div class="bar${S.kinds.has(k) ? ' on' : ''}" data-kind="${k}" title="${esc(t('kindBarTip', kindName(k), A.fmtBytes(kinds[k]), A.fmtPct(kinds[k], total)))}">
      <span class="lab"><i class="sw" style="background:${KIND_COLORS[k]}"></i>${esc(kindName(k))}</span>
      <span class="val">${A.fmtBytes(kinds[k])} · ${A.fmtPct(kinds[k], total)}</span>
      <span class="track"><span class="fill" style="width:${(100 * kinds[k]) / max}%;background:${KIND_COLORS[k]}"></span></span>
    </div>`).join('') || `<span class="hint">${esc(t(isBundles(S.build) ? 'noBundlesHere' : 'noSizeReport'))}</span>`;

  // checks
  const flagged = an.textures.filter((t) => t.flagged);
  const fBytes = flagged.reduce((s, t) => s + t.asset.size, 0);
  $('chkTexN').textContent = flagged.length ? `${flagged.length} · ${A.fmtBytes(fBytes)}` : t('none');
  $('chkTexS').textContent = t(flagged.length ? 'heavyFound' : 'heavyNone');
  const wasted = an.duplicates.reduce((s, d) => s + d.wasted, 0);
  $('chkDupN').textContent = an.duplicates.length ? `${an.duplicates.length} · ${t('wasted', A.fmtBytes(wasted))}` : t('none');
  $('chkDupS').textContent = t(!an.duplicates.length ? 'dupNone' : an.duplicates[0].confirmed ? 'dupIdentical' : 'dupMaybe');
  $('chkErrors').hidden = !b.errors.length;
  $('chkErrN').textContent = b.errors.length;
  const sc = an.scan;
  $('scanState').textContent = ['busy', 'done', 'none', 'error'].includes(sc.state) ? t(`scan.${sc.state}`) : '';

  // steps
  const steps = (b.steps || []).filter((s) => s.ms > 0).sort((x, y) => y.ms - x.ms);
  const smax = Math.max(1, ...steps.map((s) => s.ms));
  $('stepsTotal').textContent = A.fmtDuration(b.durationMs);
  $('stepBars').innerHTML = steps.slice(0, 6).map((s) => `
    <div class="bar"><span class="lab">${esc(s.name)}</span><span class="val">${A.fmtDuration(s.ms)}</span>
    <span class="track"><span class="fill" style="width:${(100 * s.ms) / smax}%;background:var(--accent2)"></span></span></div>`).join('') || `<span class="hint">${esc(t('noSteps'))}</span>`;

  // project
  const root = sc.root || S.settings.roots[S.project] || b.projectPath;
  $('projPath').innerHTML = sc.state === 'bundles'
    ? `${esc(b.folder || root || '')}<br><span class="hint">${esc(t(b.kind === 'addressables' ? 'dupBundles' : 'noProjectChecks'))}</span>`
    : sc.state === 'none'
    ? `<span class="warn">${esc(t('folderMissing'))}</span> ${esc(b.projectPath || t('unknown'))}<br><span class="hint">${esc(t('folderHint'))}</span>`
    : sc.state === 'error' ? `${esc(root)}<br><span class="warn">${esc(sc.error)}</span>`
    : `${esc(root || '')}${sc.state === 'done' && sc.found < sc.total ? `<br><span class="hint">${esc(t('filesGone', sc.total - sc.found))}</span>` : ''}`
      + (sc.state === 'done' && sc.unresolved ? `<br><span class="hint">${esc(t('filesPackages', sc.unresolved))}</span>` : '');
}

function renderStatus() {
  const n = H.projects(S.index).length;
  $('status2').textContent = t('historyCount', n, S.index.builds.length);
}

// ---------------- treemap ----------------
function currentNode() {
  if (!S.an) return null;
  const path = A.nodePath(S.an.tree, S.mapPath);
  S.mapPath = S.mapPath.slice(0, path.length - 1);
  return path[path.length - 1];
}

function renderCrumbs() {
  const c = $('crumbs');
  for (const x of document.querySelectorAll('#viewSeg button')) x.classList.toggle('on', x.dataset.v === S.settings.view);
  if (!S.an) { c.innerHTML = ''; $('legend').innerHTML = ''; return; }
  const nodes = S.settings.view === 'tree' ? [] : A.nodePath(S.an.tree, S.mapPath);
  c.innerHTML = nodes.map((n, i) => `${i ? '<span class="sep">›</span>' : ''}<button data-depth="${i}" title="${esc(A.fmtBytes(n.size))}">${esc(i ? n.name : t('build'))}</button>`).join('');
  $('legend').innerHTML = A.KINDS.filter(([k]) => S.an.tree.children.some(function has(n) { return n.kind === k || n.children?.some(has); }))
    .slice(0, 8).map(([k]) => `<span><i class="sw" style="background:${KIND_COLORS[k]}"></i>${esc(kindName(k))}</span>`).join('');
}

function renderMap() {
  const cv = $('mapCanvas'), box = $('map');
  const dpr = window.devicePixelRatio || 1;
  const w = box.clientWidth, h = box.clientHeight;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  S.cells = [];
  const isTree = S.settings.view === 'tree';
  $('treeView').hidden = !isTree || !S.an || !S.an.tree.children.length;
  cv.hidden = isTree;
  const empty = $('mapEmpty');
  const message = (id) => `<h2>${esc(t(`empty.${id}`))}</h2><p>${esc(t(`empty.${id}Text`))}</p>`;
  if (!S.build) {
    empty.hidden = false;
    empty.innerHTML = message('none') + `<p class="hint">${esc(t('empty.noneHint'))}</p>`;
    return;
  }
  if (!S.an.assets.length) {
    empty.hidden = false;
    empty.innerHTML = message(isBundles(S.build) ? 'bundles' : S.build.result === 'Success' ? 'report' : 'failed');
    return;
  }
  if (!S.an.tree.children.length) {
    empty.hidden = false;
    empty.innerHTML = message('kind');
    return;
  }
  empty.hidden = true;
  if (S.settings.view === 'tree') return renderTreeView();
  if (S.settings.view === 'sunburst') return drawSunburst(g, w, h);
  drawTreemap(g, w, h);
}

function drawTreemap(g, w, h) {
  const node = currentNode();
  const flags = assetFlags(S.an);
  S.cells = layoutTree(node, { x: 0, y: 0, w, h }, { depth: 4, header: 18, pad: 2, minSide: 22 });
  g.textBaseline = 'middle';
  for (const c of S.cells) {
    if (c.w < 0.6 || c.h < 0.6) continue;
    const x = c.x, y = c.y, cw = Math.max(0, c.w - 1), ch = Math.max(0, c.h - 1);
    if (c.expanded) {
      g.fillStyle = [UI.well, UI.panel2, UI.chip][Math.min(2, c.depth - 1)];
      g.fillRect(x, y, cw, ch);
      g.fillStyle = UI.text;
      g.font = '600 11.5px "Segoe UI", system-ui, sans-serif';
      label(g, `${c.node.name}`, A.fmtBytes(c.node.size), x + 5, y + 9, cw - 10);
    } else {
      const col = KIND_COLORS[c.node.kind] || KIND_COLORS.other;
      const grad = g.createLinearGradient(x, y, x + cw, y + ch);
      grad.addColorStop(0, shade(col, 0.18)); grad.addColorStop(1, shade(col, -0.22));
      g.fillStyle = grad;
      g.fillRect(x, y, cw, ch);
      if (c.node.asset && flags.has(c.node.asset.path) && cw > 6 && ch > 6) {
        g.strokeStyle = 'rgba(255,184,107,.95)'; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, cw - 2, ch - 2);
      }
      if (cw > 46 && ch > 18) {
        g.fillStyle = 'rgba(255,255,255,.92)';
        g.font = '11.5px "Segoe UI", system-ui, sans-serif';
        label(g, c.node.name, ch > 34 ? null : A.fmtBytes(c.node.size), x + 5, y + 10, cw - 10);
        if (ch > 34) { g.fillStyle = 'rgba(255,255,255,.65)'; g.fillText(clipText(g, A.fmtBytes(c.node.size), cw - 10), x + 5, y + 25); }
      }
    }
    g.strokeStyle = UI['map-bg']; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, cw, ch);
  }
  const mark = (c, color) => { g.strokeStyle = color; g.lineWidth = 2; g.strokeRect(c.x + 1, c.y + 1, Math.max(0, c.w - 3), Math.max(0, c.h - 3)); };
  if (S.selPath) { const c = S.cells.find((k) => k.node.asset?.path === S.selPath); if (c) mark(c, '#ffffff'); }
  if (S.hover) mark(S.hover, 'rgba(255,255,255,.75)');
}

// ---------------- sunburst ----------------
const SUN_LIST_W = 300;
function sunburstGeom(w, h) {
  const R = Math.max(40, Math.min(w, h) / 2 - 8);
  const r0 = R * 0.22;
  const depth = Math.max(1, ...S.cells.map((c) => c.depth));
  const list = w >= 2 * R + SUN_LIST_W + 60;      // room for the list of the first ring on the right
  const cx = list ? Math.max(R + 20, (w - SUN_LIST_W) / 2) : w / 2;
  return { cx, cy: h / 2, R, r0, ring: (R - r0) / depth, list, lx: cx + R + 40 };
}

/** The list next to the sunburst: biggest items of the first ring. Returns [{c, y}] rows. */
function sunburstList(h) {
  const rows = S.cells.filter((c) => c.depth === 1).slice(0, Math.max(1, Math.floor((h - 40) / 22)));
  const top = Math.max(12, h / 2 - (rows.length * 22) / 2);
  return rows.map((c, i) => ({ c, y: top + i * 22 }));
}

function drawSunburst(g, w, h) {
  const node = currentNode();
  S.cells = sunburstLayout(node, { depth: 5, minAngle: 0.003 });
  const { cx, cy, r0, ring } = sunburstGeom(w, h);
  const flags = assetFlags(S.an);
  const arcPath = (c, inset = 0) => {
    const ri = r0 + (c.depth - 1) * ring + inset, ro = r0 + c.depth * ring - inset;
    g.beginPath(); g.arc(cx, cy, ro, c.a0, c.a1); g.arc(cx, cy, ri, c.a1, c.a0, true); g.closePath();
  };
  const sib = new Map();   // alternate lightness between neighbours so same-kind slices stay apart
  for (const c of S.cells) {
    const col = KIND_COLORS[c.node.kind] || KIND_COLORS.other;
    const k = sib.get(c.depth) || 0; sib.set(c.depth, k + 1);
    arcPath(c);
    g.fillStyle = shade(col, (c.node.children ? -0.3 + 0.08 * Math.min(3, c.depth - 1) : 0.04 * (c.depth - 1)) + (k % 2 ? 0.1 : -0.04));
    g.fill();
    g.strokeStyle = UI['map-bg']; g.lineWidth = 1; g.stroke();
    if (c.node.asset && flags.has(c.node.asset.path) && (c.a1 - c.a0) * (r0 + c.depth * ring) > 6) {
      arcPath(c, 1.5); g.strokeStyle = 'rgba(255,184,107,.95)'; g.lineWidth = 2; g.stroke();
    }
  }
  // Labels along the radius, where they fit.
  g.textBaseline = 'middle';
  g.font = '10.5px "Segoe UI", system-ui, sans-serif';
  for (const c of S.cells) {
    const mid = (c.a0 + c.a1) / 2, rm = r0 + (c.depth - 0.5) * ring;
    if ((c.a1 - c.a0) * rm < 13 || ring < 22) continue;
    const txt = clipText(g, c.node.name, ring - 10);
    if (txt.length < Math.min(7, c.node.name.length)) continue;   // a label cut to "Te…" helps nobody
    g.save();
    g.translate(cx + Math.cos(mid) * rm, cy + Math.sin(mid) * rm);
    const flip = mid > Math.PI / 2 && mid < (3 * Math.PI) / 2;
    g.rotate(flip ? mid + Math.PI : mid);
    g.textAlign = 'center';
    g.fillStyle = 'rgba(255,255,255,.9)';
    g.fillText(txt, 0, 0);
    g.restore();
  }
  // Center: the folder being shown.
  g.beginPath(); g.arc(cx, cy, r0 - 2, 0, Math.PI * 2);
  g.fillStyle = S.hover === 'center' && S.mapPath.length ? UI.chip : UI.well; g.fill();
  g.textAlign = 'center'; g.fillStyle = UI.text;
  g.font = '600 13px "Segoe UI", system-ui, sans-serif';
  g.fillText(clipText(g, S.mapPath.length ? node.name : t('build'), r0 * 1.7), cx, cy - 9);
  g.font = '12px "Segoe UI", system-ui, sans-serif'; g.fillStyle = UI.dim;
  g.fillText(A.fmtBytes(node.size), cx, cy + 9);
  if (S.mapPath.length) { g.fillStyle = UI.faint; g.font = '11px "Segoe UI", system-ui, sans-serif'; g.fillText(t('clickBack'), cx, cy + 26); }
  g.textAlign = 'left';
  const geo = sunburstGeom(w, h);
  if (geo.list) {
    const total = node.size || 1;
    for (const { c, y } of sunburstList(h)) {
      const hov = !!S.hover?.trail && S.hover.trail.join('/') === c.trail.join('/');
      if (hov) { g.fillStyle = UI.panel2; g.fillRect(geo.lx - 8, y - 11, SUN_LIST_W, 22); }
      g.fillStyle = KIND_COLORS[c.node.kind] || KIND_COLORS.other; g.fillRect(geo.lx, y - 5, 10, 10);
      g.font = '12px "Segoe UI", system-ui, sans-serif'; g.fillStyle = hov ? '#ffffff' : UI.text;
      g.fillText(clipText(g, c.node.name, SUN_LIST_W - 130), geo.lx + 18, y);
      g.textAlign = 'right'; g.fillStyle = UI.dim;
      g.fillText(`${A.fmtBytes(c.node.size)} · ${A.fmtPct(c.node.size, total)}`, geo.lx + SUN_LIST_W - 16, y);
      g.textAlign = 'left';
    }
  }
  const mark = (c, color) => { if (!c || c === 'center') return; arcPath(c, 1); g.strokeStyle = color; g.lineWidth = 2; g.stroke(); };
  if (S.selPath) mark(S.cells.find((k) => k.node.asset?.path === S.selPath), '#ffffff');
  mark(S.hover, 'rgba(255,255,255,.8)');
}

// ---------------- tree view (WizTree-like) ----------------
const TV_H = 26;
function renderTreeView() {
  applyTreeCols();
  S.treeRows = A.flattenTree(S.an.tree, S.expanded);
  if (S.treeSel && !S.treeRows.some((r) => r.key === S.treeSel)) S.treeSel = null;
  $('tvSize').style.height = `${S.treeRows.length * TV_H}px`;
  drawTreeRows();
}

function drawTreeRows() {
  if ($('treeView').hidden || !S.an) return;
  const body = $('tvBody');
  const first = Math.max(0, Math.floor(body.scrollTop / TV_H) - 5);
  const last = Math.min(S.treeRows.length, first + Math.ceil(body.clientHeight / TV_H) + 12);
  const total = S.build.completeSize || S.an.tree.size;
  const flags = assetFlags(S.an);
  const an = S.an, cmp = !!an.diff;
  const cell = (v, cur) => `<span class="n${cur ? ' cur' : ''}">${v ? A.fmtBytes(v) : '–'}</span>`;
  let html = '';
  for (let i = first; i < last; i++) {
    const r = S.treeRows[i], n = r.node;
    const share = r.parent.size ? n.size / r.parent.size : 0;
    const col = KIND_COLORS[n.kind] || KIND_COLORS.other;
    const f = n.asset && flags.get(n.asset.path);
    const sel = r.key === S.treeSel || (n.asset && n.asset.path === S.selPath);
    const gone = cmp && !n.size && n.other > 0;   // not in the build being viewed
    html += `<div class="tv-row${r.open ? ' open' : ''}${sel ? ' sel' : ''}${gone ? ' gone' : ''}" data-i="${i}">`
      + `<span class="tv-name" style="padding-left:${r.depth * 18}px"><i class="tv-tw${n.children ? ' has' : ''}"></i>`
      + `<i class="sw" style="background:${col}"></i><span class="nm" title="${esc(n.asset ? assetTitle(n.asset) : r.key)}">${esc(n.name)}</span>`
      + (f ? `<span class="flag" title="${esc(flagText(f))}">● ${esc(t(`flag.${f[0]}`))}</span>` : '') + '</span>'
      + `<span class="tv-bar"><i style="width:${(100 * share).toFixed(2)}%;background:${col}"></i><b>${(100 * share).toFixed(1)}%</b></span>`
      + (cmp ? (an.newer ? cell(n.other) + cell(n.size, 1) : cell(n.size, 1) + cell(n.other)) + `<span class="n">${deltaHTML(n.delta, n.asset?.status)}</span>`
        : `<span class="n">${A.fmtBytes(n.size)}</span>`)
      + `<span class="n">${n.children ? A.countFiles(n).toLocaleString(t('locale')) : ''}</span>`
      + `<span class="n">${A.fmtPct(n.size, total)}</span></div>`;
  }
  $('tvRows').style.top = `${first * TV_H}px`;
  $('tvRows').innerHTML = html;
}

function toggleTreeRow(r, open = !r.open) {
  if (!r.node.children) return;
  if (open) S.expanded.add(r.key); else S.expanded.delete(r.key);
  renderTreeView();
}

function scrollTreeTo(i) {
  const body = $('tvBody');
  const y = i * TV_H;
  if (y < body.scrollTop) body.scrollTop = y;
  else if (y + TV_H > body.scrollTop + body.clientHeight) body.scrollTop = y + TV_H - body.clientHeight;
}

/** Keyboard in the tree view: arrows move / open / close, Enter or Space toggles. */
function treeKey(e) {
  const rows = S.treeRows;
  if (!rows.length) return;
  const i = rows.findIndex((r) => r.key === S.treeSel);
  const r = rows[i];
  const go = (j) => { j = Math.max(0, Math.min(rows.length - 1, j)); S.treeSel = rows[j].key; scrollTreeTo(j); pickTreeRow(rows[j]); drawTreeRows(); };
  const page = Math.max(1, Math.floor($('tvBody').clientHeight / TV_H) - 1);
  switch (e.key) {
    case 'ArrowDown': go(i + 1); break;
    case 'ArrowUp': go(i < 0 ? 0 : i - 1); break;
    case 'PageDown': go(i + page); break;
    case 'PageUp': go(i - page); break;
    case 'Home': go(0); break;
    case 'End': go(rows.length - 1); break;
    case 'ArrowRight':
      if (!r) go(0);
      else if (r.node.children && !r.open) toggleTreeRow(r, true);
      else if (r.open) go(i + 1);
      break;
    case 'ArrowLeft':
      if (!r) break;
      if (r.open) toggleTreeRow(r, false);
      else { const p = r.key.lastIndexOf('/'); if (p > 0) go(rows.findIndex((x) => x.key === r.key.slice(0, p))); }
      break;
    case 'Enter': case ' ': if (r) toggleTreeRow(r); break;
    default: return;
  }
  e.preventDefault();
}

/** A file picked in the tree view is also selected in the table. */
function pickTreeRow(r) {
  if (!r.node.asset) return;
  S.selPath = r.node.asset.path;
  if (S.tab === 'assets') {
    const i = S.rows.findIndex((x) => x.path === S.selPath);
    const b = $('tbody');
    if (i >= 0 && (i * ROW_H < b.scrollTop || i * ROW_H > b.scrollTop + b.clientHeight - ROW_H)) b.scrollTop = Math.max(0, i * ROW_H - b.clientHeight / 2);
  }
  drawRows();
}

function label(g, name, extra, x, y, max) {
  if (max < 10) return;
  const s = extra ? `${name}  ·  ${extra}` : name;
  g.fillText(clipText(g, g.measureText(s).width <= max ? s : name, max), x, y);
}
function clipText(g, s, max) {
  if (g.measureText(s).width <= max) return s;
  let lo = 0, hi = s.length;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (g.measureText(s.slice(0, mid) + '…').width <= max) lo = mid; else hi = mid - 1; }
  return lo ? s.slice(0, lo) + '…' : '';
}
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function cellAt(ev) {
  const r = $('mapCanvas').getBoundingClientRect();
  const x = ev.clientX - r.left, y = ev.clientY - r.top;
  if (S.settings.view === 'sunburst') {
    const geo = sunburstGeom(r.width, r.height);
    if (geo.list && x >= geo.lx - 8) {
      const row = sunburstList(r.height).find((it) => Math.abs(it.y - y) <= 11 && x <= geo.lx + SUN_LIST_W);
      return row ? row.c : null;
    }
    return sunburstHit(S.cells, x - geo.cx, y - geo.cy, geo.r0, geo.ring);
  }
  return hitTest(S.cells, x, y);
}

function showTip(ev, c) {
  const tip = $('tip');
  if (!c || c === 'center') { tip.hidden = true; return; }
  const n = c.node, total = S.build.completeSize || S.an.tree.size;
  const path = n.asset ? n.asset.path : [...S.mapPath, ...c.trail].join('/');
  const flags = n.asset ? assetFlags(S.an).get(n.asset.path) : null;
  const tex = n.asset && n.kind === 'texture' ? S.an.textures.find((x) => x.asset.path === n.asset.path) : null;
  tip.innerHTML = `<b>${esc(path)}</b><span class="dim">${esc(t('ofBuild', A.fmtBytes(n.size), A.fmtPct(n.size, total)))} · ${esc(n.children ? t('fileCount', countLeaves(n)) : kindName(n.kind))}</span>`
    + (tex && tex.w ? `<br><span class="dim">${tex.w}×${tex.h}${tex.format != null ? ' · ' + esc(A.formatName(tex.format, tex.compression)) : ''}</span>` : '')
    + (flags ? `<br><span class="flag">${esc(flagText(flags))}</span>` : '')
    + (n.children ? `<br><span class="dim">${esc(t('zoomTip'))}</span>` : '');
  tip.hidden = false;
  const box = $('map').getBoundingClientRect();
  let x = ev.clientX - box.left + 14, y = ev.clientY - box.top + 14;
  if (x + tip.offsetWidth > box.width - 6) x = ev.clientX - box.left - tip.offsetWidth - 10;
  if (y + tip.offsetHeight > box.height - 6) y = ev.clientY - box.top - tip.offsetHeight - 10;
  tip.style.left = `${Math.max(4, x)}px`; tip.style.top = `${Math.max(4, y)}px`;
}
function countLeaves(n) { return n.children ? n.children.reduce((s, c) => s + countLeaves(c), 0) : 1; }

function mapUp() { if (S.mapPath.length) { S.mapPath = S.mapPath.slice(0, -1); S.hover = null; renderCrumbs(); renderMap(); } }

// ---------------- table ----------------
/** `l` is the text col.<l> of i18n.js; `text`, when there is one, wins (dates while comparing). */
const colText = (c) => c.text ?? (c.l === '#' ? '#' : t(`col.${c.l}`));
const COLS = {
  assets: [
    { k: 'size', l: 'size', w: '84px', n: 1, v: (a) => a.size, f: (a) => A.fmtBytes(a.size) },
    { k: 'pct', l: 'share', w: '64px', n: 1, v: (a) => a.size, f: (a) => A.fmtPct(a.size, S.build.completeSize) },
    { k: 'kind', l: 'type', w: '110px', v: (a) => kindName(a.kind), f: (a) => `<i class="sw" style="background:${KIND_COLORS[a.kind]}"></i> ${esc(kindName(a.kind))}`, html: 1 },
    { k: 'path', l: 'path', w: 'minmax(0,1fr)', v: (a) => a.path, c: 'p' },
    { k: 'flags', l: 'flags', w: '190px', v: (a) => a._flags || '', c: 'flag' },
  ],
  assetsCmp: [   // labels and the order of the two size columns are set by colsFor (dates, older first)
    { k: 'size', l: 'size', w: '96px', n: 1, v: (a) => a.size, f: (a) => (a.size ? A.fmtBytes(a.size) : '–') },
    { k: 'other', l: 'size', w: '96px', n: 1, v: (a) => a.other, f: (a) => (a.other ? A.fmtBytes(a.other) : '–') },
    { k: 'change', l: 'change', w: '96px', n: 1, v: (a) => a.delta, f: (a) => deltaHTML(a.delta, a.status), html: 1 },
    { k: 'kind', l: 'type', w: '110px', v: (a) => kindName(a.kind), f: (a) => `<i class="sw" style="background:${KIND_COLORS[a.kind]}"></i> ${esc(kindName(a.kind))}`, html: 1 },
    { k: 'path', l: 'path', w: 'minmax(0,1fr)', v: (a) => a.path, c: 'p' },
    { k: 'flags', l: 'flags', w: '170px', v: (a) => a._flags || '', c: 'flag' },
  ],
  textures: [
    { k: 'size', l: 'size', w: '84px', n: 1, v: (t) => t.asset.size, f: (t) => A.fmtBytes(t.asset.size) },
    { k: 'res', l: 'inBuild', w: '96px', n: 1, v: (t) => (t.w ? t.w * t.h : -1), f: (t) => (t.w ? `${t.w}×${t.h}` : '–') },
    { k: 'fmt', l: 'format', w: '150px', v: (t) => A.formatName(t.format, t.compression) || '', f: (t) => (t.format != null ? A.formatName(t.format, t.compression) : t.bpp ? `~${t.bpp.toFixed(1)} B/px` : '–') },
    { k: 'path', l: 'texture', w: 'minmax(0,1fr)', v: (t) => t.asset.path, c: 'p' },
    { k: 'why', l: 'why', w: 'minmax(0,.8fr)', v: (x) => whyText(x, t), c: 'flag' },
  ],
  duplicates: [
    { k: 'wasted', l: 'wasted', w: '96px', n: 1, v: (r) => r.wasted, f: (r) => (r.grp ? A.fmtBytes(r.wasted) : '') },
    { k: 'size', l: 'size', w: '84px', n: 1, v: (r) => r.size, f: (r) => A.fmtBytes(r.size) },
    { k: 'path', l: 'files', w: 'minmax(0,1fr)', v: (r) => r.path, c: 'p' },
  ],
  steps: [
    { k: 'order', l: '#', w: '34px', n: 1, v: (s) => s.order },
    { k: 'name', l: 'step', w: 'minmax(0,1fr)', v: (s) => s.name },
    { k: 'ms', l: 'time', w: '84px', n: 1, v: (s) => s.ms, f: (s) => A.fmtDuration(s.ms) },
    { k: 'share', l: 'share', w: '200px', v: (s) => s.ms, f: (s) => `<div class="mini"><i style="width:${s.share}%"></i></div>`, html: 1 },
  ],
  stepsCmp: [   // size / other = ms of the viewed / compared build (orientDiff over diffSteps)
    { k: 'order', l: '#', w: '34px', n: 1, v: (s) => s.order },
    { k: 'name', l: 'step', w: 'minmax(0,1fr)', v: (s) => s.name },
    { k: 'size', l: 'time', w: '96px', n: 1, v: (s) => s.size, f: (s) => (!s.size && s.other ? '–' : A.fmtDuration(s.size)) },
    { k: 'other', l: 'size', w: '96px', n: 1, v: (s) => s.other, f: (s) => (!s.other && s.size ? '–' : A.fmtDuration(s.other)) },
    { k: 'change', l: 'change', w: '110px', n: 1, v: (s) => s.delta, f: (s) => deltaHTML(s.delta, s.status, A.fmtDuration), html: 1 },
  ],
  errors: [
    { k: 'order', l: '#', w: '34px', n: 1, v: (e) => e.order },
    { k: 'msg', l: 'message', w: 'minmax(0,1fr)', v: (e) => e.msg, c: 'err' },
  ],
};

function sortKey() { return S.an?.diff && (S.tab === 'assets' || (S.tab === 'steps' && S.an.stepDiff?.length)) ? `${S.tab}Cmp` : S.tab; }
function colsFor(tab) {
  if (tab === 'steps' && S.an?.stepDiff?.length) {
    const L = cmpLabels(), [ord, name, sz, ot, ch] = COLS.stepsCmp;
    const size = { ...sz, text: L.size, cur: 1 }, other = { ...ot, text: L.other };
    return [ord, name, ...(L.olderKey === 'other' ? [other, size] : [size, other]), ch];
  }
  if (!(tab === 'assets' && S.an?.diff)) return COLS[tab];
  const L = cmpLabels(), [sz, ot, ...rest] = COLS.assetsCmp;
  const size = { ...sz, text: L.size, cur: 1 }, other = { ...ot, text: L.other };
  return [...(L.olderKey === 'other' ? [other, size] : [size, other]), ...rest];
}

function tableRows() {
  const an = S.an, b = S.build;
  if (!an) return [];
  const q = S.filter.trim().toLowerCase();
  const match = (p) => !q || p.toLowerCase().includes(q);
  const kindOk = (a) => !S.kinds.size || S.kinds.has(a.kind);
  const [sk, sd] = S.sort[sortKey()];
  const col = colsFor(S.tab).find((c) => c.k === sk) || colsFor(S.tab)[0];
  const by = (x, y) => { const a = col.v(x), c = col.v(y); return (a < c ? -1 : a > c ? 1 : 0) * sd; };
  if (S.tab === 'assets') {
    const flags = assetFlags(an);
    const changed = (a) => !an.diff || !S.onlyChanged || a.status !== 'same';
    return (an.diff || an.assets).filter((a) => kindOk(a) && changed(a) && match(a.path)).map((a) => ({ ...a, _flags: flagText(flags.get(a.path) || []) })).sort(by);
  }
  if (S.tab === 'textures') return an.textures.filter((t) => kindOk(t.asset) && (!S.onlyFlagged || t.flagged) && match(t.asset.path)).sort(by);
  if (S.tab === 'duplicates') {
    const out = [];
    const groups = an.duplicates.filter((d) => d.assets.some((a) => kindOk(a) && match(a.path))).slice().sort((x, y) => (x[sk] - y[sk] || 0) * sd || y.wasted - x.wasted);
    for (const d of groups) {
      out.push({ grp: 1, wasted: d.wasted, size: d.size, path: t('copies', d.assets.length, d.confirmed) });
      for (const a of d.assets) out.push({ wasted: d.wasted, size: a.size, path: a.path, asset: a });
    }
    return out;
  }
  if (S.tab === 'steps' && an.stepDiff?.length) {
    return an.stepDiff.filter((s) => (!S.onlyChanged || s.status !== 'same') && match(s.name)).sort(by);
  }
  if (S.tab === 'steps') {
    const total = (b.steps || []).reduce((s, x) => s + x.ms, 0) || 1;
    return (b.steps || []).map((s, i) => ({ order: i + 1, name: s.name, ms: s.ms, share: (100 * s.ms) / total })).filter((s) => match(s.name)).sort(by);
  }
  return b.errors.map((m, i) => ({ order: i + 1, msg: m })).filter((e) => match(e.msg)).sort(by);
}

function renderTable() {
  for (const btn of document.querySelectorAll('.tabs button[data-tab]')) btn.classList.toggle('on', btn.dataset.tab === S.tab);
  const an = S.an;
  const kindOk = (a) => !S.kinds.size || S.kinds.has(a.kind);
  $('cntAssets').textContent = an ? A.filterByKinds(an.diff && S.onlyChanged ? an.diff.filter((a) => a.status !== 'same') : an.diff || an.assets, S.kinds).length : 0;
  $('cntTextures').textContent = an ? an.textures.filter((t) => t.flagged && kindOk(t.asset)).length : 0;
  $('cntDuplicates').textContent = an ? an.duplicates.filter((d) => d.assets.some(kindOk)).length : 0;
  $('cntErrors').textContent = S.build ? S.build.errors.length : 0;
  $('onlyWrap').hidden = S.tab !== 'textures';
  const cols = colsFor(S.tab);
  const tpl = cols.map((c) => c.w).join(' ');
  const [sk, sd] = S.sort[sortKey()];
  $('thead').style.gridTemplateColumns = tpl;
  $('thead').innerHTML = cols.map((c) => `<span data-k="${c.k}" class="${c.k === sk ? 'sorted' : ''}${c.cur ? ' cur' : ''}" style="${c.n ? 'text-align:right' : ''}">${esc(colText(c))}${c.k === sk ? (sd < 0 ? ' ↓' : ' ↑') : ''}</span>`).join('');
  S.rows = tableRows();
  $('tsize').style.height = `${S.rows.length * ROW_H}px`;
  $('tbody').scrollTop = Math.min($('tbody').scrollTop, Math.max(0, S.rows.length * ROW_H - $('tbody').clientHeight));
  drawRows();
}

function drawRows() {
  const body = $('tbody'), rows = $('trows');
  const cols = colsFor(S.tab), tpl = cols.map((c) => c.w).join(' ');
  if (!S.rows.length) {
    const msg = !S.build ? '' : t(S.tab === 'textures' ? (S.onlyFlagged ? 'rows.heavy' : 'rows.textures')
      : S.tab === 'duplicates' ? 'rows.duplicates' : S.tab === 'errors' ? 'rows.errors' : S.filter ? 'rows.filter' : 'rows.none');
    rows.style.top = '0px'; rows.innerHTML = `<div class="t-empty">${esc(msg)}</div>`; return;
  }
  const first = Math.max(0, Math.floor(body.scrollTop / ROW_H) - 5);
  const last = Math.min(S.rows.length, first + Math.ceil(body.clientHeight / ROW_H) + 12);
  rows.style.top = `${first * ROW_H}px`;
  let html = '';
  for (let i = first; i < last; i++) {
    const r = S.rows[i];
    const path = r.asset?.path || r.path;
    const sel = S.selPath && path === S.selPath ? ' sel' : '';
    html += `<div class="trow${r.grp ? ' grp' : ''}${sel}" data-i="${i}" style="grid-template-columns:${tpl}">`;
    for (const c of cols) {
      const val = c.f ? c.f(r) : c.v(r);
      const cls = [c.n ? 'n' : '', c.c || ''].join(' ');
      html += `<span class="${cls}" title="${c.html ? '' : esc(val)}">${c.html ? val : esc(val)}</span>`;
    }
    html += '</div>';
  }
  rows.innerHTML = html;
}

/** Select an asset: highlight it in the treemap (zooming to its folder) and in the table. */
function selectAsset(path, { scroll = true } = {}) {
  S.selPath = path;
  // Zoom the treemap to the folder that holds the asset.
  const trail = findTrail(S.an.tree, path);
  if (trail && S.settings.view === 'tree') {
    for (let i = 1; i < trail.length; i++) S.expanded.add(trail.slice(0, i).join('/'));
    S.treeSel = trail.join('/');
    renderMap();
    const i = S.treeRows.findIndex((r) => r.key === S.treeSel);
    if (i >= 0) { $('tvBody').scrollTop = Math.max(0, i * TV_H - $('tvBody').clientHeight / 2); drawTreeRows(); }
  } else {
    if (trail) S.mapPath = trail.slice(0, -1);
    renderCrumbs(); renderMap();
  }
  if (scroll && S.tab === 'assets') {
    const i = S.rows.findIndex((r) => r.path === path);
    if (i >= 0) $('tbody').scrollTop = Math.max(0, i * ROW_H - $('tbody').clientHeight / 2);
  }
  drawRows();
}
function findTrail(node, path, trail = []) {
  for (const c of node.children || []) {
    if (c.asset?.path === path) return [...trail, c.name];
    if (c.children) { const t = findTrail(c, path, [...trail, c.name]); if (t) return t; }
  }
  return null;
}

// ---------------- deleting builds ----------------
function openDelete() {
  const b = S.build; if (!b) return;
  const failed = H.failedBuilds(S.index, S.project);
  $('delOneTxt').textContent = buildLabel(S.index.builds.find((x) => x.id === b.id) || H.summarize(b));
  $('delFailed').hidden = !failed.length;
  $('delFailedTitle').textContent = t('delFailed', gameName(b.projectPath));
  $('delFailedTxt').textContent = t('delFailedText', failed.length);
  $('deleteModal').hidden = false;
}

async function deleteBuilds(ids) {
  $('deleteModal').hidden = true;
  if (!ids.length) return;
  const project = S.project;
  if (!(await dropBuilds(ids))) return;
  toast(t('removed', ids.length));
  const next = S.index.builds.find((b) => b.project === project) || S.index.builds[0];
  if (next) await selectBuild(next.id);
  else { S.build = null; S.an = null; S.project = null; renderAll(); }
  renderStatus();
}

// ---------------- tree view columns ----------------
const TV_DEF = [
  { k: 'name', l: 'name', w: 380, min: 120 },
  { k: 'bar', l: 'folderShare', w: 220, min: 60 },
  { k: 'size', l: 'size', w: 90, min: 60, n: 1 },
  { k: 'other', l: 'size', w: 100, min: 60, n: 1, cmp: 1 },
  { k: 'change', l: 'change', w: 100, min: 60, n: 1, cmp: 1 },
  { k: 'files', l: 'files', w: 70, min: 44, n: 1 },
  { k: 'pct', l: 'ofBuild', w: 70, min: 50, n: 1 },
];
const TV_OLD = ['name', 'bar', 'size', 'files', 'pct'];   // settings.treeCols was an array in 0.3
function treeWidths() {
  let c = S.settings.treeCols;
  if (Array.isArray(c)) c = Object.fromEntries(c.map((w, i) => [TV_OLD[i], w]));
  return Object.fromEntries(TV_DEF.map((d) => [d.k, (c && c[d.k]) || d.w]));
}
/** Shown columns. While comparing: the two size columns get the build dates, older first (D-022). */
function treeCols() {
  if (!S.an?.diff) return TV_DEF.filter((d) => !d.cmp);
  const L = cmpLabels(), by = Object.fromEntries(TV_DEF.map((d) => [d.k, d]));
  const size = { ...by.size, text: L.size, cur: 1 }, other = { ...by.other, text: L.other };
  return [by.name, by.bar, ...(L.olderKey === 'other' ? [other, size] : [size, other]), by.change, by.files, by.pct];
}
function applyTreeCols() {
  const w = treeWidths();
  $('treeView').style.setProperty('--tv-cols', `${treeCols().map((d) => `${w[d.k]}px`).join(' ')} minmax(0, 1fr)`);
  $('tvHead').innerHTML = treeCols().map((d) => `<span class="${d.n ? 'n' : ''}${d.cur ? ' cur' : ''}"${d.cur ? ` title="${esc(t('viewedBuild'))}"` : d.k === 'other' ? ` title="${esc(t('otherBuild'))}"` : d.k === 'change' ? ` title="${esc(t('changeTip'))}"` : ''}>${esc(colText(d))}<i class="rs" data-c="${d.k}"></i></span>`).join('');
}
function wireTreeCols() {
  let drag = null;
  $('tvHead').addEventListener('mousedown', (e) => {
    const h = e.target.closest('.rs'); if (!h) return;
    e.preventDefault();
    const w = treeWidths();
    drag = { k: h.dataset.c, x: e.clientX, w: w[h.dataset.c], cols: w, el: h };
    h.classList.add('drag'); document.body.classList.add('col-resize');
  });
  $('tvHead').addEventListener('dblclick', (e) => {
    const h = e.target.closest('.rs'); if (!h) return;
    const w = treeWidths();
    w[h.dataset.c] = TV_DEF.find((d) => d.k === h.dataset.c).w;
    S.settings.treeCols = w; applyTreeCols(); saveSettings();
  });
  window.addEventListener('mousemove', (e) => {
    if (!drag) return;
    drag.cols[drag.k] = Math.max(TV_DEF.find((d) => d.k === drag.k).min, Math.round(drag.w + e.clientX - drag.x));
    S.settings.treeCols = drag.cols;
    $('treeView').style.setProperty('--tv-cols', `${treeCols().map((d) => `${drag.cols[d.k]}px`).join(' ')} minmax(0, 1fr)`);
  });
  window.addEventListener('mouseup', () => {
    if (!drag) return;
    document.body.classList.remove('col-resize');
    drag = null; applyTreeCols(); saveSettings();
  });
}

// ---------------- export ----------------
async function doExport(kind) {
  $('exportModal').hidden = true;
  const b = S.build; if (!b) return;
  const an = S.an, cmp = kind.startsWith('cmp-') && an.diff, ext = kind.replace('cmp-', '');
  const stamp = (x) => (x.time ? new Date(x.time).toISOString().slice(0, 16).replace(/[:T]/g, '') : x.id);
  const stem = (cmp ? `BuildLens-${R.projectName(b.projectPath)}-${b.platform}-${stamp(an.older)}-vs-${stamp(an.later)}` : `BuildLens-${R.projectName(b.projectPath)}-${b.platform}-${stamp(b)}`).replace(/[^\w.-]+/g, '_');
  const path = await T.dialog.save({ defaultPath: `${stem}.${ext}`, filters: [ext === 'csv' ? { name: 'CSV', extensions: ['csv'] } : { name: t('exHtml'), extensions: ['html'] }] });
  if (!path) return;
  try {
    const text = cmp
      ? (ext === 'csv' ? compareCSV(an.older, an.later, an.rawDiff) : compareHTML(an.older, an.later, an.rawDiff, an.diffSum, C.diffSteps(an.older, an.later), KIND_COLORS, t))
      : ext === 'csv' ? toCSV(an.build, an) : toHTML(an.build, an, A.buildTree(an.assets, 'folder', A.unlistedBytes(an.build), nodeName), KIND_COLORS, t);
    await inv('write_text', { path, text });
    toast(t('exported', fileName(path)));
  } catch (e) { toast(t('fail.export', e), true); }
}

// ---------------- events ----------------
function wire() {
  $('selProject').onchange = () => {
    const first = S.index.builds.find((b) => b.project === $('selProject').value);
    if (first) selectBuild(first.id);
  };
  $('selBuild').onchange = () => selectBuild($('selBuild').value);
  $('btnOpenLog').onclick = () => { $('openModal').hidden = false; };
  $('openLog').onclick = openLogDialog;
  $('openBundles').onclick = openBundlesDialog;
  $('openCancel').onclick = () => { $('openModal').hidden = true; };
  $('btnDelBuild').onclick = openDelete;
  $('selBase').onchange = async () => {
    const v = $('selBase').value;
    if (v.startsWith('id:')) { S.settings.compare = 'pick'; S.baseId = v.slice(3); } else S.settings.compare = v;
    saveSettings();
    if (S.build) {
      const keep = { tab: S.tab, kinds: S.kinds };
      await selectBuild(S.build.id);
      S.tab = keep.tab;
      if (S.an.diff && S.settings.view !== 'tree') { S.settings.view = 'tree'; saveSettings(); toast(t('cmp.treeOnly')); }
      renderAll();
    }
  };
  for (const btn of document.querySelectorAll('#cmpSort button')) btn.onclick = () => { S.settings.cmpSort = btn.dataset.s; saveSettings(); rebuildTree(); renderBaseSelect(); };
  $('onlyChanged').onchange = () => setOnlyChanged($('onlyChanged').checked);
  $('cmpCard').onclick = (e) => {
    const row = e.target.closest('#cmpKinds .bar');
    if (row) { S.onlyChanged = true; toggleKind(row.dataset.k, e.ctrlKey || e.metaKey); setOnlyChanged(true); return; }
    setOnlyChanged(!S.onlyChanged);
  };
  $('delOne').onclick = () => S.build && deleteBuilds([S.build.id]);
  $('delFailed').onclick = () => deleteBuilds(H.failedBuilds(S.index, S.project).map((b) => b.id));
  $('delCancel').onclick = () => { $('deleteModal').hidden = true; };
  wireTreeCols();
  $('btnExport').onclick = openExport;
  $('exCmpHtml').onclick = () => doExport('cmp-html');
  $('exCmpCsv').onclick = () => doExport('cmp-csv');
  $('setKeep').onchange = async () => {
    S.settings.keepBuilds = Number($('setKeep').value) || 0; saveSettings();
    const n = await pruneHistory();
    if (n) { toast(t('removed', n)); renderSelectors(); renderStatus(); }
    keepHint();
  };
  $('exHtml').onclick = () => doExport('html');
  $('exCsv').onclick = () => doExport('csv');
  $('exCancel').onclick = () => { $('exportModal').hidden = true; };
  $('btnProject').onclick = pickProjectFolder;
  $('btnSettings').onclick = openSettings;
  $('setClose').onclick = () => { $('settingsModal').hidden = true; };
  $('btnQuit').onclick = () => inv('quit_app');
  $('setTray').onchange = () => { S.settings.closeToTray = $('setTray').checked; inv('set_close_to_tray', { enabled: S.settings.closeToTray }); saveSettings(); };
  $('setAutostart').onchange = async () => {
    try { await inv('set_autostart', { enabled: $('setAutostart').checked }); }
    catch { toast(t('fail.autostart'), true); $('setAutostart').checked = await inv('get_autostart'); }
  };
  for (const btn of document.querySelectorAll('#viewSeg button')) btn.onclick = () => {
    S.settings.view = btn.dataset.v; saveSettings();
    S.hover = null; $('tip').hidden = true;
    renderBaseSelect();
    renderCrumbs(); renderMap();
    if (S.settings.view === 'tree') $('treeView').focus();
  };
  $('kindBars').onclick = (e) => { const k = e.target.closest('.bar')?.dataset.kind; if (k) toggleKind(k, e.ctrlKey || e.metaKey); };
  $('kindClear').onclick = () => { S.kinds.clear(); rebuildTree(); renderSide(); renderTable(); };
  $('tvBody').addEventListener('scroll', drawTreeRows, { passive: true });
  $('tvRows').onclick = (e) => {
    const el = e.target.closest('.tv-row'); if (!el) return;
    const r = S.treeRows[+el.dataset.i];
    S.treeSel = r.key;
    if (e.target.closest('.tv-tw')) toggleTreeRow(r);
    else { pickTreeRow(r); drawTreeRows(); }
  };
  $('tvRows').ondblclick = (e) => {
    const el = e.target.closest('.tv-row'); if (!el || e.target.closest('.tv-tw')) return;
    toggleTreeRow(S.treeRows[+el.dataset.i]);
  };
  $('treeView').addEventListener('keydown', treeKey);
  for (const btn of document.querySelectorAll('#groupSeg button')) btn.onclick = () => {
    S.settings.groupBy = btn.dataset.g; saveSettings();
    for (const x of document.querySelectorAll('#groupSeg button')) x.classList.toggle('on', x === btn);
    rebuildTree();
  };
  for (const btn of document.querySelectorAll('.tabs button[data-tab], .check[data-tab]')) btn.onclick = () => { S.tab = btn.dataset.tab; $('tbody').scrollTop = 0; renderTable(); };
  $('showUnlisted').onchange = () => { S.settings.showUnlisted = $('showUnlisted').checked; saveSettings(); rebuildTree(); };
  $('onlyFlagged').onchange = () => { S.onlyFlagged = $('onlyFlagged').checked; renderTable(); };
  $('filter').oninput = () => { S.filter = $('filter').value; $('tbody').scrollTop = 0; renderTable(); };
  $('thead').onclick = (e) => {
    const k = e.target.closest('span')?.dataset.k; if (!k) return;
    const [sk, sd] = S.sort[sortKey()];
    const col = colsFor(S.tab).find((c) => c.k === k);
    S.sort[sortKey()] = [k, sk === k ? -sd : col.n || k === 'wasted' ? -1 : 1];
    renderTable();
  };
  $('tbody').addEventListener('scroll', drawRows, { passive: true });
  $('trows').onclick = (e) => {
    const row = e.target.closest('.trow'); if (!row) return;
    const r = S.rows[+row.dataset.i];
    const path = r.asset?.path || (S.tab === 'assets' ? r.path : null);
    if (path) selectAsset(path, { scroll: false });
  };
  $('crumbs').onclick = (e) => {
    const d = e.target.closest('button')?.dataset.depth; if (d == null) return;
    S.mapPath = S.mapPath.slice(0, +d); S.hover = null; renderCrumbs(); renderMap();
  };

  const cv = $('mapCanvas');
  cv.onmousemove = (e) => {
    const c = cellAt(e);
    if (c !== S.hover) { S.hover = c; renderMap(); }
    showTip(e, c);
  };
  cv.onmouseleave = () => { S.hover = null; $('tip').hidden = true; renderMap(); };
  cv.onclick = (e) => {
    const c = cellAt(e); if (!c) return;
    if (c === 'center') { mapUp(); return; }
    if (c.node.children) { S.mapPath = [...S.mapPath, ...c.trail]; S.hover = null; $('tip').hidden = true; renderCrumbs(); renderMap(); }
    else if (c.node.asset) {
      S.tab = 'assets'; S.filter = ''; $('filter').value = '';
      renderTable(); selectAsset(c.node.asset.path);
    }
  };
  cv.oncontextmenu = (e) => { e.preventDefault(); mapUp(); };
  cv.onmouseup = (e) => { if (e.button === 3) mapUp(); };

  // splitter
  let drag = null;
  $('splitter').onmousedown = (e) => { drag = { y: e.clientY, h: document.querySelector('.center').clientHeight }; e.preventDefault(); };
  window.addEventListener('mousemove', (e) => {
    if (!drag) return;
    const r = document.querySelector('.center').getBoundingClientRect();
    S.settings.split = Math.min(0.85, Math.max(0.2, (e.clientY - r.top) / r.height));
    applySplit();
  });
  window.addEventListener('mouseup', () => { if (drag) { drag = null; saveSettings(); } });

  new ResizeObserver(() => { renderMap(); drawRows(); }).observe($('map'));
  new ResizeObserver(() => drawRows()).observe($('tbody'));
  new ResizeObserver(() => drawTreeRows()).observe($('tvBody'));

  window.addEventListener('keydown', (e) => {
    const inField = e.target.matches('input, select');
    if (e.key === 'Escape') { $('openModal').hidden = true; $('settingsModal').hidden = true; $('exportModal').hidden = true; $('deleteModal').hidden = true; }
    if (e.ctrlKey && e.key.toLowerCase() === 'o') { e.preventDefault(); openLogDialog(); }
    if (e.ctrlKey && e.key.toLowerCase() === 'e' && S.build) { e.preventDefault(); openExport(); }
    if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); $('filter').focus(); $('filter').select(); }
    if (!inField && e.key === 'Backspace' && S.settings.view !== 'tree') { e.preventDefault(); mapUp(); }
  });

  T.webview.getCurrentWebview().onDragDropEvent(async (ev) => {
    const p = ev.payload;
    if (p.type === 'enter' || p.type === 'over') $('dropOverlay').classList.add('show');
    else if (p.type === 'leave') $('dropOverlay').classList.remove('show');
    else if (p.type === 'drop') { $('dropOverlay').classList.remove('show'); for (const path of p.paths || []) await openLog(path); }
  });
  T.event.listen('log-changed', () => pollLog());
}

function applySplit() {
  document.querySelector('.map-wrap').style.flex = `${S.settings.split}`;
  $('tableWrap').style.flex = `${1 - S.settings.split}`;
}

function assetTitle(a) {
  if (a.contains) return `${t('bundleOf', a.bundle, a.contains.length)}\n${a.contains.slice(0, 25).join('\n')}${a.contains.length > 25 ? '\n…' : ''}`;
  if (a.src) return `${a.src}\n${t('bundleTitle', a.bundle, a.implicit)}${a.address ? `\n${t('address', a.address)}` : ''}`;
  return a.path;
}

/** Classic AssetBundles: read every .manifest in a build output folder (D-026). */
async function openBundlesDialog() {
  $('openModal').hidden = true;
  const d = await T.dialog.open({ directory: true });
  if (!d) return;
  try {
    const entries = await inv('list_dir', { path: d });
    const files = new Map(entries.filter((e) => !e.dir).map((e) => [e.name, e]));
    const bundles = [];
    let time = 0;
    for (const e of entries) {
      if (e.dir || !e.name.endsWith('.manifest')) continue;
      const name = e.name.slice(0, -'.manifest'.length), file = files.get(name);
      if (!file) continue;
      const manifest = BR.parseManifest(await inv('read_text', { path: pj(d, e.name) }));
      if (!manifest) continue;
      bundles.push({ name, size: file.size, manifest });
      time = Math.max(time, file.mtime);
    }
    if (!bundles.length) { toast(t('bundlesNone'), true); return; }
    const nb = BR.assetBundlesToBuild({ folder: d, projectPath: S.build?.projectPath || null, time, bundles }, A.kindOf);
    await addBuilds([nb]);
    renderSelectors(); renderStatus();
    await selectBuild(nb.id);
    toast(t('bundlesRead', bundles.length, S.build?.projectPath ? R.projectName(S.build.projectPath) : ''));
  } catch (e) { toast(t('fail.bundles', e), true); }
}

async function openLogDialog() {
  $('openModal').hidden = true;
  const p = await T.dialog.open({ filters: [{ name: t('unityLog'), extensions: ['log', 'txt'] }, { name: t('allFiles'), extensions: ['*'] }] });
  if (p) await openLog(p);
}
async function openLog(path) {
  try {
    const { builds } = await importFile(path);
    if (!builds.length) { toast(t('noBuildsInFile'), true); return; }
    renderSelectors(); renderStatus();
    await selectBuild(builds[builds.length - 1].id);
  } catch (e) { toast(t('fail.log', e), true); }
}

async function pickProjectFolder() {
  const b = S.build; if (!b) return;
  const d = await T.dialog.open({ directory: true, defaultPath: S.settings.roots[S.project] || undefined });
  if (!d) return;
  if (!(await inv('dir_exists', { path: pj(d, 'Assets') }))) { toast(t('noAssetsFolder'), true); return; }
  S.settings.roots[S.project] = d; saveSettings();
  scanProject(b, S.an, ++S.token);
}

function openExport() {
  const cmp = !!S.an?.diff;
  $('exCmp').hidden = !cmp;
  if (cmp) $('exCmpTxt').textContent = `${shortDate(S.an.older)} → ${shortDate(S.an.later)}`;
  $('exportModal').hidden = false;
}

function keepHint() {
  const k = S.settings.keepBuilds;
  $('setKeepHint').textContent = t(k ? 'keepHintSome' : 'keepHintAll');
}

async function openSettings() {
  $('baseSettings').replaceChildren(base.settingsBody({ onFound: refreshBase }));
  $('setTray').checked = S.settings.closeToTray;
  $('setKeep').value = String(S.settings.keepBuilds || 0);
  keepHint();
  $('setLog').textContent = S.logs.current;
  $('setReports').textContent = S.logs.reports;
  $('setData').textContent = histDir();
  $('settingsModal').hidden = false;
  try { $('setAutostart').checked = await inv('get_autostart'); } catch { /* not on Windows */ }
}

let toastT = 0;
function toast(msg, err) { const el = $('toast'); el.textContent = msg; el.className = 'toast' + (err ? ' err' : ''); el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (el.hidden = true), err ? 6000 : 3500); }
function status(msg) { $('status').textContent = msg; }

// ---------------- language, color and new versions (common base) ----------------
/** Everything that shows a text. Also after changing the language. */
function renderTexts() {
  base.localize();
  for (const o of $('setKeep').options) o.textContent = +o.value ? t('keepLast', o.value) : t('keepAll');
  keepHint(); applyTreeCols();
  if (S.watch.shown) setWatch(...S.watch.shown);
  inv('set_tray_texts', { open: t('tray.open'), quit: t('tray.quit'), tooltip: t('tray.watching') }).catch(() => {});
  if (S.an) S.an.tree = makeTree(S.an);   // some folders have names of ours
}
let refreshBase = () => {};
onBaseChange((name) => { if (name === 'lang') { renderTexts(); S.mapPath = []; renderAll(); status(t('ready')); } if (name === 'accent' || name === 'back') { readColors(); renderMap(); } refreshBase(); });

// ---------------- start ----------------
async function init() {
  readColors();
  wire();
  S.dataDir = await inv('data_dir');
  S.settings = { ...S.settings, ...(await readJSON(pj(S.dataDir, 'settings.json'), {})) };
  S.index = await readJSON(pj(histDir(), 'index.json'), H.emptyIndex());
  for (const x of document.querySelectorAll('#groupSeg button')) x.classList.toggle('on', x.dataset.g === S.settings.groupBy);
  $('showUnlisted').checked = S.settings.showUnlisted;
  renderTexts();
  refreshBase = wireBase(base, { update: $('btnUpdate'), failed: (msg) => toast(msg, true) });
  setInterval(() => base.check().then(refreshBase), 6 * 3600 * 1000);   // the app can stay open for days
  applySplit();
  inv('set_close_to_tray', { enabled: S.settings.closeToTray });
  S.logs = await inv('log_paths');
  try { await importFile(S.logs.previous, { quiet: true }); } catch (e) { console.warn(e); }
  S.watch.path = S.logs.current;
  await pollLog();
  S.watch.started = true;
  inv('watch_file', { path: S.logs.current });
  setInterval(pollLog, 15000);     // safety net; the Rust watcher normally triggers pollLog
  await scanReports();
  setInterval(scanReports, 5000);   // reports from the Unity script (small folder listing)
  const pick = S.index.builds[0];   // newest build first
  if (pick) await selectBuild(pick.id); else renderAll();
  status(t(S.index.builds.length ? 'ready' : 'waiting'));
}

init().catch((e) => { console.error(e); toast(t('fail.start', e), true); });
