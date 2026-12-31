// UI scenarios in headless Chromium with a fake Tauri that keeps files in memory, under the same content policy as the app.
// NODE_PATH=$(npm root -g) node tests/ui/run.mjs [screenshot folder] · ONLY=<part of a name> runs one scenario.
// IMAGE=docs/screenshot.png remakes the image of the README instead.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { parseEditorLog } from '../../src/report.js';
import { emptyIndex, mergeIndex, buildFile } from '../../src/history.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('../../src/', import.meta.url), shots = process.argv[2];
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', cs: 'text/plain' };
const csp = JSON.parse(await readFile(new URL('../../src-tauri/tauri.conf.json', import.meta.url))).app.security.csp;
const server = createServer(async (q, r) => {
  const f = q.url === '/' ? 'index.html' : q.url.slice(1);
  try { const body = await readFile(new URL(f, root)); r.writeHead(200, { 'content-type': types[f.split('.').pop()] ?? 'text/plain', 'content-security-policy': csp }); r.end(body); } catch { r.writeHead(404); r.end(); }
}).listen(0);
const url = `http://localhost:${server.address().port}/`;

// Two builds of the same game: the one of the test log, and an older copy with a few differences.
const log = await readFile(new URL('../fixtures/windows-6000.0.log', import.meta.url), 'utf8');
const [parsed] = parseEditorLog(log).builds;
const HAIR = /CharacterE_Hair_MAT_MetallicSmoothness_V1/, SKY = /SkyBox\.exr$/; // the first one grows and is not compressed; the second one is only in the older build
const copied = parsed.assets.find((a) => /CharacterE_Hair_MAT_Albedo/.test(a.path)); // the same texture in two folders
const extra = [{ size: copied.size, path: `Assets/Outpost/Art/${copied.path.split('/').pop()}` }, { size: 6.5 * 2 ** 20, path: 'Assets/Outpost/Models/NewBoss.fbx' }];
/** Compressed textures weigh about a fifth of the ones of the log, which makes the game look like a finished one. */
function build(id, time, edit) {
  const assets = [...parsed.assets, ...extra].map((a) => ({ ...a, size: /\.(png|tga|jpe?g|psd|exr|tiff?)$/i.test(a.path) ? Math.max(1024, Math.round(a.size / 5)) : a.size })).map(edit).filter(Boolean).sort((a, b) => b.size - a.size);
  const total = assets.reduce((n, a) => n + a.size, 0), completeSize = total + 90 * 2 ** 20;
  return { ...parsed, id, time, assets: assets.map((a) => ({ ...a, pct: Math.round((1000 * a.size) / completeSize) / 10 })), totalUser: total, completeSize };
}
const last = build(parsed.id, parsed.time, (a) => (SKY.test(a.path) ? null : HAIR.test(a.path) ? { ...a, size: a.size * 5 } : a));
const older = build('older', parsed.time - 3800e3, (a) => (a.path.endsWith('NewBoss.fbx') ? null : a));
const index = mergeIndex(emptyIndex(), [older, last]).index;
const files = Object.fromEntries([['index.json', index], ...[older, last].map((b) => [`builds\\${buildFile(b.id)}`, b])].map(([f, o]) => [`C:\\app\\BuildLens_data\\history\\${f}`, JSON.stringify(o)]));

