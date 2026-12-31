// Build comparison against the real Windows fixture and a modified copy of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as A from '../src/assets.js';
import * as C from '../src/compare.js';
import { parseEditorLog } from '../src/report.js';

const base = parseEditorLog(fs.readFileSync(new URL('./fixtures/windows-6000.0.log', import.meta.url), 'utf8')).builds[0];
const MB = 1024 * 1024;
// Next build: SkyBox gone, a texture doubled, a new mesh, one texture smaller.
const cur = {
  ...base,
  completeSize: base.completeSize - 48 * MB + 21.3 * MB + 5 * MB - 10 * MB,
  assets: [
    ...base.assets.slice(1).map((a, i) => (i === 1 ? { ...a, size: a.size * 2 } : i === 2 ? { ...a, size: a.size - 10 * MB } : a)),
    { size: 5 * MB, pct: 0.2, path: 'Assets/New/Model.fbx' },
  ],
};

test('diffAssets finds added, removed, grown and shrunk files', () => {
  const d = C.diffAssets(base, cur);
  const by = Object.fromEntries(d.map((x) => [x.path, x]));
  assert.equal(by['Assets/AssetStoreAssets/CityKit/Urban Props/Textures/SkyBox.exr'].status, 'removed');
  assert.equal(by['Assets/AssetStoreAssets/CityKit/Urban Props/Textures/SkyBox.exr'].delta, -base.assets[0].size);
  assert.equal(by['Assets/New/Model.fbx'].status, 'added');
  assert.equal(by['Assets/New/Model.fbx'].kind, 'mesh');
  assert.equal(by[base.assets[2].path].status, 'grown');
  assert.equal(by[base.assets[3].path].status, 'shrunk');
  assert.equal(d.filter((x) => x.status === 'same').length, base.assets.length - 3);   // 1 removed, 2 changed
  // Every path once; sums match both builds.
  assert.equal(new Set(d.map((x) => x.path)).size, d.length);
  assert.equal(d.reduce((s, x) => s + x.before, 0), base.assets.reduce((s, a) => s + a.size, 0));
  assert.equal(d.reduce((s, x) => s + x.size, 0), cur.assets.reduce((s, a) => s + a.size, 0));
});

test('diffSummary counts and per-kind deltas', () => {
  const d = C.diffAssets(base, cur);
  const s = C.diffSummary(base, cur, d);
  assert.deepEqual([s.added, s.removed, s.grown, s.shrunk], [1, 1, 1, 1]);
  assert.equal(s.delta, cur.completeSize - base.completeSize);
  assert.equal(s.byKind.mesh.delta, 5 * MB);
  assert.ok(s.byKind.texture.delta < 0);
});

test('annotated tree sums before / delta per folder, sorts by change, hides unchanged', () => {
  const d = C.diffAssets(base, cur);
  const tree = C.annotateTree(A.buildTree(C.orientDiff(d, true)), { byChange: true });
  assert.equal(tree.other, base.assets.reduce((s, a) => s + a.size, 0));
  assert.equal(tree.delta, d.reduce((s, x) => s + x.delta, 0));
  (function check(n) {
    if (!n.children) return;
    assert.equal(n.delta, n.children.reduce((s, c) => s + c.delta, 0));
    for (let i = 1; i < n.children.length; i++) assert.ok(Math.abs(n.children[i - 1].delta) >= Math.abs(n.children[i].delta));
    n.children.forEach(check);
  })(tree);
  const changed = C.onlyChanges(tree);
  assert.equal(A.countFiles(changed), 4);
  assert.equal(C.onlyChanges(C.annotateTree(A.buildTree(C.orientDiff(C.diffAssets(base, base), true)))), null);
});

test('selecting the older build keeps the older → newer direction', () => {
  const older = { ...base, time: 1 }, newer = { ...cur, time: 2 };
  const [o, n] = C.chronological(newer, older);
  assert.equal(o, older); assert.equal(n, newer);
  const d = C.diffAssets(o, n);
  const fromOld = Object.fromEntries(C.orientDiff(d, false).map((x) => [x.path, x]));
  const model = fromOld['Assets/New/Model.fbx'];
  assert.deepEqual([model.size, model.other, model.delta, model.status], [0, 5 * MB, 5 * MB, 'added']);
  const sky = fromOld['Assets/AssetStoreAssets/CityKit/Urban Props/Textures/SkyBox.exr'];
  assert.equal(sky.size, base.assets[0].size); assert.equal(sky.status, 'removed'); assert.ok(sky.delta < 0);
  const t = C.annotateTree(A.buildTree(C.orientDiff(d, false)));
  assert.equal(t.size, base.assets.reduce((s, a) => s + a.size, 0));
  assert.equal(t.delta, d.reduce((s, x) => s + x.delta, 0));
});

test('diffSteps matches steps by name, older → newer', () => {
  const older = { steps: [{ name: 'Compile', ms: 1000 }, { name: 'Pack', ms: 500 }, { name: 'Old', ms: 200 }] };
  const newer = { steps: [{ name: 'Compile', ms: 1500 }, { name: 'Pack', ms: 500 }, { name: 'New', ms: 300 }, { name: 'New', ms: 100 }] };
  const d = C.diffSteps(older, newer);
  assert.deepEqual(d.map((s) => [s.name, s.size, s.before, s.delta, s.status]), [
    ['Compile', 1500, 1000, 500, 'grown'], ['Pack', 500, 500, 0, 'same'], ['New', 400, 0, 400, 'added'], ['Old', 0, 200, -200, 'removed'],
  ]);
  assert.deepEqual(d.map((s) => s.order), [1, 2, 3, 4]);
  const fromOld = C.orientDiff(d, false);
  assert.deepEqual([fromOld[0].size, fromOld[0].other, fromOld[0].delta], [1000, 1500, 500]);
});

test('comparison export: CSV rows and a script-free HTML page', async () => {
  const E = await import('../src/export.js');
  const { TEXTS } = await import('../src/i18n.js');
  const { textIn } = await import('../src/common/core.js');
  const d = C.diffAssets(base, cur);
  const csv = E.compareCSV(base, cur, d);
  const lines = csv.trim().split('\r\n');
  assert.ok(csv.startsWith('\ufeffPath,Type,Bytes'));   // trim() drops the BOM, so check the raw text
  assert.equal(lines.length, d.length + 1);
  assert.ok(lines[1].includes('SkyBox.exr') && lines[1].endsWith('removed'));   // largest change first
  const html = E.compareHTML(base, cur, d, C.diffSummary(base, cur, d), C.diffSteps(base, cur), {}, (key, ...args) => textIn([TEXTS], 'en', key, ...args));
  assert.ok(html.includes('Changed files') && html.includes('NewBoss') === false && html.includes('Model.fbx'));
  assert.ok(!/<script/i.test(html));
});
