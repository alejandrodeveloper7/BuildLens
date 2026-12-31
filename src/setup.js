// The common base with the data of this app. Everything that shows a text imports `t` from here.
import { createBase } from './common/base.js';
import { TEXTS } from './i18n.js';

const T = window.__TAURI__;
export const REPO = 'alejandrodeveloper7/BuildLens';
let changed = () => {};
/** `fn(name)` runs when the person changes the language or the color. */
export const onBaseChange = (fn) => { changed = fn; };
export const base = createBase({
  app: 'BuildLens', repo: REPO, texts: TEXTS, version: T?.app ? await T.app.getVersion().catch(() => '') : '',
  openUrl: async (url) => { if (T?.core) await T.core.invoke('open_url', { url }); else window.open(url, '_blank', 'noopener'); },
  onChange: (name) => changed(name),
});
export const { t } = base;
