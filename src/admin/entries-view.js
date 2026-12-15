import { formatDate } from '../core/dates.js';
import { api } from './api.js';
import { attempt, h } from './dom.js';

/** @typedef {import('./app.js').App} App */
/** @typedef {import('./app.js').View} View */

/** Today in the person's own time zone, as `YYYY-MM-DD`. */
function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/**
 * @param {App} _app
 * @param {'page' | 'post'} type
 * @returns {Promise<View>}
 */
export async function entriesView(_app, type) {
  const entries = (await api.entries()).filter((e) => e.type === type);
  entries.sort((a, b) =>
    type === 'post' ? b.date.localeCompare(a.date) || a.id.localeCompare(b.id) : a.title.localeCompare(b.title, 'en'),
  );
  const title = type === 'post' ? 'Posts' : 'Pages';

  const create = () =>
    attempt(async () => {
      const entry = await api.createEntry({ type, title: '', status: 'draft', date: today(), summary: '', tags: [], blocks: [] });
      location.hash = `#/edit/${entry.id}`;
    });

  const rows = entries.map((e) => {
    const name = e.title || 'Untitled';
    const row = h(
      'li',
      {},
      h('a', { href: `#/edit/${e.id}` }, name),
      e.status === 'draft' ? h('span', { class: 'draft' }, 'Draft') : null,
      h('span', { class: 'quiet' }, type === 'post' ? formatDate(e.date) : `/${e.slug}/`),
    );
    return { row, words: `${name} ${e.tags.join(' ')}`.toLowerCase() };
  });
  const none = h('p', { class: 'quiet', hidden: true }, 'Nothing matches that.');
  const search = h('input', {
    type: 'search',
    'aria-label': `Find in ${title.toLowerCase()}`,
    placeholder: 'Find by title or tag',
    oninput: () => {
      const wanted = search.value.trim().toLowerCase();
      for (const { row, words } of rows) row.hidden = !words.includes(wanted);
      none.hidden = rows.some(({ row }) => !row.hidden);
    },
  });

  const list =
    entries.length === 0
      ? h(
          'div',
          { class: 'empty' },
          h('p', {}, type === 'post' ? 'No posts yet. Write the first one.' : 'No pages yet. An “About” page is a good start.'),
        )
      : h('div', {}, search, h('ul', { class: 'entries' }, rows.map((r) => r.row)), none);

  return {
    title,
    el: h(
      'div',
      { class: 'screen' },
      h('header', {}, h('h1', {}, title), h('button', { type: 'button', class: 'main', onclick: create }, `New ${type}`)),
      list,
    ),
  };
}
