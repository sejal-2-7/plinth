/**
 * Keeps one site's content. Everything is in memory for reading, and each entry
 * is one JSON file on disk:
 *
 *   data/settings.json
 *   data/entries/<id>.json
 *   data/media/<id>.json, data/media/<id>-<name>.<ext>
 *   data/trash/<id>.json        deleted entries, kept in case they are missed
 */

import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { isSlug, parseEntryFields, RESERVED_SLUGS, slugify } from '../core/entry.js';
import { readImageInfo } from '../core/image-info.js';
import { DEFAULT_SETTINGS, parseSettings } from '../core/settings.js';
import { asId, asInteger, asObject, asText, newId, ValidationError } from '../core/validate.js';
import { usedMedia } from '../site/plan.js';
import { readJson, writeFileAtomic, writeJson } from './files.js';

/** @typedef {import('../core/entry.js').Entry} Entry */
/** @typedef {import('../core/settings.js').Settings} Settings */
/** @typedef {import('../site/plan.js').Media} Media */
/** @typedef {import('../site/plan.js').Snapshot} Snapshot */

/** Something is in the way of a change: an old version, or a thing still in use. */
export class ConflictError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'ConflictError';
  }
}

export class NotFoundError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class SiteStore {
  /** @param {string} dir */
  constructor(dir) {
    this.dir = dir;
    /** @type {Settings} */
    this.settings = { ...DEFAULT_SETTINGS };
    /** @type {Map<string, Entry>} */
    this.entries = new Map();
    /** @type {Map<string, Media>} */
    this.media = new Map();
    /** @type {Promise<unknown>} */
    this.queue = Promise.resolve();
  }

  /**
   * @param {string} dir
   * @returns {Promise<SiteStore>}
   */
  static async open(dir) {
    const store = new SiteStore(dir);
    for (const sub of ['entries', 'media', 'trash']) await mkdir(path.join(dir, sub), { recursive: true });
    const settings = await readJson(path.join(dir, 'settings.json'));
    if (settings !== undefined) store.settings = await inFile('settings.json', () => parseSettings(settings));
    for (const file of await jsonFiles(path.join(dir, 'entries'))) {
      const raw = await readJson(path.join(dir, 'entries', file));
      const entry = await inFile(`entries/${file}`, () => parseStoredEntry(raw));
      store.entries.set(entry.id, entry);
    }
    for (const file of await jsonFiles(path.join(dir, 'media'))) {
      const raw = await readJson(path.join(dir, 'media', file));
      const media = await inFile(`media/${file}`, () => parseStoredMedia(raw));
      store.media.set(media.id, media);
    }
    return store;
  }

  /**
   * Changes happen strictly one after another, so a check made at the start of
   * one is still true at its end.
   * @template T
   * @param {() => Promise<T>} change
   * @returns {Promise<T>}
   */
  exclusive(change) {
    const result = this.queue.then(change);
    this.queue = result.catch(() => {});
    return result;
  }

  /** @returns {Snapshot} */
  snapshot() {
    return {
      settings: this.settings,
      entries: [...this.entries.values()],
      media: [...this.media.values()],
      readMedia: (media) => readFile(path.join(this.dir, 'media', media.file)),
    };
  }

  /**
   * A short code for everything that shows on the published site. Two equal
   * codes mean that publishing again would change nothing.
   */
  fingerprint() {
    const hash = createHash('sha256').update(JSON.stringify(this.settings));
    const published = [...this.entries.values()].filter((e) => e.status === 'published');
    for (const e of published.sort((a, b) => (a.id < b.id ? -1 : 1))) {
      hash.update(JSON.stringify({ ...e, version: 0, updatedAt: '' }));
    }
    return hash.digest('hex').slice(0, 16);
  }

  /** @param {string} id */
  entry(id) {
    const entry = this.entries.get(id);
    if (entry === undefined) throw new NotFoundError('This page no longer exists.');
    return entry;
  }

