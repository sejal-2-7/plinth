import assert from 'node:assert/strict';
import test from 'node:test';
import { createBlock, parseBlocks } from '../src/core/blocks.js';
import {
  allWords, convertBlock, duplicateBlock, fieldText, insertBlock, isTextBlock, joinBackward, joinForward, moveBlock, pasteText, removeBlock, splitField,
} from '../src/core/edit.js';
import { History } from '../src/core/history.js';
import { textLength } from '../src/core/richtext.js';
import { deepFreeze, makeMaker } from '../tools/testing/random-content.js';

/** @typedef {import('../src/core/blocks.js').Block} Block */
/** @typedef {import('../src/core/edit.js').Edit} Edit */

const p = (/** @type {string} */ id, text = '') => /** @type {Block} */ ({ id, type: 'paragraph', text: text ? [{ text }] : [] });
const h2 = (/** @type {string} */ id, /** @type {string} */ text) => /** @type {Block} */ ({ id, type: 'heading', level: 2, text: [{ text }] });
const ul = (/** @type {string} */ id, /** @type {string[]} */ ...items) =>
  /** @type {Block} */ ({ id, type: 'list', ordered: false, items: items.map((t) => (t ? [{ text: t }] : [])) });

/** Blocks written as short text: `p:words`, `h:words`, `l:one|two`. @param {readonly Block[]} blocks */
const show = (blocks) =>
  blocks.map((b) =>
    b.type === 'list' ? `l:${b.items.map((i) => i.map((s) => s.text).join('')).join('|')}` : isTextBlock(b) ? `${b.type[0]}:${b.text.map((s) => s.text).join('')}` : b.type,
  );

/** @param {Edit | null} edit */
function result(edit) {
  assert.ok(edit);
  const { caret } = edit;
  const at = caret ? edit.blocks.findIndex((b) => b.id === caret.id) : -1;
  return [show(edit.blocks), caret && [at, caret.item, caret.offset]];
}

test('Enter splits paragraphs, headings and lists', () => {
  assert.deepEqual(result(splitField([p('a', 'onetwo')], { id: 'a', item: 0, offset: 3 })), [['p:one', 'p:two'], [1, 0, 0]]);
  assert.deepEqual(result(splitField([h2('a', 'one')], { id: 'a', item: 0, offset: 3 })), [['h:one', 'p:'], [1, 0, 0]]);
  assert.deepEqual(result(splitField([h2('a', 'onetwo')], { id: 'a', item: 0, offset: 3 })), [['h:one', 'h:two'], [1, 0, 0]]);
  assert.deepEqual(result(splitField([h2('a', 'one')], { id: 'a', item: 0, offset: 0 })), [['p:', 'h:one'], [1, 0, 0]]);
  assert.deepEqual(result(splitField([ul('a', 'onetwo')], { id: 'a', item: 0, offset: 3 })), [['l:one|two'], [0, 1, 0]]);
});

test('Enter on an empty list item leaves the list', () => {
  assert.deepEqual(result(splitField([ul('a', 'one', '')], { id: 'a', item: 1, offset: 0 })), [['l:one', 'p:'], [1, 0, 0]]);
  assert.deepEqual(result(splitField([ul('a', 'one', '', 'two')], { id: 'a', item: 1, offset: 0 })), [['l:one', 'p:', 'l:two'], [1, 0, 0]]);
  assert.deepEqual(result(splitField([ul('a', '')], { id: 'a', item: 0, offset: 0 })), [['p:'], [0, 0, 0]]);
});

test('Backspace at the start joins with what is above', () => {
  assert.deepEqual(result(joinBackward([p('a', 'one'), p('b', 'two')], { id: 'b', item: 0 })), [['p:onetwo'], [0, 0, 3]]);
  assert.deepEqual(result(joinBackward([ul('a', 'one', 'two'), p('b', 'x')], { id: 'b', item: 0 })), [['l:one|twox'], [0, 1, 3]]);
  assert.deepEqual(result(joinBackward([ul('a', 'one', 'two')], { id: 'a', item: 1 })), [['l:onetwo'], [0, 0, 3]]);
  assert.deepEqual(result(joinBackward([ul('a', 'one', 'two')], { id: 'a', item: 0 })), [['p:one', 'l:two'], [0, 0, 0]]);
  assert.deepEqual(result(joinBackward([h2('a', 'one')], { id: 'a', item: 0 })), [['p:one'], [0, 0, 0]]);
  assert.equal(joinBackward([p('a', 'one')], { id: 'a', item: 0 }), null);
});

test('Backspace below a picture removes only an empty paragraph', () => {
  /** @type {Block} */
  const line = { id: 'x', type: 'divider' };
  assert.equal(joinBackward([line, p('a', 'one')], { id: 'a', item: 0 }), null);
  assert.deepEqual(result(joinBackward([p('z', 'up'), line, p('a')], { id: 'a', item: 0 })), [['p:up', 'divider'], null]);
});

test('Delete at the end pulls the next field up', () => {
  assert.deepEqual(result(joinForward([p('a', 'one'), p('b', 'two')], { id: 'a', item: 0 })), [['p:onetwo'], [0, 0, 3]]);
  assert.deepEqual(result(joinForward([p('a', 'one'), ul('b', 'two', 'three')], { id: 'a', item: 0 })), [['p:onetwo', 'l:three'], [0, 0, 3]]);
  assert.equal(joinForward([p('a', 'one')], { id: 'a', item: 0 }), null);
});

