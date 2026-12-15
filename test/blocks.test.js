import assert from 'node:assert/strict';
import test from 'node:test';
import { BLOCK_TYPES, createBlock, isBlockType, linksIn, parseBlocks, renderBlocks, summarize } from '../src/core/blocks.js';
import { checkHtml } from '../tools/testing/html-check.js';
import { makeMaker } from '../tools/testing/random-content.js';

/** @typedef {import('../src/core/blocks.js').Block} Block */

/** @returns {import('../src/core/blocks.js').BlockContext & { warnings: string[] }} */
function context() {
  /** @type {string[]} */
  const warnings = [];
  return {
    warnings,
    resolveHref: (href) => (href.startsWith('entry:') ? `/${href.slice(6)}/` : href),
    media: (id) => (id === 'pic' ? { url: '/media/pic.png', width: 40, height: 30 } : null),
    latest: (_tag, count) => Array.from({ length: count }, (_, i) => ({ title: `T${i}`, url: `/t${i}/`, date: 'today', summary: '' })),
    warn: (message) => warnings.push(message),
  };
}

/** @param {unknown[]} blocks */
const html = (...blocks) => renderBlocks(/** @type {Block[]} */ (blocks), context());

test('each block prints the HTML we expect', () => {
  const text = [{ text: 'Oil & ' }, { text: 'grease', bold: true }];
  assert.equal(html({ id: 'a', type: 'paragraph', text }), '<p>Oil &amp; <strong>grease</strong></p>');
  assert.equal(html({ id: 'a', type: 'heading', level: 3, text }), '<h3>Oil &amp; <strong>grease</strong></h3>');
  assert.equal(html({ id: 'a', type: 'list', ordered: true, items: [[{ text: 'a' }], [], [{ text: 'b' }]] }), '<ol>\n<li>a</li>\n<li>b</li>\n</ol>');
  assert.equal(
    html({ id: 'a', type: 'quote', text: [{ text: 'Hi' }], cite: 'A & B' }),
    '<figure class="quote"><blockquote><p>Hi</p></blockquote><figcaption>A &amp; B</figcaption></figure>',
  );
  assert.equal(
    html({ id: 'a', type: 'image', media: 'pic', alt: 'A "b"', caption: '' }),
    '<figure class="picture"><img src="/media/pic.png" alt="A &quot;b&quot;" width="40" height="30" loading="lazy" decoding="async"></figure>',
  );
  assert.equal(html({ id: 'a', type: 'code', code: '\na < b' }), '<pre>\n<code>\na &lt; b</code></pre>');
  assert.equal(html({ id: 'a', type: 'button', label: 'Go', href: 'entry:x' }), '<p class="action"><a class="button" href="/x/">Go</a></p>');
  assert.equal(html({ id: 'a', type: 'divider' }), '<hr>');
});

test('new blocks are valid, and an unfinished one prints nothing', () => {
  for (const type of Object.keys(BLOCK_TYPES)) {
    assert.ok(isBlockType(type));
    const block = createBlock(type);
    assert.deepEqual(parseBlocks([block], 'blocks'), [block]);
    if (type !== 'divider' && type !== 'latest') assert.equal(html(block), '', type);
  }
  assert.equal(isBlockType('toString'), false);
});

test('a missing picture is left out and reported', () => {
  const ctx = context();
  assert.equal(renderBlocks([{ id: 'a', type: 'image', media: 'gone', alt: 'x', caption: '' }], ctx), '');
  assert.match(/** @type {string} */ (ctx.warnings[0]), /no longer in the library/);
});

test('blocks from outside are checked and cleaned', () => {
  assert.deepEqual(parseBlocks([{ id: 'a', type: 'divider', extra: 1 }], 'blocks'), [{ id: 'a', type: 'divider' }]);
  /** @type {[unknown, RegExp][]} */
  const wrong = [
    [[{ id: 'a', type: 'video' }], /blocks\[0\]\.type/],
    [[{ id: 'a', type: 'constructor' }], /blocks\[0\]\.type/],
    [[{ id: 'A!', type: 'divider' }], /blocks\[0\]\.id/],
    [[{ id: 'a', type: 'divider' }, { id: 'a', type: 'divider' }], /blocks\[1\]\.id/],
    [[{ id: 'a', type: 'heading', level: 1, text: [] }], /level/],
    [[{ id: 'a', type: 'button', label: 'x', href: 'javascript:x' }], /href/],
    [[{ id: 'a', type: 'latest', count: 2.5, tag: '' }], /count/],
    [[null], /must be an object/],
  ];
  for (const [value, message] of wrong) assert.throws(() => parseBlocks(value, 'blocks'), message);
});

test('random blocks survive a trip through JSON and print as tidy HTML', () => {
  for (let seed = 1; seed <= 1500; seed++) {
    const make = makeMaker(seed);
    const blocks = Array.from({ length: 4 }, () => make.block({ media: ['', 'pic', 'gone'] }));
    assert.deepEqual(parseBlocks(JSON.parse(JSON.stringify(blocks)), 'b'), blocks, `seed ${seed}`);
    checkHtml(renderBlocks(blocks, context()));
  }
});

test('a summary is cut between words and never splits a character', () => {
  const p = (/** @type {string} */ text) => /** @type {Block} */ ({ id: 'a', type: 'paragraph', text: [{ text }] });
  assert.equal(summarize([p('One two, three four')], 9), 'One two…');
  assert.equal(summarize([p('One  two\nthree')], 40), 'One two three');
  assert.equal(summarize([p('One'), p('two')], 40), 'One two');
  assert.equal(summarize([p('🚲'.repeat(20))], 5).isWellFormed(), true);
});

test('linksIn finds links wherever they can be', () => {
  /** @type {Block[]} */
  const blocks = [
    { id: 'a', type: 'paragraph', text: [{ text: 'x', href: '#1' }] },
    { id: 'b', type: 'list', ordered: false, items: [[{ text: 'x', href: '#2' }]] },
    { id: 'c', type: 'button', label: 'x', href: '#3' },
    { id: 'd', type: 'divider' },
  ];
  assert.deepEqual(linksIn(blocks), ['#1', '#2', '#3']);
});
