// Rules of the common base. Pure: no DOM, no storage, no network. See README.md in this folder.
export const BASE = 3;
export const LANGS = { en: 'English', es: 'Español' };
export const ACCENTS = { indigo: '#8b98ff', blue: '#5fb0ff', teal: '#45cdb9', green: '#79d488', amber: '#f1bd4e', orange: '#ff9c66', rose: '#ff86ac', violet: '#bd94ff' };
/** Backgrounds: only the hue and how strong it is are used, see tint(). */
export const BACKS = { graphite: '#555555', slate: '#4a5560', blue: '#3f5578', forest: '#41594c', plum: '#5d4a63', coffee: '#61524a' };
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
// OKLab: equal steps of its first value look like equal steps of light.
const toLab = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459284 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const fromLab = ([L, a, b]) => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return hexOf([4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
    .map((x) => 255 * Math.min(1, Math.max(0, x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055))));
};
/** A grey of the app (surface, line or dim text) with the hue of the background `back`, and `lift` lighter so that the hue is seen. */
export function tint(grey, back, lift = 0.1) {
  const L = Math.min(0.97, toLab(grey)[0] + lift), [, a, b] = toLab(back), strong = Math.hypot(a, b);
  const k = Math.min(1, (L > 0.6 ? 0.02 : 0.045) / (strong || 1));
  return fromLab([L, a * k, b * k]);
}
/** Color of the text on top of the accent. */
export const onAccent = (hex, dark = '#14161a') => (contrast(hex, dark) >= contrast(hex, '#ffffff') ? dark : '#ffffff');

// ---------- settings ----------
export const DEFAULTS = { lang: '', accent: '', back: '', updates: true, lastCheck: 0, latest: '', skip: '' };
/** Whatever was stored → valid settings. */
export function cleanSettings(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  return {
    lang: Object.hasOwn(LANGS, o.lang) ? o.lang : '', accent: isColor(o.accent) ? o.accent.toLowerCase() : '', back: Object.values(BACKS).includes(o.back) ? o.back : '', updates: o.updates !== false,
    lastCheck: Number.isFinite(o.lastCheck) ? o.lastCheck : 0, latest: parts(o.latest) ? o.latest : '', skip: parts(o.skip) ? o.skip : '',
  };
}
