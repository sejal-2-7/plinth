import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { seedSpokeShed } from '../src/samples/spoke-shed.js';
import { planSite } from '../src/site/plan.js';
import { publishSite } from '../src/site/publish.js';
import { listThemes, loadTheme } from '../src/site/theme.js';
import { SiteStore } from '../src/store/site-store.js';
import { parseTemplate } from '../src/template/parse.js';
import { TemplateSet } from '../src/template/render.js';
import { checkHtml } from '../tools/testing/html-check.js';
import { makeMaker } from '../tools/testing/random-content.js';
import { tempDir, themesDir } from '../tools/testing/temp.js';

/** @typedef {import('../src/site/plan.js').Snapshot} Snapshot */

const themes = await Promise.all((await listThemes(themesDir)).map((t) => loadTheme(themesDir, t.id)));
const workshop = /** @type {import('../src/site/theme.js').Theme} */ (themes.find((t) => t.id === 'workshop'));

/**
 * Renders every text file of a site.
 * @param {Snapshot} snapshot
 * @param {import('../src/site/theme.js').Theme} [theme]
 * @param {Parameters<typeof planSite>[2]} [options]
 */
async function renderAll(snapshot, theme = workshop, options) {
  const plan = planSite(snapshot, theme, options);
  /** @type {Map<string, string>} */
  const files = new Map();
  for (const route of plan.routes) files.set(route.path, Buffer.from(await route.render()).toString('utf8'));
  return { files, plan };
}

test('on random sites, every page is tidy and every internal link leads somewhere', async () => {
  for (let seed = 1; seed <= 250; seed++) {
    const snapshot = makeMaker(seed).site();
    for (const theme of themes) {
      const { files, plan } = await renderAll(snapshot, theme);
      const base = new URL(snapshot.settings.baseUrl).pathname.replace(/\/$/, '');
      assert.equal(new Set(plan.routes.map((r) => r.file)).size, plan.routes.length, 'two pages want the same file');
      for (const [from, html] of files) {
        if (!from.endsWith('/') && !from.endsWith('.html')) continue;
        for (const link of checkHtml(html).links) {
          assert.match(link, /^[\x21-\x7e]+$/, `seed ${seed}: ${from} has an address that is not percent-encoded`);
          if (!link.startsWith('/')) continue;
          assert.ok(link.startsWith(`${base}/`), `seed ${seed}: ${from} links outside the site folder: ${link}`);
          assert.ok(files.has(decodeURI(link.slice(base.length))), `seed ${seed}: ${from} has a dead link to ${link}`);
        }
      }
    }
  }
});

test('drafts never show on the published site', async () => {
  for (let seed = 1; seed <= 150; seed++) {
    const snapshot = makeMaker(seed).site();
    const marked = snapshot.entries.map((e) =>
      e.status === 'published' ? e : { ...e, title: 'SECRET', summary: 'SECRET', slug: `secret-${e.id}`, tags: ['SECRET'] },
    );
    const { files } = await renderAll({ ...snapshot, entries: marked });
    for (const [name, text] of files) assert.ok(!/secret/i.test(name + text), `seed ${seed}: ${name}`);
  }
});

test('the same content always gives the same files, in whatever order it is stored', async () => {
  for (let seed = 1; seed <= 50; seed++) {
    const snapshot = makeMaker(seed).site();
    const one = await renderAll(snapshot);
    const two = await renderAll({ ...snapshot, entries: snapshot.entries.toReversed() });
    const sorted = (/** @type {Map<string, string>} */ m) => [...m].sort(([a], [b]) => (a < b ? -1 : 1));
    assert.deepEqual(sorted(two.files), sorted(one.files), `seed ${seed}`);
    assert.deepEqual(two.plan.warnings(), one.plan.warnings());
  }
});

/**
 * @param {Partial<import('../src/core/entry.js').Entry>[]} entries
 * @param {Partial<import('../src/core/settings.js').Settings>} [settings]
 * @returns {Snapshot}
 */
function small(entries, settings = {}) {
  const { settings: defaults, readMedia } = makeMaker(1).site();
  return {
    settings: { ...defaults, title: 'S', baseUrl: 'https://example.com', home: '', menu: [], postsPerPage: 2, ...settings },
    entries: entries.map((e, i) => ({
      id: `e${i}`, type: 'post', title: `T${i}`, slug: `s${i}`, status: 'published', date: `2026-01-0${i + 1}`,
      summary: '', tags: [], blocks: [], version: 1, updatedAt: '', ...e,
    })),
    media: [],
    readMedia,
  };
}

test('a link to a page by id follows the page when its address changes', async () => {
  /** @type {import('../src/core/blocks.js').Block[]} */
  const blocks = [{ id: 'b', type: 'paragraph', text: [{ text: 'there', href: 'entry:e1' }] }];
  for (const slug of ['old', 'new']) {
    const { files } = await renderAll(small([{ blocks }, { type: 'page', slug }]));
    assert.match(files.get('/blog/s0/') ?? '', new RegExp(`<a href="/${slug}/">there</a>`));
  }
  const { files, plan } = await renderAll(small([{ blocks }, { type: 'page', status: 'draft' }]));
  assert.match(files.get('/blog/s0/') ?? '', /<p>there<\/p>/);
  assert.deepEqual(plan.warnings().map((w) => w.path), ['/blog/s0/']);
});

