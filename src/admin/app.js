/** The frame around every screen: the menu, the Publish box and the addresses. */

import { api } from './api.js';
import { ask, attempt, h, notify, openDialog } from './dom.js';
import { editorView } from './editor.js';
import { entriesView } from './entries-view.js';
import { mediaView } from './media-view.js';
import { settingsView } from './settings-view.js';

/**
 * @typedef {object} View
 * @property {HTMLElement} el
 * @property {string} title
 * @property {() => boolean} [isDirty]
 * @property {() => Promise<void>} [save]
 * @property {() => void} [destroy]
 */
/** @typedef {{ changed: () => void }} App */

/** @type {View | null} */
let view = null;
/** The address of the screen that is showing, to go back to when leaving is refused. */
let shown = '';

const main = h('main', { id: 'main' });
const siteName = h('a', { class: 'site-name', href: '#/posts' });
const links = {
  posts: h('a', { href: '#/posts' }, 'Posts'),
  pages: h('a', { href: '#/pages' }, 'Pages'),
  pictures: h('a', { href: '#/pictures' }, 'Pictures'),
  settings: h('a', { href: '#/settings' }, 'Settings'),
};
const publishNote = h('p', { class: 'publish-note' });
const publishButton = h('button', { type: 'button', class: 'main', onclick: publish }, 'Publish site');
const siteLink = h('a', { target: '_blank', rel: 'noopener', hidden: true }, 'Open the site');

/** @type {App} */
const app = { changed: () => void attempt(refreshFrame) };

async function refreshFrame() {
  const [settings, state] = await Promise.all([api.settings(), api.publishState()]);
  siteName.textContent = settings.title;
  siteLink.href = state.siteUrl;
  siteLink.hidden = state.last === null;
  publishNote.textContent =
    state.last === null ? 'Not published yet' : state.upToDate ? 'Everything is published' : 'You have changes to publish';
  publishNote.classList.toggle('waiting', !state.upToDate);
}

function publish() {
  return attempt(async () => {
    publishButton.disabled = true;
    try {
      if (view?.isDirty?.()) await view.save?.();
      const { last } = await api.publish();
      await refreshFrame();
      if (last === null) return;
      if (last.warnings.length === 0) return notify(`Published ${last.pages} pages in ${last.ms} ms.`);
      await openDialog('Published, with some things to check', () => [
        h('ul', { class: 'warnings' }, last.warnings.map((w) => h('li', {}, h('code', {}, w.path), ` ${w.message}`))),
      ]);
    } finally {
      publishButton.disabled = false;
    }
  });
}

/**
 * @param {string} hash
 * @returns {Promise<View>}
 */
function open(hash) {
  const [, name = '', id = ''] = hash.split('/');
  if (name === 'edit') return editorView(app, id);
  if (name === 'pages') return entriesView(app, 'page');
  if (name === 'pictures') return mediaView(app);
  if (name === 'settings') return settingsView(app);
  return entriesView(app, 'post');
}

/** Returns false when the person would rather stay. */
async function mayLeave() {
  if (!view?.isDirty?.()) return true;
  const answer = await ask('You have unsaved changes', 'Save them before you go?', [
    { label: 'Save and go', value: 'save', kind: 'main' },
    { label: 'Go without saving', value: 'drop', kind: 'danger' },
    { label: 'Stay here', value: 'stay' },
  ]);
  if (answer === 'save') return attempt(() => view?.save?.());
  return answer === 'drop';
}

let moving = false;
async function go() {
  const hash = location.hash || '#/posts';
  if (hash === shown || moving) return;
  moving = true;
  try {
    if (!(await mayLeave())) {
      history.replaceState(null, '', shown);
      return;
    }
    view?.destroy?.();
    view = null;
    shown = hash;
    try {
      view = await open(hash);
      main.replaceChildren(view.el);
      document.title = `${view.title} – Plinth`;
    } catch (error) {
      main.replaceChildren(h('div', { class: 'empty' }, h('h1', {}, 'This could not be opened'), h('p', {}, /** @type {Error} */ (error).message)));
    }
    const section = /** @type {Record<string, string | undefined>} */ ({ edit: main.querySelector('[data-section]')?.getAttribute('data-section') ?? undefined });
    const name = hash.split('/')[1] ?? '';
    for (const [key, a] of Object.entries(links)) {
      if (key === (section[name] ?? name)) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
  } finally {
    moving = false;
  }
  if ((location.hash || '#/posts') !== shown) await go();
}

addEventListener('hashchange', () => void go());
addEventListener('beforeunload', (e) => {
  if (view?.isDirty?.()) e.preventDefault();
});
addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (view?.save) void attempt(() => view?.save?.());
  }
});

/** @type {HTMLElement} */ (document.getElementById('app')).replaceChildren(
  h(
    'nav',
    { id: 'side', 'aria-label': 'Main' },
    siteName,
    links.posts, links.pages, links.pictures, links.settings,
    h('div', { class: 'publish' }, publishNote, publishButton, siteLink),
  ),
  main,
);
app.changed();
void go();
