/** The page editor. All changes to the document go through `change`. */

import { BLOCK_TYPES, createBlock, isBlockType } from '../core/blocks.js';
import {
  caretIn, convertBlock, duplicateBlock, fieldText, insertBlock, isTextBlock, joinBackward, joinForward,
  moveBlock, pasteText, patchBlock, removeBlock, setFieldText, splitField,
} from '../core/edit.js';
import { slugify } from '../core/entry.js';
import { History } from '../core/history.js';
import { concat, hasMark, linkAt, MARKS, replaceText, setLink, slice, textLength, toggleMark } from '../core/richtext.js';
import { api, ApiError } from './api.js';
import { drawBlock } from './block-view.js';
import { ask, attempt, field, h, notify, openMenu } from './dom.js';
import { chooseLink, describeLink } from './link-dialog.js';
import { choosePicture } from './media-view.js';
import { readRange, readSelection, readSpans, writeSelection } from './rich-field.js';

/** @typedef {import('./app.js').App} App */
/** @typedef {import('./app.js').View} View */
/** @typedef {import('../core/blocks.js').Block} Block */
/** @typedef {import('../core/blocks.js').BlockType} BlockType */
/** @typedef {import('../core/edit.js').Caret} Caret */
/** @typedef {import('../core/edit.js').Edit} Edit */
/** @typedef {import('../core/richtext.js').Mark} Mark */
/** @typedef {{ el: HTMLElement, id: string, item: number, start: number, end: number }} Selected */

/** @type {{ value: string, label: string, type: 'paragraph' | 'heading' | 'quote' | 'list', settings?: Record<string, unknown> }[]} */
const TEXT_STYLES = [
  { value: 'paragraph', label: 'Paragraph', type: 'paragraph' },
  { value: 'heading2', label: 'Large heading', type: 'heading', settings: { level: 2 } },
  { value: 'heading3', label: 'Medium heading', type: 'heading', settings: { level: 3 } },
  { value: 'heading4', label: 'Small heading', type: 'heading', settings: { level: 4 } },
  { value: 'list', label: 'Bulleted list', type: 'list', settings: { ordered: false } },
  { value: 'list1', label: 'Numbered list', type: 'list', settings: { ordered: true } },
  { value: 'quote', label: 'Quote', type: 'quote' },
];

/** @param {Block} b */
function styleOf(b) {
  if (b.type === 'heading') return `heading${b.level}`;
  if (b.type === 'list') return b.ordered ? 'list1' : 'list';
  return b.type;
}

/**
 * @param {App} app
 * @param {string} id
 * @returns {Promise<View>}
 */
