/**
 * Every change the editor can make to a list of blocks, as pure functions. They
 * never change their input, and blocks that did not change keep their identity,
 * which is how the editor knows what it does not have to redraw.
 *
 * A "field" is one piece of rich text: a whole paragraph, or one list item.
 */

import { createBlock } from './blocks.js';
import { concat, plainText, replaceText, slice, textLength } from './richtext.js';
import { newId } from './validate.js';

/** @typedef {import('./blocks.js').Block} Block */
/** @typedef {import('./blocks.js').BlockType} BlockType */
/** @typedef {import('./richtext.js').Span} Span */
/** @typedef {{ id: string, item: number }} FieldRef `item` is 0 except in lists */
/** @typedef {FieldRef & { offset: number }} Caret */
/** @typedef {{ blocks: Block[], caret: Caret | null }} Edit */

/** @typedef {import('./blocks.js').ParagraphBlock | import('./blocks.js').HeadingBlock | import('./blocks.js').QuoteBlock} TextBlock */

/**
 * @param {Block} block
 * @returns {block is TextBlock}
 */
export function isTextBlock(block) {
  return block.type === 'paragraph' || block.type === 'heading' || block.type === 'quote';
}

/**
 * @param {readonly Block[]} blocks
 * @param {string} id
 */
function indexOf(blocks, id) {
  const at = blocks.findIndex((b) => b.id === id);
  if (at === -1) throw new Error(`There is no block ${id}.`);
  return at;
}

/**
 * @param {readonly Block[]} blocks
 * @param {number} at
 * @param {number} count
 * @param {...Block} added
 * @returns {Block[]}
 */
function splice(blocks, at, count, ...added) {
  return [...blocks.slice(0, at), ...added, ...blocks.slice(at + count)];
}

/** @param {Span[]} text @returns {Block} */
const paragraph = (text) => ({ ...createBlock('paragraph'), text });

/**
 * The text of a field.
 * @param {readonly Block[]} blocks
 * @param {FieldRef} field
 * @returns {Span[]}
 */
export function fieldText(blocks, field) {
  const block = blocks[indexOf(blocks, field.id)];
  if (block?.type === 'list') return block.items[field.item] ?? [];
  return block && isTextBlock(block) ? block.text : [];
}

/**
 * @param {Block} block
 * @param {number} item
 * @param {Span[]} text
 * @returns {Block}
 */
function withText(block, item, text) {
  if (block.type === 'list') return { ...block, items: block.items.with(item, text) };
  return isTextBlock(block) ? { ...block, text } : block;
}

/**
 * @param {readonly Block[]} blocks
 * @param {FieldRef} field
 * @param {Span[]} text
 * @returns {Block[]}
 */
export function setFieldText(blocks, field, text) {
  const at = indexOf(blocks, field.id);
  return blocks.with(at, withText(/** @type {Block} */ (blocks[at]), field.item, text));
}

/**
 * Changes the plain settings of a block, such as a caption or a heading level.
 * @param {readonly Block[]} blocks
 * @param {string} id
 * @param {Record<string, unknown>} changes
 * @returns {Block[]}
 */
export function patchBlock(blocks, id, changes) {
  const at = indexOf(blocks, id);
  return blocks.with(at, /** @type {Block} */ ({ ...blocks[at], ...changes }));
}

/**
 * Where typing starts in a block, or null if it holds no text.
 * @param {Block} block
 * @param {'start' | 'end'} side
 * @returns {Caret | null}
 */
export function caretIn(block, side) {
  if (isTextBlock(block)) return { id: block.id, item: 0, offset: side === 'end' ? textLength(block.text) : 0 };
  if (block.type !== 'list' || block.items.length === 0) return null;
  const item = side === 'end' ? block.items.length - 1 : 0;
  return { id: block.id, item, offset: side === 'end' ? textLength(block.items[item] ?? []) : 0 };
}

/**
 * What Enter does: cuts the field in two at the caret.
 * @param {readonly Block[]} blocks
 * @param {Caret} caret
 * @returns {Edit}
 */
