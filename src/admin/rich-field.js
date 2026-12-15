/**
 * The bridge between rich text and an editable element on the page.
 *
 * The browser does the typing. After each change the element is read back into
 * spans, so whatever markup a browser invents, only text and known marks get
 * through. One offset is one character; a line break counts as one.
 */

import { normalize } from '../core/richtext.js';

/** @typedef {import('../core/richtext.js').Span} Span */

/**
 * @param {HTMLElement} el
 * @param {readonly Span[]} spans
 * @param {(href: string) => string} describeLink
 */
export function writeSpans(el, spans, describeLink) {
  el.replaceChildren(
    ...spans.map((span) => {
      /** @type {Node} */
      let node = document.createDocumentFragment();
      span.text.split('\n').forEach((line, i) => {
        if (i > 0) node.appendChild(document.createElement('br'));
        if (line !== '') node.appendChild(document.createTextNode(line));
      });
      /** @param {string} tag */
      const wrap = (tag) => {
        const outer = document.createElement(tag);
        outer.append(node);
        node = outer;
        return outer;
      };
      if (span.code) wrap('code');
      if (span.italic) wrap('em');
      if (span.bold) wrap('strong');
      if (span.href !== undefined) {
        const a = wrap('a');
        a.dataset.href = span.href;
        a.title = describeLink(span.href);
      }
      return node;
    }),
  );
  // A break at the very end only shows if something follows it.
  if (spans[spans.length - 1]?.text.endsWith('\n')) el.append(document.createElement('br'));
}

/**
 * @param {HTMLElement} el
 * @returns {Span[]}
 */
export function readSpans(el) {
  /** @type {Span[]} */
  const spans = [];
  /**
   * @param {Node} node
   * @param {Omit<Span, 'text'>} marks
   */
  function walk(node, marks) {
    for (const child of node.childNodes) {
      if (child instanceof Text) spans.push({ ...marks, text: child.data.replace(/ /g, ' ') });
      else if (child instanceof HTMLBRElement) spans.push({ ...marks, text: '\n' });
      else if (child instanceof HTMLElement) {
        const inner = { ...marks };
        if (child.matches('b, strong')) inner.bold = true;
        if (child.matches('i, em')) inner.italic = true;
        if (child.matches('code')) inner.code = true;
        if (child.matches('a') && child.dataset.href) inner.href = child.dataset.href;
        walk(child, inner);
      }
    }
  }
  walk(el, {});
  // A final <br> is never a line of its own; browsers put one there to hold the caret.
  if (endsWithBreak(el)) spans.pop();
  return normalize(spans);
}

/** @param {HTMLElement} el */
function endsWithBreak(el) {
  /** @type {Node | null} */
  let node = el;
  while (node && node.lastChild) {
    node = node.lastChild;
    while (node instanceof Text && node.data === '' && node.previousSibling) node = node.previousSibling;
  }
  return node instanceof HTMLBRElement;
}

/**
 * How many characters come before a place in the element.
 * @param {HTMLElement} el
 * @param {Node} node
 * @param {number} offset
 */
function measure(el, node, offset) {
  const before = document.createRange();
  before.selectNodeContents(el);
  before.setEnd(node, offset);
  const part = before.cloneContents();
  return (part.textContent ?? '').length + part.querySelectorAll('br').length;
}

/**
 * A range of the page as offsets in an element, or null if it reaches outside.
 * @param {HTMLElement} el
 * @param {AbstractRange | undefined} range
 * @returns {{ start: number, end: number } | null}
 */
export function readRange(el, range) {
  if (!range || !el.contains(range.startContainer) || !el.contains(range.endContainer)) return null;
  return { start: measure(el, range.startContainer, range.startOffset), end: measure(el, range.endContainer, range.endOffset) };
}

/**
 * The selected range inside an element.
 * @param {HTMLElement} el
 */
export function readSelection(el) {
  const selection = getSelection();
  return selection && selection.rangeCount > 0 ? readRange(el, selection.getRangeAt(0)) : null;
}

/**
 * @param {HTMLElement} el
 * @param {number} start
 * @param {number} [end]
 */
export function writeSelection(el, start, end = start) {
  el.focus({ preventScroll: true });
  const from = locate(el, start);
  const to = locate(el, end);
  getSelection()?.setBaseAndExtent(from.node, from.offset, to.node, to.offset);
}

/**
 * @param {HTMLElement} el
 * @param {number} offset
 * @returns {{ node: Node, offset: number }}
 */
function locate(el, offset) {
  let left = offset;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text) {
      if (left <= node.data.length) return { node, offset: left };
      left -= node.data.length;
    } else if (node instanceof HTMLBRElement) {
      const parent = /** @type {Node} */ (node.parentNode);
      const index = [...parent.childNodes].indexOf(node);
      if (left === 0) return { node: parent, offset: index };
      left -= 1;
      if (left === 0 && !(node.nextSibling instanceof Text)) return { node: parent, offset: index + 1 };
    }
  }
  return { node: el, offset: el.childNodes.length };
}
