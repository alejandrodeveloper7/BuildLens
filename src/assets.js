// Asset analysis. Pure: data in, data out. No DOM, no Tauri, no globals.
// Classification, folder tree, texture checks (.meta + image headers) and duplicates.

// ---------------- classification ----------------
const EXT_KIND = {};
const KIND_EXTS = {
  texture: 'png jpg jpeg tga psd psb exr hdr tif tiff bmp gif iff pict webp ktx ktx2 dds',
  mesh: 'fbx obj blend dae 3ds max ma mb mesh',
  audio: 'wav mp3 ogg aif aiff flac mod it s3m xm',
  shader: 'shader shadergraph shadersubgraph compute hlsl cginc shadervariants raytrace',
  animation: 'anim controller overridecontroller playable mask',
  font: 'ttf otf fontsettings',
  material: 'mat physicmaterial physicsmaterial2d',
  scene: 'unity lighting',
  data: 'asset json txt bytes xml csv prefab spriteatlas spriteatlasv2',
};
for (const [k, list] of Object.entries(KIND_EXTS)) for (const e of list.split(' ')) EXT_KIND[e] = k;

const BUILTIN_KIND = {
  Texture2D: 'texture', Cubemap: 'texture', Texture3D: 'texture', RenderTexture: 'texture', Sprite: 'texture',
  Mesh: 'mesh', Shader: 'shader', AudioClip: 'audio', Material: 'material', Font: 'font',
  AnimationClip: 'animation',
};

/** Kinds in display order, with English labels (CSV; the interface has its own in i18n.js). Colors live in styles.css (--k-<kind>). */
export const KINDS = [
  ['texture', 'Textures'], ['mesh', 'Meshes'], ['audio', 'Audio'], ['shader', 'Shaders'],
  ['animation', 'Animation'], ['font', 'Fonts'], ['material', 'Materials'], ['scene', 'Scenes'],
  ['data', 'Data & prefabs'], ['other', 'Other'], ['unlisted', 'Not itemized'],
];
export const KIND_LABEL = Object.fromEntries(KINDS);
/** English names of the tree folders that are not part of a path: 'builtin', 'rest' (what Unity does not itemize) or a kind. */
const nodeName = (id) => ({ builtin: 'Built-in', rest: 'Not itemized by Unity (engine, code, native libraries)' }[id] || KIND_LABEL[id] || 'Other');

export function extOf(path) {
  const n = path.split('/').pop();
  const i = n.lastIndexOf('.');
  return i > 0 ? n.slice(i + 1).toLowerCase() : '';
}
export function baseName(path) { return path.split(/[\\/]/).pop(); }

/** "Built-in Texture2D: Splash Screen Unity Logo" → {type:'Texture2D', name:'Splash Screen Unity Logo'} */
export function parseBuiltin(path) {
  const m = /^Built-in ([A-Za-z0-9]+): (.*)$/.exec(path);
  return m ? { type: m[1], name: m[2] } : null;
}

export function kindOf(path) {
  const b = parseBuiltin(path);
  if (b) return BUILTIN_KIND[b.type] || 'other';
  return EXT_KIND[extOf(path)] || 'other';
}

/** True for entries that are files of the project (not built-in Unity resources). */
export function isProjectFile(path) { return path.startsWith('Assets/') || path.startsWith('Packages/'); }

/**
 * Where a build path lives on disk, relative to the project root. `Packages/<name>/…` is an embedded package
 * when the project has a `Packages/<name>` folder; otherwise Unity keeps it in `Library/PackageCache/<name>@<version>/…`
 * (M-011). Returns null for a package that is in neither place (e.g. a local package outside the project).
 * @param {string[]} embedded folder names in <project>/Packages
 * @param {string[]} cached folder names in <project>/Library/PackageCache
 * @returns {(path:string) => string|null}
 */
export function packageResolver(embedded, cached) {
  const emb = new Set(embedded);
  const cache = new Map();
  for (const d of cached) {
    const at = d.indexOf('@');
    if (at > 0 && !cache.has(d.slice(0, at))) cache.set(d.slice(0, at), d);
  }
  return (path) => {
    if (!path.startsWith('Packages/')) return path;
    const slash = path.indexOf('/', 9);
    const name = slash > 0 ? path.slice(9, slash) : path.slice(9);
    if (emb.has(name)) return path;
    const dir = cache.get(name);
    return dir ? `Library/PackageCache/${dir}${slash > 0 ? path.slice(slash) : ''}` : null;
  };
}

/** Adds `kind` to each asset (returns new objects). */
export function classify(assets) {
  return assets.map((a) => ({ ...a, kind: a.kind || kindOf(a.path) }));   // bundle entries may carry a kind
}