test('a quote with a name is never joined in a way that loses the name', () => {
  /** @type {Block} */
  const quote = { id: 'q', type: 'quote', text: [{ text: 'hi' }], cite: 'Noor' };
  assert.equal(joinBackward([p('a', 'one'), quote], { id: 'q', item: 0 }), null);
  assert.equal(joinForward([p('a', 'one'), quote], { id: 'a', item: 0 }), null);
  assert.deepEqual(show(convertBlock([quote], 'q', 'paragraph')?.blocks ?? []), ['p:hi', 'p:Noor']);
});

test('pasted lines become paragraphs or list items', () => {
  assert.deepEqual(result(pasteText([p('a', 'startend')], { id: 'a', item: 0 }, 5, 5, 'A\r\n\r\nB\nC')), [['p:startA', 'p:B', 'p:Cend'], [2, 0, 1]]);
  assert.deepEqual(result(pasteText([ul('a', 'xy')], { id: 'a', item: 0 }, 1, 1, '1\n2')), [['l:x1|2y'], [0, 1, 1]]);
  assert.deepEqual(result(pasteText([p('a', 'abc')], { id: 'a', item: 0 }, 1, 2, 'Z')), [['p:aZc'], [0, 0, 2]]);
  assert.deepEqual(result(pasteText([p('a', 'abc')], { id: 'a', item: 0 }, 1, 2, '\n')), [['p:ac'], [0, 0, 1]]);
});

test('converting keeps every word', () => {
  assert.deepEqual(show(convertBlock([ul('a', 'one', 'two')], 'a', 'heading', { level: 3 })?.blocks ?? []), ['h:one', 'h:two']);
  assert.deepEqual(show(convertBlock([p('a', 'one')], 'a', 'list', { ordered: true })?.blocks ?? []), ['l:one']);
  assert.equal(convertBlock([{ id: 'a', type: 'divider' }], 'a', 'paragraph'), null);
});

test('removing the last block leaves a place to type', () => {
  assert.deepEqual(show(removeBlock([{ id: 'a', type: 'divider' }], 'a').blocks), ['p:']);
});

test('random editing never loses words, breaks a block or changes its input', () => {
  for (let seed = 1; seed <= 1500; seed++) {
    const make = makeMaker(seed);
    let blocks = deepFreeze(Array.from({ length: 1 + make.below(6) }, () => make.block()));
    for (let step = 0; step < 12; step++) {
      const label = `seed ${seed}, step ${step}`;
      const block = make.pick(blocks);
      const item = block.type === 'list' ? make.below(block.items.length) : 0;
      const field = { id: block.id, item };
      const hasText = block.type === 'list' || isTextBlock(block);
      const offset = make.below(textLength(fieldText(blocks, field)) + 1);
      const squash = (/** @type {readonly Block[]} */ list) => allWords(list).replaceAll(' ', '');
      const words = squash(blocks);
      /** @type {Edit | null} */
      let edit = null;
      let keepsOrder = true;
      switch (make.below(7)) {
        case 0:
          if (hasText) edit = splitField(blocks, { ...field, offset });
          break;
        case 1:
          if (hasText) edit = joinBackward(blocks, field);
          break;
        case 2:
          if (hasText) edit = joinForward(blocks, field);
          break;
        case 3:
          edit = { blocks: moveBlock(blocks, block.id, make.chance(0.5) ? 1 : -1), caret: null };
          keepsOrder = false;
          break;
        case 4:
          edit = insertBlock(blocks, make.chance(0.2) ? null : block.id, createBlock('paragraph'));
          break;
        case 5:
          if (block.type !== 'quote' || block.cite === '') edit = convertBlock(blocks, block.id, make.pick(['paragraph', 'heading', 'quote', 'list']));
          break;
        default: {
          const copy = duplicateBlock(blocks, block.id);
          edit = removeBlock(copy.blocks, block.id);
        }
      }
      if (edit === null) continue;
      blocks = deepFreeze(edit.blocks);
      assert.deepEqual(parseBlocks(blocks, 'b'), blocks, label);
      const after = squash(blocks);
      if (keepsOrder) assert.equal(after, words, label);
      else assert.equal(after.split('').sort().join(''), words.split('').sort().join(''), label);
      if (edit.caret) assert.ok(edit.caret.offset <= textLength(fieldText(blocks, edit.caret)), label);
    }
  }
});

test('undo and redo, with typing joined into one step', () => {
  let time = 0;
  const past = new History('', { pause: 100, now: () => time });
  past.push('a', 'typing');
  time += 50;
  past.push('ab', 'typing');
  time += 200;
  past.push('abc', 'typing');
  past.push('abc!');
  assert.equal(past.undo(), 'abc');
  assert.equal(past.undo(), 'ab');
  assert.equal(past.undo(), '');
  assert.equal(past.undo(), '');
  assert.equal(past.redo(), 'ab');
  past.push('abX', 'typing');
  assert.equal(past.canRedo, false);
  assert.equal(past.undo(), 'ab');
});

test('undo keeps a limited number of steps', () => {
  const past = new History(0, { limit: 3 });
  for (let i = 1; i <= 10; i++) past.push(i);
  while (past.canUndo) past.undo();
  assert.equal(past.current, 8);
});
