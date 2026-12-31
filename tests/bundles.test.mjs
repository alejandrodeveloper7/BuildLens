// Addressables layouts (from the Unity script) and classic AssetBundle folders. Synthetic fixtures in the
// documented formats; no real bundle build was available yet (see docs/progress.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as BR from '../src/buildreport.js';
import * as A from '../src/assets.js';
import * as H from '../src/history.js';
import { assetFlags } from '../src/export.js';

const fx = (p) => fs.readFileSync(new URL(`./fixtures/${p}`, import.meta.url), 'utf8');

test('Addressables layout becomes a bundle build: group / bundle / asset', () => {
  const r = BR.parseAddressables(fx('addressables-android.json'));
  assert.ok(r);
  assert.equal(BR.parseAddressables(fx('report-windows.json')), null);
  const b = BR.addressablesToBuild(r);
  assert.equal(b.kind, 'addressables');
  assert.equal(b.platform, 'Android');
  assert.equal(b.assets.length, 5);
  assert.equal(b.assets[0].path, 'Default Local Group/defaultlocalgroup_assets_all_3f2a.bundle/Textures/Boss_Albedo.png');
  assert.equal(b.completeSize, 102400 + 5592405 + 1048576 + 2097152 + 5592405);
  assert.equal(b.outputSize, 3145728 + 8388608);
  assert.equal(b.bundles.length, 2);
  assert.equal(H.summarize(b).kind, 'addressables');
  const tree = A.buildTree(A.classify(b.assets));
  assert.deepEqual(tree.children.map((c) => c.name).sort(), ['Default Local Group/defaultlocalgroup_assets_all_3f2a.bundle', 'Levels/levels_assets_all_9c1e.bundle']);
});

test('an implicit asset in two bundles is a confirmed duplicate and flagged', () => {
  const b = BR.addressablesToBuild(BR.parseAddressables(fx('addressables-android.json')));
  const assets = A.classify(b.assets);
  const d = A.duplicatesBySource(assets);
  assert.equal(d.length, 1);
  assert.equal(d[0].key, 'Assets/Textures/Boss_Albedo.png');
  assert.equal(d[0].wasted, 5592405);
  assert.equal(d[0].confirmed, true);
  const flags = assetFlags({ textures: [], duplicates: d, assets });
  assert.deepEqual(flags.get(d[0].assets[0].path), ['duplicate', 'implicit']);
});

test('AssetBundle manifests: assets and dependencies, main manifest skipped', () => {
  const m = BR.parseManifest(fx('assetbundles/enemies.manifest'));
  assert.equal(m.crc, '2747585634');
  assert.equal(m.assets.length, 4);
  assert.deepEqual(m.dependencies, ['C:/Projects/Outpost/AssetBundles/shared']);
  assert.deepEqual(BR.parseManifest(fx('assetbundles/shared.manifest')).dependencies, []);
  assert.equal(BR.parseManifest(fx('assetbundles/AssetBundles.manifest')), null);
  assert.equal(BR.parseManifest(fx('assetbundles/enemies.manifest').replace(/\n/g, '\r\n')).assets.length, 4);
});

test('an AssetBundles folder becomes a build with one entry per bundle', () => {
  const bundles = [
    { name: 'enemies', size: 9000000, manifest: BR.parseManifest(fx('assetbundles/enemies.manifest')) },
    { name: 'shared', size: 400000, manifest: BR.parseManifest(fx('assetbundles/shared.manifest')) },
  ];
  const b2 = BR.assetBundlesToBuild({ folder: 'C:/x/AssetBundles', projectPath: 'C:/x', time: 5, bundles }, A.kindOf);
  assert.equal(b2.kind, 'assetbundles');
  assert.equal(b2.completeSize, 9400000);
  assert.equal(b2.assets[0].path, 'AssetBundles/enemies');
  assert.equal(A.classify(b2.assets)[0].kind, 'texture');   // 2 textures, 1 prefab, 1 mesh
  assert.equal(b2.assets[0].contains.length, 4);
  assert.equal(b2.id, BR.assetBundlesToBuild({ folder: 'C:/x/AssetBundles', projectPath: 'C:/x', time: 5, bundles }, A.kindOf).id);
});

test('bundleLabel drops the Addressables hash', () => {
  assert.equal(BR.bundleLabel('levels_assets_all_48a3099984341a058cc7d41025fbfa68.bundle'), 'levels_assets_all.bundle');
  assert.equal(BR.bundleLabel('defaultlocalgroup_assets_all_3f2a.bundle'), 'defaultlocalgroup_assets_all_3f2a.bundle');
});
