import { api } from './api.js';
import { ask, attempt, h, notify, openDialog } from './dom.js';

/** @typedef {import('./app.js').App} App */
/** @typedef {import('./app.js').View} View */
/** @typedef {import('../site/plan.js').Media} Media */

/**
 * @param {Media} m
 * @param {Parameters<typeof h>[1]} [props]
 */
export function thumbnail(m, props = {}) {
  return h('img', { src: `/media/${m.file}`, width: m.width, height: m.height, alt: '', loading: 'lazy', ...props });
}

/**
 * A button that opens the file chooser and uploads what was picked.
 * @param {(added: Media[]) => void} onadded
 */
export function uploadButton(onadded) {
  const input = h('input', {
    type: 'file',
    accept: 'image/png,image/jpeg,image/gif,image/webp',
    multiple: true,
    hidden: true,
    onchange: async () => {
      const files = [...(input.files ?? [])];
      input.value = '';
      /** @type {Media[]} */
      const added = [];
      for (const file of files) await attempt(async () => added.push(await api.upload(file)));
      if (added.length === 0) return;
      notify(added.length === 1 ? 'Picture added.' : `${added.length} pictures added.`);
      onadded(added);
    },
  });
  return h('span', {}, h('button', { type: 'button', class: 'main', onclick: () => input.click() }, 'Add pictures'), input);
}

/**
 * Lets the person pick a picture, or add one and use it.
 * @returns {Promise<Media | null>}
 */
export async function choosePicture() {
  const media = await api.media();
  return openDialog('Choose a picture', (done) => [
    media.length === 0 ? h('p', {}, 'Your library is empty. Add a picture to use it here.') : null,
    h(
      'div',
      { class: 'pictures' },
      media.map((m) => h('button', { type: 'button', class: 'picture', title: m.name, 'aria-label': m.name, onclick: () => done(m) }, thumbnail(m))),
    ),
    h('div', { class: 'dialog-foot' }, uploadButton((added) => added[0] && done(added[0]))),
  ]);
}

/**
 * @param {App} _app
 * @returns {Promise<View>}
 */
export async function mediaView(_app) {
  const grid = h('div', { class: 'pictures' });
  const empty = h('p', { class: 'empty' }, 'No pictures yet. Add PNG, JPEG, GIF or WebP files up to 20 MB.');

  /** @param {Media} m */
  const remove = async (m) => {
    const answer = await ask('Delete this picture?', `“${m.name}” will be gone for good.`, [
      { label: 'Delete picture', value: 'yes', kind: 'danger' },
      { label: 'Keep it', value: 'no' },
    ]);
    if (answer === 'yes') await attempt(async () => (await api.deleteMedia(m.id), draw()));
  };

  async function draw() {
    const media = await api.media();
    empty.hidden = media.length > 0;
    grid.replaceChildren(
      ...media.map((m) =>
        h(
          'figure',
          { class: 'picture' },
          thumbnail(m),
          h(
            'figcaption',
            {},
            h('span', { title: m.name }, m.name),
            h('small', {}, `${m.width} × ${m.height}, ${Math.max(1, Math.round(m.bytes / 1024))} KB`),
            h('button', { type: 'button', class: 'plain', 'aria-label': `Delete ${m.name}`, onclick: () => remove(m) }, 'Delete'),
          ),
        ),
      ),
    );
  }
  await draw();

  return {
    title: 'Pictures',
    el: h('div', { class: 'screen wide' }, h('header', {}, h('h1', {}, 'Pictures'), uploadButton(() => void attempt(draw))), empty, grid),
  };
}
