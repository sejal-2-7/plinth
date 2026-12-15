import { cleanHref, entryIdOf } from '../core/links.js';
import { h, openDialog } from './dom.js';

/** @typedef {import('./api.js').EntryBrief} EntryBrief */

/**
 * What a link points at, in words.
 * @param {string} href
 * @param {readonly EntryBrief[]} entries
 */
export function describeLink(href, entries) {
  const id = entryIdOf(href);
  if (id === null) return href;
  const entry = entries.find((e) => e.id === id);
  return entry ? entry.title || 'Untitled' : 'A page that no longer exists';
}

/**
 * Asks where a link should go: one of the site's own pages, or any address.
 * @param {string} current
 * @param {readonly EntryBrief[]} entries
 * @returns {Promise<{ href: string | null } | null>} href null removes the link
 */
export function chooseLink(current, entries) {
  return openDialog('Link to', (done) => {
    const problem = h('p', { class: 'problem', role: 'alert', hidden: true }, 'Start with https://, mailto: or tel:, or pick a page below.');
    const input = h('input', {
      value: entryIdOf(current) === null ? current : describeLink(current, entries),
      autofocus: true,
      'aria-label': 'Address, or the name of a page',
      placeholder: 'https://… or the name of a page',
      oninput: () => {
        problem.hidden = true;
        draw();
      },
    });
    const list = h('ul', { class: 'choices' });
    const draw = () => {
      const wanted = input.value.trim().toLowerCase();
      const found = entries.filter((e) => (e.title || 'Untitled').toLowerCase().includes(wanted));
      list.replaceChildren(
        ...(found.length > 0 ? found : entries).slice(0, 30).map((e) =>
          h(
            'li',
            {},
            h(
              'button',
              { type: 'button', onclick: () => done({ href: `entry:${e.id}` }) },
              h('span', {}, e.title || 'Untitled'),
              h('small', {}, e.status === 'draft' ? `Draft ${e.type}` : e.type === 'post' ? 'Post' : 'Page'),
            ),
          ),
        ),
      );
    };
    draw();
    return [
      h(
        'form',
        {
          class: 'link-form',
          onsubmit: (/** @type {Event} */ e) => {
            e.preventDefault();
            const exact = entries.find((x) => x.title !== '' && x.title === input.value.trim());
            const typed = input.value.trim();
            const href = exact ? `entry:${exact.id}` : (cleanHref(typed) ?? (/^[\w-]+(\.[\w-]+)+([/?#]|$)/.test(typed) ? cleanHref(`https://${typed}`) : null));
            if (href === null) problem.hidden = false;
            else done({ href });
          },
        },
        input,
        h('button', { class: 'main' }, 'Use this link'),
      ),
      problem,
      list,
      current === '' ? null : h('div', { class: 'dialog-foot' }, h('button', { type: 'button', class: 'danger', onclick: () => done({ href: null }) }, 'Remove link')),
    ];
  });
}
