// Treemap (squarified) and sunburst layouts. Pure: sizes and a shape in, geometry out.
// Squarified: Bruls, Huizing, van Wijk (2000), fill rows so each rectangle stays close to a square.

/**
 * @param {{size:number}[]} items sorted by size, largest first
 * @param {{x:number,y:number,w:number,h:number}} rect
 * @returns {{x:number,y:number,w:number,h:number,item:object}[]}
 */
export function squarify(items, rect) {
  const out = [];
  const list = items.filter((it) => it.size > 0);
  const total = list.reduce((s, it) => s + it.size, 0);
  if (!total || rect.w <= 0 || rect.h <= 0) return out;
  const scale = (rect.w * rect.h) / total;
  let { x, y, w, h } = rect;
  let row = [], rowArea = 0, i = 0;
  while (i < list.length) {
    const a = list[i].size * scale;
    const side = Math.min(w, h);
    if (!row.length || worst(row, rowArea, side) >= worst([...row, a], rowArea + a, side)) {
      row.push(a); rowArea += a; i++;
      continue;
    }
    ({ x, y, w, h } = layoutRow(row, rowArea, list.slice(i - row.length, i), { x, y, w, h }, out));
    row = []; rowArea = 0;
  }
  if (row.length) layoutRow(row, rowArea, list.slice(list.length - row.length), { x, y, w, h }, out);
  return out;
}

function worst(row, area, side) {
  if (!area || !side) return Infinity;
  let max = -Infinity, min = Infinity;
  for (const r of row) { if (r > max) max = r; if (r < min) min = r; }
  const s2 = side * side, a2 = area * area;
  return Math.max((s2 * max) / a2, a2 / (s2 * min));
}

function layoutRow(row, area, items, r, out) {
  if (r.w >= r.h) {                       // row is a column on the left
    const cw = area / r.h;
    let cy = r.y;
    row.forEach((a, k) => { const ch = a / cw; out.push({ x: r.x, y: cy, w: cw, h: ch, item: items[k] }); cy += ch; });
    return { x: r.x + cw, y: r.y, w: r.w - cw, h: r.h };
  }
  const rh = area / r.w;                  // row along the top
  let cx = r.x;
  row.forEach((a, k) => { const cw = a / rh; out.push({ x: cx, y: r.y, w: cw, h: rh, item: items[k] }); cx += cw; });
  return { x: r.x, y: r.y + rh, w: r.w, h: r.h - rh };
}

/**
 * Nested layout of a tree node: lays out its children, and inside each folder big enough,
 * its children again (with a header strip for the folder name), down to `depth` levels.
 * @returns {{x,y,w,h,node,depth,folder:boolean,expanded?:boolean,trail:string[]}[]} drawing order (parents before
 *   children); trail = child names from `node` down to the cell
 */
export function layoutTree(node, rect, { depth = 3, header = 16, pad = 2, minSide = 24 } = {}) {
  const out = [];
  (function walk(n, r, d, trail) {
    for (const c of squarify(n.children || [], r)) {
      const t = [...trail, c.item.name];
      const cell = { x: c.x, y: c.y, w: c.w, h: c.h, node: c.item, depth: d, folder: !!c.item.children, trail: t };
      out.push(cell);
      if (cell.folder && d < depth && c.w > minSide * 2 && c.h > header + minSide) {
        cell.expanded = true;
        walk(c.item, { x: c.x + pad, y: c.y + header, w: c.w - pad * 2, h: c.h - header - pad }, d + 1, t);
      }
    }
  })(node, rect, 1, []);
  return out;
}

/** Deepest cell under a point. */
export function hitTest(cells, px, py) {
  let hit = null;
  for (const c of cells) if (px >= c.x && px < c.x + c.w && py >= c.y && py < c.y + c.h) hit = c;
  return hit;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

/**
 * Static SVG of a tree (used by the HTML export).
 * @param {object} node tree root
 * @param {Object<string,string>} colors kind → CSS color
 * @param {(n:number)=>string} fmt size formatter
 */
export function treemapSVG(node, colors, fmt, width = 1200, height = 640) {
  const cells = layoutTree(node, { x: 0, y: 0, w: width, h: height }, { depth: 2 });
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" font-family="Segoe UI, sans-serif" font-size="11">`];
  for (const c of cells) {
    const fill = c.expanded ? '#1d2027' : colors[c.node.kind] || colors.other;
    parts.push(`<rect x="${c.x.toFixed(1)}" y="${c.y.toFixed(1)}" width="${Math.max(0, c.w - 1).toFixed(1)}" height="${Math.max(0, c.h - 1).toFixed(1)}" fill="${fill}" stroke="#121318"><title>${esc(c.node.name)} · ${esc(fmt(c.node.size))}</title></rect>`);
    if (c.w > 60 && c.h > 14) parts.push(`<text x="${(c.x + 4).toFixed(1)}" y="${(c.y + 12).toFixed(1)}" fill="#e7e8ec">${esc(clip(c.node.name, c.w / 6.2))}</text>`);
  }
  parts.push('</svg>');
  return parts.join('');
}
function clip(s, n) { n = Math.floor(n); return s.length > n ? s.slice(0, Math.max(1, n - 1)) + '…' : s; }

/**
 * Sunburst layout: the node is the center, each ring one level deeper. Angles in radians,
 * starting at the top (-π/2) and going clockwise, largest first.
 * @returns {{a0:number,a1:number,depth:number,node:object,trail:string[]}[]} depth starts at 1
 */
export function sunburstLayout(node, { depth = 5, minAngle = 0.004 } = {}) {
  const out = [];
  (function walk(n, a0, a1, d, trail) {
    if (!n.size) return;
    let a = a0;
    for (const c of n.children || []) {
      const span = ((a1 - a0) * c.size) / n.size;
      if (span >= minAngle) {
        const t = [...trail, c.name];
        out.push({ a0: a, a1: a + span, depth: d, node: c, trail: t });
        if (c.children && d < depth) walk(c, a, a + span, d + 1, t);
      }
      a += span;
    }
  })(node, -Math.PI / 2, (3 * Math.PI) / 2, 1, []);
  return out;
}

/**
 * Arc under a point. Rings: depth d spans radius [r0 + (d-1)·ring, r0 + d·ring].
 * @returns {object|null|'center'} the arc, 'center' inside r0, or null
 */
export function sunburstHit(arcs, dx, dy, r0, ring) {
  const r = Math.hypot(dx, dy);
  if (r < r0) return 'center';
  const d = Math.floor((r - r0) / ring) + 1;
  let a = Math.atan2(dy, dx);
  if (a < -Math.PI / 2) a += 2 * Math.PI;
  return arcs.find((c) => c.depth === d && a >= c.a0 && a < c.a1) || null;
}
