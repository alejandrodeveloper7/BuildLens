// BuildLens UI. Owns UI state (S) and the DOM. Parsing and analysis live in the pure modules;
// file access goes through the Rust commands in src-tauri/src/main.rs.
import * as R from './report.js';
import * as A from './assets.js';
import * as H from './history.js';
import { layoutTree, hitTest } from './treemap.js';
import { toCSV, toHTML, assetFlags } from './export.js';

const T = window.__TAURI__;
const inv = (cmd, args, opts) => T.core.invoke(cmd, args, opts);
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const pj = (...p) => p.join('\\');
const ROW_H = 26;

const S = {
  dataDir: '',
  logs: { current: '', previous: '' },
  settings: { closeToTray: true, roots: {}, groupBy: 'folder', split: 0.56, showUnlisted: false },
  index: H.emptyIndex(),
  cache: new Map(),       // build id → parsed build (from disk)
  project: null,          // project key shown
  build: null,            // selected build
  an: null,               // analysis of the selected build (see analyze)
  token: 0,               // invalidates a running project scan when the build changes
  mapPath: [],            // treemap drill-down (child names from the root)
  cells: [], hover: null,
  tab: 'assets', filter: '', onlyFlagged: true,
  sort: { assets: ['size', -1], textures: ['size', -1], duplicates: ['wasted', -1], steps: ['order', 1], errors: ['order', 1] },
  rows: [], selPath: null,
  watch: { path: '', offset: 0, reader: R.createLogReader(), stat: null, busy: false, again: false },
};

const KIND_COLORS = {};
function readColors() {
  const cs = getComputedStyle(document.documentElement);
  for (const [k] of A.KINDS) KIND_COLORS[k] = cs.getPropertyValue(`--k-${k}`).trim() || '#666';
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
    try { await writeJSON(pj(histDir(), 'builds', H.buildFile(b.id)), b); } catch (e) { toast(`Couldn't save build: ${e}`, true); }
  }
  if (fresh.length) {
    S.index = index;
    try { await writeJSON(pj(histDir(), 'index.json'), S.index); } catch (e) { toast(`Couldn't save history: ${e}`, true); }
  }
  return fresh;
}

// ---------------- log reading ----------------
/** Read a whole log file and store its builds (used for Editor-prev.log and opened files). */
async function importFile(path, { quiet = false } = {}) {
  const st = await inv('file_stat', { path });
  if (!st) { if (!quiet) toast(`File not found: ${path}`, true); return { builds: [], fresh: [] }; }
  status(`Reading ${path.split(/[\\/]/).pop()}…`);
  const chunk = await inv('read_log', { path, offset: 0 });
  const { builds } = R.parseEditorLog(chunk.text);
  const fresh = await addBuilds(builds);
  status(builds.length ? `${builds.length} build(s) in ${path.split(/[\\/]/).pop()}, ${fresh.length} new.` : `No builds in ${path.split(/[\\/]/).pop()}.`);
  return { builds, fresh };
}

/** Read what was appended to Editor.log since the last time; store finished builds. */
async function pollLog() {
  const w = S.watch;
  if (w.busy) { w.again = true; return; }
  w.busy = true;
  try {
    const st = await inv('file_stat', { path: w.path });
    if (!st) { setWatch('off', 'Editor.log not found yet. BuildLens keeps checking.'); w.stat = null; return; }
    setWatch('on', `Watching ${w.path}`);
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
  } catch (e) {
    setWatch('off', String(e));
  } finally {
    w.busy = false;
    if (w.again) { w.again = false; pollLog(); }
  }
}

function onNewBuilds(fresh) {
  const b = fresh[fresh.length - 1];
  const name = R.projectName(b.projectPath);
  const what = b.result === 'Success' ? A.fmtBytes(b.completeSize) : 'failed';
  toast(`New ${b.platform} build of ${name} · ${what}`);
  inv('set_tray_tooltip', { text: `BuildLens · last build: ${name} ${b.platform} (${what})` }).catch(() => {});
  $('watch').classList.remove('pulse'); void $('watch').offsetWidth; $('watch').classList.add('pulse');
  selectBuild(b.id);
}