export async function editorView(app, id) {
  const [loaded, entries, pictures] = await Promise.all([api.entry(id), api.entries(), api.media()]);
  let saved = loaded;
  const media = new Map(pictures.map((m) => [m.id, m]));
  const kind = saved.type;
  const startBlocks = saved.blocks.length > 0 ? saved.blocks : [createBlock('paragraph')];
  let savedBlocks = startBlocks;
  /** @type {History<Edit>} */
  const past = new History({ blocks: startBlocks, caret: null });
  const blocks = () => past.current.blocks;
  // A page that was never named gets its address from its title until it is saved once.
  let slugFollowsTitle = saved.title === '' && /^untitled(-\d+)?$/.test(saved.slug);

  // ---- The document ----

  const canvas = h('div', { class: 'canvas' });
  /** @type {Map<string, { block: Block, el: HTMLElement }>} */
  const drawn = new Map();

  /**
   * Records a change and redraws what it touched.
   * @param {Edit | null} edit
   * @param {{ key?: string, redraw?: boolean }} [options] `key` joins typing into one undo step
   */
  function change(edit, { key, redraw = true } = {}) {
    if (edit === null) return;
    past.push(edit, key);
    if (redraw) draw(edit.caret);
    touched();
  }

  /**
   * Blocks that did not change keep their element, and with it any focus in it.
   * @param {Caret | null} [caret]
   */
  function draw(caret = null) {
    const list = blocks();
    const ids = new Set(list.map((b) => b.id));
    for (const [oldId, { el }] of drawn) {
      if (ids.has(oldId)) continue;
      el.remove();
      drawn.delete(oldId);
    }
    list.forEach((block, i) => {
      const old = drawn.get(block.id);
      let el = old?.el;
      if (old?.block !== block || el === undefined) {
        el = drawBlock(block, actions);
        old?.el.replaceWith(el);
        drawn.set(block.id, { block, el });
      }
      if (canvas.children[i] !== el) canvas.insertBefore(el, canvas.children[i] ?? null);
    });
    if (caret) placeCaret(caret, caret.offset);
    drawToolbar();
  }

  /**
   * @param {{ id: string, item: number }} at
   * @param {number} start
   * @param {number} [end]
   */
  function placeCaret(at, start, end = start) {
    const el = fieldElement(at);
    if (el === null) return;
    writeSelection(el, start, end);
    el.scrollIntoView({ block: 'nearest' });
  }

  /** @param {{ id: string, item: number }} at */
  const fieldElement = (at) => /** @type {HTMLElement | null} */ (canvas.querySelector(`[data-id="${at.id}"] [data-item="${at.item}"]`));

  /** @param {EventTarget | Node | null | undefined} target */
  function fieldAt(target) {
    const node = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
    const el = /** @type {HTMLElement | null} */ (node?.closest('[data-item]') ?? null);
    const blockId = el?.closest('[data-id]')?.getAttribute('data-id');
    return el && blockId && canvas.contains(el) ? { el, id: blockId, item: Number(el.dataset.item) } : null;
  }

  /** @returns {Selected | null} */
  function selected() {
    const at = fieldAt(document.activeElement);
    const range = at && readSelection(at.el);
    if (!at || !range) return null;
    const max = textLength(fieldText(blocks(), at));
    return { ...at, start: Math.min(range.start, max), end: Math.min(range.end, max) };
  }

  /** @type {import('./block-view.js').BlockActions} */
  const actions = {
    describeLink: (href) => describeLink(href, entries),
    picture: (mediaId) => media.get(mediaId),
    patch(blockId, changes) {
      const next = patchBlock(blocks(), blockId, changes);
      change({ blocks: next, caret: null }, { key: `${blockId} ${Object.keys(changes)}`, redraw: false });
      keepElement(blockId);
    },
    choosePicture: (blockId) =>
      attempt(async () => {
        const picked = await choosePicture();
        if (picked === null) return;
        media.set(picked.id, picked);
        change({ blocks: patchBlock(blocks(), blockId, { media: picked.id }), caret: null });
      }),
    chooseLink: async (blockId, href) => {
      const answer = await chooseLink(href, entries);
      if (answer) change({ blocks: patchBlock(blocks(), blockId, { href: answer.href ?? '' }), caret: null });
    },
    move(blockId, step) {
      const focus = document.activeElement;
      const selection = selected();
      change({ blocks: moveBlock(blocks(), blockId, step), caret: null });
      if (selection) placeCaret(selection, selection.start, selection.end);
      else if (focus instanceof HTMLElement) focus.focus();
    },
    add: (blockId, anchor) => blockMenu(anchor, (type) => insert(blockId, type)),
    more(blockId, anchor) {
      openMenu(
        anchor,
        [
          { label: 'Duplicate', run: () => change(duplicateBlock(blocks(), blockId)) },
          { label: 'Delete', run: () => change(removeBlock(blocks(), blockId)) },
        ],
        { label: 'Block', onclose: () => anchor.focus() },
      );
    },
  };

  /** The element already shows this change, so note that it is up to date. */
  function keepElement(/** @type {string} */ blockId) {
    const view = drawn.get(blockId);
    const block = blocks().find((b) => b.id === blockId);
    if (view && block) view.block = block;
  }

  /**
   * @param {HTMLElement} anchor
   * @param {(type: BlockType) => void} run
   * @param {() => void} [onclose]
   */
  function blockMenu(anchor, run, onclose = () => anchor.focus()) {
    const items = Object.entries(BLOCK_TYPES).flatMap(([type, spec]) =>
      isBlockType(type) ? [{ label: spec.label, hint: spec.hint, run: () => run(type) }] : [],
    );
    openMenu(anchor, items, { label: 'Add a block', onclose });
  }

  /**
   * @param {string} afterId
   * @param {BlockType} type
   */
  function insert(afterId, type) {
    const block = createBlock(type);
    change(insertBlock(blocks(), afterId, block));
    focusFirst(block);
  }

  /** Puts the cursor in a block that has boxes instead of rich text. */
  function focusFirst(/** @type {Block} */ block) {
    if (caretIn(block, 'start') === null) {
      /** @type {HTMLElement | null} */ (drawn.get(block.id)?.el.querySelector('.content :is(input, textarea, button)') ?? null)?.focus();
    }
  }

  // ---- Typing ----

  /** Marks switched on with nothing selected, waiting for the next letter. @type {{ at: Selected, marks: Mark[] } | null} */
  let pending = null;

  canvas.addEventListener('input', (e) => {
    const at = fieldAt(e.target);
    if (!at) return;
    const text = readSpans(at.el);
    if (text.length === 0) at.el.replaceChildren();
    const range = readSelection(at.el);
    const caret = { id: at.id, item: at.item, offset: Math.min(range?.end ?? 0, textLength(text)) };
    change({ blocks: setFieldText(blocks(), at, text), caret }, { key: `typing ${at.id} ${at.item}`, redraw: false });
    keepElement(at.id);
    const block = blocks().find((b) => b.id === at.id);
    const onlySlash = text.length === 1 && text[0]?.text === '/';
    if (block?.type === 'paragraph' && onlySlash && /** @type {InputEvent} */ (e).data === '/') slashMenu(block, at.el);
  });

  /**
   * @param {Block} block
   * @param {HTMLElement} el
   */
  function slashMenu(block, el) {
    const run = (/** @type {BlockType} */ type) => {
      const made = createBlock(type);
      const index = blocks().findIndex((b) => b.id === block.id);
      if (index === -1) return;
      change({ blocks: blocks().with(index, made), caret: caretIn(made, 'start') });
      focusFirst(made);
    };
    blockMenu(el, run, () => placeCaret({ id: block.id, item: 0 }, 1));
  }

  canvas.addEventListener('beforeinput', (e) => {
    const at = selected();
    if (!at || !fieldAt(e.target)) return;
    const text = fieldText(blocks(), at);
    const collapsed = at.start === at.end;
    const caret = { id: at.id, item: at.item, offset: at.start };
    /** Text with the selection taken out, for commands that replace it. */
    const cleared = () => setFieldText(blocks(), at, concat(slice(text, 0, at.start), slice(text, at.end)));

    switch (e.inputType) {
      case 'insertParagraph':
        e.preventDefault();
        return change(splitField(cleared(), caret));
      case 'insertLineBreak': {
        e.preventDefault();
        const next = concat(slice(text, 0, at.start), [{ text: '\n' }], slice(text, at.end));
        return change({ blocks: setFieldText(blocks(), at, next), caret: { ...caret, offset: at.start + 1 } });
      }
      case 'insertText': {
        // Plain typing is left to the browser, which keeps it fast and spell-checked.
        if (e.data === null || (pending === null && collapsed)) return undefined;
        e.preventDefault();
        const typed = pending
          ? concat(slice(text, 0, at.start), [{ text: e.data, ...Object.fromEntries(pending.marks.map((m) => [m, /** @type {const} */ (true)])) }], slice(text, at.end))
          : replaceText(text, at.start, at.end, e.data);
        pending = null;
        return change({ blocks: setFieldText(blocks(), at, typed), caret: { ...caret, offset: at.start + e.data.length } });
      }
      case 'deleteContentBackward':
      case 'deleteWordBackward':
      case 'deleteSoftLineBackward':
      case 'deleteHardLineBackward':
      case 'deleteContentForward':
      case 'deleteWordForward':
      case 'deleteSoftLineForward':
      case 'deleteHardLineForward':
      case 'deleteContent':
      case 'deleteByCut': {
        e.preventDefault();
        if (collapsed && e.inputType.endsWith('Backward') && at.start === 0) return change(joinBackward(blocks(), at));
        if (collapsed && e.inputType.endsWith('Forward') && at.start === textLength(text)) return change(joinForward(blocks(), at));
        // The browser knows where a word or an emoji ends. It only does not get to
        // do the deleting, because it leaves styling of its own behind.
        const range = collapsed ? readRange(at.el, e.getTargetRanges()[0]) : at;
        if (!range || range.start === range.end) return undefined;
        return change(
          { blocks: setFieldText(blocks(), at, replaceText(text, range.start, range.end, '')), caret: { ...caret, offset: range.start } },
          { key: `deleting ${at.id} ${at.item}` },
        );
      }
      case 'formatBold':
        e.preventDefault();
        return mark('bold');
      case 'formatItalic':
        e.preventDefault();
        return mark('italic');
      case 'historyUndo':
        e.preventDefault();
        return undo();
      case 'historyRedo':
        e.preventDefault();
        return redo();
      default:
        if (e.inputType.startsWith('format') || e.inputType === 'insertFromDrop') e.preventDefault();
        return undefined;
    }
  });

  canvas.addEventListener('paste', (e) => {
    const at = selected();
    if (!at || !fieldAt(e.target)) return;
    e.preventDefault();
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (text !== '') change(pasteText(blocks(), at, at.start, at.end, text));
  });

  canvas.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && !e.altKey && key === 'z') {
      e.preventDefault();
      return e.shiftKey ? redo() : undo();
    }
    if (e.ctrlKey && !e.altKey && key === 'y') {
      e.preventDefault();
      return redo();
    }
    const blockId = /** @type {Element} */ (e.target).closest('[data-id]')?.getAttribute('data-id');
    if (blockId && e.altKey && !mod && (key === 'arrowup' || key === 'arrowdown')) {
      e.preventDefault();
      return actions.move(blockId, key === 'arrowup' ? -1 : 1);
    }
    const at = selected();
    if (!at) return undefined;
    if (mod && !e.altKey && !e.shiftKey && key === 'k') {
      e.preventDefault();
      return void link();
    }
    if (mod && !e.altKey && !e.shiftKey && key === 'e') {
      e.preventDefault();
      return mark('code');
    }
    if (!mod && !e.altKey && !e.shiftKey && at.start === at.end && key.startsWith('arrow')) stepOut(e, at);
    return undefined;
  });

  /**
   * Arrow keys walk from one field to the next. Each field is its own editable
   * area, so the browser would stop at the edge.
   * @param {KeyboardEvent} e
   * @param {Selected} at
   */
  function stepOut(e, at) {
    const length = textLength(fieldText(blocks(), at));
    const back = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
    if (e.key === 'ArrowLeft' ? at.start > 0 : e.key === 'ArrowRight' ? at.start < length : !onEdgeLine(at.el, back)) return;
    const all = /** @type {HTMLElement[]} */ ([...canvas.querySelectorAll('[data-item]')]);
    const next = fieldAt(all[all.indexOf(at.el) + (back ? -1 : 1)]);
    if (!next) return;
    e.preventDefault();
    placeCaret(next, back ? textLength(fieldText(blocks(), next)) : 0);
  }

  /**
   * @param {HTMLElement} el
   * @param {boolean} first
   */
  function onEdgeLine(el, first) {
    const range = getSelection()?.getRangeAt(0);
    const rect = range?.getClientRects()[0];
    if (!rect) return true; // an empty field has only one line
    const box = el.getBoundingClientRect();
    return first ? rect.top - box.top < rect.height : box.bottom - rect.bottom < rect.height;
  }

  // ---- Toolbar ----

  function undo() {
    past.undo();
    draw(past.current.caret);
    touched();
  }
  function redo() {
    past.redo();
    draw(past.current.caret);
    touched();
  }

  /** @param {Mark} name */
  function mark(name) {
    const at = selected();
    if (!at) return;
    const text = fieldText(blocks(), at);
    if (at.start === at.end) {
      const now = pending?.marks ?? MARKS.filter((m) => at.start > 0 && hasMark(text, at.start - 1, at.start, m));
      pending = { at, marks: now.includes(name) ? now.filter((m) => m !== name) : [...now, name] };
      return drawToolbar();
    }
    change({ blocks: setFieldText(blocks(), at, toggleMark(text, at.start, at.end, name)), caret: null });
    placeCaret(at, at.start, at.end);
    return undefined;
  }

  async function link() {
    const at = selected();
    if (!at) return;
    const text = fieldText(blocks(), at);
    const existing = linkAt(text, at.start);
    const range = at.start === at.end ? existing : at;
    if (!range) return notify('Select the words that should become a link first.');
    const answer = await chooseLink(existing?.href ?? '', entries);
    if (answer) change({ blocks: setFieldText(blocks(), at, setLink(text, range.start, range.end, answer.href)), caret: null });
    placeCaret(at, range.start, range.end);
    return undefined;
  }

  const styleSelect = h(
    'select',
    {
      'aria-label': 'Kind of text',
      onchange: () => {
        const style = TEXT_STYLES.find((s) => s.value === styleSelect.value);
        if (style && lastField) change(convertBlock(blocks(), lastField.id, style.type, style.settings));
      },
    },
    TEXT_STYLES.map((s) => h('option', { value: s.value }, s.label)),
  );
  /** The field that was used last. The style menu takes the focus, so it needs this. @type {{ id: string, item: number } | null} */
  let lastField = null;

  /**
   * @param {string} text
   * @param {string} label
   * @param {() => void} run
   * @param {string} [name]
   */
  const toolButton = (text, label, run, name = '') =>
    h('button', { type: 'button', class: `tool ${name}`, title: label, 'aria-label': label, onmousedown: (/** @type {Event} */ e) => e.preventDefault(), onclick: run }, text);
  const markButtons = {
    bold: toolButton('B', 'Bold (Ctrl+B)', () => mark('bold'), 'is-bold'),
    italic: toolButton('I', 'Italic (Ctrl+I)', () => mark('italic'), 'is-italic'),
    code: toolButton('<>', 'Code (Ctrl+E)', () => mark('code')),
  };
  const linkButton = toolButton('Link', 'Link (Ctrl+K)', () => void link());
  const undoButton = toolButton('Undo', 'Undo (Ctrl+Z)', undo);
  const redoButton = toolButton('Redo', 'Redo (Ctrl+Shift+Z)', redo);
  const state = h('span', { class: 'save-state', role: 'status' });
  const saveButton = h('button', { type: 'button', class: 'main', onclick: () => attempt(save) }, 'Save');
  const previewButton = h('button', { type: 'button', 'aria-pressed': 'false', onclick: togglePreview }, 'Preview');

  function drawToolbar() {
    const at = selected();
    if (at) lastField = at;
    const block = lastField && blocks().find((b) => b.id === lastField?.id);
    const hasText = Boolean(block && (isTextBlock(block) || block.type === 'list'));
    styleSelect.disabled = !hasText;
    if (block && hasText) styleSelect.value = styleOf(block);
    const text = at ? fieldText(blocks(), at) : [];
    for (const name of MARKS) {
      const on = pending
        ? pending.marks.includes(name)
        : at !== null && (at.start === at.end ? at.start > 0 && hasMark(text, at.start - 1, at.start, name) : hasMark(text, at.start, at.end, name));
      markButtons[name].setAttribute('aria-pressed', String(on));
      markButtons[name].disabled = at === null;
    }
    linkButton.disabled = at === null;
    linkButton.setAttribute('aria-pressed', String(at !== null && linkAt(text, at.start) !== null));
    undoButton.disabled = !past.canUndo;
    redoButton.disabled = !past.canRedo;
  }

  const onSelection = () => {
    if (pending) {
      const at = selected();
      if (at?.el !== pending.at.el || at.start !== pending.at.start || at.end !== pending.at.end) pending = null;
    }
    drawToolbar();
  };
  document.addEventListener('selectionchange', onSelection);

  // ---- Details ----

  const title = h('textarea', {
    class: 'title',
    rows: 1,
    'aria-label': 'Title',
    placeholder: kind === 'post' ? 'Title of this post' : 'Title of this page',
    maxlength: 200,
    oninput: () => {
      title.value = title.value.replace(/\n/g, ' ');
      fitTitle();
      if (slugFollowsTitle) slug.value = freeSlug(slugify(title.value) || 'untitled');
      touched();
    },
    onkeydown: (/** @type {KeyboardEvent} */ e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      const first = blocks()[0];
      const caret = first && caretIn(first, 'start');
      if (caret) placeCaret(caret, 0);
    },
  });
  title.value = saved.title;
  function fitTitle() {
    title.style.height = 'auto';
    title.style.height = `${title.scrollHeight}px`;
  }

  /** @param {string} wanted */
  function freeSlug(wanted) {
    const taken = new Set(entries.filter((e) => e.type === kind && e.id !== id).map((e) => e.slug));
    let name = wanted;
    for (let n = 2; taken.has(name); n++) name = `${wanted}-${n}`;
    return name;
  }

  const status = h('input', { type: 'checkbox', checked: saved.status === 'published', onchange: touched });
  const slug = h('input', { value: saved.slug, spellcheck: 'false', oninput: () => ((slugFollowsTitle = false), touched()) });
  const date = h('input', { type: 'date', value: saved.date, oninput: touched });
  const tags = h('input', { value: saved.tags.join(', '), oninput: touched });
  const summary = h('textarea', { rows: 3, maxlength: 400, oninput: touched });
  summary.value = saved.summary;

  const details = h(
    'aside',
    { class: 'details', 'aria-label': 'Details' },
    h('label', { class: 'check' }, status, h('span', {}, 'Show on the site', h('small', {}, 'Goes live the next time you publish'))),
    field('Address', slug, kind === 'post' ? 'The last part, after /blog/' : 'The last part, after the site name'),
    kind === 'post' ? field('Date', date) : null,
    kind === 'post' ? field('Tags', tags, 'Separate them with commas') : null,
    field('Summary', summary, 'For lists and search results. Left empty, the first words are used.'),
    h('button', { type: 'button', class: 'plain danger', onclick: remove }, `Delete this ${kind}`),
  );

  /** @returns {import('../core/entry.js').Entry} */
  function read() {
    return {
      ...saved,
      title: title.value,
      slug: slug.value.trim(),
      status: status.checked ? 'published' : 'draft',
      date: date.value || saved.date,
      tags: tags.value.split(',').map((t) => t.trim()).filter((t) => t !== ''),
      summary: summary.value,
      blocks: blocks(),
    };
  }

  const detailsOf = (/** @type {import('../core/entry.js').Entry} */ e) =>
    JSON.stringify([e.title, e.slug, e.status, e.date, e.tags, e.summary]);
  let savedDetails = detailsOf(read());
  const isDirty = () => blocks() !== savedBlocks || detailsOf(read()) !== savedDetails;

  function touched() {
    const dirty = isDirty();
    state.textContent = dirty ? 'Not saved' : 'Saved';
    state.classList.toggle('waiting', dirty);
    schedulePreview();
  }

  /** @type {Promise<void>} */
  let saving = Promise.resolve();
  /** Saves wait for each other, because each must name the version the one before it made. */
  function save() {
    saving = saving.catch(() => {}).then(() => (isDirty() ? saveNow() : undefined));
    return saving;
  }
  async function saveNow() {
    const entry = read();
    const sent = { blocks: entry.blocks, details: detailsOf(entry) };
    try {
      saved = await api.saveEntry(entry);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      const answer = await ask('There is a newer version', error.message, [
        { label: 'Reload and lose my changes', value: 'reload', kind: 'danger' },
        { label: 'Keep editing', value: 'stay', kind: 'main' },
      ]);
      if (answer === 'reload') {
        savedBlocks = blocks();
        savedDetails = detailsOf(read());
        location.reload();
      }
      throw new Error('Not saved: there is a newer version of this page.');
    }
    // The person may have typed while the save was on its way, so compare with what was sent.
    savedBlocks = sent.blocks;
    savedDetails = sent.details;
    slugFollowsTitle = false;
    touched();
    app.changed();
  }

  async function remove() {
    const answer = await ask(`Delete this ${kind}?`, 'It leaves the site the next time you publish. A copy stays in the trash folder inside your data folder.', [
      { label: `Delete ${kind}`, value: 'yes', kind: 'danger' },
      { label: 'Keep it', value: 'no' },
    ]);
    if (answer !== 'yes') return;
    await attempt(async () => {
      await api.deleteEntry(id);
      savedBlocks = blocks();
      savedDetails = detailsOf(read());
      app.changed();
      location.hash = kind === 'post' ? '#/posts' : '#/pages';
    });
  }

  // ---- Preview ----

  const frame = h('iframe', { title: 'Preview', sandbox: 'allow-same-origin' });
  const preview = h('section', { class: 'preview', 'aria-label': 'Preview', hidden: true }, frame);
  /** @type {number | undefined} */
  let previewTimer;
  let previewRun = 0;

  function togglePreview() {
    preview.hidden = !preview.hidden;
    details.hidden = !preview.hidden;
    previewButton.setAttribute('aria-pressed', String(!preview.hidden));
    el.classList.toggle('with-preview', !preview.hidden);
    fitTitle();
    if (!preview.hidden) void attempt(refreshPreview);
  }

  function schedulePreview() {
    clearTimeout(previewTimer);
    if (!preview.hidden) previewTimer = window.setTimeout(() => void attempt(refreshPreview), 350);
  }

  async function refreshPreview() {
    const run = ++previewRun;
    const { url } = await api.preview(read());
    if (run !== previewRun) return; // a newer refresh is on its way
    const inner = /** @type {Window} */ (frame.contentWindow);
    const same = inner.location.pathname === url;
    const scroll = same ? inner.scrollY : 0;
    frame.addEventListener('load', () => frame.contentWindow?.scrollTo(0, scroll), { once: true });
    if (same) inner.location.reload();
    else inner.location.replace(url);
  }

  // ---- Putting it together ----

  canvas.addEventListener('click', (e) => {
    // A click on a link while editing selects it, so that it can be changed.
    const a = /** @type {Element} */ (e.target).closest('a[data-href]');
    if (a) e.preventDefault();
  });
  const el = h(
    'div',
    { class: 'editor', 'data-section': kind === 'post' ? 'posts' : 'pages' },
    h(
      'div',
      { class: 'toolbar', role: 'toolbar', 'aria-label': 'Text' },
      styleSelect,
      ...Object.values(markButtons), linkButton, undoButton, redoButton,
      h('span', { class: 'gap' }),
      state, previewButton, saveButton,
    ),
    h(
      'div',
      { class: 'paper' },
      title,
      canvas,
      h('button', { type: 'button', class: 'plain add-last', onclick: (/** @type {Event} */ e) => addLast(/** @type {HTMLElement} */ (e.currentTarget)) }, 'Add a block'),
    ),
    details,
    preview,
  );
  /** @param {HTMLElement} anchor */
  function addLast(anchor) {
    blockMenu(anchor, (type) => insert(/** @type {Block} */ (blocks()[blocks().length - 1]).id, type));
  }

  draw();
  touched();
  const resize = new ResizeObserver(fitTitle);
  resize.observe(el);
  if (saved.title === '') setTimeout(() => title.focus());

  return {
    el,
    title: saved.title || 'Untitled',
    isDirty,
    save,
    destroy() {
      document.removeEventListener('selectionchange', onSelection);
      clearTimeout(previewTimer);
      resize.disconnect();
      document.querySelector('.menu')?.dispatchEvent(new Event('close'));
      api.dropPreview(id).catch(() => {});
    },
  };
}