export function splitField(blocks, caret) {
  const at = indexOf(blocks, caret.id);
  const block = /** @type {Block} */ (blocks[at]);
  const text = fieldText(blocks, caret);
  const before = slice(text, 0, caret.offset);
  const after = slice(text, caret.offset);

  if (block.type === 'list') {
    if (text.length === 0) return leaveList(blocks, at, block, caret.item);
    const items = [...block.items.slice(0, caret.item), before, after, ...block.items.slice(caret.item + 1)];
    return { blocks: blocks.with(at, { ...block, items }), caret: { id: block.id, item: caret.item + 1, offset: 0 } };
  }
  if (!isTextBlock(block)) return { blocks: [...blocks], caret };
  if (block.type === 'heading' && before.length === 0 && after.length > 0) {
    // Enter at the very start of a heading makes room above it.
    return { blocks: splice(blocks, at, 0, paragraph([])), caret };
  }
  /** @type {Block} */
  const next = block.type === 'heading' && after.length > 0 ? { ...block, id: newId(), text: after } : paragraph(after);
  return { blocks: splice(blocks, at, 1, { ...block, text: before }, next), caret: { id: next.id, item: 0, offset: 0 } };
}

/**
 * Enter on an empty list item ends the list there and starts a paragraph.
 * @param {readonly Block[]} blocks
 * @param {number} at
 * @param {import('./blocks.js').ListBlock} list
 * @param {number} item
 * @param {Span[]} [text]
 * @returns {Edit}
 */
function leaveList(blocks, at, list, item, text = []) {
  const middle = paragraph(text);
  const above = list.items.slice(0, item);
  const below = list.items.slice(item + 1);
  /** @type {Block[]} */
  const added = [];
  if (above.length > 0) added.push({ ...list, items: above });
  added.push(middle);
  if (below.length > 0) added.push({ ...list, id: above.length > 0 ? newId() : list.id, items: below });
  return { blocks: splice(blocks, at, 1, ...added), caret: { id: middle.id, item: 0, offset: 0 } };
}

/**
 * What Backspace does at the start of a field.
 * @param {readonly Block[]} blocks
 * @param {FieldRef} field
 * @returns {Edit | null} null when there is nothing sensible to do
 */
export function joinBackward(blocks, field) {
  const at = indexOf(blocks, field.id);
  const block = /** @type {Block} */ (blocks[at]);
  if (block.type === 'list') {
    const text = block.items[field.item] ?? [];
    if (field.item === 0) return leaveList(blocks, at, block, 0, text);
    const above = block.items[field.item - 1] ?? [];
    const items = [...block.items.slice(0, field.item - 1), concat(above, text), ...block.items.slice(field.item + 1)];
    return {
      blocks: blocks.with(at, { ...block, items }),
      caret: { id: block.id, item: field.item - 1, offset: textLength(above) },
    };
  }
  if (block.type === 'heading' || (block.type === 'quote' && block.cite === '')) {
    const plain = { ...paragraph(block.text), id: block.id };
    return { blocks: blocks.with(at, plain), caret: { id: block.id, item: 0, offset: 0 } };
  }
  const previous = blocks[at - 1];
  if (block.type !== 'paragraph' || previous === undefined) return null;
  const caret = caretIn(previous, 'end');
  if (caret === null) {
    // Above is a picture or the like. An empty paragraph can go; a full one stays.
    return block.text.length === 0 && blocks.length > 1 ? removeBlock(blocks, block.id) : null;
  }
  const joined = concat(fieldText(blocks, caret), block.text);
  return { blocks: splice(blocks, at - 1, 2, withText(previous, caret.item, joined)), caret };
}

/**
 * What Delete does at the end of a field: pulls the next field up into this one.
 * @param {readonly Block[]} blocks
 * @param {FieldRef} field
 * @returns {Edit | null}
 */
export function joinForward(blocks, field) {
  const at = indexOf(blocks, field.id);
  const block = /** @type {Block} */ (blocks[at]);
  const text = fieldText(blocks, field);
  const caret = { ...field, offset: textLength(text) };
  if (block.type === 'list' && field.item < block.items.length - 1) {
    return joinBackward(blocks, { id: field.id, item: field.item + 1 });
  }
  const next = blocks[at + 1];
  if (next === undefined || (next.type === 'quote' && next.cite !== '')) return null;
  const start = caretIn(next, 'start');
  if (start === null) return null;
  const joined = withText(block, field.item, concat(text, fieldText(blocks, start)));
  if (next.type === 'list' && next.items.length > 1) {
    return { blocks: splice(blocks, at, 2, joined, { ...next, items: next.items.slice(1) }), caret };
  }
  return { blocks: splice(blocks, at, 2, joined), caret };
}

/**
 * Puts plain text in place of a selection. Each line break starts a new
 * paragraph or list item, as it would if the text had been typed.
 * @param {readonly Block[]} blocks
 * @param {FieldRef} field
 * @param {number} start
 * @param {number} end
 * @param {string} text
 * @returns {Edit}
 */
