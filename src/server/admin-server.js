/** The server behind the editor: the JSON API, the preview, and the editor's own files. */

import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEntryFields, slugify } from '../core/entry.js';
import { ExplainedError, ValidationError } from '../core/validate.js';
import { planSite } from '../site/plan.js';
import { listThemes, loadTheme } from '../site/theme.js';
import { ConflictError, NotFoundError } from '../store/site-store.js';
import { TemplateError } from '../template/parse.js';
import { checkRequestIsLocal, HttpError, readBody, readJsonBody, readStatic, requestPath, send } from './http.js';

/** @typedef {import('./http.js').Request} Request */
/** @typedef {import('./http.js').Response} Response */
/** @typedef {import('../core/entry.js').Entry} Entry */
/** @typedef {import('./publisher.js').Publisher} Publisher */
/** @typedef {import('../store/site-store.js').SiteStore} SiteStore */

const JSON_LIMIT = 5 * 1024 * 1024;
const UPLOAD_LIMIT = 20 * 1024 * 1024;
const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const ADMIN_CSP = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' blob:", "connect-src 'self'",
  "frame-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');
const PREVIEW_CSP = [
  "default-src 'none'", "style-src 'self'", "img-src 'self'", "font-src 'self'",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'self'",
].join('; ');

/**
 * @param {{ store: SiteStore, publisher: Publisher, themesDir: string, siteUrl: () => string }} options
 */
