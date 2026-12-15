import assert from 'node:assert/strict';
import { request } from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { Canvas } from '../src/samples/draw.js';
import { createAdminServer } from '../src/server/admin-server.js';
import { Publisher } from '../src/server/publisher.js';
import { createSiteServer } from '../src/server/site-server.js';
import { SiteStore } from '../src/store/site-store.js';
import { tempDir, themesDir } from '../tools/testing/temp.js';

/** @param {import('node:test').TestContext} t */
async function start(t) {
  const dir = await tempDir(t);
  const store = await SiteStore.open(path.join(dir, 'data'));
  const outDir = path.join(dir, 'site');
  const publisher = await new Publisher(store, themesDir, outDir).load();
  const admin = createAdminServer({ store, publisher, themesDir, siteUrl: () => 'http://site.test/' });
  const site = createSiteServer({ outDir, base: () => publisher.last?.base ?? '' });
  /** @param {import('node:http').Server} server @returns {Promise<number>} */
  const listen = (server) =>
    new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve(/** @type {import('node:net').AddressInfo} */ (server.address()).port));
      t.after(() => (server.closeAllConnections(), server.close()));
    });
  return { store, adminPort: await listen(admin), sitePort: await listen(site) };
}

/**
 * A plain request. Unlike `fetch`, it sends the path and headers exactly as given.
 * @param {number} port
 * @param {string} method
 * @param {string} target
 * @param {{ headers?: Record<string, string>, body?: string | Buffer, json?: unknown }} [options]
 * @returns {Promise<{ status: number, headers: import('node:http').IncomingHttpHeaders, text: string, json: () => any }>}
 */
function call(port, method, target, { headers = {}, body, json } = {}) {
  return new Promise((resolve, reject) => {
    const content = json === undefined ? body : JSON.stringify(json);
    const type = json === undefined ? {} : { 'content-type': 'application/json' };
    const req = request({ host: '127.0.0.1', port, method, path: target, headers: { ...type, ...headers } }, (res) => {
      /** @type {Buffer[]} */
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json: () => JSON.parse(text) });
      });
    });
    req.on('error', reject);
    req.end(content);
  });
}

const post = { type: 'post', title: 'Hello', status: 'published', date: '2026-01-01', summary: '', tags: [], blocks: [] };

test('write, preview, publish and read it on the site', async (t) => {
  const { adminPort, sitePort } = await start(t);
  assert.equal((await call(sitePort, 'GET', '/')).status, 404);

  const made = (await call(adminPort, 'POST', '/api/entries', { json: post })).json();
  const blocks = [{ id: 'a', type: 'paragraph', text: [{ text: 'Not saved yet' }] }];
  const { url } = (await call(adminPort, 'PUT', `/api/preview/${made.id}`, { json: { ...made, blocks } })).json();
  assert.equal(url, '/preview/blog/hello/');
  const preview = await call(adminPort, 'GET', url);
  assert.match(preview.text, /Not saved yet/);
  assert.match(preview.text, /href="\/preview\/assets\/style\.css"/);
  assert.equal((await call(adminPort, 'GET', '/preview/assets/style.css')).status, 200);

  assert.equal((await call(adminPort, 'GET', '/api/publish')).json().upToDate, false);
  await call(adminPort, 'DELETE', `/api/preview/${made.id}`);
  const report = (await call(adminPort, 'POST', '/api/publish')).json();
  assert.deepEqual([report.upToDate, report.last.warnings], [true, []]);

  const page = await call(sitePort, 'GET', '/blog/hello/');
  assert.match(page.text, /<h1>Hello<\/h1>/);
  assert.doesNotMatch(page.text, /Not saved yet/);

  const saved = (await call(adminPort, 'PUT', `/api/entries/${made.id}`, { json: { ...made, blocks } })).json();
  assert.equal(saved.version, 2);
  assert.equal((await call(adminPort, 'GET', '/api/publish')).json().upToDate, false);
  const stale = await call(adminPort, 'PUT', `/api/entries/${made.id}`, { json: made });
  assert.equal(stale.status, 409);
});

test('the preview copes with half-typed details', async (t) => {
  const { adminPort } = await start(t);
  const made = (await call(adminPort, 'POST', '/api/entries', { json: post })).json();
  const answer = await call(adminPort, 'PUT', `/api/preview/${made.id}`, { json: { ...made, title: '', slug: 'half-' } });
  assert.equal(answer.json().url, '/preview/blog/hello/');
});