  /**
   * Adds an entry. Without a slug it gets one from the title, numbered if taken.
   * @param {Record<string, unknown>} raw
   * @param {string} [id] a chosen id, for content that comes with its own
   * @returns {Promise<Entry>}
   */
  createEntry(raw, id = this.freeId()) {
    return this.exclusive(async () => {
      if (this.entries.has(asId(id, 'id'))) throw new ConflictError(`There is already an entry with the id "${id}".`);
      const slug = raw.slug || this.freeSlug(raw.type === 'post' ? 'post' : 'page', String(raw.title ?? ''));
      const fields = parseEntryFields({ ...raw, slug });
      this.checkSlug(fields, null);
      return this.saveEntry({ id, ...fields, version: 1, updatedAt: new Date().toISOString() });
    });
  }

  /**
   * @param {string} id
   * @param {Record<string, unknown>} raw the new fields, plus the `version` they were based on
   * @returns {Promise<Entry>}
   */
  updateEntry(id, raw) {
    return this.exclusive(async () => {
      const current = this.entry(id);
      const version = asInteger(raw.version, 'version', 1, Number.MAX_SAFE_INTEGER);
      if (version !== current.version) {
        throw new ConflictError('This page was saved somewhere else after you opened it. Reload it to see the newer version.');
      }
      const fields = parseEntryFields(raw);
      if (fields.type !== current.type) throw new ValidationError('type', 'cannot change after a page is made');
      this.checkSlug(fields, id);
      return this.saveEntry({ id, ...fields, version: current.version + 1, updatedAt: new Date().toISOString() });
    });
  }

  /**
   * Moves an entry to the trash folder and takes it out of the menu.
   * @param {string} id
   */
  deleteEntry(id) {
    return this.exclusive(async () => {
      this.entry(id);
      const { home, menu } = this.settings;
      if (home === id || menu.includes(id)) {
        await this.saveSettings({ ...this.settings, home: home === id ? '' : home, menu: menu.filter((m) => m !== id) });
      }
      await rename(path.join(this.dir, 'entries', `${id}.json`), path.join(this.dir, 'trash', `${id}.json`));
      this.entries.delete(id);
    });
  }

  /**
   * @param {unknown} raw
   * @returns {Promise<Settings>}
   */
  updateSettings(raw) {
    return this.exclusive(async () => {
      const settings = parseSettings(raw);
      if (settings.home !== '' && this.entries.get(settings.home)?.type !== 'page') {
        throw new ValidationError('home', 'must be a page that exists');
      }
      settings.menu.forEach((id, i) => {
        if (!this.entries.has(id)) throw new ValidationError(`menu[${i}]`, 'must be a page that exists');
      });
      return this.saveSettings(settings);
    });
  }

  /**
   * @param {string} name the original file name
   * @param {Uint8Array} bytes
   * @returns {Promise<Media>}
   */
  addMedia(name, bytes) {
    return this.exclusive(async () => {
      const info = readImageInfo(bytes);
      if (info === null) throw new ValidationError('', 'This file is not a PNG, JPEG, GIF or WebP picture.');
      const clean = asText(name, 'name', { max: 200, oneLine: true }) || 'picture';
      const id = this.freeId();
      const stem = slugify(clean.replace(/\.[^.]*$/, '')) || 'picture';
      /** @type {Media} */
      const media = {
        id,
        file: `${id}-${stem}.${info.ext}`,
        name: clean,
        type: info.type,
        width: info.width,
        height: info.height,
        bytes: bytes.byteLength,
        createdAt: new Date().toISOString(),
      };
      // The picture goes first: a picture with no record is harmless, the reverse is not.
      await writeFileAtomic(path.join(this.dir, 'media', media.file), bytes);
      await writeJson(path.join(this.dir, 'media', `${id}.json`), media);
      this.media.set(id, media);
      return media;
    });
  }

