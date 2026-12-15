import { asArray, asId, asInteger, asObject, asText, isId, ValidationError } from './validate.js';

/**
 * @typedef {object} Settings
 * @property {string} title
 * @property {string} tagline
 * @property {string} baseUrl where the site will live, without a slash at the end
 * @property {string} theme
 * @property {string} home id of the page shown at `/`, or '' for the list of posts
 * @property {string[]} menu ids of the entries in the menu, in order
 * @property {number} postsPerPage
 */

/** @type {Readonly<Settings>} */
export const DEFAULT_SETTINGS = Object.freeze({
  title: 'My site',
  tagline: '',
  baseUrl: 'https://example.com',
  theme: 'workshop',
  home: '',
  menu: [],
  postsPerPage: 10,
});

/**
 * @param {unknown} value
 * @returns {Settings}
 */
export function parseSettings(value) {
  const obj = asObject(value, '');
  const theme = asText(obj.theme, 'theme', { max: 40, oneLine: true });
  if (!isId(theme)) throw new ValidationError('theme', 'is not a theme name');
  return {
    title: asText(obj.title, 'title', { max: 100, oneLine: true, required: true }),
    tagline: asText(obj.tagline, 'tagline', { max: 200, oneLine: true }),
    baseUrl: parseBaseUrl(obj.baseUrl),
    theme,
    home: obj.home === '' ? '' : asId(obj.home, 'home'),
    menu: [...new Set(asArray(obj.menu, 'menu', 30).map((id, i) => asId(id, `menu[${i}]`)))],
    postsPerPage: asInteger(obj.postsPerPage, 'postsPerPage', 1, 100),
  };
}

/** @param {unknown} value */
function parseBaseUrl(value) {
  const text = asText(value, 'baseUrl', { max: 300, oneLine: true });
  const problem = new ValidationError('baseUrl', 'must look like https://example.com or https://example.com/folder');
  if (!URL.canParse(text)) throw problem;
  const url = new URL(text);
  const plain = url.username === '' && url.password === '' && url.search === '' && url.hash === '';
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !plain) throw problem;
  return url.origin + url.pathname.replace(/\/+$/, '');
}
