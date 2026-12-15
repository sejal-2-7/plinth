/** Loads a theme folder: templates, and files that are published as they are. */

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { asObject, asText, ExplainedError, isId } from '../core/validate.js';
import { parseTemplate } from '../template/parse.js';
import { TemplateSet } from '../template/render.js';

/** Templates every theme must have. */
export const REQUIRED_TEMPLATES = ['page', 'post', 'list', 'not-found'];

/**
 * @typedef {object} Theme
 * @property {string} id
 * @property {string} name
 * @property {string} description
 * @property {TemplateSet} templates
 * @property {Map<string, Buffer>} assets file name to contents, published under `/assets/`
 */

/**
 * @param {string} themesDir
 * @param {string} id
 * @returns {Promise<Theme>}
 */
export async function loadTheme(themesDir, id) {
  if (!isId(id)) throw new ExplainedError(`"${id}" is not a theme name.`);
  const dir = path.join(themesDir, id);
  const info = await readInfo(dir, id);
  const templatesDir = path.join(dir, 'templates');
  const names = (await readdir(templatesDir)).filter((f) => f.endsWith('.html')).sort();
  const templates = new TemplateSet(
    await Promise.all(
      names.map(async (file) => parseTemplate(file.slice(0, -5), await readFile(path.join(templatesDir, file), 'utf8'))),
    ),
  );
  for (const name of REQUIRED_TEMPLATES) {
    if (!templates.has(name)) throw new ExplainedError(`The theme "${id}" has no templates/${name}.html.`);
  }
  /** @type {Map<string, Buffer>} */
  const assets = new Map();
  for (const file of (await readdir(path.join(dir, 'assets'), { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (file.isFile() && !file.name.startsWith('.')) assets.set(file.name, await readFile(path.join(dir, 'assets', file.name)));
  }
  return { id, ...info, templates, assets };
}

/**
 * @param {string} themesDir
 * @returns {Promise<{ id: string, name: string, description: string }[]>}
 */
export async function listThemes(themesDir) {
  const dirs = (await readdir(themesDir, { withFileTypes: true })).filter((d) => d.isDirectory() && isId(d.name));
  const themes = await Promise.all(dirs.map(async (d) => ({ id: d.name, ...(await readInfo(path.join(themesDir, d.name), d.name)) })));
  return themes.sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

/**
 * @param {string} dir
 * @param {string} id
 */
async function readInfo(dir, id) {
  /** @type {string} */
  let text;
  try {
    text = await readFile(path.join(dir, 'theme.json'), 'utf8');
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') throw new ExplainedError(`There is no theme called "${id}".`);
    throw error;
  }
  try {
    const info = asObject(JSON.parse(text), '');
    return {
      name: asText(info.name, 'name', { max: 60, oneLine: true, required: true }),
      description: asText(info.description, 'description', { max: 200, oneLine: true }),
    };
  } catch (error) {
    throw new ExplainedError(`The theme "${id}" has a mistake in theme.json. ${/** @type {Error} */ (error).message}`);
  }
}
