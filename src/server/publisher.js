import path from 'node:path';
import { publishSite } from '../site/publish.js';
import { loadTheme } from '../site/theme.js';
import { readJson, writeJson } from '../store/files.js';

/** @typedef {import('../site/publish.js').PublishReport} PublishReport */
/** @typedef {PublishReport & { base: string, fingerprint: string }} LastPublish */

/** Publishes the site and remembers what was published last. */
export class Publisher {
  /**
   * @param {import('../store/site-store.js').SiteStore} store
   * @param {string} themesDir
   * @param {string} outDir
   */
  constructor(store, themesDir, outDir) {
    this.store = store;
    this.themesDir = themesDir;
    this.outDir = outDir;
    this.file = path.join(store.dir, 'published.json');
    /** @type {LastPublish | null} */
    this.last = null;
  }

  async load() {
    this.last = /** @type {LastPublish | undefined} */ (await readJson(this.file)) ?? null;
    return this;
  }

  isUpToDate() {
    return this.last !== null && this.last.fingerprint === this.store.fingerprint();
  }

  /**
   * Edits wait until this is done, so the site is one consistent moment.
   * @returns {Promise<LastPublish>}
   */
  publish() {
    return this.store.exclusive(async () => {
      const theme = await loadTheme(this.themesDir, this.store.settings.theme);
      const report = await publishSite(this.store.snapshot(), theme, this.outDir);
      const base = new URL(this.store.settings.baseUrl).pathname.replace(/\/$/, '');
      this.last = { ...report, base, fingerprint: this.store.fingerprint() };
      await writeJson(this.file, this.last);
      return this.last;
    });
  }
}
