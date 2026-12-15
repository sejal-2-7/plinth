/** Writes the whole site to a folder, ready for any web server. */

import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ExplainedError } from '../core/validate.js';
import { planSite } from './plan.js';

/** @typedef {import('./plan.js').Snapshot} Snapshot */
/** @typedef {import('./theme.js').Theme} Theme */
/**
 * @typedef {object} PublishReport
 * @property {string} at
 * @property {number} pages
 * @property {number} files
 * @property {number} bytes
 * @property {number} ms
 * @property {import('./plan.js').Warning[]} warnings
 */

/** Marks a folder as ours, so that publishing never replaces someone's other files. */
const MARKER = '.plinth';

/**
 * Builds every file in a folder beside `outDir`, then swaps the two. A theme
 * mistake or a full disk therefore leaves the old site exactly as it was.
 * Only one publish may run at a time.
 * @param {Snapshot} snapshot
 * @param {Theme} theme
 * @param {string} outDir
 * @returns {Promise<PublishReport>}
 */
export async function publishSite(snapshot, theme, outDir) {
  const started = performance.now();
  await checkReplaceable(outDir);
  const next = `${outDir}.next`;
  const old = `${outDir}.old`;
  await rm(next, { recursive: true, force: true });
  await rm(old, { recursive: true, force: true });
  await mkdir(next, { recursive: true });

  const plan = planSite(snapshot, theme);
  const made = new Set([next]);
  let bytes = 0;
  let pages = 0;
  try {
    for (const route of plan.routes) {
      const contents = await route.render();
      const file = path.join(next, route.file);
      const dir = path.dirname(file);
      if (!made.has(dir)) {
        await mkdir(dir, { recursive: true });
        made.add(dir);
      }
      await writeFile(file, contents);
      bytes += typeof contents === 'string' ? Buffer.byteLength(contents) : contents.byteLength;
      if (route.file.endsWith('.html')) pages++;
    }
    await writeFile(path.join(next, MARKER), 'Published by Plinth. This folder is replaced on every publish.\n');
  } catch (error) {
    await rm(next, { recursive: true, force: true });
    throw error;
  }

  await rename(outDir, old).catch((/** @type {NodeJS.ErrnoException} */ error) => {
    if (error.code !== 'ENOENT') throw error;
  });
  await rename(next, outDir);
  await rm(old, { recursive: true, force: true });
  return {
    at: new Date().toISOString(),
    pages,
    files: plan.routes.length,
    bytes,
    ms: Math.round(performance.now() - started),
    warnings: plan.warnings(),
  };
}

/** @param {string} dir */
async function checkReplaceable(dir) {
  /** @type {string[]} */
  let files;
  try {
    files = await readdir(dir);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return;
    throw error;
  }
  if (files.length > 0 && !files.includes(MARKER)) {
    throw new ExplainedError(`${dir} has files in it that Plinth did not write. Choose an empty folder, so that nothing is lost.`);
  }
}
