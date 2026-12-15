/** Draws one block in the editor. It reports what happened and changes nothing itself. */

import { BLOCK_TYPES } from '../core/blocks.js';
import { isTextBlock } from '../core/edit.js';
import { h } from './dom.js';
import { thumbnail } from './media-view.js';
import { writeSpans } from './rich-field.js';

/** @typedef {import('../core/blocks.js').Block} Block */
/** @typedef {import('../core/richtext.js').Span} Span */
/**
 * @typedef {object} BlockActions
 * @property {(href: string) => string} describeLink
 * @property {(id: string) => import('../site/plan.js').Media | undefined} picture
 * @property {(id: string, changes: Record<string, unknown>) => void} patch
 * @property {(id: string) => void} choosePicture
 * @property {(id: string, href: string) => void} chooseLink
 * @property {(id: string, step: -1 | 1) => void} move
 * @property {(id: string, anchor: HTMLElement) => void} add
 * @property {(id: string, anchor: HTMLElement) => void} more
 */

/**
 * @param {Block} block
 * @param {BlockActions} actions
 * @returns {HTMLElement}
 */
export function drawBlock(block, actions) {
  const { id } = block;
  const name = BLOCK_TYPES[block.type].label.toLowerCase();
  /**
   * @param {string} text
   * @param {string} label
   * @param {(e: Event) => void} onclick
   */
  const tool = (text, label, onclick) => h('button', { type: 'button', title: label, 'aria-label': `${label} (${name})`, onclick }, text);
  const anchor = (/** @type {Event} */ e) => /** @type {HTMLElement} */ (e.currentTarget);
  return h(
    'div',
    { class: `block block-${block.type}`, 'data-id': id },
    h(
      'div',
      { class: 'tools' },
      tool('+', 'Add a block below', (e) => actions.add(id, anchor(e))),
      tool('↑', 'Move up', () => actions.move(id, -1)),
      tool('↓', 'Move down', () => actions.move(id, 1)),
      tool('⋯', 'More', (e) => actions.more(id, anchor(e))),
    ),
    h('div', { class: 'content' }, drawContent(block, actions)),
  );
}

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {string} label
 * @param {number} item
 * @param {readonly Span[]} spans
 * @param {BlockActions} actions
 */
function richField(tag, label, item, spans, actions) {
  const el = h(tag, { contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': label, 'data-item': item });
  writeSpans(el, spans, actions.describeLink);
  return el;
}

/**
 * @param {Block} block
 * @param {BlockActions} actions
 * @returns {Node[]}
 */
function drawContent(block, actions) {
  const { id } = block;
  /**
   * @param {string} key
   * @param {string} value
   * @param {string} label
   */
  const line = (key, value, label) => {
    const input = h('input', { value, placeholder: label, 'aria-label': key === 'alt' ? 'Description' : key === 'caption' ? 'Caption' : label, oninput: () => actions.patch(id, { [key]: input.value }) });
    return input;
  };
  if (isTextBlock(block)) {
    if (block.type === 'paragraph') {
      const el = richField('p', 'Paragraph', 0, block.text, actions);
      el.dataset.hint = 'Write, or type / to add something else';
      return [el];
    }
    if (block.type === 'heading') {
      const el = richField(/** @type {'h2'} */ (`h${block.level}`), 'Heading', 0, block.text, actions);
      el.dataset.hint = 'Heading';
      return [el];
    }
    const text = richField('p', 'Quote', 0, block.text, actions);
    text.dataset.hint = 'What they said';
    return [h('blockquote', {}, text, line('cite', block.cite, 'Who said it'))];
  }
  switch (block.type) {
    case 'list':
      return [h(block.ordered ? 'ol' : 'ul', {}, block.items.map((item, i) => richField('li', `List item ${i + 1}`, i, item, actions)))];
    case 'image': {
      const media = actions.picture(block.media);
      const choose = h('button', { type: 'button', onclick: () => actions.choosePicture(id) }, media ? 'Change picture' : 'Choose a picture');
      if (!media) {
        const gone = block.media === '' ? null : h('p', {}, 'This picture is no longer in the library.');
        return [h('div', { class: 'no-picture' }, gone, choose)];
      }
      return [
        h(
          'figure',
          {},
          thumbnail(media),
          h('label', {}, h('span', {}, 'Caption'), line('caption', block.caption, 'Shown under the picture')),
          h('label', {}, h('span', {}, 'Description'), line('alt', block.alt, 'For people who cannot see the picture')),
          choose,
        ),
      ];
    }
    case 'code': {
      const area = h('textarea', {
        'aria-label': 'Code',
        spellcheck: 'false',
        rows: block.code.split('\n').length,
        oninput: () => {
          area.rows = area.value.split('\n').length;
          actions.patch(id, { code: area.value });
        },
      });
      area.value = block.code;
      return [area];
    }
    case 'button': {
      const target = h(
        'button',
        { type: 'button', class: 'plain', onclick: () => actions.chooseLink(id, block.href) },
        block.href === '' ? 'Choose where it goes' : `Goes to: ${actions.describeLink(block.href)}`,
      );
      return [h('div', { class: 'button-block' }, line('label', block.label, 'Words on the button'), target)];
    }
    case 'latest': {
      const count = h('input', {
        type: 'number',
        min: 1,
        max: 50,
        value: block.count,
        'aria-label': 'How many posts',
        oninput: () => {
          const n = Number(count.value);
          if (Number.isInteger(n) && n >= 1 && n <= 50) actions.patch(id, { count: n });
        },
      });
      return [h('div', { class: 'latest-block' }, 'The latest ', count, ' posts tagged ', line('tag', block.tag, 'any tag'))];
    }
    case 'divider':
      return [h('hr')];
  }
}
