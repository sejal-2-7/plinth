/**
 * Rich text is a flat list of spans: pieces of text with marks on them. It is
 * never stored as HTML, so there is nothing to sanitise later.
 *
 * The normal form has no empty spans and no two neighbours with equal marks.
 * Every function here returns the normal form.
 */

import { asArray, asObject, asText, ValidationError } from './validate.js';
import { cleanHref } from './links.js';
import { escapeHtml } from './html.js';

/**
 * @typedef {object} Span
 * @property {string} text
 * @property {true} [bold]
 * @property {true} [italic]
 * @property {true} [code]
 * @property {string} [href]
 */
/** @typedef {'bold' | 'italic' | 'code'} Mark */

/** @type {readonly Mark[]} */
export const MARKS = ['bold', 'italic', 'code'];

/**
 * @param {Span} a
 * @param {Span} b
 */
function sameMarks(a, b) {
  return a.bold === b.bold && a.italic === b.italic && a.code === b.code && a.href === b.href;
}

/**
 * @param {string} text
 * @param {Span} like
 * @returns {Span}
 */
function makeSpan(text, like) {
  /** @type {Span} */
  const span = { text };
  if (like.bold) span.bold = true;
  if (like.italic) span.italic = true;
  if (like.code) span.code = true;
  if (like.href !== undefined) span.href = like.href;
  return span;
}

/**
 * @param {readonly Span[]} spans
 * @returns {Span[]}
 */
export function normalize(spans) {
  /** @type {Span[]} */
  const out = [];
  for (const span of spans) {
    if (span.text === '') continue;
    const last = out[out.length - 1];
    if (last && sameMarks(last, span)) last.text += span.text;
    else out.push(makeSpan(span.text, span));
  }
  return out;
}

/** @param {readonly Span[]} spans */
export function plainText(spans) {
  return spans.map((s) => s.text).join('');
}

/** @param {readonly Span[]} spans */
export function textLength(spans) {
  return spans.reduce((n, s) => n + s.text.length, 0);
}

/**
 * The part of the text between two offsets.
 * @param {readonly Span[]} spans
 * @param {number} start
 * @param {number} [end]
 * @returns {Span[]}
 */
export function slice(spans, start, end = Infinity) {
  /** @type {Span[]} */
  const out = [];
  let at = 0;
  for (const span of spans) {
    const from = Math.max(start - at, 0);
    const to = Math.min(end - at, span.text.length);
    if (from < to) out.push(makeSpan(span.text.slice(from, to), span));
    at += span.text.length;
  }
  return normalize(out);
}

/**
 * @param {...readonly Span[]} parts
 * @returns {Span[]}
 */
export function concat(...parts) {
  return normalize(parts.flat());
}

/**
 * Replaces a range with plain text. The new text takes the marks of the
 * character before it, as typing does, but never extends a link.
 * @param {readonly Span[]} spans
 * @param {number} start
 * @param {number} end
 * @param {string} text
 */
export function replaceText(spans, start, end, text) {
  const before = slice(spans, 0, start);
  const after = slice(spans, end);
  const last = before[before.length - 1];
  const middle = makeSpan(text, last ? { ...last, href: undefined } : { text });
  return concat(before, [middle], after);
}

/**
 * True when every character in the range has the mark.
 * @param {readonly Span[]} spans
 * @param {number} start
 * @param {number} end
 * @param {Mark} mark
 */
export function hasMark(spans, start, end, mark) {
  const part = slice(spans, start, end);
  return part.length > 0 && part.every((s) => s[mark] === true);
}

/**
 * Adds the mark to the range, or removes it if the whole range already has it.
 * @param {readonly Span[]} spans
 * @param {number} start
 * @param {number} end
 * @param {Mark} mark
 * @returns {Span[]}
 */
export function toggleMark(spans, start, end, mark) {
  const on = !hasMark(spans, start, end, mark);
  const middle = slice(spans, start, end).map((s) => ({ ...s, [mark]: on ? true : undefined }));
  return concat(slice(spans, 0, start), middle, slice(spans, end));
}

/**
 * Sets or clears (with null) the link on a range.
 * @param {readonly Span[]} spans
 * @param {number} start
 * @param {number} end
 * @param {string | null} href
 * @returns {Span[]}
 */
export function setLink(spans, start, end, href) {
  const middle = slice(spans, start, end).map((s) => ({ ...s, href: href ?? undefined }));
  return concat(slice(spans, 0, start), middle, slice(spans, end));
}

/**
 * Finds the link around an offset, so that it can be edited without selecting it.
 * @param {readonly Span[]} spans
 * @param {number} offset
 * @returns {{ start: number, end: number, href: string } | null}
 */
export function linkAt(spans, offset) {
  let at = 0;
  for (let i = 0; i < spans.length; i++) {
    const href = /** @type {Span} */ (spans[i]).href;
    const start = at;
    at += /** @type {Span} */ (spans[i]).text.length;
    if (href === undefined) continue;
    while (spans[i + 1]?.href === href) at += /** @type {Span} */ (spans[++i]).text.length;
    if (offset >= start && offset <= at) return { start, end: at, href };
  }
  return null;
}

/**
 * Checks rich text that came from outside.
 * @param {unknown} value
 * @param {string} path
 * @returns {Span[]}
 */
export function parseSpans(value, path) {
  const spans = asArray(value, path, 5000).map((raw, i) => {
    const at = `${path}[${i}]`;
    const obj = asObject(raw, at);
    /** @type {Span} */
    const span = { text: asText(obj.text, `${at}.text`, { max: 100_000 }) };
    for (const mark of MARKS) {
      const on = obj[mark];
      if (on === true) span[mark] = true;
      else if (on !== undefined && on !== false) throw new ValidationError(`${at}.${mark}`, 'must be true or false');
    }
    if (obj.href !== undefined) {
      const href = typeof obj.href === 'string' ? cleanHref(obj.href) : null;
      if (href === null) throw new ValidationError(`${at}.href`, 'is not a link we can use');
      span.href = href;
    }
    return span;
  });
  return normalize(spans);
}

/**
 * Prints spans as HTML. Neighbouring spans with the same link share one `<a>`.
 * @param {readonly Span[]} spans
 * @param {(href: string) => string | null} resolve turns a stored link into an
 *   address; null means the target is not there, and the text is printed plain
 * @returns {string}
 */
export function spansToHtml(spans, resolve) {
  let html = '';
  for (let i = 0; i < spans.length; ) {
    const href = /** @type {Span} */ (spans[i]).href;
    let inner = '';
    do {
      inner += markedHtml(/** @type {Span} */ (spans[i]));
      i++;
    } while (i < spans.length && spans[i]?.href === href);
    const url = href === undefined ? null : resolve(href);
    html += url === null ? inner : `<a href="${escapeHtml(url)}">${inner}</a>`;
  }
  return html;
}

/** @param {Span} span */
function markedHtml(span) {
  let html = escapeHtml(span.text).replace(/\n/g, '<br>');
  if (span.code) html = `<code>${html}</code>`;
  if (span.italic) html = `<em>${html}</em>`;
  if (span.bold) html = `<strong>${html}</strong>`;
  return html;
}