export function createAdminServer({ store, publisher, themesDir, siteUrl }) {
  /**
   * What is on screen in the editor but not saved yet, so the preview can show it.
   * @type {Map<string, Entry>}
   */
  const unsaved = new Map();

  /** @param {Entry} e */
  const brief = (e) => ({
    id: e.id,
    type: e.type,
    title: e.title,
    slug: e.slug,
    status: e.status,
    date: e.date,
    tags: e.tags,
    updatedAt: e.updatedAt,
  });

  /**
   * Every API address. A `:name` matches one part of the path.
   * @type {Record<string, (req: Request, id: string) => Promise<unknown>>}
   */
  const api = {
    'GET /api/entries': async () => [...store.entries.values()].map(brief),
    'POST /api/entries': async (req) => store.createEntry(await readJsonBody(req, JSON_LIMIT)),
    'GET /api/entries/:id': async (_req, id) => store.entry(id),
    'PUT /api/entries/:id': async (req, id) => {
      const entry = await store.updateEntry(id, await readJsonBody(req, JSON_LIMIT));
      unsaved.delete(id);
      return entry;
    },
    'DELETE /api/entries/:id': async (_req, id) => {
      await store.deleteEntry(id);
      unsaved.delete(id);
      return {};
    },

    'PUT /api/preview/:id': async (req, id) => {
      const saved = store.entry(id);
      const body = await readJsonBody(req, JSON_LIMIT);
      // Half-typed details should not stop the preview, so they fall back to the saved ones.
      const slug = slugify(String(body.slug ?? '')) === body.slug ? body.slug : saved.slug;
      unsaved.set(id, { ...saved, ...parseEntryFields({ ...body, slug, type: saved.type, status: 'draft' }) });
      return { url: await previewUrl(id) };
    },
    'DELETE /api/preview/:id': async (_req, id) => {
      unsaved.delete(id);
      return {};
    },

    'GET /api/media': async () => [...store.media.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    'POST /api/media': async (req) => {
      const type = req.headers['content-type'] ?? '';
      if (!/^(image\/|application\/octet-stream\b)/.test(type)) throw new HttpError(415, 'Send the picture itself.');
      return store.addMedia(decodeHeader(req.headers['x-file-name']), await readBody(req, UPLOAD_LIMIT));
    },
    'DELETE /api/media/:id': async (_req, id) => {
      await store.deleteMedia(id);
      return {};
    },

    'GET /api/settings': async () => store.settings,
    'PUT /api/settings': async (req) => store.updateSettings(await readJsonBody(req, JSON_LIMIT)),
    'GET /api/themes': () => listThemes(themesDir),

    'GET /api/publish': async () => ({ siteUrl: siteUrl(), last: publisher.last, upToDate: publisher.isUpToDate() }),
    'POST /api/publish': async () => ({ siteUrl: siteUrl(), last: await publisher.publish(), upToDate: publisher.isUpToDate() }),
  };

  async function previewPlan() {
    const snapshot = store.snapshot();
    const entries = snapshot.entries.map((e) => unsaved.get(e.id) ?? e);
    const theme = await loadTheme(themesDir, store.settings.theme);
    return planSite({ ...snapshot, entries }, theme, { includeDrafts: true, base: '/preview' });
  }

  /** @param {string} id */
  async function previewUrl(id) {
    return `/preview${encodeURI(/** @type {string} */ ((await previewPlan()).pathOf.get(id)))}`;
  }

  /**
   * @param {Request} req
   * @param {Response} res
   */
  async function handle(req, res) {
    checkRequestIsLocal(req);
    const urlPath = requestPath(req);

    if (urlPath.startsWith('/api/')) {
      const [, , group, id, extra] = urlPath.split('/');
      const handler = extra === undefined ? api[`${req.method} /api/${group}${id === undefined ? '' : '/:id'}`] : undefined;
      if (handler === undefined) throw new HttpError(404, 'There is nothing here.');
      const result = JSON.stringify(await handler(req, id ?? ''));
      return send(req, res, 200, { 'content-type': 'application/json; charset=utf-8' }, result);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'This address can only be read.');

    if (urlPath.startsWith('/preview/')) {
      const wanted = urlPath.slice('/preview'.length);
      const { routes } = await previewPlan();
      const found = routes.find((r) => r.path === wanted);
      const route = found ?? routes.find((r) => r.path === '/404.html');
      if (route === undefined) throw new HttpError(404, 'There is nothing here.');
      const headers = { 'content-type': route.type, 'content-security-policy': PREVIEW_CSP };
      return send(req, res, found ? 200 : 404, headers, await route.render());
    }

    if (urlPath.startsWith('/media/')) {
      const media = [...store.media.values()].find((m) => `/media/${m.file}` === urlPath);
      if (media === undefined) throw new HttpError(404, 'This picture no longer exists.');
      const body = await store.snapshot().readMedia(media);
      return send(req, res, 200, { 'content-type': media.type, 'cache-control': 'private, max-age=31536000, immutable' }, body);
    }

    // The browser runs the same modules as the server, at the same relative paths.
    const shared = urlPath.startsWith('/admin/') || urlPath.startsWith('/core/');
    const file = await readStatic(SRC, urlPath === '/' ? '/admin/index.html' : shared ? urlPath : '/-');
    if (file === null) throw new HttpError(404, 'There is nothing here.');
    return send(req, res, 200, { 'content-type': file.type, 'content-security-policy': ADMIN_CSP }, file.body);
  }

  return createServer((req, res) => {
    handle(req, res).catch((error) => {
      const { status, message, field } = describe(error);
      if (status === 500) console.error(error);
      if (res.headersSent) return res.destroy();
      const type = { 'content-type': 'application/json; charset=utf-8' };
      return send(req, res, status, type, JSON.stringify({ error: { message, field } }));
    });
  });
}

/**
 * @param {unknown} error
 * @returns {{ status: number, message: string, field?: string }}
 */
function describe(error) {
  if (error instanceof HttpError) return { status: error.status, message: error.message };
  if (error instanceof ValidationError) return { status: 400, message: error.reason, field: error.path };
  if (error instanceof NotFoundError) return { status: 404, message: error.message };
  if (error instanceof ConflictError) return { status: 409, message: error.message };
  if (error instanceof ExplainedError) return { status: 422, message: error.message };
  if (error instanceof TemplateError) return { status: 422, message: `The theme has a mistake. ${error.message}` };
  return { status: 500, message: 'Something went wrong on the server. The details are in the terminal.' };
}

/** @param {string | string[] | undefined} value */
function decodeHeader(value) {
  try {
    return decodeURIComponent(String(value ?? ''));
  } catch {
    throw new HttpError(400, 'The file name is not valid.');
  }
}
