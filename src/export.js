// Report export (CSV and a standalone HTML page). Pure: data in, text out.
// The pages are in the language of `t` (i18n.js). The CSV files are always in English, so scripts and sheets can rely on them.
import { fmtBytes, fmtDuration, fmtPct, KIND_LABEL, sizeByKind, KINDS } from './assets.js';
import { projectName } from './report.js';
import { treemapSVG } from './treemap.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

const FLAG_LABEL = { uncompressed: 'Uncompressed', oversized: 'Oversized', heavy: 'Heavy', duplicate: 'Duplicate', maybe: 'Possible duplicate', implicit: 'Implicit' };

/**
 * One row per asset: path, kind, bytes, % of build, flags.
 * @param {object} build
 * @param {{textures:object[], duplicates:object[]}} an analysis from the app
 */
export function toCSV(build, an) {
  const flags = assetFlags(an);
  const rows = [['Path', 'Type', 'Bytes', 'Size', 'Percent of build', 'Flags']];
  for (const a of build.assets) {
    rows.push([a.path, KIND_LABEL[a.kind] || a.kind, a.size, fmtBytes(a.size), a.pct, (flags.get(a.path) || []).map((f) => FLAG_LABEL[f]).join(' | ')]);
  }
  return '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/**
 * Comparison as CSV: one row per path that exists in either build, older → newer.
 * @param {object} older @param {object} newer
 * @param {ReturnType<import('./compare.js').diffAssets>} diffs diffAssets(older, newer)
 */
export function compareCSV(older, newer, diffs) {
  const d = (b) => (b.time ? new Date(b.time).toISOString().slice(0, 16).replace('T', ' ') : b.id);
  const rows = [['Path', 'Type', `Bytes ${d(older)}`, `Bytes ${d(newer)}`, 'Change bytes', 'Change', 'Status']];
  const sorted = [...diffs].sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta) || y.size - x.size);
  for (const x of sorted) rows.push([x.path, KIND_LABEL[x.kind] || x.kind, x.before, x.size, x.delta, signedBytes(x.delta), x.status]);
  return '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** "▲ 2.1 MB" grew / "▼ 2.1 MB" shrank / "–". */
export function signedBytes(n) { return n ? `${n > 0 ? '▲' : '▼'} ${fmtBytes(Math.abs(n))}` : '–'; }
function signedMs(n) { return n ? `${n > 0 ? '▲' : '▼'} ${fmtDuration(Math.abs(n))}` : '–'; }

/**
 * Standalone HTML page of a comparison (dark, no scripts): totals, changes by type, changed files, build steps.
 * @param {object} sum diffSummary(older, newer, diffs)
 * @param {object[]} steps diffSteps(older, newer)
 * @param {(key:string, ...args)=>string} t texts of the page
 */
