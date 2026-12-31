// Reports written by the optional Unity Editor script (src/unity/BuildLensReport.cs). Pure: JSON in, builds out.
//
// Unity's BuildReport has the exact size of every asset in the build, including what Editor.log
// leaves "not itemized". The script saves one JSON per Player build; here we read it and either
// enrich the matching Editor.log build or turn it into a build of its own (D-025).
import { BUILD_TARGETS, projectKey } from './report.js';

export const REPORT_FORMAT = 'buildlens-report';
export const REPORT_VERSION = 1;
/** A report and a log build are the same build if they end within this window (and match game + platform). */
export const MATCH_WINDOW_MS = 10 * 60 * 1000;

/** Parse a report file. Returns null when the text is not a BuildLens report we understand. */
export function parseReport(text) {
  let r;
  try { r = JSON.parse(text); } catch { return null; }
  if (!r || r.format !== REPORT_FORMAT || !(r.version >= 1) || r.version > REPORT_VERSION || !r.guid) return null;
  r.assets = Array.isArray(r.assets) ? r.assets.filter((a) => a && typeof a.path === 'string' && a.size >= 0) : [];
  r.steps = Array.isArray(r.steps) ? r.steps : [];
  r.files = Array.isArray(r.files) ? r.files : [];
  r.packed = Array.isArray(r.packed) ? r.packed : [];
  return r;
}

/** Bytes in the build according to the report: every packed file, overhead included. */
export function packedTotal(r) {
  return r.packed.length ? r.packed.reduce((s, p) => s + (p.size || 0), 0) : r.assets.reduce((s, a) => s + a.size, 0);
}

function result(r) {
  if (r.result === 'Succeeded') return 'Success';
  if (r.result === 'Failed') return 'Failure';
  if (r.result === 'Cancelled') return 'Cancelled';
  return r.assets.length ? 'Success' : 'Unknown';   // the script only runs after a build that produced content
}

/** Asset list in the build's shape ({size, pct, path}), largest first, pct of `total`. */
export function reportAssets(r, total) {
  return r.assets
    .map((a) => ({ size: a.size, pct: total ? Math.round((1000 * a.size) / total) / 10 : 0, path: a.path }))
    .sort((x, y) => y.size - x.size);
}

/** Info kept on a build that has a report. */
function reportInfo(r) {
  return {
    guid: r.guid, final: !!r.final, outputPath: r.outputPath || '', outputSize: r.totalSize || 0,
    files: r.files.map((f) => ({ path: f.path, role: f.role, size: f.size })),
    packed: r.packed.map((p) => ({ file: p.file, size: p.size, overhead: p.overhead })),
  };
}

/** A build made only from a report (no matching Editor.log build). */
export function reportToBuild(r) {
  const total = packedTotal(r);
  const lvl = r.steps.some((s) => s.depth === 1) ? 1 : 0;   // depth 0 is the whole build
  const top = r.steps.filter((s) => (s.depth || 0) === lvl);
  return {
    id: `r-${r.guid}`,
    target: r.target, platform: BUILD_TARGETS[r.target] || r.platform || `Target ${r.target}`,
    editorVersion: (r.unity || '').split(' ')[0] || null,
    projectPath: r.projectPath || null, projectSource: 'report',
    result: result(r), time: r.endedAt || r.writtenAt || null, durationMs: r.totalTimeMs ?? null, processId: null,
    steps: top.map((s) => ({ name: s.name, ms: s.ms })),
    categories: {}, totalUser: r.assets.filter((a) => a.path.startsWith('Assets/')).reduce((s, a) => s + a.size, 0),
    completeSize: total, assets: reportAssets(r, total), errors: [],
    source: 'report', report: reportInfo(r),
  };
}

/** Same build with the report's exact asset list. Log data (errors, steps, categories, complete size) is kept. */
export function applyReport(build, r) {
  const total = build.completeSize || packedTotal(r);
  return { ...build, assets: reportAssets(r, total), source: 'report', report: reportInfo(r) };
}

/**
 * Find the Editor.log build a report belongs to: same game and platform, a successful build with no
 * report yet, finished close to when the report was written. Closest wins.
 * @param {{id:string, project:string, platform:string, time:number, durationMs:number, result:string, source?:string}[]} builds index entries
 * @returns {string|null} build id
 */
export function matchReport(r, builds) {
  const key = projectKey(r.projectPath), platform = BUILD_TARGETS[r.target] || r.platform;
  const end = r.writtenAt || r.endedAt;
  if (!end) return null;
  let best = null, gap = Infinity;
  for (const b of builds) {
    if (b.project !== key || b.platform !== platform || b.result !== 'Success' || b.source === 'report' || !b.time) continue;
    // The log's build time is close to the start or the end of the build, depending on the Unity version.
    const d = Math.min(Math.abs(end - b.time), Math.abs(end - (b.durationMs || 0) - b.time));
    if (d < MATCH_WINDOW_MS && d < gap) { best = b.id; gap = d; }
  }
  return best;
}

// ---------------- Addressables and AssetBundles (D-026) ----------------
export const ADDR_FORMAT = 'buildlens-addressables';
export const ADDR_VERSION = 1;
/** Build kinds besides player builds. Their assets are bundle contents, paths `<group>/<bundle>/<asset>`. */
export const BUNDLE_KINDS = { addressables: 'Addressables', assetbundles: 'AssetBundles' };

