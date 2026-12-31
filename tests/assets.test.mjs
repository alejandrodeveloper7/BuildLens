// Classification, tree, texture checks, image headers, duplicates, treemap, history, export.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import * as A from '../src/assets.js';
import { parseEditorLog } from '../src/report.js';
import { squarify, layoutTree, hitTest, treemapSVG, sunburstLayout, sunburstHit } from '../src/treemap.js';
import * as H from '../src/history.js';
import { toCSV, toHTML } from '../src/export.js';
import { TEXTS } from '../src/i18n.js';
import { textIn } from '../src/common/core.js';
const text = (lang) => (key, ...args) => textIn([TEXTS], lang, key, ...args);

const WIN = parseEditorLog(fs.readFileSync(new URL('./fixtures/windows-6000.0.log', import.meta.url), 'utf8')).builds[0];
const MB = 1024 * 1024;

test('kinds from extensions and built-in entries', () => {
  assert.equal(A.kindOf('Assets/a/b.PNG'), 'texture');
  assert.equal(A.kindOf('Assets/m.fbx'), 'mesh');
  assert.equal(A.kindOf('Assets/s.wav'), 'audio');
  assert.equal(A.kindOf('Packages/com.unity.postprocessing/Uber.shader'), 'shader');
  assert.equal(A.kindOf('Built-in Texture2D: Splash Screen Unity Logo'), 'texture');
  assert.equal(A.kindOf('Built-in Mesh: Combined Mesh (root: scene) 16'), 'mesh');
  assert.equal(A.kindOf('Assets/x.unknownext'), 'other');
  assert.ok(A.isProjectFile('Assets/x.png') && !A.isProjectFile('Built-in Shader: X'));
});

test('tree sums sizes, collapses single-folder chains and adds the unlisted remainder', () => {
  const assets = A.classify(WIN.assets);
  const unlisted = A.unlistedBytes({ ...WIN, assets });
  const tree = A.buildTree(assets, 'folder', unlisted);
  assert.equal(tree.size, assets.reduce((s, a) => s + a.size, 0) + unlisted);
  assert.equal(tree.size, WIN.completeSize);
  const names = tree.children.map((c) => c.name);
  assert.ok(names.includes('Built-in'));
  assert.ok(names.some((n) => n.startsWith('Not itemized')));
  // Every folder's size equals the sum of its children, and children are sorted.
  (function check(n) {
    if (!n.children) return;
    assert.equal(n.size, n.children.reduce((s, c) => s + c.size, 0));
    for (let i = 1; i < n.children.length; i++) assert.ok(n.children[i - 1].size >= n.children[i].size);
    n.children.forEach(check);
  })(tree);
  const byKind = A.buildTree(assets, 'kind');
  assert.equal(byKind.children[0].name, 'Textures');
  assert.equal(A.nodePath(tree, ['Built-in']).length, 2);
});

test('size by kind covers the whole build', () => {
  const k = A.sizeByKind({ ...WIN, assets: A.classify(WIN.assets) });
  assert.equal(Object.values(k).reduce((s, v) => s + v, 0), WIN.completeSize);
  assert.ok(k.texture > k.mesh);
});

const META = (def, std = '') => `fileFormatVersion: 2
guid: abc
TextureImporter:
  internalIDToNameTable: []
  serializedVersion: 13
  mipmaps:
    mipMapMode: 0
    enableMipMap: 1
  maxTextureSize: 2048
  textureCompression: 1
  textureType: 0
  platformSettings:
  - serializedVersion: 4
    buildTarget: DefaultTexturePlatform
${def}
  - serializedVersion: 4
    buildTarget: Android
    maxTextureSize: 512
    textureFormat: 47
    textureCompression: 1
    overridden: 1
${std}
  spriteSheet:
    serializedVersion: 2
`;