export function compareHTML(older, newer, diffs, sum, steps, colors, t) {
  const date = (b) => (b.time ? new Date(b.time).toLocaleString(t('locale')) : t('noDate'));
  const cls = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'dim');
  const changed = diffs.filter((x) => x.status !== 'same').sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta)).slice(0, 500);
  const kinds = Object.entries(sum.byKind).filter(([, v]) => v.delta).sort((x, y) => Math.abs(y[1].delta) - Math.abs(x[1].delta));
  const pct = sum.before ? ` (${sum.delta >= 0 ? '+' : '−'}${Math.abs((100 * sum.delta) / sum.before).toFixed(1)}%)` : '';
  const badge = (x) => (x.status === 'added' ? `<span class="tag new">${esc(t('delta.new'))}</span>` : x.status === 'removed' ? `<span class="tag gone">${esc(t('delta.gone'))}</span>` : `<span class="${cls(x.delta)}">${signedBytes(x.delta)}</span>`);
  const dt = (older.durationMs != null && newer.durationMs != null) ? newer.durationMs - older.durationMs : null;
  const sizes = ['html.older', 'html.newer', 'col.change'].map((k) => `<th class="n">${t(k)}</th>`).join('');
  return `<!DOCTYPE html>
<html lang="${t('locale').slice(0, 2)}"><head><meta charset="utf-8"><title>BuildLens · ${esc(t('html.comparison'))} · ${esc(projectName(newer.projectPath))} · ${esc(newer.platform)}</title>
<style>
body{margin:0;padding:28px 36px;background:#121318;color:#e7e8ec;font:13px/1.45 "Segoe UI",system-ui,sans-serif}
h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:28px 0 10px;color:#c9cbd3}.dim{color:#9a9eab}
.cards{display:flex;gap:12px;flex-wrap:wrap;margin-top:16px}.card{background:#1a1c22;border:1px solid #2b2e37;border-radius:8px;padding:10px 14px;min-width:130px}
.card b{display:block;font-size:17px}table{border-collapse:collapse;width:100%}td,th{padding:4px 8px;border-bottom:1px solid #23262e;text-align:left;vertical-align:top}
th{color:#9a9eab;font-weight:600}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px}
.up{color:#ff6b7f}.down{color:#4fd18b}.tag{font-size:10.5px;font-weight:600;padding:1px 6px;border-radius:8px;text-transform:uppercase}.new{color:#ffb0bb;background:#3a1f26}.gone{color:#9fe6c2;background:#1a3328}
</style></head><body>
<h1>${esc(projectName(newer.projectPath))} · ${esc(newer.platform)} · ${esc(t('html.comparison'))}</h1>
<div class="dim">${esc(t('html.span', date(older), date(newer)))}</div>
<div class="cards">
<div class="card"><span class="dim">${t('html.buildSize')}</span><b class="${cls(sum.delta)}">${sum.delta ? t(sum.delta > 0 ? 'cmp.grew' : 'cmp.shrank', fmtBytes(Math.abs(sum.delta))) + pct : t('cmp.same')}</b><span class="dim">${fmtBytes(sum.before)} → ${fmtBytes(sum.after)}</span></div>
<div class="card"><span class="dim">${t('col.files')}</span><b>${t('html.newGone', sum.added, sum.removed)}</b><span class="dim">${t('html.bigSmall', sum.grown, sum.shrunk)}</span></div>
${dt != null ? `<div class="card"><span class="dim">${t('buildTime')}</span><b class="${cls(dt)}">${signedMs(dt)}</b><span class="dim">${fmtDuration(older.durationMs)} → ${fmtDuration(newer.durationMs)}</span></div>` : ''}
</div>
${kinds.length ? `<h2>${t('byType')}</h2><table><tr><th>${t('col.type')}</th>${sizes}</tr>
${kinds.map(([k, v]) => `<tr><td><span class="sw" style="background:${colors[k] || '#888'}"></span>${esc(t(`kind.${k}`))}</td><td class="n">${fmtBytes(v.before)}</td><td class="n">${fmtBytes(v.after)}</td><td class="n ${cls(v.delta)}">${signedBytes(v.delta)}</td></tr>`).join('')}</table>` : ''}
<h2>${t('html.changed', changed.length < 500)}</h2>
${changed.length ? `<table><tr><th>${t('html.file')}</th><th>${t('col.type')}</th>${sizes}</tr>
${changed.map((x) => `<tr><td>${esc(x.path)}</td><td>${esc(t(`kind.${x.kind}`))}</td><td class="n">${x.before ? fmtBytes(x.before) : '–'}</td><td class="n">${x.size ? fmtBytes(x.size) : '–'}</td><td class="n">${badge(x)}</td></tr>`).join('')}</table>` : `<p class="dim">${t('html.noChanges')}</p>`}
${steps.length ? `<h2>${t('tab.steps')}</h2><table><tr><th>${t('col.step')}</th>${sizes}</tr>
${steps.map((s) => `<tr><td>${esc(s.name)}</td><td class="n">${s.status === 'added' ? '–' : fmtDuration(s.before)}</td><td class="n">${s.status === 'removed' ? '–' : fmtDuration(s.size)}</td><td class="n ${cls(s.delta)}">${signedMs(s.delta)}</td></tr>`).join('')}</table>` : ''}
<p class="dim">${t('html.foot')}</p>
</body></html>`;
}

/** Why a texture is flagged, in the language of `t`. */
export const whyText = (x, t) => x.reasons.map(([id, ...values]) => t(`why.${id}`, ...values)).join('; ');

/** path → ids of its flags (texts: flag.<id> in i18n.js), from texture checks and duplicate groups. */
export function assetFlags(an) {
  const m = new Map();
  const add = (p, f) => { if (!m.has(p)) m.set(p, []); m.get(p).push(f); };
  for (const t of an.textures) {
    if (t.uncompressed) add(t.asset.path, 'uncompressed');
    if (t.oversized) add(t.asset.path, 'oversized');
    if (t.heavy) add(t.asset.path, 'heavy');
  }
  for (const d of an.duplicates) for (const a of d.assets) add(a.path, d.confirmed ? 'duplicate' : 'maybe');
  for (const a of an.assets || []) if (a.implicit) add(a.path, 'implicit');
  return m;
}

