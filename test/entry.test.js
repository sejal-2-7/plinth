import assert from 'node:assert/strict';
import test from 'node:test';
import { isSlug, parseEntryFields, slugify } from '../src/core/entry.js';
import { DEFAULT_SETTINGS, parseSettings } from '../src/core/settings.js';
import { makeMaker } from '../tools/testing/random-content.js';

const draft = { type: 'post', title: 'T', slug: 't', status: 'draft', date: '2026-01-31', summary: '', tags: [], blocks: [] };

test('slugs from titles', () => {
  assert.equal(slugify('How to straighten a wobbly wheel!'), 'how-to-straighten-a-wobbly-wheel');
  assert.equal(slugify("Don't   panic — it’s OK"), 'dont-panic-its-ok');
  assert.equal(slugify('Crème brûlée №5'), 'creme-brulee-5');
  assert.equal(slugify('पहिया कैसे ठीक करें'), 'पहिया-कैसे-ठीक-करें');
  assert.equal(slugify('!!!'), '');
  assert.equal([...slugify('word '.repeat(50))].length <= 60, true);
  assert.equal(slugify('x'.repeat(100)).length, 60);
});

test('every slug made from a title is a valid slug', () => {
  for (let seed = 1; seed <= 3000; seed++) {
    const make = makeMaker(seed);
    const title = Array.from({ length: 1 + make.below(30) }, () => String.fromCodePoint(make.pick([32, 45, 0x41, 0x61]) + make.below(make.pick([26, 900, 0x3000])))).join('');
    const slug = slugify(title);
    assert.ok(slug === '' || isSlug(slug), JSON.stringify([title, slug]));
    assert.equal(slugify(slug), slug);
  }
});

test('slugs that would be unsafe or confusing are refused', () => {
  for (const bad of ['', 'A', 'a b', 'a--b', '-a', 'a-', '../a', 'a/b', 'a.html', '%61', 'é'.normalize('NFD') + 'É', 'x'.repeat(61)]) {
    assert.equal(isSlug(bad), false, bad);
  }
});

test('entries from outside are checked', () => {
  assert.deepEqual(parseEntryFields({ ...draft, junk: 1 }), draft);
  assert.deepEqual(parseEntryFields({ ...draft, tags: ['Night Ride', 'night  ride', 'Oil'] }).tags, ['Night Ride', 'Oil']);
  /** @type {[Record<string, unknown>, RegExp][]} */
  const wrong = [
    [{ type: 'thing' }, /^ValidationError: type/],
    [{ status: 'live' }, /status/],
    [{ status: 'published', title: ' ' }, /title: is needed/],
    [{ date: '2026-02-30' }, /date/],
    [{ date: '2026-2-3' }, /date/],
    [{ tags: ['!!'] }, /tags\[0\]/],
    [{ type: 'page', slug: 'blog' }, /used by the site itself/],
    [{ title: 'x'.repeat(201) }, /longer than 200/],
    [{ blocks: {} }, /blocks: must be a list/],
  ];
  for (const [change, message] of wrong) assert.throws(() => parseEntryFields({ ...draft, ...change }), message);
});

test('settings are checked, and the address is tidied', () => {
  assert.equal(parseSettings({ ...DEFAULT_SETTINGS, baseUrl: 'https://Example.com/club//' }).baseUrl, 'https://example.com/club');
  for (const bad of ['example.com', 'ftp://example.com', 'https://me:pw@example.com', 'https://example.com/?a=1', 'https://example.com/#x']) {
    assert.throws(() => parseSettings({ ...DEFAULT_SETTINGS, baseUrl: bad }), /baseUrl/, bad);
  }
  assert.throws(() => parseSettings({ ...DEFAULT_SETTINGS, theme: '../x' }), /theme/);
  assert.throws(() => parseSettings({ ...DEFAULT_SETTINGS, postsPerPage: 0 }), /postsPerPage/);
});