test('texture .meta parsing and platform overrides', () => {
  const m = A.parseTextureMeta(META('    maxTextureSize: 4096\n    textureFormat: -1\n    textureCompression: 0\n    overridden: 0'));
  assert.equal(m.platforms.DefaultTexturePlatform.maxTextureSize, 4096);
  assert.equal(m.mipmaps, true);
  const win = A.effectiveTextureSettings(m, 'Windows');
  assert.deepEqual([win.maxTextureSize, win.textureFormat, win.textureCompression, win.overridden], [4096, -1, 0, false]);
  const and = A.effectiveTextureSettings(m, 'Android');
  assert.deepEqual([and.maxTextureSize, and.textureFormat, and.overridden], [512, 47, true]);
  assert.equal(A.parseTextureMeta('fileFormatVersion: 2\nAudioImporter:\n'), null);
});

test('uncompressed formats', () => {
  assert.ok(A.isUncompressedFormat(-1, 0));
  assert.ok(!A.isUncompressedFormat(-1, 1));
  assert.ok(A.isUncompressedFormat(4, 1));        // RGBA32
  assert.ok(A.isUncompressedFormat(17, 1));       // RGBAHalf
  assert.ok(!A.isUncompressedFormat(25, 1));      // BC7
  assert.ok(!A.isUncompressedFormat(48, 1));      // ASTC 4x4
  assert.equal(A.formatName(-1, 0), 'Automatic · None');
  assert.equal(A.formatName(25), 'BC7');
});

test('texture checks: settings, measured bytes per pixel, oversize, fallback', () => {
  const assets = A.classify([
    { size: 21.3 * MB, pct: 1, path: 'Assets/big4k.png' },          // 4K, BC7-like (1.33 B/px with mips)
    { size: 85.3 * MB, pct: 1, path: 'Assets/raw4k.png' },          // 4K RGBA32 with mips
    { size: 5.3 * MB, pct: 1, path: 'Assets/none.png' },            // settings say no compression
    { size: 0.33 * MB, pct: 1, path: 'Assets/small.png' },     // 512² DXT5 with mips
    { size: 48 * MB, pct: 1, path: 'Assets/sky.exr' },              // nothing known
  ]);
  const meta = A.parseTextureMeta(META('    maxTextureSize: 4096\n    textureFormat: -1\n    textureCompression: 0\n    overridden: 0'));
  const info = new Map([
    ['Assets/big4k.png', { dims: [4096, 4096] }],
    ['Assets/raw4k.png', { dims: [4096, 4096] }],
    ['Assets/none.png', { meta, dims: [1024, 1024] }],
    ['Assets/small.png', { dims: [512, 512] }],
  ]);
  const r = Object.fromEntries(A.analyzeTextures(assets, 'Windows', info).map((t) => [t.asset.path, t]));
  assert.ok(r['Assets/big4k.png'].oversized && !r['Assets/big4k.png'].uncompressed);
  assert.ok(r['Assets/raw4k.png'].uncompressed && r['Assets/raw4k.png'].oversized);
  assert.ok(r['Assets/none.png'].uncompressed && !r['Assets/none.png'].oversized);
  assert.ok(!r['Assets/small.png'].flagged);
  assert.ok(r['Assets/sky.exr'].heavy && r['Assets/sky.exr'].flagged);
  // Android override caps the size at 512: not oversized there.
  const and = A.analyzeTextures(A.classify([{ size: 1 * MB, pct: 1, path: 'Assets/x.png' }]), 'Android', new Map([['Assets/x.png', { meta, dims: [4096, 4096] }]]))[0];
  assert.deepEqual([and.w, and.h, and.oversized, and.uncompressed], [512, 512, false, false]);
  // Without any project data, only size can flag.
  const est = A.analyzeTextures(A.classify(WIN.assets), 'Windows');
  assert.ok(est.filter((t) => t.flagged).every((t) => t.asset.size >= A.HEAVY_BYTES));
});

function png(w, h) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from('IHDR'), ihdr])));
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13]), Buffer.from('IHDR'), ihdr, crc]));
}