/**
 * Standalone HTML report (dark, no scripts).
 * @param {Object<string,string>} colors kind → CSS color (read from styles.css by the app)
 * @param {(key:string, ...args)=>string} t texts of the page
 */
export function toHTML(build, an, tree, colors, t) {
  const kinds = sizeByKind(build);
  const total = build.completeSize || 0;
  const date = build.time ? new Date(build.time).toLocaleString(t('locale')) : '';
  const heavy = an.textures.filter((t) => t.flagged);
  const wasted = an.duplicates.reduce((s, d) => s + d.wasted, 0);
  const top = build.assets.slice(0, 300);
  return `<!DOCTYPE html>
<html lang="${t('locale').slice(0, 2)}"><head><meta charset="utf-8"><title>BuildLens · ${esc(projectName(build.projectPath))} · ${esc(build.platform)}</title>
<style>
body{margin:0;padding:28px 36px;background:#121318;color:#e7e8ec;font:13px/1.45 "Segoe UI",system-ui,sans-serif}
h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:28px 0 10px;color:#c9cbd3}.dim{color:#9a9eab}
.cards{display:flex;gap:12px;flex-wrap:wrap;margin-top:16px}.card{background:#1a1c22;border:1px solid #2b2e37;border-radius:8px;padding:10px 14px;min-width:130px}
.card b{display:block;font-size:17px}table{border-collapse:collapse;width:100%}td,th{padding:4px 8px;border-bottom:1px solid #23262e;text-align:left;vertical-align:top}
th{color:#9a9eab;font-weight:600}td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px}
.flag{color:#ffb86b}
</style></head><body>
<h1>${esc(projectName(build.projectPath))} · ${esc(build.platform)}</h1>
<div class="dim">${esc(date)} · Unity ${esc(build.editorVersion || '?')} · ${esc(t(`result.${build.result}`))} · ${esc(fmtDuration(build.durationMs))}</div>
<div class="cards">
<div class="card"><span class="dim">${t('html.buildSize')}</span><b>${fmtBytes(total)}</b></div>
<div class="card"><span class="dim">${t('html.yourAssets')}</span><b>${fmtBytes(build.totalUser)}</b></div>
<div class="card"><span class="dim">${t('html.flagged')}</span><b>${heavy.length}</b></div>
<div class="card"><span class="dim">${t('duplicates')}</span><b>${an.duplicates.length} · ${fmtBytes(wasted)}</b></div>
</div>
<h2>${t('view.treemap')}</h2>${treemapSVG(tree, colors, fmtBytes)}
<h2>${t('byType')}</h2><table><tr><th>${t('col.type')}</th><th class="n">${t('col.size')}</th><th class="n">${t('col.share')}</th></tr>
${KINDS.filter(([k]) => kinds[k]).map(([k]) => `<tr><td><span class="sw" style="background:${colors[k]}"></span>${esc(t(`kind.${k}`))}</td><td class="n">${fmtBytes(kinds[k])}</td><td class="n">${fmtPct(kinds[k], total)}</td></tr>`).join('')}
</table>
${heavy.length ? `<h2>${t('html.flagged')}</h2><table><tr><th>${t('col.texture')}</th><th class="n">${t('col.size')}</th><th>${t('col.why')}</th></tr>
${heavy.map((x) => `<tr><td>${esc(x.asset.path)}</td><td class="n">${fmtBytes(x.asset.size)}</td><td class="flag">${esc(whyText(x, t))}</td></tr>`).join('')}</table>` : ''}
${an.duplicates.length ? `<h2>${t('duplicates')}</h2><table><tr><th>${t('col.files')}</th><th class="n">${t('col.wasted')}</th></tr>
${an.duplicates.map((d) => `<tr><td>${d.assets.map((a) => esc(a.path)).join('<br>')}${d.confirmed ? '' : ` <span class="dim">(${t('html.notVerified')})</span>`}</td><td class="n">${fmtBytes(d.wasted)}</td></tr>`).join('')}</table>` : ''}
<h2>${t('html.largest', top.length, build.assets.length)}</h2>
<table><tr><th>${t('html.asset')}</th><th>${t('col.type')}</th><th class="n">${t('col.size')}</th><th class="n">${t('col.share')}</th></tr>
${top.map((a) => `<tr><td>${esc(a.path)}</td><td>${esc(t(`kind.${a.kind}`))}</td><td class="n">${fmtBytes(a.size)}</td><td class="n">${a.pct}%</td></tr>`).join('')}
</table>
<p class="dim">${t('html.foot')}</p>
</body></html>`;
}