  /** @param {string} id */
  deleteMedia(id) {
    return this.exclusive(async () => {
      const media = this.media.get(id);
      if (media === undefined) throw new NotFoundError('This picture no longer exists.');
      const users = [...this.entries.values()].filter((e) => usedMedia([e]).has(id));
      if (users.length > 0) {
        const titles = users.slice(0, 3).map((e) => `“${e.title || 'Untitled'}”`);
        const more = users.length > 3 ? ` and ${users.length - 3} more` : '';
        throw new ConflictError(`This picture is used in ${titles.join(', ')}${more}. Take it out there first.`);
      }
      await rm(path.join(this.dir, 'media', `${id}.json`));
      await rm(path.join(this.dir, 'media', media.file), { force: true });
      this.media.delete(id);
    });
  }

  /**
   * @param {Entry} entry
   * @private
   */
  async saveEntry(entry) {
    await writeJson(path.join(this.dir, 'entries', `${entry.id}.json`), entry);
    this.entries.set(entry.id, entry);
    return entry;
  }

  /**
   * @param {Settings} settings
   * @private
   */
  async saveSettings(settings) {
    await writeJson(path.join(this.dir, 'settings.json'), settings);
    this.settings = settings;
    return settings;
  }

  /** @private */
  freeId() {
    let id = newId();
    while (this.entries.has(id) || this.media.has(id)) id = newId();
    return id;
  }

  /**
   * @param {string} type
   * @param {string} slug
   * @param {string | null} except
   */
  isSlugFree(type, slug, except) {
    for (const e of this.entries.values()) if (e.type === type && e.slug === slug && e.id !== except) return false;
    return true;
  }

  /**
   * @param {import('../core/entry.js').EntryFields} fields
   * @param {string | null} except
   * @private
   */
  checkSlug(fields, except) {
    if (!this.isSlugFree(fields.type, fields.slug, except)) {
      throw new ValidationError('slug', `is already used by another ${fields.type}`);
    }
  }

  /**
   * @param {'page' | 'post'} type
   * @param {string} title
   */
  freeSlug(type, title) {
    const root = slugify(title) || 'untitled';
    for (let n = 1; ; n++) {
      const end = n === 1 ? '' : `-${n}`;
      const slug = `${[...root].slice(0, 60 - end.length).join('').replace(/-$/, '')}${end}`;
      const reserved = type === 'page' && RESERVED_SLUGS.has(slug);
      if (isSlug(slug) && !reserved && this.isSlugFree(type, slug, null)) return slug;
    }
  }
}

/** @param {string} dir */
async function jsonFiles(dir) {
  return (await readdir(dir)).filter((f) => f.endsWith('.json')).sort();
}

/**
 * Says which file is broken, since that is what the person has to fix.
 * @template T
 * @param {string} file
 * @param {() => T} read
 */
async function inFile(file, read) {
  try {
    return read();
  } catch (error) {
    throw new Error(`data/${file} cannot be read. ${/** @type {Error} */ (error).message}`);
  }
}

/**
 * @param {unknown} raw
 * @returns {Entry}
 */
function parseStoredEntry(raw) {
  const obj = asObject(raw, '');
  return {
    id: asId(obj.id, 'id'),
    ...parseEntryFields(obj),
    version: asInteger(obj.version, 'version', 1, Number.MAX_SAFE_INTEGER),
    updatedAt: asText(obj.updatedAt, 'updatedAt', { max: 40, required: true }),
  };
}

/**
 * @param {unknown} raw
 * @returns {Media}
 */
function parseStoredMedia(raw) {
  const obj = asObject(raw, '');
  const file = asText(obj.file, 'file', { max: 300, required: true });
  if (/[/\\]/.test(file) || file.startsWith('.')) throw new ValidationError('file', 'is not a plain file name');
  return {
    id: asId(obj.id, 'id'),
    file,
    name: asText(obj.name, 'name', { max: 200 }),
    type: asText(obj.type, 'type', { max: 40 }),
    width: asInteger(obj.width, 'width', 1, 1_000_000),
    height: asInteger(obj.height, 'height', 1, 1_000_000),
    bytes: asInteger(obj.bytes, 'bytes', 0, Number.MAX_SAFE_INTEGER),
    createdAt: asText(obj.createdAt, 'createdAt', { max: 40 }),
  };
}