export function pasteText(blocks, field, start, end, text) {
  const lines = text
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f]/g, '')
    .split(/\n+/)
    .filter((line, _i, all) => line.trim() !== '' || all.length === 1);
  if (lines.length === 0) lines.push(''); // nothing but line breaks still replaces the selection
  /** @type {Edit & { caret: Caret }} */
  let edit = { blocks: [...blocks], caret: { ...field, offset: start } };
  let to = end;
  lines.forEach((line, i) => {
    if (i > 0) {
      const split = splitField(edit.blocks, edit.caret);
      edit = { blocks: split.blocks, caret: split.caret ?? edit.caret };
    }
    const { caret } = edit;
    const next = replaceText(fieldText(edit.blocks, caret), caret.offset, i === 0 ? to : caret.offset, line);
    edit = { blocks: setFieldText(edit.blocks, caret, next), caret: { ...caret, offset: caret.offset + line.length } };
    to = edit.caret.offset;
  });
  return edit;
}

/**
 * @param {readonly Block[]} blocks
 * @param {string | null} afterId null puts it first
 * @param {Block} block
 * @returns {Edit}
 */
export function insertBlock(blocks, afterId, block) {
  const at = afterId === null ? 0 : indexOf(blocks, afterId) + 1;
  return { blocks: splice(blocks, at, 0, block), caret: caretIn(block, 'start') };
}

/**
 * Removes a block. A page always keeps at least one place to type.
 * @param {readonly Block[]} blocks
 * @param {string} id
 * @returns {Edit}
 */
export function removeBlock(blocks, id) {
  const at = indexOf(blocks, id);
  const left = splice(blocks, at, 1);
  if (left.length === 0) left.push(paragraph([]));
  const above = left[at - 1];
  const below = left[at];
  return { blocks: left, caret: (above && caretIn(above, 'end')) ?? (below && caretIn(below, 'start')) ?? null };
}

/**
 * @param {readonly Block[]} blocks
 * @param {string} id
 * @param {-1 | 1} step
 * @returns {Block[]} the same order when the block is already at that end
 */
export function moveBlock(blocks, id, step) {
  const at = indexOf(blocks, id);
  const to = at + step;
  const other = blocks[to];
  if (other === undefined) return [...blocks];
  return blocks.with(to, /** @type {Block} */ (blocks[at])).with(at, other);
}

/**
 * @param {readonly Block[]} blocks
 * @param {string} id
 * @returns {Edit}
 */
export function duplicateBlock(blocks, id) {
  const copy = { .../** @type {Block} */ (blocks[indexOf(blocks, id)]), id: newId() };
  return { blocks: insertBlock(blocks, id, copy).blocks, caret: caretIn(copy, 'end') };
}

/**
 * Turns one kind of text block into another and keeps the words and the id.
 * @param {readonly Block[]} blocks
 * @param {string} id
 * @param {'paragraph' | 'heading' | 'quote' | 'list'} type
 * @param {Record<string, unknown>} [settings] such as a heading level
 * @returns {Edit | null} null when this block holds no text to keep
 */
export function convertBlock(blocks, id, type, settings = {}) {
  const at = indexOf(blocks, id);
  const block = /** @type {Block} */ (blocks[at]);
  if (block.type === type) return { blocks: patchBlock(blocks, id, settings), caret: caretIn(block, 'end') };
  /** @type {Span[][]} */
  let parts;
  if (block.type === 'list') parts = block.items;
  else if (isTextBlock(block)) parts = [block.text];
  else return null;
  // The name under a quote is words too, so it gets a line of its own.
  if (block.type === 'quote' && block.cite !== '') parts = [...parts, [{ text: block.cite }]];
  /** @type {Block[]} */
  const made =
    type === 'list'
      ? [/** @type {Block} */ ({ ...createBlock('list'), ...settings, items: parts })]
      : parts.map((text) => /** @type {Block} */ ({ ...createBlock(type), ...settings, text }));
  const first = /** @type {Block} */ ({ .../** @type {Block} */ (made[0]), id });
  return { blocks: splice(blocks, at, 1, first, ...made.slice(1)), caret: caretIn(first, 'end') };
}

/**
 * All the words in the blocks, with every gap reduced to one space. Used to
 * check that moving and joining never loses any.
 * @param {readonly Block[]} blocks
 */
export function allWords(blocks) {
  return blocks
    .flatMap((b) => (b.type === 'list' ? b.items.map(plainText) : isTextBlock(b) ? [plainText(b.text)] : []))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}
