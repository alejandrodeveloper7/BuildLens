// Editor.log parsing. Pure: text in, data out. No DOM, no Tauri, no globals.
//
// A Unity Editor.log can hold several builds and even several Editor sessions (two Editors
// writing to the same file, see M-001). We walk it line by line and keep a small context
// (Unity version, project path) that later lines update.

/** Unity's BuildTarget enum values seen in "BuildPlayer: start building target N". */
export const BUILD_TARGETS = {
  2: 'macOS', 5: 'Windows (32-bit)', 9: 'iOS', 13: 'Android', 19: 'Windows', 20: 'WebGL',
  21: 'UWP', 24: 'Linux', 31: 'PS4', 33: 'Xbox One', 37: 'tvOS', 38: 'Switch',
  42: 'Xbox Series', 43: 'Xbox One (GDK)', 44: 'PS5', 45: 'Embedded Linux', 46: 'QNX', 47: 'visionOS',
};

/** Report category names as Unity prints them → short keys. */
export const CATEGORIES = {
  'Textures': 'textures', 'Meshes': 'meshes', 'Animations': 'animations', 'Sounds': 'sounds',
  'Shaders': 'shaders', 'Other Assets': 'other', 'Levels': 'levels', 'Scripts': 'scripts',
  'Included DLLs': 'dlls', 'File headers': 'headers',
};

const UNIT = { b: 1, bytes: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4 };

/** "21.3 mb" → bytes (Unity uses 1024-based units and one decimal). */
export function parseSize(num, unit) {
  return Math.round(parseFloat(num) * (UNIT[unit.toLowerCase()] || 1));
}

const RE = {
  cmdProject: /^-projectpath$/i,
  changedProject: /^Successfully changed project path to: (.+)$/,
  workingDir: /^WorkingDir: (.+)$/,
  layout: /^\[LAYOUT\] About to save layout (.+?)[\\/]UserSettings[\\/]/,
  version: /Version is '([^' ]+)/,
  utp: /^##utp:(\{.*\})\s*$/,
  start: /^BuildPlayer: start building target (\d+)/,
  finished: /^Build Finished, Result: (\w+)/,
  completed: /^Build completed with a result of '(\w+)' in \d+ seconds \((\d+) ms\)/,
  category: /^([A-Za-z][A-Za-z ]*?)\s{2,}([\d.]+) (b|bytes|kb|mb|gb|tb)\s+([\d.]+)%/i,
  complete: /^Complete build size\s+([\d.]+) (b|bytes|kb|mb|gb|tb)/i,
  asset: /^\s*([\d.]+) (b|bytes|kb|mb|gb|tb)\s+([\d.]+)% (.+?)\s*$/i,
  error: /(error CS\d+|^Error building|BuildFailedException|^Build failure|^UnityException|Error: |Build failed)/,
};

/** Normalize a project path for comparisons and history keys: forward slashes, lower case. */
export function projectKey(path) {
  return path ? path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() : 'unknown';
}

/** Last folder name of a project path, used as the game's display name. */
export function projectName(path) {
  return path ? path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() : 'Unknown project';
}

/**
 * Create a parse context. Keep it between calls when the log is read in pieces (watch mode).
 * @returns {{editorVersion:string|null, projectPath:string|null}}
 */
export function newContext() { return { editorVersion: null, projectPath: null, cmdNext: false }; }

/**
 * Parse Editor.log text.
 * @param {string} text whole log or the part after `consumed` of a previous call
 * @param {object} [ctx] context from newContext() or a previous call (mutated)
 * @returns {{builds: Build[], ctx: object, consumed: number}}
 *   consumed = number of characters that are fully processed. The caller may drop them and pass
 *   the rest (plus newly appended text) next time. A build that started but has not finished yet
 *   stays unconsumed so it is parsed again once complete.
 */