/** Bytes Unity counted in the build but did not list per asset (engine, code, native libs, headers). */
export function unlistedBytes(build) {
  const listed = build.assets.reduce((s, a) => s + a.size, 0);
  return Math.max(0, (build.completeSize || 0) - listed);
}

/** Sum of sizes per kind, including the unlisted remainder. */
export function sizeByKind(build) {
  const out = {};
  for (const a of build.assets) { const k = a.kind || kindOf(a.path); out[k] = (out[k] || 0) + a.size; }
  const u = unlistedBytes(build);
  if (u) out.unlisted = u;
  return out;
}

// ---------------- tree ----------------
/**
 * Folder tree for the treemap. Node: {name, size, kind?, asset?, children?}
 * @param {object[]} assets classified assets
 * @param {'folder'|'kind'} groupBy
 * @param {number} unlisted bytes to add as a "Not itemized" leaf at the root
 * @param {(id:string)=>string} name names of the folders that are not part of a path, see nodeName
 */
export function buildTree(assets, groupBy = 'folder', unlisted = 0, name = nodeName) {
  const root = { name: 'Build', size: 0, children: [] };
  const index = new Map([['', root]]);
  for (const a of assets) {
    const b = parseBuiltin(a.path);
    let parts = b ? [name('builtin'), b.type, b.name] : a.path.split('/');
    if (groupBy === 'kind') parts = [name(a.kind), ...parts];
    let key = '', node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      key += '/' + parts[i];
      let next = index.get(key);
      if (!next) { next = { name: parts[i], size: 0, children: [] }; node.children.push(next); index.set(key, next); }
      node = next;
    }
    node.children.push({ name: parts[parts.length - 1], size: a.size, kind: a.kind, asset: a });
  }
  if (unlisted > 0) root.children.push({ name: name('rest'), size: unlisted, kind: 'unlisted' });
  finalize(root);
  return root;
}

function finalize(node) {
  if (!node.children) return node.size;
  node.size = node.children.reduce((s, c) => s + finalize(c), 0);
  node.children.sort((a, b) => b.size - a.size);
  // Collapse single-folder chains ("Assets/Art/Textures" as one node) to save space.
  for (let i = 0; i < node.children.length; i++) {
    let c = node.children[i];
    while (c.children && c.children.length === 1 && c.children[0].children) {
      const only = c.children[0];
      c = { ...only, name: c.name + '/' + only.name };
    }
    node.children[i] = c;
  }
  // Dominant kind of a folder, for coloring.
  const byKind = {};
  for (const c of node.children) if (c.kind) byKind[c.kind] = (byKind[c.kind] || 0) + c.size;
  node.kind = Object.entries(byKind).sort((a, b) => b[1] - a[1])[0]?.[0] || 'other';
  return node.size;
}

/**
 * Keep only assets of the given kinds. An empty set means "all kinds".
 * @param {object[]} assets classified assets
 * @param {Set<string>} kinds
 */
export function filterByKinds(assets, kinds) {
  return kinds && kinds.size ? assets.filter((a) => kinds.has(a.kind)) : assets;
}

/**
 * Visible rows of an expandable tree (tree view), largest first at every level.
 * @param {object} root tree from buildTree
 * @param {Set<string>} expanded keys of open folders (key = names from the root joined by "/")
 * @returns {{node:object, key:string, depth:number, parent:object, open:boolean}[]}
 */
export function flattenTree(root, expanded) {
  const out = [];
  (function walk(n, prefix, depth) {
    for (const c of n.children || []) {
      const key = prefix ? `${prefix}/${c.name}` : c.name;
      const open = !!c.children && expanded.has(key);
      out.push({ node: c, key, depth, parent: n, open });
      if (open) walk(c, key, depth + 1);
    }
  })(root, '', 0);
  return out;
}

/** Number of files under a node (1 for a file). */
export function countFiles(n) { return n.children ? n.children.reduce((s, c) => s + countFiles(c), 0) : 1; }

/** Follow names from the root; returns the nodes along the way (root first). */
export function nodePath(root, names) {
  const out = [root];
  let n = root;
  for (const nm of names) {
    n = n.children?.find((c) => c.name === nm);
    if (!n) break;
    out.push(n);
  }
  return out;
}

// ---------------- texture importer (.meta) ----------------
/**
 * Parse the parts of a TextureImporter .meta we need. Line based (Unity writes a fixed layout).
 * @returns {null | {textureType:number, maxTextureSize:number, textureCompression:number,
 *   mipmaps:boolean, platforms: Object<string, object>}}
 */