test('image header sizes', () => {
  assert.deepEqual(A.imageSize(png(4096, 2048), 'png'), [4096, 2048]);
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0x02, 0x00, 0x04, 0x00, 3, 0, 0, 0]);
  assert.deepEqual(A.imageSize(jpg, 'jpg'), [1024, 512]);
  const tga = new Uint8Array(18); tga[12] = 0x00; tga[13] = 0x08; tga[14] = 0x00; tga[15] = 0x04;
  assert.deepEqual(A.imageSize(tga, 'tga'), [2048, 1024]);
  const psd = new Uint8Array(26); psd.set([0x38, 0x42, 0x50, 0x53]); new DataView(psd.buffer).setUint32(14, 300); new DataView(psd.buffer).setUint32(18, 600);
  assert.deepEqual(A.imageSize(psd, 'psd'), [600, 300]);
  const hdr = new TextEncoder().encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1024 +X 2048\n');
  assert.deepEqual(A.imageSize(hdr, 'hdr'), [2048, 1024]);
  // EXR: magic, version, then attribute "dataWindow" box2i (0,0)-(1023,511)
  const enc = (s) => [...new TextEncoder().encode(s), 0];
  const box = new Uint8Array(16); const dv = new DataView(box.buffer); dv.setInt32(8, 1023, true); dv.setInt32(12, 511, true);
  const size = new Uint8Array(4); new DataView(size.buffer).setInt32(0, 16, true);
  const exr = new Uint8Array([0x76, 0x2f, 0x31, 0x01, 2, 0, 0, 0, ...enc('dataWindow'), ...enc('box2i'), ...size, ...box]);
  assert.deepEqual(A.imageSize(exr, 'exr'), [1024, 512]);
  assert.equal(A.imageSize(new Uint8Array([1, 2, 3]), 'png'), null);
  assert.equal(A.headBytes('jpg') > A.headBytes('png'), true);
});

test('duplicates: name+size candidates, then confirmed by hash', () => {
  const assets = [
    { size: 100, path: 'Assets/A/tex.png' }, { size: 100, path: 'Assets/B/tex.png' },
    { size: 100, path: 'Assets/C/other.png' }, { size: 50, path: 'Assets/D/tex.png' },
    { size: 100, path: 'Built-in Texture2D: tex.png' },
  ];
  const c = A.duplicateCandidates(assets);
  assert.equal(c.length, 1);
  assert.deepEqual(c[0].assets.map((a) => a.path), ['Assets/A/tex.png', 'Assets/B/tex.png']);
  assert.equal(c[0].wasted, 100);
  const stats = new Map([['Assets/A/tex.png', { size: 9 }], ['Assets/B/tex.png', { size: 9 }], ['Assets/C/other.png', { size: 9 }], ['Assets/D/tex.png', { size: 7 }]]);
  assert.deepEqual(A.pathsToHash(stats).sort(), ['Assets/A/tex.png', 'Assets/B/tex.png', 'Assets/C/other.png']);
  const d = A.duplicatesByHash(assets, new Map([['Assets/A/tex.png', 'h1'], ['Assets/C/other.png', 'h1'], ['Assets/B/tex.png', 'h2']]));
  assert.equal(d.length, 1);
  assert.ok(d[0].confirmed);
  assert.deepEqual(d[0].assets.map((a) => a.path), ['Assets/A/tex.png', 'Assets/C/other.png']);
});

test('squarify fills the rectangle exactly, in proportion', () => {
  const items = [6, 6, 4, 3, 2, 2, 1].map((size) => ({ size }));
  const cells = squarify(items, { x: 0, y: 0, w: 600, h: 400 });
  assert.equal(cells.length, items.length);
  const area = cells.reduce((s, c) => s + c.w * c.h, 0);
  assert.ok(Math.abs(area - 240000) < 1e-6);
  for (const c of cells) {
    assert.ok(Math.abs(c.w * c.h - (c.item.size / 24) * 240000) < 1e-6);
    assert.ok(c.x >= -1e-9 && c.y >= -1e-9 && c.x + c.w <= 600 + 1e-6 && c.y + c.h <= 400 + 1e-6);
  }
  assert.equal(squarify([{ size: 0 }], { x: 0, y: 0, w: 10, h: 10 }).length, 0);
});