/** Runs in the page. window.fake = { files: path → text, tray: last texts of the tray, opened, save: answer of the next "save" dialog } */
function fakeTauri(files) {
  const fake = window.fake = { files, tray: null, opened: '', save: null, project: localStorage.project !== 'no' }, real = window.fetch;
  window.fetch = async (u, o) => (String(u).startsWith('https://api.github.com/') ? new Response(JSON.stringify({ tag_name: 'v9.1.0' })) : real(u, o));
  const cmd = {
    data_dir: () => 'C:\\app\\BuildLens_data', log_paths: () => ({ current: 'C:\\Unity\\Editor.log', previous: 'C:\\Unity\\Editor-prev.log', reports: 'C:\\BuildLens\\reports' }),
    read_text: ({ path }) => { if (!(path in fake.files)) throw new Error(path); return fake.files[path]; }, write_text: ({ path, text }) => { fake.files[path] = text; },
    file_stat: ({ path }) => (path.endsWith('Editor.log') ? { size: 0, mtime: 1, ctime: 1 } : null), read_log: () => ({ text: '', next: 0, reset: false }),
    list_dir: () => [], dir_exists: () => fake.project, project_stats: ({ paths }) => paths.map((p, i) => ({ size: /Hair_MAT_Albedo/.test(p) ? 1e6 : i + 1, mtime: 1 })), hash_files: ({ paths }) => paths.map((p) => p.split('/').pop()),
    read_heads: ({ paths }) => new Uint8Array(paths.length * 4).fill(255).buffer, // no image headers: the settings of Unity are enough here
    read_texts: ({ paths }) => paths.map((p) => `TextureImporter:\n  platformSettings:\n  - serializedVersion: 4\n    buildTarget: DefaultTexturePlatform\n    maxTextureSize: 2048\n    textureFormat: -1\n    textureCompression: ${/CharacterE_Hair_MAT_MetallicSmoothness_V1/.test(p) ? 0 : 1}\n`),
    get_autostart: () => false, open_url: ({ url: u }) => { fake.opened = u; }, set_tray_texts: (x) => { fake.tray = x; },
    delete_data_file: ({ path }) => { delete fake.files[path]; }, set_close_to_tray() {}, watch_file() {}, set_tray_tooltip() {},
  };
  window.__TAURI__ = {
    core: { invoke: async (c, a) => cmd[c](a ?? {}) }, app: { getVersion: async () => '0.9.0' }, event: { listen: async () => {} },
    dialog: { open: async () => null, save: async () => fake.save }, webview: { getCurrentWebview: () => ({ onDragDropEvent: () => {} }) },
  };
}