test('lists are split into pages, newest first', async () => {
  const { files } = await renderAll(small([{}, {}, {}]));
  assert.deepEqual([...files.keys()].filter((f) => f.startsWith('/blog/')).sort(), ['/blog/', '/blog/page/2/', '/blog/s0/', '/blog/s1/', '/blog/s2/']);
  const first = files.get('/blog/') ?? '';
  assert.ok(first.indexOf('T2') < first.indexOf('T1') && !first.includes('T0'));
});

test('the home page can be a page, the posts, or the posts because the page is a draft', async () => {
  const page = /** @type {const} */ ({ type: 'page', title: 'Welcome' });
  assert.match((await renderAll(small([page], { home: 'e0' }))).files.get('/') ?? '', /<h1>Welcome<\/h1>/);
  assert.match((await renderAll(small([page]))).files.get('/') ?? '', /<h1>Blog<\/h1>/);
  const { files, plan } = await renderAll(small([{ ...page, status: 'draft' }], { home: 'e0' }));
  assert.match(files.get('/') ?? '', /<h1>Blog<\/h1>/);
  assert.match(plan.warnings()[0]?.message ?? '', /still a draft/);
});

test('a typed link to a page that is not there gives a warning', async () => {
  /** @param {string} href @returns {import('../src/core/blocks.js').Block} */
  const link = (href) => ({ id: 'b', type: 'paragraph', text: [{ text: 'x', href }] });
  const { plan } = await renderAll(small([{ blocks: [link('/nope/')] }, { blocks: [link('/blog/s0#part')] }]));
  assert.deepEqual(plan.warnings(), [{ path: '/blog/s0/', message: 'There is nothing at /nope/, but this page links to it.' }]);
});

test('the feed and sitemap hold full addresses', async () => {
  const { files } = await renderAll(small([{ title: 'A & B' }], { baseUrl: 'https://example.com/club' }));
  assert.match(files.get('/feed.xml') ?? '', /<title>A &amp; B<\/title>\n\s+<link>https:\/\/example\.com\/club\/blog\/s0\/<\/link>/);
  assert.match(files.get('/feed.xml') ?? '', /Thu, 01 Jan 2026 00:00:00 GMT/);
  assert.match(files.get('/sitemap.xml') ?? '', /<loc>https:\/\/example\.com\/club\/blog\/s0\/<\/loc>/);
});

test('publishing writes every file, and publishing again removes old ones', async (t) => {
  const dir = path.join(await tempDir(t), 'site');
  const report = await publishSite(small([{}, {}]), workshop, dir);
  assert.equal(report.pages, 5);
  assert.match(await readFile(path.join(dir, 'blog/s0/index.html'), 'utf8'), /<h1>T0<\/h1>/);
  await publishSite(small([{}]), workshop, dir);
  assert.deepEqual((await readdir(path.join(dir, 'blog'))).sort(), ['index.html', 's0']);
  assert.deepEqual(await readdir(path.dirname(dir)), ['site']);
});

test('a theme mistake leaves the old site as it was', async (t) => {
  const dir = path.join(await tempDir(t), 'site');
  await publishSite(small([{}]), workshop, dir);
  const templates = new TemplateSet([...workshop.templates.templates.values(), parseTemplate('post', '{{ oops }}')]);
  await assert.rejects(publishSite(small([{ title: 'New' }]), { ...workshop, templates }, dir), /post\.html line 1.*"oops"/);
  assert.match(await readFile(path.join(dir, 'blog/s0/index.html'), 'utf8'), /<h1>T0<\/h1>/);
  assert.deepEqual(await readdir(path.dirname(dir)), ['site']);
});

test('publishing never replaces a folder that holds other files', async (t) => {
  const dir = path.join(await tempDir(t), 'documents');
  await mkdir(dir);
  await writeFile(path.join(dir, 'letter.txt'), 'dear');
  await assert.rejects(publishSite(small([{}]), workshop, dir), /files in it that Plinth did not write/);
  assert.equal(await readFile(path.join(dir, 'letter.txt'), 'utf8'), 'dear');
});

test('a theme must be complete', async (t) => {
  const dir = await tempDir(t);
  await assert.rejects(loadTheme(dir, 'none'), /no theme called "none"/);
  await mkdir(path.join(dir, 'half', 'templates'), { recursive: true });
  await writeFile(path.join(dir, 'half', 'theme.json'), '{"name":"Half","description":""}');
  await assert.rejects(loadTheme(dir, 'half'), /has no templates\/page\.html/);
});

test('the sample site publishes without warnings', async (t) => {
  const store = await SiteStore.open(await tempDir(t));
  await seedSpokeShed(store);
  for (const theme of themes) {
    const { files, plan } = await renderAll(store.snapshot(), theme);
    assert.deepEqual(plan.warnings(), []);
    assert.match(files.get('/') ?? '', /How to straighten a wobbly wheel/);
    assert.equal([...files.values()].some((text) => text.includes('Wheel-building evening')), false);
  }
});