function setWatch(state, title) {
  $('watch').classList.toggle('on', state === 'on');
  $('watch').classList.toggle('off', state === 'off');
  $('watchText').textContent = state === 'on' ? 'Watching Editor.log' : 'Editor.log not found';
  $('watch').title = title;
}

// ---------------- selection & analysis ----------------
async function selectBuild(id) {
  const b = await loadBuild(id);
  if (!b) { toast('That build is missing from the history folder.', true); return; }
  S.build = b;
  S.project = R.projectKey(b.projectPath);
  S.mapPath = []; S.selPath = null; S.hover = null;
  S.an = analyze(b);
  if (!b.assets.length && b.result !== 'Success' && b.errors.length) S.tab = 'errors';
  else if (S.tab === 'errors' && !b.errors.length) S.tab = 'assets';
  renderAll();
  scanProject(b, S.an, ++S.token);
}

function analyze(build) {
  const assets = A.classify(build.assets);
  const b = { ...build, assets };
  return {
    build: b, assets,
    tree: A.buildTree(assets, S.settings.groupBy, S.settings.showUnlisted ? A.unlistedBytes(b) : 0),
    textures: A.analyzeTextures(assets, build.platform),
    duplicates: A.duplicateCandidates(assets),
    scan: { state: 'idle' },
  };
}

