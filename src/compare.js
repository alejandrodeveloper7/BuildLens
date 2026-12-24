// Build comparison. Pure: two builds in, differences out. No DOM, no Tauri, no globals.
import { kindOf, unlistedBytes } from './assets.js';

/**
 * Per-asset differences between a base build (before) and the current build (after).
 * @param {{assets:{size:number,path:string,kind?:string}[]}} base
 * @param {{assets:{size:number,path:string,kind?:string}[]}} cur
 * @returns {{path:string, kind:string, size:number, before:number, delta:number,
 *   status:'added'|'removed'|'grown'|'shrunk'|'same'}[]} size = after (0 when removed)
 */
export function diffAssets(base, cur) {
  const sum = (list) => {
    const m = new Map();
    for (const a of list) {
      const e = m.get(a.path);
      if (e) e.size += a.size; else m.set(a.path, { size: a.size, kind: a.kind || kindOf(a.path) });
    }
    return m;
  };
  const before = sum(base.assets), after = sum(cur.assets);
  const out = [];
  for (const [path, a] of after) {
    const b = before.get(path);
    out.push(entry(path, a.kind, a.size, b ? b.size : 0, b ? null : 'added'));
  }
  for (const [path, b] of before) if (!after.has(path)) out.push(entry(path, b.kind, 0, b.size, 'removed'));
  return out;
}

function entry(path, kind, size, before, status) {
  const delta = size - before;
  return { path, kind, size, before, delta, status: status || (delta > 0 ? 'grown' : delta < 0 ? 'shrunk' : 'same') };
}

/** The two builds in time order: [older, newer]. Changes always read from older to newer (D-022). */
export function chronological(a, b) {
  return (a.time || 0) <= (b.time || 0) ? [a, b] : [b, a];
}

/**
 * Diff entries as seen from the selected build: `size` = selected build, `other` = the compared build.
 * `delta` and `status` keep the older → newer direction whichever build is selected.
 * @param {ReturnType<typeof diffAssets>} diffs from diffAssets(older, newer)
 * @param {boolean} selectedIsNewer
 */
export function orientDiff(diffs, selectedIsNewer) {
  return diffs.map((d) => ({ ...d, size: selectedIsNewer ? d.size : d.before, other: selectedIsNewer ? d.before : d.size }));
}

/**
 * Build steps of two builds (older, newer), matched by name (durations of repeated names summed).
 * Entries use the same fields as diffAssets so orientDiff works on them: `size` = ms in the newer build,
 * `before` = ms in the older one. Order: the newer build's step order, then steps only the older had.
 * @returns {{name:string, order:number, size:number, before:number, delta:number,
 *   status:'added'|'removed'|'grown'|'shrunk'|'same'}[]}
 */
export function diffSteps(older, newer) {
  const sum = (steps) => {
    const m = new Map();
    for (const s of steps || []) m.set(s.name, (m.get(s.name) || 0) + (s.ms || 0));
    return m;
  };
  const a = sum(older.steps), b = sum(newer.steps);
  const out = [];
  for (const [name, ms] of b) out.push(step(name, ms, a.has(name) ? a.get(name) : 0, a.has(name) ? null : 'added'));
  for (const [name, ms] of a) if (!b.has(name)) out.push(step(name, 0, ms, 'removed'));
  out.forEach((s, i) => { s.order = i + 1; });
  return out;
}

function step(name, size, before, status) {
  const delta = size - before;
  return { name, size, before, delta, status: status || (delta > 0 ? 'grown' : delta < 0 ? 'shrunk' : 'same') };
}

/**
 * Totals of a comparison.
 * @returns {{before:number, after:number, delta:number, added:number, removed:number, grown:number,
 *   shrunk:number, byKind:Object<string,{before:number, after:number, delta:number}>}}
 */
export function diffSummary(base, cur, diffs) {
  const s = { before: base.completeSize || 0, after: cur.completeSize || 0, added: 0, removed: 0, grown: 0, shrunk: 0, byKind: {} };
  s.delta = s.after - s.before;
  for (const d of diffs) {
    if (d.status !== 'same') s[d.status]++;
    const k = (s.byKind[d.kind] ||= { before: 0, after: 0, delta: 0 });
    k.before += d.before; k.after += d.size; k.delta += d.delta;
  }
  const ub = unlistedBytes(base), ua = unlistedBytes(cur);
  if (ub || ua) s.byKind.unlisted = { before: ub, after: ua, delta: ua - ub };
  return s;
}

/**
 * Add other / delta to every node of a tree built from orientDiff entries (leaves carry `asset` = the
 * entry). Folders get sums. With `byChange`, children are re-sorted by the size of their change.
 * @returns {object} the same tree, mutated
 */
export function annotateTree(node, { byChange = false } = {}) {
  if (!node.children) {
    const a = node.asset;
    node.other = a ? a.other : node.other ?? 0;
    node.delta = a ? a.delta : node.delta ?? 0;
    return node;
  }
  node.other = 0; node.delta = 0;
  for (const c of node.children) { annotateTree(c, { byChange }); node.other += c.other; node.delta += c.delta; }
  if (byChange) node.children.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta) || y.size - x.size);
  return node;
}

/** Remove unchanged files (and folders left empty) from an annotated tree. Returns a new tree. */
export function onlyChanges(node) {
  if (!node.children) return node.asset && node.asset.status === 'same' ? null : node;
  const children = node.children.map(onlyChanges).filter(Boolean);
  return children.length ? { ...node, children } : null;
}
