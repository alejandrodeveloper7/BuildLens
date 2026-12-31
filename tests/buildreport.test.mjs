// Reports from the Unity Editor script (src/unity/BuildLensReport.cs), matched with the real Windows log.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as BR from '../src/buildreport.js';
import * as H from '../src/history.js';
import { parseEditorLog } from '../src/report.js';
import * as A from '../src/assets.js';

const text = fs.readFileSync(new URL('./fixtures/report-windows.json', import.meta.url), 'utf8');
const log = parseEditorLog(fs.readFileSync(new URL('./fixtures/windows-6000.0.log', import.meta.url), 'utf8')).builds[0];

test('parseReport accepts v1 reports and rejects anything else', () => {
  const r = BR.parseReport(text);
  assert.equal(r.guid, '5d1c0f7a2b3e4c5d8e9f0a1b2c3d4e5f');
  assert.equal(r.assets.length, 4);
  assert.equal(BR.parseReport('{"format":"other","version":1,"guid":"x"}'), null);
  assert.equal(BR.parseReport(JSON.stringify({ ...JSON.parse(text), version: 2 })), null);
  assert.equal(BR.parseReport('not json'), null);
});

test('a report matches its Editor.log build (same game, platform, time) and nothing else', () => {
  const r = BR.parseReport(text);
  const index = H.mergeIndex(H.emptyIndex(), [log]).index;
  assert.equal(BR.matchReport(r, index.builds), log.id);
  const other = index.builds.map((b) => ({ ...b, platform: 'Android' }));
  assert.equal(BR.matchReport(r, other), null);
  const late = index.builds.map((b) => ({ ...b, time: b.time + 60 * 60 * 1000 }));
  assert.equal(BR.matchReport(r, late), null);
  const done = index.builds.map((b) => ({ ...b, source: 'report' }));
  assert.equal(BR.matchReport(r, done), null);
});

test('applyReport swaps in the exact asset list and keeps the log data', () => {
  const r = BR.parseReport(text);
  const b = BR.applyReport(log, r);
  assert.equal(b.id, log.id);
  assert.equal(b.completeSize, log.completeSize);
  assert.deepEqual(b.steps, log.steps);
  assert.equal(b.assets.length, 4);
  assert.equal(b.assets[0].path.endsWith('SkyBox.exr'), true);
  assert.equal(b.source, 'report');
  assert.equal(b.report.outputSize, 1012345678);
  assert.equal(H.summarize(b).source, 'report');
  assert.equal(A.kindOf(b.assets[1].path), A.kindOf('Resources/unity_builtin_extra'));
});

test('reportToBuild makes a whole build when the log has none', () => {
  const b = BR.reportToBuild(BR.parseReport(text));
  assert.equal(b.id, 'r-5d1c0f7a2b3e4c5d8e9f0a1b2c3d4e5f');
  assert.equal(b.platform, 'Windows');
  assert.equal(b.result, 'Success');
  assert.equal(b.completeSize, 56700000 + 2100000);
  assert.deepEqual(b.steps.map((s) => s.name), ['Preprocess Player', 'Building scenes', 'Writing asset files']);
  assert.equal(b.totalUser, 50331648 + 2097152);
  assert.equal(b.time, 1797766219000);
  const { index } = H.mergeIndex(H.emptyIndex(), [b]);
  assert.equal(index.builds[0].project, 'c:/projects/outpost');
});

test('the Unity script writes the fields the app reads', () => {
  const cs = fs.readFileSync(new URL('../src/unity/BuildLensReport.cs', import.meta.url), 'utf8');
  for (const f of ['format', 'version', 'guid', 'target', 'projectPath', 'writtenAt', 'totalTimeMs', 'assets', 'packed', 'steps', 'files'])
    assert.ok(new RegExp(`\\b${f}\\b`).test(cs), f);
  assert.ok(cs.includes(`FormatVersion = ${BR.REPORT_VERSION}`));
  assert.ok(cs.includes(`"${BR.REPORT_FORMAT}"`));
});

test('scriptVersion reads the version line, 1 when missing', () => {
  assert.equal(BR.scriptVersion('// BuildLens report exporter (...). BuildLens script version 2.\n'), 2);
  assert.equal(BR.scriptVersion('// BuildLens report exporter (player report format 1, Addressables format 1).\n'), 1);
  assert.equal(BR.scriptVersion(null), 1);
});