export function parseEditorLog(text, ctx = newContext()) {
  const builds = [];
  let cur = null;         // build being read
  let section = null;     // 'categories' | 'assets' inside a Build Report
  let consumed = 0;       // char offset after the last line that is safe to drop
  let pos = 0;

  while (pos < text.length) {
    let nl = text.indexOf('\n', pos);
    if (nl < 0) break;                      // incomplete last line: leave it for the next call
    let line = text.slice(pos, nl);
    if (line.endsWith('\r')) line = line.slice(0, -1);
    const lineStart = pos;
    pos = nl + 1;

    // ---- context (Unity version, project path) ----
    if (ctx.cmdNext) { ctx.cmdNext = false; if (line.trim()) setProject(ctx, line.trim(), cur, 'cmd'); }
    else if (RE.cmdProject.test(line)) ctx.cmdNext = true;
    let m;
    if ((m = RE.changedProject.exec(line))) setProject(ctx, m[1].trim(), cur, 'cmd');
    else if ((m = RE.workingDir.exec(line))) setProject(ctx, m[1].trim(), cur, 'work');
    else if ((m = RE.layout.exec(line))) setProject(ctx, m[1].trim(), cur, 'layout');
    if (line.startsWith('Built from') && (m = RE.version.exec(line))) ctx.editorVersion = m[1];

    if ((m = RE.utp.exec(line))) {
      let j = null;
      try { j = JSON.parse(m[1]); } catch { /* ignore broken utp lines */ }
      if (j && j.type === 'EditorInfo' && j.editorVersion) ctx.editorVersion = j.editorVersion.split(' ')[0];
      if (j && j.type === 'PlayerBuildInfo' && cur) {
        cur.time = j.time || cur.time;
        cur.durationMs = j.duration ?? cur.durationMs;
        cur.processId = j.processId ?? null;
        cur.steps = (j.steps || []).map((s) => ({ name: s.description, ms: s.duration }));
        if (cur.result) { finish(); consumed = pos; }
      }
      continue;
    }

    // ---- build boundaries ----
    if ((m = RE.start.exec(line))) {
      if (cur) { cur.result = cur.result || 'Unknown'; finish(); }
      cur = {
        target: +m[1], platform: BUILD_TARGETS[+m[1]] || `Target ${m[1]}`,
        editorVersion: ctx.editorVersion, projectPath: ctx.projectPath, projectSource: 'ctx',
        result: null, time: null, durationMs: null, processId: null, steps: [],
        categories: {}, totalUser: null, completeSize: null, assets: [], errors: [], startOffset: lineStart,
      };
      section = null;
      continue;
    }
    if (!cur) { consumed = pos; continue; }

    if ((m = RE.finished.exec(line))) { cur.result = m[1]; cur.finishedAt = pos; section = null; continue; }
    if ((m = RE.completed.exec(line))) {
      // Comes after "Build Finished" (and after the utp line, if any).
      if (cur.durationMs == null) cur.durationMs = +m[2];
      if (!cur.result) cur.result = m[1] === 'Succeeded' ? 'Success' : 'Failure';
      finish(); consumed = pos; continue;
    }

    // ---- Build Report ----
    if (line === 'Build Report') { section = 'report'; continue; }
    if (section === 'report' && line.startsWith('Uncompressed usage by category')) { section = 'categories'; continue; }
    if (section === 'categories') {
      if ((m = RE.complete.exec(line))) { cur.completeSize = parseSize(m[1], m[2]); continue; }
      if (line.startsWith('Used Assets and files')) { section = 'assets'; continue; }
      if ((m = RE.category.exec(line))) {
        const bytes = parseSize(m[2], m[3]);
        if (m[1] === 'Total User Assets') cur.totalUser = bytes;
        else cur.categories[CATEGORIES[m[1]] || m[1].toLowerCase()] = bytes;
        continue;
      }
    }
    if (section === 'assets') {
      if ((m = RE.asset.exec(line))) {
        cur.assets.push({ size: parseSize(m[1], m[2]), pct: parseFloat(m[3]), path: m[4] });
        continue;
      }
      if (line.startsWith('---') || !line.trim()) { section = null; continue; }
    }

    // ---- errors (failed builds) ----
    if (cur.errors.length < 200 && RE.error.test(line) && !line.startsWith('UnityEngine.') && !line.startsWith('UnityEditor.')) {
      const e = line.trim();
      if (!cur.errors.includes(e)) cur.errors.push(e);
    }
  }

  // Old Unity versions may print neither a utp line nor "Build completed": close a finished build
  // once plenty of text follows it.
  if (cur && cur.result && text.length - cur.finishedAt > 20000) { finish(); consumed = lastNewline(text); }
  // A build that has not finished stays pending; everything before it is consumed.
  if (cur) consumed = Math.min(Math.max(consumed, 0), cur.startOffset);
  else consumed = Math.max(consumed, lastNewline(text));
  return { builds, ctx, consumed };

  function finish() {
    if (!cur) return;
    delete cur.startOffset; delete cur.finishedAt; delete cur.projectSource;
    cur.id = buildId(cur);
    builds.push(cur);
    cur = null; section = null;
  }
}

function lastNewline(text) { const i = text.lastIndexOf('\n'); return i < 0 ? 0 : i + 1; }

// Project hints, strongest first. Inside a build we prefer WorkingDir (written by the build's own
// compile steps) over whatever came before the build started.
const RANK = { ctx: 0, layout: 1, work: 2, cmd: 3 };
function setProject(ctx, path, cur, source) {
  // Build steps run inside the project (e.g. <project>/Library/Bee/Android/...): keep the root.
  path = path.replace(/\//g, '\\').replace(/\\(Library|Temp)\\.+$/i, '');
  ctx.projectPath = path;
  if (cur && RANK[source] >= RANK[cur.projectSource]) { cur.projectPath = ctx.projectPath; cur.projectSource = source; }
}

/** Stable id for a build: utp time + pid when present, else a hash of its content. */
export function buildId(b) {
  if (b.time) return `${b.time}-${b.processId ?? 0}`;
  let h = 2166136261;
  const s = `${b.target}|${b.result}|${b.completeSize}|${b.assets.length}|${b.assets.slice(0, 20).map((a) => a.path + a.size).join('|')}|${b.errors.slice(0, 5).join('|')}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return `h${h.toString(16)}`;
}

/**
 * Incremental reader state for watch mode. Feed it appended text; it returns finished builds.
 * Keeps at most the text of one unfinished build in memory.
 */
export function createLogReader() {
  return { ctx: newContext(), pending: '' };
}
export function feedLog(reader, chunk) {
  const text = reader.pending + chunk;
  const r = parseEditorLog(text, reader.ctx);
  reader.pending = text.slice(r.consumed);
  // Safety net: a build that never finishes (Unity crashed) must not keep growing forever.
  if (reader.pending.length > 64 * 1024 * 1024) reader.pending = '';
  return r.builds;
}