export function parseTextureMeta(text) {
  if (!text || !/^TextureImporter:/m.test(text)) return null;
  const meta = { textureType: 0, maxTextureSize: 2048, textureCompression: 1, mipmaps: true, platforms: {} };
  let inPlatforms = false, cur = null;
  for (const raw of text.split(/\r?\n/)) {
    if (/^ {2}platformSettings:/.test(raw)) { inPlatforms = true; continue; }
    if (inPlatforms) {
      let m;
      if ((m = /^ {2}- (\w+): (.*)$/.exec(raw))) { cur = { [m[1]]: num(m[2]) }; meta.platforms[`_${Object.keys(meta.platforms).length}`] = cur; continue; }
      if (cur && (m = /^ {4}(\w+): (.*)$/.exec(raw))) { cur[m[1]] = num(m[2]); continue; }
      if (/^ {2}\S/.test(raw) || /^\S/.test(raw)) inPlatforms = false; else continue;
    }
    let m;
    if ((m = /^ {2}(textureType|maxTextureSize|textureCompression): (-?\d+)/.exec(raw))) meta[m[1]] = +m[2];
    else if ((m = /^ {4}enableMipMap: (\d)/.exec(raw))) meta.mipmaps = m[1] === '1';
  }
  // Re-key platform entries by buildTarget.
  const byTarget = {};
  for (const p of Object.values(meta.platforms)) if (p.buildTarget) byTarget[p.buildTarget] = p;
  meta.platforms = byTarget;
  return meta;
}
function num(v) { v = v.trim(); return /^-?\d+(\.\d+)?$/.test(v) ? +v : v; }

/** Unity platform name in .meta files for a build platform label. */
export function metaPlatform(platform) {
  if (/^Windows|^macOS|^Linux/.test(platform)) return 'Standalone';
  if (platform === 'Android') return 'Android';
  if (platform === 'iOS') return 'iPhone';
  if (platform === 'WebGL') return 'WebGL';
  return platform;
}

/** Import settings that apply to a platform: its override if enabled, else the default. */
export function effectiveTextureSettings(meta, platform) {
  const def = meta.platforms.DefaultTexturePlatform || {};
  const ovr = meta.platforms[metaPlatform(platform)];
  const p = ovr && ovr.overridden === 1 ? ovr : def;
  return {
    maxTextureSize: p.maxTextureSize ?? meta.maxTextureSize,
    textureFormat: p.textureFormat ?? -1,
    textureCompression: p.textureCompression ?? meta.textureCompression,
    overridden: p === ovr,
  };
}

// TextureFormat / TextureImporterFormat values that store pixels without block compression.
const UNCOMPRESSED_FORMATS = new Set([1, 2, 3, 4, 5, 7, 9, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 62, 63, 72, 73, 74, 75, 76, 77, 78]);
export function isUncompressedFormat(fmt, compression) {
  if (fmt === -1 || fmt == null) return compression === 0;   // Automatic + "None" compression
  return UNCOMPRESSED_FORMATS.has(fmt);
}

/** Display names for TextureImporterFormat values (the common ones). */
export const TEXTURE_FORMATS = {
  [-1]: 'Automatic', 1: 'Alpha8', 2: 'ARGB4444', 3: 'RGB24', 4: 'RGBA32', 5: 'ARGB32', 7: 'RGB565', 9: 'R16',
  10: 'DXT1', 12: 'DXT5', 13: 'RGBA4444', 14: 'BGRA32', 15: 'RHalf', 16: 'RGHalf', 17: 'RGBAHalf', 18: 'RFloat',
  19: 'RGFloat', 20: 'RGBAFloat', 22: 'RGB9e5', 24: 'BC6H', 25: 'BC7', 26: 'BC4', 27: 'BC5', 28: 'DXT1 Crunched',
  29: 'DXT5 Crunched', 34: 'ETC', 45: 'ETC2 RGB', 46: 'ETC2 RGBA1', 47: 'ETC2 RGBA8', 48: 'ASTC 4x4', 49: 'ASTC 5x5',
  50: 'ASTC 6x6', 51: 'ASTC 8x8', 52: 'ASTC 10x10', 53: 'ASTC 12x12', 62: 'RG16', 63: 'R8', 64: 'ETC Crunched',
  65: 'ETC2 RGBA8 Crunched', 72: 'RG32', 73: 'RGB48', 74: 'RGBA64',
};
export function formatName(fmt, compression) {
  if (fmt == null) return '';
  if (fmt === -1) return ['Automatic · None', 'Automatic', 'Automatic · HQ', 'Automatic · LQ'][compression] || 'Automatic';
  return TEXTURE_FORMATS[fmt] || `Format ${fmt}`;
}

