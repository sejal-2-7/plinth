/** Small pieces that both servers share. */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { contentType } from '../site/plan.js';

/** @typedef {import('node:http').IncomingMessage} Request */
/** @typedef {import('node:http').ServerResponse} Response */

export class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} message
   */
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

/**
 * Refuses requests that were not meant for this server. A web page elsewhere can
 * point its own host name at 127.0.0.1, or post a form here; both give
 * themselves away in these two headers.
 * @param {Request} req
 */
export function checkRequestIsLocal(req) {
  const port = req.socket.localPort;
  const host = req.headers.host ?? '';
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
    throw new HttpError(421, `Open this at http://127.0.0.1:${port}.`);
  }
  const { origin } = req.headers;
  if (req.method !== 'GET' && req.method !== 'HEAD' && origin !== undefined && origin !== `http://${host}`) {
    throw new HttpError(403, 'This request came from another website.');
  }
}

/**
 * @param {Request} req
 * @param {number} limit
 * @returns {Promise<Buffer>}
 */
export async function readBody(req, limit) {
  const tooLarge = () => new HttpError(413, `That is too large. The limit is ${Math.round(limit / 1024 / 1024)} MB.`);
  if (Number(req.headers['content-length'] ?? 0) > limit) throw tooLarge();
  /** @type {Buffer[]} */
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw tooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * @param {Request} req
 * @param {number} limit
 * @returns {Promise<Record<string, unknown>>}
 */
export async function readJsonBody(req, limit) {
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'Send JSON.');
  const body = await readBody(req, limit);
  /** @type {unknown} */
  let value;
  try {
    value = JSON.parse(body.toString('utf8'));
  } catch {
    throw new HttpError(400, 'The request is not valid JSON.');
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'Send a JSON object.');
  return /** @type {Record<string, unknown>} */ (value);
}

/**
 * @param {Request} req
 * @param {Response} res
 * @param {number} status
 * @param {Record<string, string>} headers
 * @param {string | Uint8Array} body
 */
export function send(req, res, status, headers, body) {
  res.writeHead(status, {
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
    'cache-control': 'no-cache',
    ...headers,
    'content-length': String(typeof body === 'string' ? Buffer.byteLength(body) : body.byteLength),
    // A refused upload may still be arriving, so this connection cannot be used again.
    ...(status === 413 ? { connection: 'close' } : {}),
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

/**
 * The path of a request, decoded and free of `..` and hidden files.
 * @param {Request} req
 * @returns {string}
 */
export function requestPath(req) {
  const raw = (req.url ?? '/').replace(/[?#].*$/, '');
  /** @type {string} */
  let decoded;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, 'This address is not valid.');
  }
  // eslint-disable-next-line no-control-regex
  const bad = !decoded.startsWith('/') || /[\u0000-\u001f\\]/.test(decoded) || decoded.split('/').some((p) => p.startsWith('.'));
  if (bad) throw new HttpError(404, 'There is nothing here.');
  return decoded;
}

/**
 * Reads a file below `root`. `urlPath` must come from `requestPath`.
 * @param {string} root
 * @param {string} urlPath
 * @returns {Promise<{ body: Buffer, type: string } | null>}
 */
export async function readStatic(root, urlPath) {
  const file = path.join(root, urlPath);
  if (!file.startsWith(root + path.sep)) return null;
  try {
    return { body: await readFile(file), type: contentType(file) };
  } catch (error) {
    const code = /** @type {NodeJS.ErrnoException} */ (error).code;
    if (code === 'ENOENT' || code === 'EISDIR' || code === 'ENOTDIR' || code === 'ENAMETOOLONG') return null;
    throw error;
  }
}
