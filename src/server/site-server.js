/** Serves the published folder, the way an ordinary web host would. */

import { createServer } from 'node:http';
import { checkRequestIsLocal, HttpError, readStatic, requestPath, send } from './http.js';

/** @typedef {import('./http.js').Request} Request */
/** @typedef {import('./http.js').Response} Response */

/**
 * @param {{ outDir: string, base: () => string }} options `base` is the folder
 *   the site lives in on its real host, such as `/club`, or ''
 */
export function createSiteServer({ outDir, base }) {
  /**
   * @param {Request} req
   * @param {Response} res
   */
  async function handle(req, res) {
    checkRequestIsLocal(req);
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'This address can only be read.');
    const prefix = base();
    let urlPath = requestPath(req);
    if (prefix !== '') {
      const decoded = decodeURIComponent(prefix);
      if (urlPath === '/' || urlPath === decoded) return redirect(req, res, `${prefix}/`);
      urlPath = urlPath.startsWith(`${decoded}/`) ? urlPath.slice(decoded.length) : '/404.html';
    }
    const file = await readStatic(outDir, urlPath.endsWith('/') ? `${urlPath}index.html` : urlPath);
    if (file && urlPath !== '/404.html') return send(req, res, 200, { 'content-type': file.type }, file.body);
    if (!file && !urlPath.endsWith('/') && (await readStatic(outDir, `${urlPath}/index.html`))) {
      return redirect(req, res, prefix + encodeURI(`${urlPath.replace(/^\/+/, '/')}/`));
    }
    const missing = await readStatic(outDir, '/404.html');
    if (missing) return send(req, res, 404, { 'content-type': missing.type }, missing.body);
    throw new HttpError(404, 'The site has not been published yet. Press Publish in the editor first.');
  }

  return createServer((req, res) => {
    handle(req, res).catch((error) => {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error(error);
      if (res.headersSent) return res.destroy();
      const message = status === 500 ? 'Something went wrong. The details are in the terminal.' : error.message;
      return send(req, res, status, { 'content-type': 'text/plain; charset=utf-8' }, `${message}\n`);
    });
  });
}

/**
 * @param {Request} req
 * @param {Response} res
 * @param {string} location
 */
function redirect(req, res, location) {
  send(req, res, 301, { location, 'content-type': 'text/plain; charset=utf-8' }, '');
}
