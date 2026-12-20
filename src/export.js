// Report export (CSV and a standalone HTML page). Pure: data in, text out.
import { fmtBytes, fmtDuration, fmtPct, KIND_LABEL, sizeByKind, KINDS } from './assets.js';
import { projectName } from './report.js';
import { treemapSVG } from './treemap.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/**
 * One row per asset: path, kind, bytes, % of build, flags.
 * @param {object} build
 * @param {{textures:object[], duplicates:object[]}} an analysis from the app
 */
export function toCSV(build, an) {
  const flags = assetFlags(an);
  const rows = [['Path', 'Type', 'Bytes', 'Size', 'Percent of build', 'Flags']];
  for (const a of build.assets) {
    rows.push([a.path, KIND_LABEL[a.kind] || a.kind, a.size, fmtBytes(a.size), a.pct, (flags.get(a.path) || []).join(' | ')]);
  }
  return '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** path → list of short flags, from texture checks and duplicate groups. */
export function assetFlags(an) {
  const m = new Map();
  const add = (p, f) => { if (!m.has(p)) m.set(p, []); m.get(p).push(f); };
  for (const t of an.textures) {
    if (t.uncompressed) add(t.asset.path, 'Uncompressed');
    if (t.oversized) add(t.asset.path, 'Oversized');
    if (t.heavy) add(t.asset.path, 'Heavy');
  }
  for (const d of an.duplicates) for (const a of d.assets) add(a.path, d.confirmed ? 'Duplicate' : 'Possible duplicate');
  return m;
}

/**
 * Standalone HTML report (dark, no scripts).
 * @param {Object<string,string>} colors kind → CSS color (read from styles.css by the app)
 */
export function toHTML(build, an, tree, colors) {
  const kinds = sizeByKind(build);
  const total = build.completeSize || 0;
  const date = build.time ? new Date(build.time).toLocaleString() : '';
  const heavy = an.textures.filter((t) => t.flagged);
  const wasted = an.duplicates.reduce((s, d) => s + d.wasted, 0);
  const top = build.assets.slice(0, 300);
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>BuildLens · ${esc(projectName(build.projectPath))} · ${esc(build.platform)}</title>
<style>
body{margin:0;padding:28px 36px;background:#121318;color:#e7e8ec;font:13px/1.45 "Segoe UI",system-ui,sans-serif}
h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:28px 0 10px;color:#c9cbd3}.dim{color:#9a9eab}
.cards{display:flex;gap:12px;flex-wrap:wrap;margin-top:16px}.card{background:#1a1c22;border:1px solid #2b2e37;border-radius:8px;padding:10px 14px;min-width:130px}
.card b{display:block;font-size:17px}table{border-collapse:collapse;width:100%}td,th{padding:4px 8px;border-bottom:1px solid #23262e;text-align:left;vertical-align:top}
th{color:#9a9eab;font-weight:600}td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px}
.flag{color:#ffb86b}
</style></head><body>
<h1>${esc(projectName(build.projectPath))} · ${esc(build.platform)}</h1>
<div class="dim">${esc(date)} · Unity ${esc(build.editorVersion || '?')} · ${esc(build.result)} · ${esc(fmtDuration(build.durationMs))}</div>
<div class="cards">
<div class="card"><span class="dim">Build size</span><b>${fmtBytes(total)}</b></div>
<div class="card"><span class="dim">Your assets</span><b>${fmtBytes(build.totalUser)}</b></div>
<div class="card"><span class="dim">Flagged textures</span><b>${heavy.length}</b></div>
<div class="card"><span class="dim">Duplicates</span><b>${an.duplicates.length} · ${fmtBytes(wasted)}</b></div>
</div>
<h2>Treemap</h2>${treemapSVG(tree, colors, fmtBytes)}
<h2>By type</h2><table><tr><th>Type</th><th class="n">Size</th><th class="n">Share</th></tr>
${KINDS.filter(([k]) => kinds[k]).map(([k, label]) => `<tr><td><span class="sw" style="background:${colors[k]}"></span>${esc(label)}</td><td class="n">${fmtBytes(kinds[k])}</td><td class="n">${fmtPct(kinds[k], total)}</td></tr>`).join('')}
</table>
${heavy.length ? `<h2>Flagged textures</h2><table><tr><th>Texture</th><th class="n">Size</th><th>Why</th></tr>
${heavy.map((t) => `<tr><td>${esc(t.asset.path)}</td><td class="n">${fmtBytes(t.asset.size)}</td><td class="flag">${esc(t.reasons.join('; '))}</td></tr>`).join('')}</table>` : ''}
${an.duplicates.length ? `<h2>Duplicates</h2><table><tr><th>Files</th><th class="n">Wasted</th></tr>
${an.duplicates.map((d) => `<tr><td>${d.assets.map((a) => esc(a.path)).join('<br>')}${d.confirmed ? '' : ' <span class="dim">(same name and size, not verified)</span>'}</td><td class="n">${fmtBytes(d.wasted)}</td></tr>`).join('')}</table>` : ''}
<h2>Largest assets${build.assets.length > top.length ? ` (top ${top.length} of ${build.assets.length})` : ''}</h2>
<table><tr><th>Asset</th><th>Type</th><th class="n">Size</th><th class="n">Share</th></tr>
${top.map((a) => `<tr><td>${esc(a.path)}</td><td>${esc(KIND_LABEL[a.kind] || '')}</td><td class="n">${fmtBytes(a.size)}</td><td class="n">${a.pct}%</td></tr>`).join('')}
</table>
<p class="dim">Sizes are uncompressed, as Unity reports them in Editor.log. Generated by BuildLens.</p>
</body></html>`;
}
