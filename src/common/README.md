# Common base

The same folder, unchanged, in every desktop app: language, background and accent color, notice of new versions and the link for bugs and
ideas. To change something, change it here, raise `BASE` in `core.js` and copy the whole folder to the other apps. What an
app needs to be different is passed to `createBase()`; the folder is never edited for one app.

| File | What |
|---|---|
| `core.js` | Pure rules: comparing versions, when to check, contrast and hue of the colors, languages. No DOM |
| `texts.js` | Texts of the base in English and Spanish |
| `base.js` | `createBase(options)`: settings, `t()`, color, check for versions, and the contents of its two dialogs |
| `dialog.js` | `wireBase(base, { settings, update, failed })`: opens both dialogs from two buttons of the app and starts the check. Apps with dialogs of their own do not need it |
| `common.css` | Look of those contents, from the variables listed at the top of the file |

What the app must do:
- `createBase({ app, repo, texts, version, openUrl, storage, fetch, onChange })`, then `base.localize()` when it starts and in `onChange('lang')`.
- Use `var(--accent)` and `var(--on-accent)` for the color of the app, with its own values in `:root`. Colors that mean
  something never use them. While the person has a color of their own, `<html>` has `data-own-accent`.
- Pass in `greys` the variables of `:root` that follow the background: surfaces, lines and dim text, each one a `#rrggbb`. They get its hue
  and `lift` more light, so the app stays dark and its text readable. What is not in the list never changes: colors with a meaning, and the
  area around an image whose colors are judged. A grey written outside `:root` would stay behind: give it a variable.
- Show `base.settingsBody()` and `base.updateBody(found)` in its own dialogs (or use `dialog.js`), and call `base.check()` when it starts.
- Allow `https://api.github.com` in `connect-src`, the only connection the base makes. It can be turned off.
- Open links in the browser from the native side, only those under the address of its own repository.
