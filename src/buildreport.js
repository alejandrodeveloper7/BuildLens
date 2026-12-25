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