test('the site server behaves like a web host', async (t) => {
  const { store, adminPort, sitePort } = await start(t);
  await store.updateSettings({ ...store.settings, baseUrl: 'https://example.com/club' });
  await store.createEntry({ ...post, title: 'पहिया' });
  await call(adminPort, 'POST', '/api/publish');
  const at = (/** @type {string} */ p) => call(sitePort, 'GET', p);
  assert.equal((await at('/')).headers.location, '/club/');
  assert.equal((await at('/club/')).status, 200);
  assert.equal((await at('/club/blog')).headers.location, '/club/blog/');
  assert.equal((await at(encodeURI('/club/blog/पहिया/'))).status, 200);
  const missing = await at('/club/nope/');
  assert.equal(missing.status, 404);
  assert.match(missing.text, /There is no page here/);
  assert.equal((await at('/club/404.html')).status, 404);
  assert.equal((await at('/club/.plinth')).status, 404);
  assert.equal((await at('/blog/')).status, 404);
  assert.equal((await at('//example.com/..')).status, 404);
});

test('pictures go in and come back', async (t) => {
  const { adminPort } = await start(t);
  const body = new Canvas(3, 2, [1, 2, 3]).toPng();
  const headers = { 'content-type': 'image/png', 'x-file-name': encodeURIComponent('मेरी photo.png') };
  const media = (await call(adminPort, 'POST', '/api/media', { body, headers })).json();
  assert.deepEqual([media.width, media.height, media.name], [3, 2, 'मेरी photo.png']);
  const back = await call(adminPort, 'GET', encodeURI(`/media/${media.file}`));
  assert.deepEqual([back.status, back.headers['content-type'], back.headers['x-content-type-options']], [200, 'image/png', 'nosniff']);
  assert.equal((await call(adminPort, 'POST', '/api/media', { body: '<svg/>', headers: { 'content-type': 'image/svg+xml' } })).status, 400);
  assert.equal((await call(adminPort, 'POST', '/api/media', { body, headers: { 'content-type': 'text/plain' } })).status, 415);
});

test('requests from other websites are refused', async (t) => {
  const { adminPort } = await start(t);
  const send = (/** @type {Record<string, string>} */ headers) => call(adminPort, 'POST', '/api/entries', { json: post, headers });
  assert.equal((await send({ origin: 'https://evil.example' })).status, 403);
  assert.equal((await send({ origin: 'null' })).status, 403);
  assert.equal((await send({ host: 'evil.example' })).status, 421);
  assert.equal((await send({ 'content-type': 'text/plain' })).status, 415);
  assert.equal((await send({ origin: `http://127.0.0.1:${adminPort}` })).status, 200);
  assert.equal((await call(adminPort, 'GET', '/api/entries', { headers: { host: 'evil.example' } })).status, 421);
});

test('only the files meant for the browser can be read', async (t) => {
  const { adminPort } = await start(t);
  for (const bad of ['/../package.json', '/admin/../../package.json', '/admin/%2e%2e/%2e%2e/package.json', '/core/..%2f..%2fpackage.json', '/server/http.js', '/package.json', '/core', '/admin/%00', '/%zz', '/core/..%5c..%5cpackage.json']) {
    const { status } = await call(adminPort, 'GET', bad);
    assert.ok(status === 404 || status === 400, `${bad} gave ${status}`);
  }
  const page = await call(adminPort, 'GET', '/');
  assert.match(String(page.headers['content-security-policy']), /default-src 'none'; script-src 'self'/);
  assert.equal((await call(adminPort, 'GET', '/core/blocks.js')).headers['content-type'], 'text/javascript; charset=utf-8');
});

test('mistakes get a clear answer', async (t) => {
  const { adminPort } = await start(t);
  const put = (/** @type {unknown} */ json) => call(adminPort, 'POST', '/api/entries', { json });
  const wrong = await put({ ...post, date: 'soon' });
  assert.equal(wrong.status, 400);
  assert.deepEqual(wrong.json().error, { message: 'must be a real date written as YYYY-MM-DD', field: 'date' });
  assert.equal((await put([])).status, 400);
  assert.equal((await call(adminPort, 'POST', '/api/entries', { body: '{', headers: { 'content-type': 'application/json' } })).status, 400);
  assert.equal((await call(adminPort, 'GET', '/api/entries/none')).status, 404);
  assert.equal((await call(adminPort, 'GET', '/api/constructor')).status, 404);
  assert.equal((await call(adminPort, 'PATCH', '/api/entries')).status, 404);
  assert.equal((await call(adminPort, 'POST', '/')).status, 405);
  const huge = { 'content-type': 'application/json', 'content-length': String(6 * 1024 * 1024) };
  assert.equal((await call(adminPort, 'POST', '/api/entries', { headers: huge, body: ' '.repeat(6 * 1024 * 1024) }).catch(() => ({ status: 413 }))).status, 413);
});

test('a theme that does not exist is explained', async (t) => {
  const { store, adminPort } = await start(t);
  await store.updateSettings({ ...store.settings, theme: 'gone' });
  const answer = await call(adminPort, 'POST', '/api/publish');
  assert.equal(answer.status, 422);
  assert.match(answer.json().error.message, /no theme called "gone"/);
});