function rebuildTree() {
  if (!S.an) return;
  S.an.tree = A.buildTree(S.an.assets, S.settings.groupBy, S.settings.showUnlisted ? A.unlistedBytes(S.an.build) : 0);
  S.mapPath = [];
  renderMap(); renderCrumbs();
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
  const root = await projectRoot(build);
  if (token !== S.token) return;
  if (!root) { an.scan = { state: 'none' }; renderSide(); return; }
  an.scan = { state: 'busy', root };
  renderSide();
  try {
    const files = an.assets.filter((a) => A.isProjectFile(a.path));
    const tex = files.filter((a) => a.kind === 'texture');
    const [metas, heads, stats] = await Promise.all([
      inv('read_texts', { root, paths: tex.map((a) => a.path + '.meta') }),
      inv('read_heads', { root, paths: tex.map((a) => a.path), sizes: tex.map((a) => A.headBytes(A.extOf(a.path))) }),
      inv('project_stats', { root, paths: files.map((a) => a.path) }),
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
    const hashes = toHash.length ? await inv('hash_files', { root, paths: toHash }) : [];
    if (token !== S.token) return;
    const hashMap = new Map();
    toHash.forEach((p, i) => { if (hashes[i]) hashMap.set(p, hashes[i]); });
    an.textures = A.analyzeTextures(an.assets, build.platform, info);
    an.duplicates = A.duplicatesByHash(an.assets, hashMap);
    const found = stats.filter(Boolean).length;
    an.scan = { state: 'done', root, found, total: files.length };
  } catch (e) {
    if (token !== S.token) return;
    an.scan = { state: 'error', root, error: String(e) };
  }
  renderSide(); renderMap(); renderTable();
}

// ---------------- rendering ----------------
function renderAll() { renderSelectors(); renderSide(); renderCrumbs(); renderMap(); renderTable(); renderStatus(); }

function buildLabel(b) {
  const d = b.time ? new Date(b.time).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'No date';
  return `${d} · ${b.platform} · ${b.result === 'Success' ? A.fmtBytes(b.completeSize) : '✕ ' + (b.result === 'Failure' ? 'Failed' : b.result)}`;
}

function renderSelectors() {
  const projects = H.projects(S.index);
  const sp = $('selProject'), sb = $('selBuild');
  sp.innerHTML = projects.map((p) => `<option value="${esc(p.key)}">${esc(p.name)} (${p.count})</option>`).join('') || '<option>No games yet</option>';
  sp.disabled = !projects.length;
  if (S.project) sp.value = S.project;
  const builds = S.index.builds.filter((b) => b.project === S.project);
  sb.innerHTML = builds.map((b) => `<option value="${esc(b.id)}">${esc(buildLabel(b))}</option>`).join('') || '<option>No builds</option>';
  sb.disabled = !builds.length;
  if (S.build) sb.value = S.build.id;
  $('btnExport').disabled = !S.build;
  $('btnProject').disabled = !S.build;
}

function renderSide() {
  const b = S.build, an = S.an;
  $('sideEmpty').hidden = !!b; $('sideBody').hidden = !b;
  if (!b) return;
  const ok = b.result === 'Success';
  $('sumSize').textContent = ok ? A.fmtBytes(b.completeSize) : 'Build failed';
  $('sumPlatform').textContent = b.platform;
  $('sumResult').textContent = ok ? 'Success' : b.result === 'Failure' ? 'Failed' : b.result;
  $('sumResult').className = 'badge ' + (ok ? 'ok' : 'fail');
  const date = b.time ? new Date(b.time).toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Date unknown';
  $('sumMeta').innerHTML = `${esc(date)}<br>Unity ${esc(b.editorVersion || '?')} · took ${esc(A.fmtDuration(b.durationMs))}`;

  // by type
  const kinds = A.sizeByKind(an.build);
  const total = b.completeSize || Object.values(kinds).reduce((s, v) => s + v, 0);
  const max = Math.max(1, ...Object.values(kinds));
  $('userShare').textContent = b.totalUser ? `your assets: ${A.fmtBytes(b.totalUser)}` : '';
  $('kindBars').innerHTML = A.KINDS.filter(([k]) => kinds[k]).sort((x, y) => kinds[y[0]] - kinds[x[0]]).map(([k, label]) => `
    <div class="bar" title="${esc(label)}: ${A.fmtBytes(kinds[k])} (${A.fmtPct(kinds[k], total)} of the build)">
      <span class="lab"><i class="sw" style="background:${KIND_COLORS[k]}"></i>${esc(label)}</span>
      <span class="val">${A.fmtBytes(kinds[k])} · ${A.fmtPct(kinds[k], total)}</span>
      <span class="track"><span class="fill" style="width:${(100 * kinds[k]) / max}%;background:${KIND_COLORS[k]}"></span></span>
    </div>`).join('') || '<span class="hint">No size report (the build did not finish).</span>';

  // checks
  const flagged = an.textures.filter((t) => t.flagged);
  const fBytes = flagged.reduce((s, t) => s + t.asset.size, 0);
  $('chkTexN').textContent = flagged.length ? `${flagged.length} · ${A.fmtBytes(fBytes)}` : 'None';
  $('chkTexS').textContent = flagged.length ? 'Heavy textures: uncompressed or oversized' : 'No heavy textures found';
  const wasted = an.duplicates.reduce((s, d) => s + d.wasted, 0);
  $('chkDupN').textContent = an.duplicates.length ? `${an.duplicates.length} · ${A.fmtBytes(wasted)} wasted` : 'None';
  $('chkDupS').textContent = an.duplicates.length ? (an.duplicates[0].confirmed ? 'Identical files at different paths' : 'Same name and size (not verified yet)') : 'No duplicate files found';
  $('chkErrors').hidden = !b.errors.length;
  $('chkErrN').textContent = b.errors.length;
  const sc = an.scan;
  $('scanState').textContent = sc.state === 'busy' ? 'scanning project…' : sc.state === 'done' ? 'project checked' : sc.state === 'none' ? 'estimates only' : sc.state === 'error' ? 'scan failed' : '';

  // steps
  const steps = (b.steps || []).filter((s) => s.ms > 0).sort((x, y) => y.ms - x.ms);
  const smax = Math.max(1, ...steps.map((s) => s.ms));
  $('stepsTotal').textContent = A.fmtDuration(b.durationMs);
  $('stepBars').innerHTML = steps.slice(0, 6).map((s) => `
    <div class="bar"><span class="lab">${esc(s.name)}</span><span class="val">${A.fmtDuration(s.ms)}</span>
    <span class="track"><span class="fill" style="width:${(100 * s.ms) / smax}%;background:var(--accent2)"></span></span></div>`).join('') || '<span class="hint">Unity did not log build steps.</span>';

  // project
  const root = sc.root || S.settings.roots[S.project] || b.projectPath;
  $('projPath').innerHTML = sc.state === 'none'
    ? `<span class="warn">Folder not found:</span> ${esc(b.projectPath || 'unknown')}<br><span class="hint">Use “Project folder” to point to it. Texture and duplicate checks are estimates until then.</span>`
    : sc.state === 'error' ? `${esc(root)}<br><span class="warn">${esc(sc.error)}</span>`
    : `${esc(root || '')}${sc.state === 'done' && sc.found < sc.total ? `<br><span class="hint">${sc.total - sc.found} listed file(s) no longer exist in the project.</span>` : ''}`;
}

function renderStatus() {
  const n = H.projects(S.index).length;
  $('status2').textContent = `${n} game${n === 1 ? '' : 's'} · ${S.index.builds.length} build${S.index.builds.length === 1 ? '' : 's'} in history`;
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
  if (!S.an) { c.innerHTML = ''; return; }
  const nodes = A.nodePath(S.an.tree, S.mapPath);
  c.innerHTML = nodes.map((n, i) => `${i ? '<span class="sep">›</span>' : ''}<button data-depth="${i}" title="${esc(A.fmtBytes(n.size))}">${esc(i ? n.name : 'Build')}</button>`).join('');
  $('legend').innerHTML = A.KINDS.filter(([k]) => S.an.tree.children.some(function has(n) { return n.kind === k || n.children?.some(has); }))
    .slice(0, 8).map(([k, l]) => `<span><i class="sw" style="background:${KIND_COLORS[k]}"></i>${esc(l)}</span>`).join('');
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
  const empty = $('mapEmpty');
  if (!S.build) {
    empty.hidden = false;
    empty.innerHTML = `<h2>No builds yet</h2><p>Make a build in Unity and BuildLens picks it up from Editor.log automatically, even with this window closed (it keeps running in the tray).</p><p class="hint">You can also open or drop any Editor.log.</p>`;
    return;
  }
  if (!S.an.assets.length) {
    empty.hidden = false;
    empty.innerHTML = S.build.result === 'Success'
      ? `<h2>No size report</h2><p>Unity did not write a Build Report for this build.</p>`
      : `<h2>This build failed</h2><p>Unity only writes the size report for builds that finish. See the Errors tab for what went wrong.</p>`;
    return;
  }
  empty.hidden = true;
  const node = currentNode();
  const flags = assetFlags(S.an);
  S.cells = layoutTree(node, { x: 0, y: 0, w, h }, { depth: 4, header: 18, pad: 2, minSide: 22 });
  g.textBaseline = 'middle';
  for (const c of S.cells) {
    if (c.w < 0.6 || c.h < 0.6) continue;
    const x = c.x, y = c.y, cw = Math.max(0, c.w - 1), ch = Math.max(0, c.h - 1);
    if (c.expanded) {
      g.fillStyle = ['#1c1f27', '#21242d', '#262a34'][Math.min(2, c.depth - 1)];
      g.fillRect(x, y, cw, ch);
      g.fillStyle = '#e7e8ec';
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
    g.strokeStyle = '#0e0f13'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, cw, ch);
  }
  const mark = (c, color) => { g.strokeStyle = color; g.lineWidth = 2; g.strokeRect(c.x + 1, c.y + 1, Math.max(0, c.w - 3), Math.max(0, c.h - 3)); };
  if (S.selPath) { const c = S.cells.find((k) => k.node.asset?.path === S.selPath); if (c) mark(c, '#ffffff'); }
  if (S.hover) mark(S.hover, 'rgba(255,255,255,.75)');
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
  const c = hitTest(S.cells, ev.clientX - r.left, ev.clientY - r.top);
  if (!c) return null;
  // A folder drawn too small to show its children acts like a leaf (zoom into it on click).
  return c;
}

function showTip(ev, c) {
  const tip = $('tip');
  if (!c) { tip.hidden = true; return; }
  const n = c.node, total = S.build.completeSize || S.an.tree.size;
  const path = n.asset ? n.asset.path : [...S.mapPath, ...c.trail].join('/');
  const flags = n.asset ? assetFlags(S.an).get(n.asset.path) : null;
  const tex = n.asset && n.kind === 'texture' ? S.an.textures.find((t) => t.asset.path === n.asset.path) : null;
  tip.innerHTML = `<b>${esc(path)}</b><span class="dim">${A.fmtBytes(n.size)} · ${A.fmtPct(n.size, total)} of the build${n.children ? ` · ${countLeaves(n)} files` : ` · ${esc(A.KIND_LABEL[n.kind] || '')}`}</span>`
    + (tex && tex.w ? `<br><span class="dim">${tex.w}×${tex.h}${tex.format != null ? ' · ' + esc(A.formatName(tex.format, tex.compression)) : ''}</span>` : '')
    + (flags ? `<br><span class="flag">${esc(flags.join(' · '))}</span>` : '')
    + (n.children ? '<br><span class="dim">Click to zoom in · right-click to go back</span>' : '');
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
const COLS = {
  assets: [
    { k: 'size', l: 'Size', w: '84px', n: 1, v: (a) => a.size, f: (a) => A.fmtBytes(a.size) },
    { k: 'pct', l: 'Share', w: '64px', n: 1, v: (a) => a.size, f: (a) => A.fmtPct(a.size, S.build.completeSize) },
    { k: 'kind', l: 'Type', w: '110px', v: (a) => A.KIND_LABEL[a.kind], f: (a) => `<i class="sw" style="background:${KIND_COLORS[a.kind]}"></i> ${esc(A.KIND_LABEL[a.kind])}`, html: 1 },
    { k: 'path', l: 'Path', w: 'minmax(0,1fr)', v: (a) => a.path, c: 'p' },
    { k: 'flags', l: 'Flags', w: '190px', v: (a) => a._flags || '', c: 'flag' },
  ],
  textures: [
    { k: 'size', l: 'Size', w: '84px', n: 1, v: (t) => t.asset.size, f: (t) => A.fmtBytes(t.asset.size) },
    { k: 'res', l: 'In build', w: '96px', n: 1, v: (t) => (t.w ? t.w * t.h : -1), f: (t) => (t.w ? `${t.w}×${t.h}` : '–') },
    { k: 'fmt', l: 'Format', w: '150px', v: (t) => A.formatName(t.format, t.compression) || '', f: (t) => (t.format != null ? A.formatName(t.format, t.compression) : t.bpp ? `~${t.bpp.toFixed(1)} B/px` : '–') },
    { k: 'path', l: 'Texture', w: 'minmax(0,1fr)', v: (t) => t.asset.path, c: 'p' },
    { k: 'why', l: 'Why', w: 'minmax(0,.8fr)', v: (t) => t.reasons.join('; '), c: 'flag' },
  ],
  duplicates: [
    { k: 'wasted', l: 'Wasted', w: '96px', n: 1, v: (r) => r.wasted, f: (r) => (r.grp ? A.fmtBytes(r.wasted) : '') },
    { k: 'size', l: 'Size', w: '84px', n: 1, v: (r) => r.size, f: (r) => A.fmtBytes(r.size) },
    { k: 'path', l: 'Files', w: 'minmax(0,1fr)', v: (r) => r.path, c: 'p' },
  ],
  steps: [
    { k: 'order', l: '#', w: '34px', n: 1, v: (s) => s.order },
    { k: 'name', l: 'Step', w: 'minmax(0,1fr)', v: (s) => s.name },
    { k: 'ms', l: 'Time', w: '84px', n: 1, v: (s) => s.ms, f: (s) => A.fmtDuration(s.ms) },
    { k: 'share', l: 'Share', w: '200px', v: (s) => s.ms, f: (s) => `<div class="mini"><i style="width:${s.share}%"></i></div>`, html: 1 },
  ],
  errors: [
    { k: 'order', l: '#', w: '34px', n: 1, v: (e) => e.order },
    { k: 'msg', l: 'Message', w: 'minmax(0,1fr)', v: (e) => e.msg, c: 'err' },
  ],
};

function tableRows() {
  const an = S.an, b = S.build;
  if (!an) return [];
  const q = S.filter.trim().toLowerCase();
  const match = (p) => !q || p.toLowerCase().includes(q);
  const [sk, sd] = S.sort[S.tab];
  const col = COLS[S.tab].find((c) => c.k === sk) || COLS[S.tab][0];
  const by = (x, y) => { const a = col.v(x), c = col.v(y); return (a < c ? -1 : a > c ? 1 : 0) * sd; };
  if (S.tab === 'assets') {
    const flags = assetFlags(an);
    return an.assets.filter((a) => match(a.path)).map((a) => ({ ...a, _flags: (flags.get(a.path) || []).join(' · ') })).sort(by);
  }
  if (S.tab === 'textures') return an.textures.filter((t) => (!S.onlyFlagged || t.flagged) && match(t.asset.path)).sort(by);
  if (S.tab === 'duplicates') {
    const out = [];
    const groups = an.duplicates.filter((d) => d.assets.some((a) => match(a.path))).slice().sort((x, y) => (x[sk] - y[sk] || 0) * sd || y.wasted - x.wasted);
    for (const d of groups) {
      out.push({ grp: 1, wasted: d.wasted, size: d.size, path: `${d.assets.length} copies${d.confirmed ? ' · identical content' : ' · same name and size (not verified)'}` });
      for (const a of d.assets) out.push({ wasted: d.wasted, size: a.size, path: a.path, asset: a });
    }
    return out;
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
  $('cntAssets').textContent = an ? an.assets.length : 0;
  $('cntTextures').textContent = an ? an.textures.filter((t) => t.flagged).length : 0;
  $('cntDuplicates').textContent = an ? an.duplicates.length : 0;
  $('cntErrors').textContent = S.build ? S.build.errors.length : 0;
  $('onlyWrap').hidden = S.tab !== 'textures';
  const cols = COLS[S.tab];
  const tpl = cols.map((c) => c.w).join(' ');
  const [sk, sd] = S.sort[S.tab];
  $('thead').style.gridTemplateColumns = tpl;
  $('thead').innerHTML = cols.map((c) => `<span data-k="${c.k}" class="${c.k === sk ? 'sorted' : ''}" style="${c.n ? 'text-align:right' : ''}">${esc(c.l)}${c.k === sk ? (sd < 0 ? ' ↓' : ' ↑') : ''}</span>`).join('');
  S.rows = tableRows();
  $('tsize').style.height = `${S.rows.length * ROW_H}px`;
  $('tbody').scrollTop = Math.min($('tbody').scrollTop, Math.max(0, S.rows.length * ROW_H - $('tbody').clientHeight));
  drawRows();
}

function drawRows() {
  const body = $('tbody'), rows = $('trows');
  const cols = COLS[S.tab], tpl = cols.map((c) => c.w).join(' ');
  if (!S.rows.length) {
    const msg = !S.build ? '' : S.tab === 'textures' ? (S.onlyFlagged ? 'No heavy textures. Untick “Only flagged” to see every texture.' : 'No textures in this build.')
      : S.tab === 'duplicates' ? 'No duplicate files found.' : S.tab === 'errors' ? 'No errors logged during this build.' : S.filter ? 'Nothing matches the filter.' : 'Nothing to show.';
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
  if (trail) { S.mapPath = trail.slice(0, -1); }
  renderCrumbs(); renderMap();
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

// ---------------- export ----------------
async function doExport(kind) {
  $('exportModal').hidden = true;
  const b = S.build; if (!b) return;
  const stem = `BuildLens-${R.projectName(b.projectPath)}-${b.platform}-${b.time ? new Date(b.time).toISOString().slice(0, 16).replace(/[:T]/g, '') : b.id}`.replace(/[^\w.-]+/g, '_');
  const path = await T.dialog.save({ defaultPath: `${stem}.${kind}`, filters: [kind === 'csv' ? { name: 'CSV', extensions: ['csv'] } : { name: 'HTML report', extensions: ['html'] }] });
  if (!path) return;
  try {
    const text = kind === 'csv' ? toCSV(S.an.build, S.an) : toHTML(S.an.build, S.an, A.buildTree(S.an.assets, 'folder', A.unlistedBytes(S.an.build)), KIND_COLORS);
    await inv('write_text', { path, text });
    toast(`Exported ${path.split(/[\\/]/).pop()}`);
  } catch (e) { toast(`Export failed: ${e}`, true); }
}

// ---------------- events ----------------
function wire() {
  $('selProject').onchange = () => {
    const first = S.index.builds.find((b) => b.project === $('selProject').value);
    if (first) selectBuild(first.id);
  };
  $('selBuild').onchange = () => selectBuild($('selBuild').value);
  $('btnOpenLog').onclick = openLogDialog;
  $('btnExport').onclick = () => { $('exportModal').hidden = false; };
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
    catch (e) { toast(String(e), true); $('setAutostart').checked = await inv('get_autostart'); }
  };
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
    const [sk, sd] = S.sort[S.tab];
    const col = COLS[S.tab].find((c) => c.k === k);
    S.sort[S.tab] = [k, sk === k ? -sd : col.n || k === 'wasted' ? -1 : 1];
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
    if (c.folder) { S.mapPath = [...S.mapPath, ...c.trail]; S.hover = null; $('tip').hidden = true; renderCrumbs(); renderMap(); }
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

  window.addEventListener('keydown', (e) => {
    const inField = e.target.matches('input, select');
    if (e.key === 'Escape') { $('settingsModal').hidden = true; $('exportModal').hidden = true; }
    if (e.ctrlKey && e.key.toLowerCase() === 'o') { e.preventDefault(); openLogDialog(); }
    if (e.ctrlKey && e.key.toLowerCase() === 'e' && S.build) { e.preventDefault(); $('exportModal').hidden = false; }
    if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); $('filter').focus(); $('filter').select(); }
    if (!inField && e.key === 'Backspace') { e.preventDefault(); mapUp(); }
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

async function openLogDialog() {
  const p = await T.dialog.open({ filters: [{ name: 'Unity log', extensions: ['log', 'txt'] }, { name: 'All files', extensions: ['*'] }] });
  if (p) await openLog(p);
}
async function openLog(path) {
  try {
    const { builds } = await importFile(path);
    if (!builds.length) { toast('No builds found in that file. Unity writes the size report only for finished builds.', true); return; }
    renderSelectors(); renderStatus();
    await selectBuild(builds[builds.length - 1].id);
  } catch (e) { toast(`Couldn't read the log: ${e}`, true); }
}

async function pickProjectFolder() {
  const b = S.build; if (!b) return;
  const d = await T.dialog.open({ directory: true, defaultPath: S.settings.roots[S.project] || undefined });
  if (!d) return;
  if (!(await inv('dir_exists', { path: pj(d, 'Assets') }))) { toast('That folder has no “Assets” folder. Pick the root of the Unity project.', true); return; }
  S.settings.roots[S.project] = d; saveSettings();
  scanProject(b, S.an, ++S.token);
}

async function openSettings() {
  $('setTray').checked = S.settings.closeToTray;
  $('setLog').textContent = S.logs.current;
  $('setData').textContent = histDir();
  $('settingsModal').hidden = false;
  try { $('setAutostart').checked = await inv('get_autostart'); } catch { /* not on Windows */ }
}

let toastT = 0;
function toast(msg, err) { const t = $('toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), err ? 6000 : 3500); }
function status(msg) { $('status').textContent = msg; }

// ---------------- start ----------------
async function init() {
  readColors();
  wire();
  S.dataDir = await inv('data_dir');
  S.settings = { ...S.settings, ...(await readJSON(pj(S.dataDir, 'settings.json'), {})) };
  S.index = await readJSON(pj(histDir(), 'index.json'), H.emptyIndex());
  for (const x of document.querySelectorAll('#groupSeg button')) x.classList.toggle('on', x.dataset.g === S.settings.groupBy);
  $('showUnlisted').checked = S.settings.showUnlisted;
  applySplit();
  inv('set_close_to_tray', { enabled: S.settings.closeToTray });
  S.logs = await inv('log_paths');
  try { await importFile(S.logs.previous, { quiet: true }); } catch (e) { console.warn(e); }
  S.watch.path = S.logs.current;
  await pollLog();
  S.watch.started = true;
  inv('watch_file', { path: S.logs.current });
  setInterval(pollLog, 15000);     // safety net; the Rust watcher normally triggers pollLog
  const pick = S.index.builds[0];   // newest build first
  if (pick) await selectBuild(pick.id); else renderAll();
  status(S.index.builds.length ? 'Ready.' : 'No builds yet. Waiting for Unity…');
}

init().catch((e) => { console.error(e); toast(`Startup failed: ${e}`, true); });
