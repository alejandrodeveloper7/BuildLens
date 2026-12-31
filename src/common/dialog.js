// The two dialogs of the common base, for apps that do not have their own: settings and new version.
function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}
/** Modal dialog. buttons: [[text, onclick, main?]]; every button closes it. */
function dialog(title, body, buttons) {
  const box = el('dialog', { className: 'base-dialog', ariaLabel: title }, el('h3', { textContent: title }), body,
    el('div', { className: 'base-foot' }, ...buttons.map(([text, run, main]) => el('button', { type: 'button', className: main ? 'base-main' : '', textContent: text, onclick: () => { box.close(); run?.(); } }))));
  box.addEventListener('keydown', (e) => e.stopPropagation()); // the keys of the app wait
  box.addEventListener('close', () => box.remove());
  document.body.append(box);
  box.showModal();
}

/**
 * Buttons of the app that open them. Without `settings`, the app shows base.settingsBody() in its own window. `update` is hidden while there is no new version.
 * → refresh(): call it in onChange, after changing the language. The check for versions starts here.
 */
export function wireBase(base, { settings, update, failed = () => {} }) {
  const { t } = base;
  const refresh = () => {
    const v = base.found();
    update.hidden = !v;
    if (v) update.textContent = t('base.foundShort', v);
  };
  if (settings) settings.onclick = () => dialog(t('base.settings'), base.settingsBody({ onFound: refresh }), [[t('base.close'), null, true]]);
  update.onclick = () => {
    const v = base.found();
    if (v) dialog(t('base.found', v), base.updateBody(), [[t('base.later')], [t('base.skip'), () => { base.skip(v); refresh(); }], [t('base.download'), () => base.download().catch(() => failed(t('base.openFailed'))), true]]);
  };
  refresh();
  base.check().then(refresh);
  return refresh;
}
