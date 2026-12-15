/** Pages and posts. Both are "entries": a title, some details and a list of blocks. */

import { parseBlocks } from './blocks.js';
import { asArray, asObject, asText, ValidationError } from './validate.js';

/** @typedef {import('./blocks.js').Block} Block */
/** @typedef {'page' | 'post'} EntryType */
/** @typedef {'draft' | 'published'} EntryStatus */

/**
 * The part of an entry that a person edits.
 * @typedef {object} EntryFields
 * @property {EntryType} type
 * @property {string} title
 * @property {string} slug
 * @property {EntryStatus} status
 * @property {string} date `YYYY-MM-DD`
 * @property {string} summary
 * @property {string[]} tags
 * @property {Block[]} blocks
 */
/**
 * `version` goes up by one on every save. Saving must name the version it
 * started from, so two browser tabs cannot silently overwrite each other.
 * @typedef {EntryFields & { id: string, version: number, updatedAt: string }} Entry
 */

const SLUG = /^[\p{Ll}\p{Lo}\p{Lm}\p{N}\p{M}]+(?:-[\p{Ll}\p{Lo}\p{Lm}\p{N}\p{M}]+)*$/u;
const SLUG_MAX = 60;

/** First path parts that belong to the site itself, so no page may take them. */
export const RESERVED_SLUGS = new Set(['blog', 'tags', 'media', 'assets']);

/**
 * Turns a title into the last part of an address. Accents are removed from
 * Latin letters; other scripts are kept as they are.
 * @param {string} text
 */
export function slugify(text) {
  const words = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .normalize('NFC')
    .replace(/['’]/g, '')
    .split(/[^\p{Ll}\p{Lo}\p{Lm}\p{N}\p{M}]+/u)
    .filter((w) => w !== '');
  let slug = '';
  for (const word of words) {
    const next = slug === '' ? word : `${slug}-${word}`;
    if ([...next].length > SLUG_MAX) break;
    slug = next;
  }
  return slug === '' && words[0] ? [...words[0]].slice(0, SLUG_MAX).join('') : slug;
}

/** @param {string} slug */
export function isSlug(slug) {
  return [...slug].length <= SLUG_MAX && SLUG.test(slug) && slug.normalize('NFC') === slug;
}

/**
 * @param {unknown} value
 * @param {string} path
 */
export function parseDate(value, path) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00Z`);
    if (!Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)) return value;
  }
  throw new ValidationError(path, 'must be a real date written as YYYY-MM-DD');
}

/**
 * Checks an entry that came from outside.
 * @param {unknown} value
 * @returns {EntryFields}
 */
export function parseEntryFields(value) {
  const obj = asObject(value, '');
  if (obj.type !== 'page' && obj.type !== 'post') throw new ValidationError('type', 'must be "page" or "post"');
  if (obj.status !== 'draft' && obj.status !== 'published') {
    throw new ValidationError('status', 'must be "draft" or "published"');
  }
  const title = asText(obj.title, 'title', { max: 200, oneLine: true });
  if (title === '' && obj.status === 'published') {
    throw new ValidationError('title', 'is needed before this can be published');
  }
  const slug = asText(obj.slug, 'slug', { max: 200, oneLine: true });
  if (!isSlug(slug)) {
    throw new ValidationError('slug', `must be up to ${SLUG_MAX} lowercase letters and numbers, joined by hyphens`);
  }
  if (obj.type === 'page' && RESERVED_SLUGS.has(slug)) {
    throw new ValidationError('slug', `"${slug}" is used by the site itself, so pick another`);
  }
  return {
    type: obj.type,
    title,
    slug,
    status: obj.status,
    date: parseDate(obj.date, 'date'),
    summary: asText(obj.summary, 'summary', { max: 400, oneLine: true }),
    tags: parseTags(obj.tags),
    blocks: parseBlocks(obj.blocks, 'blocks'),
  };
}

/**
 * Two tags with the same address ("Night Ride", "night ride") are one tag.
 * @param {unknown} value
 * @returns {string[]}
 */
function parseTags(value) {
  /** @type {Map<string, string>} */
  const bySlug = new Map();
  asArray(value, 'tags', 20).forEach((raw, i) => {
    const tag = asText(raw, `tags[${i}]`, { max: 40, oneLine: true, required: true });
    const slug = slugify(tag);
    if (slug === '') throw new ValidationError(`tags[${i}]`, 'needs at least one letter or number');
    if (!bySlug.has(slug)) bySlug.set(slug, tag);
  });
  return [...bySlug.values()];
}
