/**
 * Link targets. Besides ordinary addresses there is one of our own:
 * `entry:<id>` points at a page or post by id, so the link keeps working when
 * that page is renamed. It becomes a real address when the site is published.
 */

import { isId } from './validate.js';

/**
 * Returns the link target if it is one we allow, otherwise null. Anything that
 * could run code (`javascript:`, `data:`) is refused because it is not listed.
 * @param {string} input
 * @returns {string | null}
 */
export function cleanHref(input) {
  const href = input.trim();
  // eslint-disable-next-line no-control-regex
  if (href === '' || href.length > 2000 || /[\u0000- \u007f\\]/.test(href)) return null;
  if (href.startsWith('entry:')) return isId(href.slice(6)) ? href : null;
  if (/^https?:\/\/[^/?#]/i.test(href) || /^(mailto|tel):[^/]/i.test(href)) return href;
  if (href.startsWith('#')) return href;
  if (href.startsWith('/') && !href.startsWith('//')) return href;
  return null;
}

/**
 * @param {string} href
 * @returns {string | null} the entry id, or null for every other kind of link
 */
export function entryIdOf(href) {
  return href.startsWith('entry:') ? href.slice(6) : null;
}
