// The common base with the data of this app. Everything that shows a text imports `t` from here.
import { createBase } from './common/base.js';
import { TEXTS } from './i18n.js';

const T = window.__TAURI__;
export const REPO = 'alejandrodeveloper7/BuildLens';
/** Variables of styles.css that follow the background color. */
const GREYS = 'bg panel panel2 line line2 dim faint field hover hover-line press on pop pop-line toast toast-line thumb chip track row-on row-line well rule row map-bg k-unlisted'.split(' ');
let changed = () => {};
/** `fn(name)` runs when the person changes the language or a color. */
export const onBaseChange = (fn) => { changed = fn; };
export const base = createBase({
  app: 'BuildLens', repo: REPO, texts: TEXTS, greys: GREYS, version: T?.app ? await T.app.getVersion().catch(() => '') : '',
  openUrl: async (url) => { if (T?.core) await T.core.invoke('open_url', { url }); else window.open(url, '_blank', 'noopener'); },
  onChange: (name) => changed(name),
});
export const { t } = base;
