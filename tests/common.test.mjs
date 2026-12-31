import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as C from '../src/common/core.js';
import { TEXTS as BASE } from '../src/common/texts.js';
import { TEXTS } from '../src/i18n.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('every text is in both languages, with the same kind of value', () => {
  for (const all of [BASE, TEXTS]) {
    assert.deepEqual(Object.keys(all.es), Object.keys(all.en));
    for (const k of Object.keys(all.en)) assert.equal(typeof all.es[k], typeof all.en[k], k);
  }
});
test('every text that the interface asks for exists', () => {
  const code = readdirSync(new URL('../src', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => read(`src/${f}`)).join('\n');
  const keys = [...code.matchAll(/\bt\('([^']+)'/g), ...read('src/index.html').matchAll(/data-t(?:-[a-z-]+)?="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length > 10);
  for (const k of keys) assert.ok(k in TEXTS.en || k in BASE.en, k);
});
test('newer versions are compared as numbers', () => {
  assert.ok(C.isNewer('0.10.0', '0.9.9')); assert.ok(!C.isNewer('0.2.0', '0.2.0')); assert.ok(!C.isNewer('0.1.9', '0.2.0')); assert.ok(!C.isNewer('x', '0.2.0'));
  assert.equal(C.versionOf({ tag_name: 'v1.2.3' }), '1.2.3'); assert.equal(C.versionOf({ tag_name: 'v1.2.3', prerelease: true }), null); assert.equal(C.versionOf(null), null);
});
test('it asks once a day, also when the clock was moved back', () => {
  assert.ok(!C.isDue(1000, 1000 + C.DAY - 1)); assert.ok(C.isDue(1000, 1000 + C.DAY)); assert.ok(C.isDue(5000, 1000));
});
test('any accent can be read, on the bar and under its own text', () => {
  for (const c of ['#000000', '#0000ff', '#7a0000', ...Object.values(C.ACCENTS)]) { const r = C.readable(c); assert.ok(C.contrast(r, '#1d1f20') >= 4.5, c); assert.ok(C.contrast(r, C.onAccent(r)) >= 4.5, c); }
});
test('broken settings become valid ones', () => {
  assert.deepEqual(C.cleanSettings('x'), C.DEFAULTS);
  assert.deepEqual(C.cleanSettings({ lang: 'constructor', accent: 'red;}', updates: false, latest: '<b>', lastCheck: 'x' }), { ...C.DEFAULTS, updates: false });
});
test('the window may only load its own files and ask GitHub for versions', () => {
  const csp = JSON.parse(read('src-tauri/tauri.conf.json')).app.security.csp, map = /<script type="importmap">(.*?)<\/script>/s.exec(read('src/index.html'))?.[1];
  assert.match(csp, /default-src 'self'/); assert.deepEqual(csp.match(/https:\/\/[^\s;]+/g), ['https://api.github.com']);
  if (map) assert.ok(csp.includes(`'sha256-${createHash('sha256').update(map).digest('base64')}'`), 'hash of the import map');
});