/** Parse an Addressables layout saved by the Unity script. Null when it isn't one. */
export function parseAddressables(text) {
  let r;
  try { r = JSON.parse(text); } catch { return null; }
  if (!r || r.format !== ADDR_FORMAT || !(r.version >= 1) || r.version > ADDR_VERSION) return null;
  r.groups = (Array.isArray(r.groups) ? r.groups : []).map((g) => ({
    name: String(g.name || 'Group'),
    bundles: (Array.isArray(g.bundles) ? g.bundles : []).map((b) => ({
      name: String(b.name || 'bundle'), fileSize: b.fileSize || 0, compression: b.compression || '',
      dependencies: Array.isArray(b.dependencies) ? b.dependencies.filter(Boolean) : [],
      assets: (Array.isArray(b.assets) ? b.assets : []).filter((a) => a && a.path),
    })),
  }));
  return r;
}

/** Bundle info kept on a bundle build (`build.bundles`). */
function bundleInfo(group, b) {
  return { group, name: b.name, fileSize: b.fileSize || 0, compression: b.compression || '', dependencies: b.dependencies || [], assets: b.assets.length };
}

/** Bundle name without the 32-character hash Addressables appends, so paths stay short and match across builds. */
export function bundleLabel(name) {
  return String(name).replace(/_[0-9a-f]{32}(?=\.bundle$)/, '');
}

/** A build of kind 'addressables': one asset entry per asset per bundle (implicit ones flagged). */
export function addressablesToBuild(r) {
  const assets = [], bundles = [];
  for (const g of r.groups) {
    for (const b of g.bundles) {
      bundles.push(bundleInfo(g.name, b));
      for (const a of b.assets) {
        assets.push({ size: a.size || 0, path: `${g.name}/${bundleLabel(b.name)}/${a.path.replace(/^Assets\//, '')}`, src: a.path, bundle: b.name, implicit: !!a.implicitAsset, address: a.address || '' });
      }
    }
  }
  const total = assets.reduce((s, a) => s + a.size, 0);
  assets.sort((x, y) => y.size - x.size);
  for (const a of assets) a.pct = total ? Math.round((1000 * a.size) / total) / 10 : 0;
  return {
    id: `a-${r.writtenAt || r.startedAt || 0}`, kind: 'addressables',
    target: r.target, platform: BUILD_TARGETS[r.target] || r.platform || 'Unknown',
    editorVersion: (r.unity || '').split(' ')[0] || null, projectPath: r.projectPath || null, projectSource: 'report',
    result: 'Success', time: r.writtenAt || null, durationMs: r.durationMs ?? null, processId: null,
    steps: [], categories: {}, totalUser: assets.filter((a) => a.src.startsWith('Assets/')).reduce((s, a) => s + a.size, 0),
    completeSize: total, assets, errors: [], source: 'report',
    bundles, outputSize: bundles.reduce((s, b) => s + b.fileSize, 0), packageVersion: r.packageVersion || '',
  };
}

/**
 * Parse a classic AssetBundle `.manifest` (YAML written by BuildPipeline.BuildAssetBundles).
 * Returns null for the folder's main manifest (it lists bundles, not assets).
 * @returns {{crc:string, assets:string[], dependencies:string[]}|null}
 */
export function parseManifest(text) {
  if (/^AssetBundleManifest:/m.test(text)) return null;
  const out = { crc: '', assets: [], dependencies: [] };
  let list = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '');
    let m;
    if ((m = /^CRC:\s*(\d+)/.exec(line))) { out.crc = m[1]; list = null; continue; }
    if (/^Assets:/.test(line)) { list = out.assets; if (/\[\]\s*$/.test(line)) list = null; continue; }
    if (/^Dependencies:/.test(line)) { list = out.dependencies; if (/\[\]\s*$/.test(line)) list = null; continue; }
    if (list && (m = /^- (.+)$/.exec(line))) { list.push(m[1].trim()); continue; }
    if (/^\S/.test(line)) list = null;   // next top-level key
  }
  return out;
}

/**
 * A build of kind 'assetbundles' from a bundle folder. Unity records no per-asset sizes for classic
 * bundles, so each bundle is one entry (its file size), typed by the kind most of its assets have.
 * @param {{folder:string, projectPath:string|null, time:number, bundles:{name:string, size:number, manifest:object}[]}} f
 * @param {(path:string)=>string} kindOf from assets.js
 */
export function assetBundlesToBuild(f, kindOf) {
  const total = f.bundles.reduce((s, b) => s + b.size, 0);
  const assets = f.bundles.map((b) => {
    const count = {};
    for (const p of b.manifest.assets) { const k = kindOf(p); count[k] = (count[k] || 0) + 1; }
    const kind = Object.entries(count).sort((x, y) => y[1] - x[1])[0]?.[0] || 'other';
    return { size: b.size, pct: total ? Math.round((1000 * b.size) / total) / 10 : 0, path: `AssetBundles/${b.name}`, kind, bundle: b.name, contains: b.manifest.assets.slice(0, 500) };
  }).sort((x, y) => y.size - x.size);
  let h = 2166136261;
  for (const c of `${f.folder}|${f.time}|${total}`) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return {
    id: `b-${h.toString(16)}`, kind: 'assetbundles', target: null, platform: 'AssetBundles',
    editorVersion: null, projectPath: f.projectPath || null, projectSource: 'folder',
    result: 'Success', time: f.time || null, durationMs: null, processId: null,
    steps: [], categories: {}, totalUser: null, completeSize: total, assets, errors: [], source: 'folder', folder: f.folder,
    bundles: f.bundles.map((b) => ({ group: '', name: b.name, fileSize: b.size, compression: '', dependencies: b.manifest.dependencies, assets: b.manifest.assets.length })),
    outputSize: total,
  };
}

/** Version of a BuildLens Unity script from its first lines ("BuildLens script version N"); 1 when it has none. */
export function scriptVersion(text) {
  const m = /BuildLens script version (\d+)/.exec(String(text || '').slice(0, 400));
  return m ? +m[1] : 1;
}