const browser = await chromium.launch();
const helpers = (p) => ({
  p, shot: (n) => shots && p.screenshot({ path: `${shots}/${n}.png` }), until: (fn) => p.waitForFunction(fn),
  spanish: async () => { await p.click('#btnSettings'); await p.selectOption('.base select', 'es'); },
  exported: async (button) => { await p.evaluate(() => { window.fake.save = 'C:\\out.txt'; delete window.fake.files['C:\\out.txt']; }); await p.click('#btnExport'); await p.click(button); await p.waitForFunction(() => 'C:\\out.txt' in window.fake.files); return p.evaluate(() => window.fake.files['C:\\out.txt']); },
});
const scenarios = {
  async 'the last build in the three views, compared with the previous one'({ p, shot }) {
    await p.evaluate(() => { localStorage.project = 'no'; }); await p.reload(); await p.waitForSelector('.tv-row');
    assert.match(await p.textContent('#sumMeta'), /took/); assert.equal(await p.textContent('#tvHead span'), 'Name');
    await p.click('[data-v=sunburst]'); await shot('sunburst'); await p.click('[data-v=treemap]'); await shot('treemap');
    await p.selectOption('#selBase', 'previous'); await p.waitForSelector('#cmpCard:not([hidden])');
    assert.match(await p.textContent('#cmpTotal'), /^Grew /); await shot('compare');
    await p.click('[data-tab=textures]'); assert.match(await p.textContent('#trows'), /Nothing|Very large|No heavy/); await p.click('.tabs [data-tab=duplicates]'); await p.click('.tabs [data-tab=steps]');
  },
  async 'the project is checked, and a narrow window still fits'({ p, until, shot }) {
    await until(() => document.getElementById('scanState').textContent === 'project checked');
    await p.click('.tabs [data-tab=textures]'); assert.match(await p.textContent('#trows'), /CharacterE_Hair.*No compression in import settings/); assert.match(await p.textContent('#sumScript'), /install the Unity script/);
    for (const width of [1440, 1040]) { await p.setViewportSize({ width, height: 640 }); assert.ok(await p.evaluate(() => document.querySelector('.toolbar').scrollWidth <= innerWidth), `toolbar at ${width}`); }
    await shot('narrow');
  },
  async 'settings of the app and of the common base in one window'({ p, until, shot }) {
    await p.waitForSelector('#btnUpdate:not([hidden])');
    await p.click('#btnSettings'); await shot('settings'); await p.click('.base-color[title=teal]'); const plain = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await p.click('[data-kind=back] [title=plum]'); assert.notEqual(await p.evaluate(() => getComputedStyle(document.body).backgroundColor), plain, 'the background follows its color'); await p.locator('#baseSettings').scrollIntoViewIfNeeded(); await p.locator('.modal-body').evaluate((e) => e.scrollTo(0, 9999)); await shot('settings-end');
    await p.selectOption('#setKeep', '10'); assert.match(await p.textContent('#setKeepHint'), /^Older builds/); await p.click('#setClose');
    await until(() => JSON.parse(window.fake.files['C:\\app\\BuildLens_data\\settings.json']).keepBuilds === 10);
    await p.click('#btnUpdate'); await shot('update'); assert.match(await p.textContent('.base-dialog'), /choose Quit/); await p.click('.base-main');
    await until(() => window.fake.opened === 'https://github.com/alejandrodeveloper7/BuildLens/releases/latest');
  },
  async 'Spanish: interface, tray, report and CSV'({ p, exported, spanish, shot }) {
    await spanish(); await p.click('#setClose');
    assert.equal(await p.textContent('#tvHead span'), 'Nombre'); assert.equal(await p.textContent('#watchText'), 'Vigilando Editor.log'); assert.equal(await p.evaluate(() => window.fake.tray.quit), 'Salir');
    await p.selectOption('#selBase', 'previous'); await p.waitForSelector('#cmpCard:not([hidden])'); await shot('spanish');
    await p.click('#btnExport'); await shot('export-es'); await p.click('#exCancel'); await p.click('#btnDelBuild'); await shot('delete-es'); await p.click('#delCancel');
    assert.match(await exported('#exHtml'), /Tamaño de la build/); assert.match(await exported('#exCmpHtml'), /Archivos que cambian/); assert.match(await exported('#exCsv'), /Path,Type,Bytes/);
    await p.reload(); await p.waitForSelector('.tv-row'); assert.equal(await p.textContent('#tvHead span'), 'Nombre');
  },
  async 'without builds'({ p, spanish, shot }) {
    assert.match(await p.textContent('#mapEmpty'), /No builds yet/); await spanish(); await p.click('#setClose'); assert.match(await p.textContent('#mapEmpty'), /Aún no hay builds/); await shot('empty-es');
  },
};

if (process.env.IMAGE) {
  for (const name of Object.keys(scenarios)) delete scenarios[name];
  scenarios['image of the README'] = async ({ p, until }) => {
    await until(() => document.getElementById('scanState').textContent === 'project checked');
    await p.selectOption('#selBase', 'previous'); await p.click('[data-s=change]'); await p.evaluate(() => { document.getElementById('btnUpdate').hidden = true; }); await p.locator('.tv-row', { hasText: 'Characters' }).first().dblclick(); await p.mouse.move(700, 5);
    await until(() => document.getElementById('scanState').textContent === 'project checked'); await p.screenshot({ path: process.env.IMAGE });
  };
}
let failed = 0;
await Promise.all(Object.entries(scenarios).filter(([n]) => n.includes(process.env.ONLY ?? '')).map(async ([name, run]) => {
  const empty = name === 'without builds';
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: process.env.IMAGE ? 2 : 1, locale: 'en-US', timezoneId: 'UTC' }), p = await ctx.newPage(), errors = [];
  p.setDefaultTimeout(8000); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()); });
  try {
    await p.addInitScript(fakeTauri, empty ? {} : files); await p.goto(url); await p.waitForSelector(empty ? '#mapEmpty h2' : '.tv-row');
    await run(helpers(p)); assert.deepEqual(errors, []);
    console.log('ok   ', name);
  } catch (e) { failed++; console.log('FAIL ', name, '\n', e.message, errors); if (shots) await p.screenshot({ path: `${shots}/FAIL-${failed}.png` }); }
  await ctx.close();
}));
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
