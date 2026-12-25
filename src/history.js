// Build history: one entry per build, grouped by game (Unity project). Pure helpers; the app
// stores the index and each build's JSON through Rust (see app.js · history section).
import { projectKey, projectName } from './report.js';

/** Small record kept in history/index.json for every build. */
export function summarize(build) {
  return {
    id: build.id,
    time: build.time,
    platform: build.platform,
    result: build.result,
    editorVersion: build.editorVersion,
    projectPath: build.projectPath,
    project: projectKey(build.projectPath),
    name: projectName(build.projectPath),
    completeSize: build.completeSize,
    totalUser: build.totalUser,
    durationMs: build.durationMs,
    assets: build.assets.length,
    errors: build.errors.length,
    source: build.source || 'log',
    kind: build.kind || 'player',
  };
}

/**
 * Add new builds to the index. Returns the new index and the builds that were not known yet.
 * @param {{builds: object[]}} index
 * @param {object[]} builds parsed builds
 */
export function mergeIndex(index, builds) {
  // Deleted builds stay deleted: re-reading Editor.log must not bring them back.
  const known = new Set([...index.builds.map((b) => b.id), ...(index.deleted || [])]);
  const fresh = builds.filter((b) => !known.has(b.id));
  const all = [...index.builds, ...fresh.map(summarize)].sort((a, b) => (b.time || 0) - (a.time || 0));
  return { index: { ...index, builds: all }, fresh };
}

export function emptyIndex() { return { version: 1, builds: [], projects: {}, deleted: [] }; }

/** Ids of deleted builds kept so they are not imported again (the log rarely holds more than a few). */
export const MAX_DELETED = 5000;

/**
 * Remove builds from the index and remember their ids.
 * @returns {object} new index
 */
export function removeBuilds(index, ids) {
  const drop = new Set(ids);
  const deleted = [...(index.deleted || []).filter((id) => !drop.has(id)), ...drop].slice(-MAX_DELETED);
  return { ...index, builds: index.builds.filter((b) => !drop.has(b.id)), deleted };
}

/**
 * Builds to drop so each game keeps only its newest `keep` builds (0 = keep all).
 * @param {string[]} [protect] ids never dropped (e.g. the build on screen)
 * @returns {string[]} ids, oldest builds of each game first
 */
export function pruneIds(index, keep, protect = []) {
  if (!keep || keep < 1) return [];
  const safe = new Set(protect), seen = new Map(), out = [];
  const byTime = [...index.builds].sort((a, b) => (b.time || 0) - (a.time || 0));
  for (const b of byTime) {
    const n = (seen.get(b.project) || 0) + 1;
    seen.set(b.project, n);
    if (n > keep && !safe.has(b.id)) out.push(b.id);
  }
  return out.reverse();
}

/** Builds of a game that did not succeed. */
export function failedBuilds(index, project) {
  return index.builds.filter((b) => b.project === project && b.result !== 'Success');
}

/**
 * Games in the index, most recent build first.
 * @returns {{key:string, name:string, path:string, last:number, count:number}[]}
 */
export function projects(index) {
  const m = new Map();
  for (const b of index.builds) {
    const p = m.get(b.project) || { key: b.project, name: b.name, path: b.projectPath, last: 0, count: 0 };
    p.count++;
    if ((b.time || 0) > p.last) p.last = b.time || 0;
    m.set(b.project, p);
  }
  return [...m.values()].sort((a, b) => b.last - a.last);
}

/** File name for a build's JSON (safe on Windows). */
export function buildFile(id) { return `build-${String(id).replace(/[^\w.-]/g, '_')}.json`; }