test('nested layout and hit test on a real build', () => {
  const tree = A.buildTree(A.classify(WIN.assets));
  const cells = layoutTree(tree, { x: 0, y: 0, w: 1200, h: 700 }, { depth: 3 });
  assert.ok(cells.length > 20);
  const top = cells.filter((c) => c.depth === 1);
  assert.ok(Math.abs(top.reduce((s, c) => s + c.w * c.h, 0) - 1200 * 700) < 1);
  const hit = hitTest(cells, 600, 350);
  assert.ok(hit && hit.trail.length >= 1);
  const svg = treemapSVG(tree, { texture: '#000', other: '#111' }, A.fmtBytes);
  assert.ok(svg.startsWith('<svg') && svg.includes('<rect'));
});

test('history index: merge without duplicates, grouped by game', () => {
  const b1 = { id: 'a', time: 1, platform: 'Android', result: 'Success', projectPath: 'C:\\G\\One', assets: [], errors: [] };
  const b2 = { id: 'b', time: 2, platform: 'Windows', result: 'Failure', projectPath: 'C:\\G\\Two', assets: [], errors: ['x'] };
  let { index, fresh } = H.mergeIndex(H.emptyIndex(), [b1, b2]);
  assert.equal(fresh.length, 2);
  ({ index, fresh } = H.mergeIndex(index, [b1, { ...b1, id: 'c', time: 3 }]));
  assert.deepEqual(fresh.map((b) => b.id), ['c']);
  assert.deepEqual(index.builds.map((b) => b.id), ['c', 'b', 'a']);
  const p = H.projects(index);
  assert.deepEqual(p.map((x) => [x.name, x.count]), [['One', 2], ['Two', 1]]);
  assert.equal(H.buildFile('17977-20352'), 'build-17977-20352.json');
});

test('CSV and HTML export', () => {
  const assets = A.classify(WIN.assets);
  const build = { ...WIN, assets };
  const an = { textures: A.analyzeTextures(assets, 'Windows'), duplicates: A.duplicateCandidates(assets) };
  const csv = toCSV(build, an);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, assets.length + 1);
  assert.ok(lines[0].includes('Path') && lines[1].includes('SkyBox.exr') && lines[1].includes('Heavy'));
  const html = toHTML(build, an, A.buildTree(assets), { texture: '#6f7fe8', other: '#666' }, text('en'));
  assert.ok(html.startsWith('<!DOCTYPE html>') && html.includes('Outpost') && html.includes('<svg'));
  assert.ok(!html.includes('<script'));
  const es = toHTML(build, an, A.buildTree(assets), {}, text('es'));
  assert.ok(es.includes('lang="es"') && es.includes('Tamaño de la build') && !es.includes('>undefined<'));
});

test('formatting', () => {
  assert.equal(A.fmtBytes(0), '0 B');
  assert.equal(A.fmtBytes(1536), '1.5 KB');
  assert.equal(A.fmtBytes(2.4 * 1024 ** 3), '2.4 GB');
  assert.equal(A.fmtDuration(121034), '2m 01s');
  assert.equal(A.fmtDuration(4000), '4s');
  assert.equal(A.fmtDuration(420), '0.4s');
  assert.equal(A.fmtDuration(0), '0s');
  assert.equal(A.fmtPct(1, 4), '25.0%');
});

test('type filter and tree view rows', () => {
  const assets = A.classify(WIN.assets);
  const tex = A.filterByKinds(assets, new Set(['texture']));
  assert.ok(tex.length > 0 && tex.every((a) => a.kind === 'texture'));
  assert.equal(A.filterByKinds(assets, new Set()).length, assets.length);
  const tree = A.buildTree(assets);
  const closed = A.flattenTree(tree, new Set());
  assert.deepEqual(closed.map((r) => r.node.name), tree.children.map((c) => c.name));
  const first = tree.children.find((c) => c.children);
  const open = A.flattenTree(tree, new Set([first.name]));
  assert.equal(open.length, closed.length + first.children.length);
  const child = open.find((r) => r.depth === 1);
  assert.equal(child.key, `${first.name}/${child.node.name}`);
  assert.equal(child.parent, first);
  assert.equal(A.countFiles(tree), assets.length);
});

