import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanHref } from '../src/core/links.js';
import {
  concat, hasMark, linkAt, MARKS, normalize, parseSpans, plainText, replaceText, setLink, slice, spansToHtml, toggleMark,
} from '../src/core/richtext.js';
import { checkHtml } from '../tools/testing/html-check.js';
import { deepFreeze, makeMaker } from '../tools/testing/random-content.js';

/** @typedef {import('../src/core/richtext.js').Span} Span */

test('normal form joins equal neighbours and drops empty spans', () => {
  assert.deepEqual(normalize([{ text: 'a' }, { text: '' }, { text: 'b' }, { text: 'c', bold: true }]), [
    { text: 'ab' },
    { text: 'c', bold: true },
  ]);
});

test('a mark is removed only when the whole range has it', () => {
  /** @type {Span[]} */
  const spans = [{ text: 'ab', bold: true }, { text: 'cd' }];
  assert.deepEqual(toggleMark(spans, 0, 4, 'bold'), [{ text: 'abcd', bold: true }]);
  assert.deepEqual(toggleMark(spans, 0, 2, 'bold'), [{ text: 'abcd' }]);
  assert.equal(hasMark(spans, 1, 3, 'bold'), false);
  assert.equal(hasMark(spans, 1, 1, 'bold'), false);
});

test('typed text takes the marks before it but does not grow a link', () => {
  assert.deepEqual(replaceText([{ text: 'ab', bold: true, href: '#x' }], 2, 2, 'c'), [
    { text: 'ab', bold: true, href: '#x' },
    { text: 'c', bold: true },
  ]);
});

test('linkAt finds a whole link even when part of it is bold', () => {
  /** @type {Span[]} */
  const spans = [{ text: 'go ' }, { text: 'he', href: '#x' }, { text: 're', href: '#x', bold: true }, { text: ' now' }];
  assert.deepEqual(linkAt(spans, 5), { start: 3, end: 7, href: '#x' });
  assert.equal(linkAt(spans, 1), null);
});

test('one link with mixed marks prints as one <a>', () => {
  const html = spansToHtml([{ text: 'a', href: '#x' }, { text: 'b', href: '#x', bold: true }], (href) => href);
  assert.equal(html, '<a href="#x">a<strong>b</strong></a>');
});

test('a link that leads nowhere prints its words', () => {
  assert.equal(spansToHtml([{ text: 'a & b', href: 'entry:x' }], () => null), 'a &amp; b');
});

test('links that could run code are refused', () => {
  for (const bad of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', 'data:text/html,x', 'vbscript:x', '//evil.example', '/\\evil.example', 'entry:../x', 'https://', '', 'plain words']) {
    assert.equal(cleanHref(bad), null, bad);
  }
  for (const good of ['https://example.com/a?b=c#d', 'http://example.com', 'mailto:hi@example.com', 'tel:+4412345', '/about/', '#top', 'entry:abc']) {
    assert.equal(cleanHref(` ${good} `), good);
  }
});

test('rich text from outside is checked', () => {
  assert.deepEqual(parseSpans([{ text: 'a', bold: true, onclick: 'x' }, { text: 'b', bold: false }], 't'), [{ text: 'a', bold: true }, { text: 'b' }]);
  assert.throws(() => parseSpans([{ text: 'a', href: 'javascript:x' }], 't'), /t\[0\]\.href/);
  assert.throws(() => parseSpans([{ text: 5 }], 't'), /t\[0\]\.text/);
  assert.throws(() => parseSpans('a', 't'), /must be a list/);
});

/**
 * The slow, obvious way to hold rich text: one record per character.
 * @param {readonly Span[]} spans
 */
const perCharacter = (spans) => spans.flatMap((s) => s.text.split('').map((c) => ({ ...s, text: c })));

test('every operation agrees with doing it one character at a time', () => {
  for (let seed = 1; seed <= 2000; seed++) {
    const make = makeMaker(seed);
    const spans = deepFreeze(make.spans(['#a', 'entry:b']));
    const length = plainText(spans).length;
    const [start, end] = [make.below(length + 1), make.below(length + 1)].sort((a, b) => a - b);
    const chars = perCharacter(spans);
    const s = /** @type {number} */ (start);
    const e = /** @type {number} */ (end);
    const label = `seed ${seed}`;

    assert.deepEqual(slice(spans, s, e), normalize(chars.slice(s, e)), label);
    assert.deepEqual(concat(slice(spans, 0, s), slice(spans, s)), normalize(spans), label);
    assert.deepEqual(replaceText(spans, s, e, ''), normalize([...chars.slice(0, s), ...chars.slice(e)]), label);

    const mark = make.pick(MARKS);
    const all = s < e && chars.slice(s, e).every((c) => c[mark]);
    const marked = chars.map((c, i) => (i >= s && i < e ? { ...c, [mark]: all ? undefined : true } : c));
    assert.deepEqual(toggleMark(spans, s, e, mark), normalize(/** @type {Span[]} */ (marked)), label);
    if (s < e) assert.deepEqual(toggleMark(toggleMark(spans, s, e, mark), s, e, mark).map((x) => x.text).join(''), plainText(spans), label);

    const linked = chars.map((c, i) => (i >= s && i < e ? { ...c, href: '#z' } : c));
    assert.deepEqual(setLink(spans, s, e, '#z'), normalize(linked), label);
  }
});

test('printed rich text is tidy HTML with the same words', () => {
  for (let seed = 1; seed <= 2000; seed++) {
    const spans = makeMaker(seed).spans(['#a', 'https://example.com/?a=1&b="2"', 'entry:b']);
    const { text } = checkHtml(spansToHtml(spans, (href) => (href.startsWith('entry:') ? null : href)));
    assert.equal(text, plainText(spans).replaceAll('\n', ''), `seed ${seed}`);
  }
});
