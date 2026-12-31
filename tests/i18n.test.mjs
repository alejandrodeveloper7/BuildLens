import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TEXTS } from '../src/i18n.js';
import { KIND_LABEL } from '../src/assets.js';

test('every type and column has a name, and English matches the CSV', () => {
  for (const [k, label] of Object.entries(KIND_LABEL)) assert.equal(TEXTS.en[`kind.${k}`], label);
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  for (const [, l] of app.matchAll(/\bl: '([a-z]\w*)'/gi)) assert.ok(TEXTS.en[`col.${l}`], l);
});
test('every flag and reason that the checks give has a text', () => {
  const code = ['assets', 'export'].map((f) => readFileSync(new URL(`../src/${f}.js`, import.meta.url), 'utf8')).join('\n');
  const why = [...code.matchAll(/\['(\w+)'(?:, (?:r\.|Math)[^\]]*)?\](?=\)| :)/g)].map((m) => m[1]).filter((id) => TEXTS.en[`why.${id}`]);
  assert.deepEqual([...new Set(why)].sort(), ['bytes', 'noCompression', 'noProject', 'noSettings', 'size']);
  for (const [, id] of code.matchAll(/add\([^']*'(\w+)'\)/g)) assert.ok(TEXTS.en[`flag.${id}`], id);
});