/** Size after the importer's max size (keeps aspect ratio). */
export function importedSize(w, h, maxSize) {
  const s = Math.min(1, maxSize / Math.max(w, h));
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
}

/** Textures with a long side above this are flagged as oversized. */
export const OVERSIZE = 2048;
/** Without project data, a texture this big in the build is flagged anyway. */
export const HEAVY_BYTES = 8 * 1024 * 1024;

/**
 * Check every texture of a build.
 * @param {object[]} assets classified assets
 * @param {string} platform build platform label
 * @param {Map<string, {meta?:object|null, dims?:[number,number]|null}>} [info] project data per path
 * @returns {object[]} textures sorted by size: {asset, w, h, bpp, format, uncompressed, oversized, heavy, flagged, reasons[]}.
 *   A reason is [id, ...values]; its text is why.<id> in i18n.js
 */
export function analyzeTextures(assets, platform, info = new Map()) {
  const out = [];
  for (const a of assets) {
    if (a.kind !== 'texture') continue;
    const d = info.get(a.path) || {};
    const r = { asset: a, w: null, h: null, bpp: null, maxSize: null, format: null, uncompressed: false, oversized: false, heavy: false, reasons: [] };
    let mips = true;
    if (d.meta) {
      const s = effectiveTextureSettings(d.meta, platform);
      r.maxSize = s.maxTextureSize; r.format = s.textureFormat; r.compression = s.textureCompression; mips = d.meta.mipmaps;
      if (isUncompressedFormat(s.textureFormat, s.textureCompression)) { r.uncompressed = true; r.reasons.push(['noCompression']); }
    }
    if (d.dims) {
      [r.w, r.h] = r.maxSize ? importedSize(d.dims[0], d.dims[1], r.maxSize) : d.dims;
      r.bpp = a.size / (r.w * r.h) / (mips ? 4 / 3 : 1);
      if (!d.meta && r.bpp >= 2.9) { r.uncompressed = true; r.reasons.push(['bytes', r.bpp.toFixed(1)]); }
      if (Math.max(r.w, r.h) > OVERSIZE) { r.oversized = true; r.reasons.push(['size', r.w, r.h]); }
    }
    if (!d.meta && !d.dims && a.size >= HEAVY_BYTES) {
      r.heavy = true;
      r.reasons.push(info.size ? ['noSettings', Math.round(a.size / 1048576)] : ['noProject']);
    }
    r.flagged = r.uncompressed || r.oversized || r.heavy;
    out.push(r);
  }
  return out.sort((x, y) => y.asset.size - x.asset.size);
}

// ---------------- image headers ----------------
/**
 * Width and height from the first bytes of an image file. Supports PNG, JPEG, GIF, BMP, TGA,
 * PSD/PSB, EXR, HDR and TIFF. Returns null when unknown or when the header is cut short.
 * @param {Uint8Array} b
 * @param {string} ext lower-case extension
 */
export function imageSize(b, ext) {
  try {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const s = (i, n) => String.fromCharCode(...b.subarray(i, i + n));
    if (b[0] === 0x89 && s(1, 3) === 'PNG') return [dv.getUint32(16), dv.getUint32(20)];
    if (s(0, 3) === 'GIF') return [dv.getUint16(6, true), dv.getUint16(8, true)];
    if (s(0, 2) === 'BM') return [Math.abs(dv.getInt32(18, true)), Math.abs(dv.getInt32(22, true))];
    if (s(0, 4) === '8BPS') return [dv.getUint32(18), dv.getUint32(14)];
    if (b[0] === 0xff && b[1] === 0xd8) return jpegSize(b, dv);
    if (b[0] === 0x76 && b[1] === 0x2f && b[2] === 0x31 && b[3] === 0x01) return exrSize(b, dv);
    if (s(0, 2) === '#?') return hdrSize(b);
    if (s(0, 4) === 'II*\0' || s(0, 4) === 'MM\0*') return tiffSize(dv, s(0, 2) === 'II');
    if (ext === 'tga' && b.length >= 18) return [dv.getUint16(12, true), dv.getUint16(14, true)];
  } catch { /* header shorter than expected */ }
  return null;
}

function jpegSize(b, dv) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
    const len = dv.getUint16(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [dv.getUint16(i + 7), dv.getUint16(i + 5)];
    i += 2 + len;
  }
  return null;
}

