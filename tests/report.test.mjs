// Editor.log parsing against trimmed real logs (Unity 6000.0.23f1, Windows and Android).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseEditorLog, createLogReader, feedLog, parseSize, projectKey, projectName } from '../src/report.js';

const read = (f) => fs.readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const WIN = read('windows-6000.0.log');
const AND = read('android-two-editors.log');

test('parseSize uses 1024-based units', () => {
  assert.equal(parseSize('1.0', 'kb'), 1024);
  assert.equal(parseSize('2.5', 'mb'), 2621440);
  assert.equal(parseSize('0.0', 'kb'), 0);
});

test('Windows build: report, steps, project, version', () => {
  const { builds, consumed } = parseEditorLog(WIN);
  assert.equal(builds.length, 1);
  const b = builds[0];
  assert.equal(b.platform, 'Windows');
  assert.equal(b.target, 19);
  assert.equal(b.result, 'Success');
  assert.equal(b.editorVersion, '6000.0.23f1');
  assert.equal(b.projectPath, 'C:\\Proyectos Unity\\Hemophobia repository');
  assert.equal(b.completeSize, parseSize('2.4', 'gb'));
  assert.equal(b.totalUser, parseSize('2.3', 'gb'));
  assert.equal(b.categories.textures, parseSize('2.1', 'gb'));
  assert.equal(b.categories.levels, 0);
  assert.equal(b.assets.length, 3661);
  assert.deepEqual(b.assets[0], { size: parseSize('48.0', 'mb'), pct: 1.9, path: 'Assets/AssetStoreAssets/Reversed Interactive/New Gen Urban/Textures/SkyBox.exr' });
  assert.ok(b.assets.some((a) => a.path.startsWith('Built-in Texture2D: ')));
  assert.ok(b.steps.length > 5 && b.steps.every((s) => typeof s.name === 'string' && s.ms >= 0));
  assert.equal(b.durationMs, 121034);
  assert.equal(b.id, `${b.time}-7964`);
  assert.equal(b.errors.length, 0);
  assert.equal(consumed, WIN.length);
});

test('Android log with two Editors: failures, project from WorkingDir, not Library', () => {
  const { builds } = parseEditorLog(AND);
  assert.deepEqual(builds.map((b) => b.result), ['Failure', 'Failure', 'Success']);
  for (const b of builds) {
    assert.equal(b.platform, 'Android');
    // The second Editor (6000.0.23f1) built the project; the first one (6000.3) was another project.
    assert.equal(b.editorVersion, '6000.0.23f1');
    assert.equal(b.projectPath, 'C:\\Users\\Usuario\\Desktop\\SuperDonut Temp');
  }
  assert.equal(builds[0].assets.length, 0);
  assert.ok(builds[0].errors.some((e) => e.includes('error CS0246')));
  assert.equal(builds[2].assets.length, 1786);
  assert.equal(builds[2].completeSize, parseSize('651.8', 'mb'));
  assert.equal(new Set(builds.map((b) => b.id)).size, 3);
});

test('incremental reading gives the same builds, whatever the chunk size', () => {
  const whole = parseEditorLog(AND).builds;
  for (const n of [997, 65536, 400000]) {
    const r = createLogReader();
    const got = [];
    for (let i = 0; i < AND.length; i += n) got.push(...feedLog(r, AND.slice(i, i + n)));
    assert.deepEqual(got.map((b) => [b.id, b.assets.length, b.projectPath]), whole.map((b) => [b.id, b.assets.length, b.projectPath]), `chunk ${n}`);
  }
});

test('an unfinished build stays pending until Unity finishes it', () => {
  const cut = WIN.indexOf('Build Finished');
  const r = createLogReader();
  assert.equal(feedLog(r, WIN.slice(0, cut)).length, 0);
  assert.ok(r.pending.length > 0);
  assert.equal(feedLog(r, WIN.slice(cut)).length, 1);
  assert.equal(r.pending.length, 0);
});

test('builds without utp lines still close and get a stable id', () => {
  const noUtp = WIN.split('\n').filter((l) => !l.startsWith('##utp')).join('\n');
  const a = parseEditorLog(noUtp).builds, b = parseEditorLog(noUtp).builds;
  assert.equal(a.length, 1);
  assert.equal(a[0].durationMs, 121658);   // from "Build completed ... (121658 ms)"
  assert.match(a[0].id, /^h[0-9a-f]+$/);
  assert.equal(a[0].id, b[0].id);
});

test('project key and name', () => {
  assert.equal(projectKey('C:\\Proyectos Unity\\Hemophobia repository\\'), 'c:/proyectos unity/hemophobia repository');
  assert.equal(projectName('C:\\Proyectos Unity\\Hemophobia repository'), 'Hemophobia repository');
  assert.equal(projectName(null), 'Unknown project');
});
