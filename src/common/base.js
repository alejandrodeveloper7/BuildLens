// The common base of the desktop apps: settings, languages, color, new versions, bugs and ideas. See README.md.
import { ACCENTS, BACKS, LANGS, cleanSettings, isColor, isDue, isNewer, onAccent, readable, systemLang, textIn, tint, versionOf } from './core.js';
import { TEXTS } from './texts.js';

function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter(Boolean));
  return e;
}

/**
 * app      name shown, also the name of the .exe and of the "<app>_data" folder
 * repo     "owner/name" on GitHub
 * texts    { en: { key: text or function }, es: { … } }
 * version  "X.Y.Z" of the running app, or '' when unknown (development): then nothing is checked
 * openUrl  async (url): opens it in the browser
 * greys    names of the CSS variables that follow the background, without `--`. Each one is a #rrggbb in :root
 * lift     how much lighter they become with a background of the person (see tint)
 * onChange (name): 'lang' | 'accent' | 'back' | 'updates' was changed by the person
 */
export function createBase({ app, repo, texts, version = '', openUrl, greys = /** @type {string[]} */ ([]), lift = 0.1, onChange = () => {}, storage = localStorage, fetch = globalThis.fetch.bind(globalThis), now = Date.now }) {
  const KEY = `${app.toLowerCase()}.settings`, SITE = `https://github.com/${repo}`;
  let settings;
  try { settings = cleanSettings(JSON.parse(storage.getItem(KEY))); } catch { settings = cleanSettings(); }
  const lang = () => settings.lang || systemLang(navigator.language);
  const t = (key, ...args) => textIn([texts, TEXTS], lang(), key, ...args);

  function set(name, value) {
    settings = cleanSettings({ ...settings, [name]: value });
    storage.setItem(KEY, JSON.stringify(settings));
  }
  let original = null; // the greys of the app, read before changing any
  function applyColors() {
    const root = document.documentElement.style, css = () => getComputedStyle(document.documentElement), { back } = settings;
    if (back) original ??= Object.fromEntries(['accent', ...greys].map((k) => [k, css().getPropertyValue(`--${k}`).trim()]).filter(([, v]) => isColor(v)));
    for (const k of greys) if (back && original[k]) root.setProperty(`--${k}`, tint(original[k], back, lift)); else root.removeProperty(`--${k}`);
    document.documentElement.toggleAttribute('data-own-back', !!back);
    // On a lighter background the accent may need more light too, also the original one.
    const panel = back && (css().getPropertyValue('--panel') || css().getPropertyValue('--bar')).trim(), own = settings.accent || (back && original.accent);
    const c = own && readable(own, isColor(panel) ? panel : undefined);
    if (c) root.setProperty('--accent', c); else root.removeProperty('--accent');
    if (settings.accent) root.setProperty('--on-accent', onAccent(c)); else root.removeProperty('--on-accent');
    document.documentElement.toggleAttribute('data-own-accent', !!settings.accent);
  }
  /** Fixed texts of the page: data-t (text), data-t-title, data-t-placeholder, data-t-aria-label. */
  function localize(root = document) {
    document.documentElement.lang = lang();
    root.querySelectorAll('[data-t]').forEach((e) => { e.textContent = t(e.dataset.t); });
    for (const a of ['title', 'placeholder', 'aria-label']) root.querySelectorAll(`[data-t-${a}]`).forEach((e) => e.setAttribute(a, t(e.getAttribute(`data-t-${a}`))));
  }

  // ---------- new versions ----------
  const found = () => (settings.updates && isNewer(settings.latest, version) && settings.latest !== settings.skip ? settings.latest : null);
  /** Ask GitHub, once a day at most unless `force`. → the newer version or null; with `force`, throws when it could not ask. */
  async function check({ force = false } = {}) {
    if (!version || (!force && (!settings.updates || !isDue(settings.lastCheck, now())))) return force ? null : found();
    try {
      const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { accept: 'application/vnd.github+json' }, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
      if (!r.ok) throw new Error(`GitHub: ${r.status}`);
      set('latest', versionOf(await r.json()) ?? '');
      set('lastCheck', now());
    } catch (e) {
      if (force) throw e;
      set('lastCheck', now()); // without a connection, do not insist at every start
    }
    return force ? (isNewer(settings.latest, version) ? settings.latest : null) : found();
  }

  // ---------- contents of the dialogs ----------
  const link = (key, url, cls = '') => { const b = el('button', { type: 'button', className: cls, textContent: t(key), onclick: () => openUrl(url).catch(() => { b.textContent = t('base.openFailed'); }) }); return b; };
  function settingsBody({ onFound = () => {} } = {}) {
    const box = el('div', { className: 'base' });
    const draw = () => {
      const pick = el('select', { onchange: () => { set('lang', pick.value); onChange('lang'); draw(); box.querySelector('select').focus(); } }, ...Object.entries(LANGS).map(([k, name]) => el('option', { value: k, textContent: name, selected: k === lang() })));
      const mark = (row, kind) => { let any = false; row.querySelectorAll('button').forEach((b) => { const on = b.dataset.hex === settings[kind]; any ||= on; b.ariaPressed = String(on); }); row.querySelector('input')?.classList.toggle('on', !any); };
      const use = (row, kind, hex) => { set(kind, hex); applyColors(); onChange(kind); mark(row, kind); };
      /** Row of circles: the original color, the given ones and `more`. kind: 'accent' | 'back', the name of the setting. */
      const circles = (kind, all, more) => {
        const row = el('div', { className: 'base-colors' }), color = (hex, name) => { const b = el('button', { type: 'button', className: 'base-color', title: name, ariaLabel: name, onclick: () => use(row, kind, hex) }); b.dataset.hex = hex; if (hex) b.style.setProperty('--c', hex); return b; };
        row.dataset.kind = kind;
        row.append(color('', t('base.default')), ...Object.entries(all).map(([name, hex]) => color(hex, name)), ...(more ? [more] : []));
        mark(row, kind);
        return row;
      };
      const custom = el('input', { type: 'color', value: settings.accent || '#8b98ff', title: t('base.custom'), ariaLabel: t('base.custom'), oninput: () => use(accents, 'accent', custom.value) });
      const accents = circles('accent', ACCENTS, custom);
      const updates = el('input', { type: 'checkbox', checked: settings.updates, onchange: () => { set('updates', updates.checked); onChange('updates'); } });
      const says = el('span', { className: 'base-says' });
      says.setAttribute('role', 'status');
      const ask = el('button', { type: 'button', textContent: t('base.check'), onclick: async () => {
        ask.disabled = true; says.textContent = t('base.checking');
        try { const v = await check({ force: true }); says.textContent = v ? t('base.found', v) : t('base.upToDate'); if (v) { set('skip', ''); onFound(v); } } catch { says.textContent = t('base.checkFailed'); }
        ask.disabled = false;
      } });
      box.replaceChildren(
        el('label', {}, t('base.language'), pick),
        el('div', { className: 'base-group' }, greys.length && el('b', { textContent: t('base.back') }), greys.length && circles('back', BACKS), el('b', { textContent: t('base.color') }), accents, el('p', { textContent: t('base.colorHint') })),
        el('div', { className: 'base-group' }, el('label', { className: 'base-check' }, updates, t('base.updates')), el('p', { textContent: t('base.updatesHint') }), version && el('div', { className: 'base-row' }, ask, says)),
        el('div', { className: 'base-group' }, el('b', { textContent: t('base.help') }), el('p', { textContent: t('base.helpText') }), link('base.report', `${SITE}/issues/new/choose`)),
        el('div', { className: 'base-group' }, el('b', { textContent: version ? t('base.version', app, version) : app }), el('p', { textContent: t('base.license') }), link('base.seeLicense', `${SITE}/blob/main/LICENSE`)),
      );
    };
    draw();
    return box;
  }
  /** What to do with a new version. The app adds its own buttons around it: `download()` and `skip(v)`. */
  const updateBody = () => el('div', { className: 'base' }, el('b', { textContent: t('base.keepTitle') }), el('ol', {}, ...t('base.keep', `${app}.exe`).map((x) => el('li', { textContent: x }))), el('p', { textContent: t('base.keepData', `${app}_data`) }));

  applyColors();
  return {
    t, lang, localize, check, found, settingsBody, updateBody,
    download: () => openUrl(`${SITE}/releases/latest`), skip: (v) => set('skip', v),
  };
}