function exrSize(b, dv) {
  let i = 8;
  const str = () => { let j = i; while (j < b.length && b[j] !== 0) j++; const t = String.fromCharCode(...b.subarray(i, j)); i = j + 1; return t; };
  while (i < b.length) {
    const name = str();
    if (!name) return null;
    str();                              // type name
    const size = dv.getInt32(i, true); i += 4;
    if (name === 'dataWindow') {
      const x0 = dv.getInt32(i, true), y0 = dv.getInt32(i + 4, true), x1 = dv.getInt32(i + 8, true), y1 = dv.getInt32(i + 12, true);
      return [x1 - x0 + 1, y1 - y0 + 1];
    }
    i += size;
  }
  return null;
}

function hdrSize(b) {
  const t = String.fromCharCode(...b.subarray(0, Math.min(b.length, 4096)));
  const m = /\n[-+]Y (\d+) [-+]X (\d+)/.exec(t);
  return m ? [+m[2], +m[1]] : null;
}

function tiffSize(dv, le) {
  const ifd = dv.getUint32(4, le);
  const n = dv.getUint16(ifd, le);
  let w = null, h = null;
  for (let k = 0; k < n; k++) {
    const e = ifd + 2 + k * 12;
    const tag = dv.getUint16(e, le), type = dv.getUint16(e + 2, le);
    const v = type === 3 ? dv.getUint16(e + 8, le) : dv.getUint32(e + 8, le);
    if (tag === 256) w = v; else if (tag === 257) h = v;
  }
  return w && h ? [w, h] : null;
}

/** How many leading bytes imageSize needs for a file extension. */
export function headBytes(ext) {
  return { jpg: 131072, jpeg: 131072, tif: 65536, tiff: 65536, exr: 16384, hdr: 4096 }[ext] || 64;
}

// ---------------- duplicates ----------------
/**
 * Possible duplicates without touching the disk: same file name and same size in the build,
 * at different paths. Built-in entries are ignored.
 * @returns {{key:string, size:number, wasted:number, assets:object[], confirmed:false}[]}
 */
export function duplicateCandidates(assets) {
  const g = new Map();
  for (const a of assets) {
    if (!isProjectFile(a.path) || a.size === 0) continue;
    const k = baseName(a.path).toLowerCase() + '|' + a.size;
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(a);
  }
  return groupsOut([...g.entries()], false);
}

/** Same source asset packed into several bundles (Addressables implicit duplicates). Confirmed by construction. */
export function duplicatesBySource(assets) {
  const g = new Map();
  for (const a of assets) {
    if (!a.src || !a.size) continue;
    if (!g.has(a.src)) g.set(a.src, []);
    g.get(a.src).push(a);
  }
  return groupsOut([...g.entries()], true);
}

/**
 * Paths worth hashing: project files whose size on disk is shared by another listed file.
 * @param {Map<string, {size:number}|null>} stats disk size per path
 */
export function pathsToHash(stats) {
  const bySize = new Map();
  for (const [p, st] of stats) {
    if (!st || !st.size) continue;
    if (!bySize.has(st.size)) bySize.set(st.size, []);
    bySize.get(st.size).push(p);
  }
  return [...bySize.values()].filter((l) => l.length > 1).flat();
}

/**
 * Real duplicates: identical file content (same hash) at different paths.
 * @param {object[]} assets
 * @param {Map<string, string>} hashes content hash per path
 */
export function duplicatesByHash(assets, hashes) {
  const g = new Map();
  for (const a of assets) {
    const h = hashes.get(a.path);
    if (!h) continue;
    if (!g.has(h)) g.set(h, []);
    g.get(h).push(a);
  }
  return groupsOut([...g.entries()], true);
}

function groupsOut(entries, confirmed) {
  return entries
    .filter(([, l]) => l.length > 1)
    .map(([key, l]) => {
      const sizes = l.map((a) => a.size);
      const total = sizes.reduce((s, x) => s + x, 0);
      return { key, size: Math.max(...sizes), wasted: total - Math.max(...sizes), assets: l.slice().sort((a, b) => a.path.localeCompare(b.path)), confirmed };
    })
    .sort((a, b) => b.wasted - a.wasted);
}

// ---------------- formatting ----------------
export function fmtBytes(n) {
  if (n == null) return '–';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}
export function fmtDuration(ms) {
  if (ms == null) return '–';
  if (ms > 0 && ms < 9500) return `${(ms / 1000).toFixed(1).replace(/\.0$/, '')}s`;   // short steps: 0.4s, 2.5s
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}
export function fmtPct(part, total) { return total ? `${((100 * part) / total).toFixed(part / total < 0.01 ? 2 : 1)}%` : '–'; }
