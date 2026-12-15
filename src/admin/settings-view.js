import { api } from './api.js';
import { field, h, notify } from './dom.js';

/** @typedef {import('./app.js').App} App */
/** @typedef {import('./app.js').View} View */

/**
 * @param {App} app
 * @returns {Promise<View>}
 */
export async function settingsView(app) {
  const [loaded, themes, entries] = await Promise.all([api.settings(), api.themes(), api.entries()]);
  let saved = loaded;
  const titleOf = (/** @type {string} */ id) => entries.find((e) => e.id === id)?.title || 'Untitled';

  const title = h('input', { value: saved.title, maxlength: 100 });
  const tagline = h('input', { value: saved.tagline, maxlength: 200 });
  const baseUrl = h('input', { value: saved.baseUrl, type: 'url' });
  const postsPerPage = h('input', { value: saved.postsPerPage, type: 'number', min: 1, max: 100 });
  const pages = entries.filter((e) => e.type === 'page').sort((a, b) => a.title.localeCompare(b.title, 'en'));
  const home = h(
    'select',
    {},
    h('option', { value: '' }, 'The list of posts'),
    pages.map((p) => h('option', { value: p.id }, p.title || 'Untitled')),
  );
  home.value = saved.home;

  const themeChoices = themes.map((t) => {
    const radio = h('input', { type: 'radio', name: 'theme', value: t.id, checked: t.id === saved.theme });
    return { radio, el: h('label', { class: 'theme' }, radio, h('span', {}, h('strong', {}, t.name), h('small', {}, t.description))) };
  });

  let menu = [...saved.menu];
  const menuList = h('ol', { class: 'menu-items' });
  const menuAdd = h('select', {
    'aria-label': 'Add a page to the menu',
    onchange: () => {
      if (menuAdd.value) menu = [...menu, menuAdd.value];
      drawMenu();
    },
  });

  function drawMenu() {
    const swap = (/** @type {number} */ i, /** @type {number} */ step) => () => {
      const a = /** @type {string} */ (menu[i]);
      menu = menu.with(i, /** @type {string} */ (menu[i + step])).with(i + step, a);
      drawMenu();
    };
    menuList.replaceChildren(
      ...menu.map((id, i) => {
        const name = titleOf(id);
        return h(
          'li',
          {},
          h('span', {}, name),
          h('button', { type: 'button', class: 'plain', 'aria-label': `Move ${name} up`, disabled: i === 0, onclick: swap(i, -1) }, 'Up'),
          h('button', { type: 'button', class: 'plain', 'aria-label': `Move ${name} down`, disabled: i === menu.length - 1, onclick: swap(i, 1) }, 'Down'),
          h(
            'button',
            { type: 'button', class: 'plain', 'aria-label': `Take ${name} out of the menu`, onclick: () => ((menu = menu.filter((m) => m !== id)), drawMenu()) },
            'Remove',
          ),
        );
      }),
    );
    menuAdd.replaceChildren(
      h('option', { value: '' }, 'Add to the menu…'),
      ...entries.filter((e) => !menu.includes(e.id)).map((e) => h('option', { value: e.id }, e.title || 'Untitled')),
    );
  }
  drawMenu();

  const read = () => ({
    title: title.value,
    tagline: tagline.value,
    baseUrl: baseUrl.value,
    theme: themeChoices.find((t) => t.radio.checked)?.radio.value ?? saved.theme,
    home: home.value,
    menu,
    postsPerPage: Number(postsPerPage.value),
  });

  const save = async () => {
    saved = await api.saveSettings(read());
    baseUrl.value = saved.baseUrl;
    title.value = saved.title;
    tagline.value = saved.tagline;
    notify('Settings saved.');
    app.changed();
  };

  return {
    title: 'Settings',
    isDirty: () => JSON.stringify(read()) !== JSON.stringify(saved),
    save,
    el: h(
      'form',
      {
        class: 'screen',
        novalidate: true,
        onsubmit: (/** @type {Event} */ e) => {
          e.preventDefault();
          save().catch((error) => notify(error.message, 'bad'));
        },
      },
      h('header', {}, h('h1', {}, 'Settings'), h('button', { class: 'main' }, 'Save settings')),
      field('Site name', title),
      field('Tagline', tagline, 'One line about the site. Themes show it near the name or at the bottom.'),
      field('Site address', baseUrl, 'Where visitors will find it. Used in the feed and the sitemap.'),
      field('Home page', home),
      field('Posts per page', postsPerPage),
      h('fieldset', {}, h('legend', {}, 'Menu'), menuList, menuAdd),
      h('fieldset', {}, h('legend', {}, 'Theme'), themeChoices.map((t) => t.el)),
    ),
  };
}
