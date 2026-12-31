// Rules of the common base. Pure: no DOM, no storage, no network. See README.md in this folder.
export const BASE = 2;
export const LANGS = { en: 'English', es: 'Español' };
export const ACCENTS = { indigo: '#8b98ff', blue: '#5fb0ff', teal: '#45cdb9', green: '#79d488', amber: '#f1bd4e', orange: '#ff9c66', rose: '#ff86ac', violet: '#bd94ff' };
export const DAY = 24 * 60 * 60 * 1000;

// ---------- versions ----------
const parts = (v) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v ?? '').trim())?.slice(1).map(Number);
/** Is version `a` newer than `b`? Anything that is not X.Y.Z is never newer. */
export function isNewer(a, b) {
  const x = parts(a), y = parts(b);
  if (!x || !y) return false;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}
/** Once a day at most. A clock that was moved back does not stop the checks. */
export const isDue = (last, now) => !(last <= now && now - last < DAY);
/** Answer of GitHub → version "X.Y.Z", or null. */
export const versionOf = (release) => (parts(release?.tag_name) && !release.draft && !release.prerelease ? parts(release.tag_name).join('.') : null);

// ---------- languages ----------
export const systemLang = (code) => (/^es\b/i.test(code ?? '') ? 'es' : 'en');
/** Text of `key` in one language. A text can be a function; an unknown key is shown as it is. */
export function textIn(tables, lang, key, ...args) {
  const v = tables.map((x) => x[lang]?.[key] ?? x.en?.[key]).find((x) => x !== undefined) ?? key;
  return typeof v === 'function' ? v(...args) : v;
}

// ---------- color ----------
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hexOf = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const light = (hex) => { const [r, g, b] = rgb(hex).map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
export const isColor = (v) => /^#[0-9a-f]{6}$/i.test(v ?? '');
/** The color, lightened until it can be read on the dark background of the apps. */
export function readable(hex, back = '#1d1f20', min = 4.5) {
  let c = rgb(hex);
  while (contrast(hexOf(c), back) < min) c = c.map((v) => v + (255 - v) * 0.08 + 0.5).map((v) => Math.min(255, v));
  return hexOf(c);
}
/** Color of the text on top of the accent. */
export const onAccent = (hex, dark = '#14161a') => (contrast(hex, dark) >= contrast(hex, '#ffffff') ? dark : '#ffffff');

// ---------- settings ----------
export const DEFAULTS = { lang: '', accent: '', updates: true, lastCheck: 0, latest: '', skip: '' };
/** Whatever was stored → valid settings. */
export function cleanSettings(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  return {
    lang: Object.hasOwn(LANGS, o.lang) ? o.lang : '', accent: isColor(o.accent) ? o.accent.toLowerCase() : '', updates: o.updates !== false,
    lastCheck: Number.isFinite(o.lastCheck) ? o.lastCheck : 0, latest: parts(o.latest) ? o.latest : '', skip: parts(o.skip) ? o.skip : '',
  };
}
