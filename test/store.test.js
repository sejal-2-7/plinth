import assert from 'node:assert/strict';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { Canvas } from '../src/samples/draw.js';
import { SiteStore } from '../src/store/site-store.js';
import { tempDir } from '../tools/testing/temp.js';

const post = { type: 'post', title: 'Hello', status: 'draft', date: '2026-01-01', summary: '', tags: [], blocks: [] };
const dot = () => new Canvas(2, 2, [0, 0, 0]).toPng();

test('content is the same after closing and opening again', async (t) => {
  const dir = await tempDir(t);
  const store = await SiteStore.open(dir);
  const entry = await store.createEntry({ ...post, blocks: [{ id: 'a', type: 'paragraph', text: [{ text: 'é', bold: true }] }] });
  const page = await store.createEntry({ ...post, type: 'page' });
  const picture = await store.addMedia('My Photo.PNG', dot());
  await store.updateSettings({ ...store.settings, title: 'New', home: page.id, menu: [entry.id, page.id] });

  const again = await SiteStore.open(dir);
  assert.deepEqual(again.entry(entry.id), entry);
  assert.deepEqual(again.settings, store.settings);
  assert.deepEqual([...again.media.values()], [picture]);
  assert.match(picture.file, /^[a-z0-9]+-my-photo\.png$/);
  assert.equal(again.fingerprint(), store.fingerprint());
});

test('addresses are numbered when taken, and pages and posts do not clash', async (t) => {
  const store = await SiteStore.open(await tempDir(t));
  const slugs = [];
  for (const type of ['post', 'post', 'page']) slugs.push((await store.createEntry({ ...post, type })).slug);
  assert.deepEqual(slugs, ['hello', 'hello-2', 'hello']);
  assert.equal((await store.createEntry({ ...post, type: 'page', title: 'Blog' })).slug, 'blog-2');
  assert.equal((await store.createEntry({ ...post, title: '' })).slug, 'untitled');
  await assert.rejects(store.createEntry({ ...post, slug: 'hello' }), /already used by another post/);
});

test('many new entries at once all get their own address', async (t) => {
  const store = await SiteStore.open(await tempDir(t));
  const made = await Promise.all(Array.from({ length: 20 }, () => store.createEntry(post)));
  assert.equal(new Set(made.map((e) => e.slug)).size, 20);
  assert.equal(new Set(made.map((e) => e.id)).size, 20);
});

test('an old version cannot overwrite a newer one', async (t) => {
  const store = await SiteStore.open(await tempDir(t));
  const first = await store.createEntry(post);
  const results = await Promise.allSettled([
    store.updateEntry(first.id, { ...first, title: 'One' }),
    store.updateEntry(first.id, { ...first, title: 'Two' }),
  ]);
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'rejected']);
  assert.equal(store.entry(first.id).title, 'One');
  assert.equal(store.entry(first.id).version, 2);
  await assert.rejects(store.updateEntry(first.id, { ...store.entry(first.id), type: 'page' }), /cannot change/);
});

test('a failed change does not block the next one', async (t) => {
  const store = await SiteStore.open(await tempDir(t));
  await assert.rejects(store.createEntry({ ...post, date: 'never' }));
  assert.equal((await store.createEntry(post)).slug, 'hello');
});

test('deleting moves an entry to the trash and out of the settings', async (t) => {
  const dir = await tempDir(t);
  const store = await SiteStore.open(dir);
  const page = await store.createEntry({ ...post, type: 'page' });
  await store.updateSettings({ ...store.settings, home: page.id, menu: [page.id] });
  await store.deleteEntry(page.id);
  assert.deepEqual([store.settings.home, store.settings.menu], ['', []]);
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'trash', `${page.id}.json`), 'utf8')), page);
  await assert.rejects(store.deleteEntry(page.id), { name: 'NotFoundError' });
});

test('a picture in use cannot be deleted', async (t) => {
  const dir = await tempDir(t);
  const store = await SiteStore.open(dir);
  const picture = await store.addMedia('a.png', dot());
  const entry = await store.createEntry({ ...post, blocks: [{ id: 'a', type: 'image', media: picture.id, alt: '', caption: '' }] });
  await assert.rejects(store.deleteMedia(picture.id), /used in “Hello”/);
  await store.deleteEntry(entry.id);
  await store.deleteMedia(picture.id);
  assert.deepEqual(await readdir(path.join(dir, 'media')), []);
  await assert.rejects(store.addMedia('a.png', Buffer.from('not a picture')), /not a PNG/);
});

test('no half-written files are left behind', async (t) => {
  const dir = await tempDir(t);
  const store = await SiteStore.open(dir);
  await Promise.all(Array.from({ length: 10 }, () => store.createEntry(post)));
  const files = await readdir(dir, { recursive: true });
  assert.deepEqual(files.filter((f) => f.endsWith('.tmp')), []);
});

test('a broken file is named, not ignored', async (t) => {
  const dir = await tempDir(t);
  const store = await SiteStore.open(dir);
  const entry = await store.createEntry(post);
  const file = path.join(dir, 'entries', `${entry.id}.json`);
  await writeFile(file, '{"id": ');
  await assert.rejects(SiteStore.open(dir), /is not valid JSON/);
  await writeFile(file, JSON.stringify({ ...entry, date: 'x' }));
  await assert.rejects(SiteStore.open(dir), new RegExp(`data/entries/${entry.id}\\.json cannot be read\\. date`));
});

test('the fingerprint changes only when the published site would', async (t) => {
  const store = await SiteStore.open(await tempDir(t));
  const start = store.fingerprint();
  const draft = await store.createEntry(post);
  assert.equal(store.fingerprint(), start);
  const live = await store.updateEntry(draft.id, { ...draft, status: 'published' });
  const published = store.fingerprint();
  assert.notEqual(published, start);
  await store.updateEntry(live.id, live);
  assert.equal(store.fingerprint(), published);
});