test('sunburst layout covers the circle and hit test finds arcs', () => {
  const tree = A.buildTree(A.classify(WIN.assets));
  const arcs = sunburstLayout(tree, { depth: 3, minAngle: 0 });
  const ring1 = arcs.filter((a) => a.depth === 1);
  assert.ok(Math.abs(ring1.reduce((s, a) => s + (a.a1 - a.a0), 0) - 2 * Math.PI) < 1e-9);
  assert.ok(Math.max(...arcs.map((a) => a.depth)) <= 3);
  // Children sit inside their parent's angle.
  for (const a of arcs.filter((x) => x.depth === 2)) {
    const p = ring1.find((r) => r.trail[0] === a.trail[0]);
    assert.ok(a.a0 >= p.a0 - 1e-9 && a.a1 <= p.a1 + 1e-9);
  }
  assert.equal(sunburstHit(arcs, 0, 0, 50, 40), 'center');
  const top = sunburstHit(arcs, 0, -70, 50, 40);    // straight up, first ring: the largest child
  assert.equal(top.node, tree.children[0]);
  assert.equal(sunburstHit(arcs, 0, -500, 50, 40), null);
});

test('deleting builds: gone from the index and never imported again', () => {
  const mk = (id, result, project = 'C:\\G\\One') => ({ id, time: +id.slice(1), platform: 'Android', result, projectPath: project, assets: [], errors: [] });
  let { index } = H.mergeIndex(H.emptyIndex(), [mk('b1', 'Failure'), mk('b2', 'Failure'), mk('b3', 'Success'), mk('b4', 'Failure', 'C:\\G\\Two')]);
  const failed = H.failedBuilds(index, 'c:/g/one');
  assert.deepEqual(failed.map((b) => b.id).sort(), ['b1', 'b2']);
  index = H.removeBuilds(index, failed.map((b) => b.id));
  assert.deepEqual(index.builds.map((b) => b.id), ['b4', 'b3']);
  const again = H.mergeIndex(index, [mk('b1', 'Failure'), mk('b5', 'Success')]);
  assert.deepEqual(again.fresh.map((b) => b.id), ['b5']);
  // Old indexes without a deleted list still work.
  const old = { version: 1, builds: [], projects: {} };
  assert.equal(H.mergeIndex(old, [mk('b1', 'Failure')]).fresh.length, 1);
  assert.deepEqual(H.removeBuilds(old, ['x']).deleted, ['x']);
});

test('pruneIds keeps the newest N builds of each game', async () => {
  const H = await import('../src/history.js');
  const b = (id, project, time) => ({ id, project, time });
  const index = { builds: [b('a1', 'a', 1), b('a2', 'a', 2), b('a3', 'a', 3), b('b1', 'b', 1), b('a4', 'a', 4)] };
  assert.deepEqual(H.pruneIds(index, 2), ['a1', 'a2']);
  assert.deepEqual(H.pruneIds(index, 2, ['a1']), ['a2']);
  assert.deepEqual(H.pruneIds(index, 0), []);
  assert.deepEqual(H.pruneIds(index, 10), []);
});

test('packageResolver maps package files to the package cache unless embedded', () => {
  const r = A.packageResolver(['com.me.tools'], ['com.unity.render-pipelines.universal@17.0.3', 'com.unity.textmeshpro@3.0.9', 'junk']);
  assert.equal(r('Assets/Tex/a.png'), 'Assets/Tex/a.png');
  assert.equal(r('Packages/com.me.tools/Icons/x.png'), 'Packages/com.me.tools/Icons/x.png');
  assert.equal(r('Packages/com.unity.render-pipelines.universal/Shaders/Lit.shader'), 'Library/PackageCache/com.unity.render-pipelines.universal@17.0.3/Shaders/Lit.shader');
  assert.equal(r('Packages/com.unity.missing/A.mat'), null);
});
