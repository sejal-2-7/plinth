/**
 * The building blocks of a page. A document is a flat list of blocks.
 *
 * Every block type has one entry in `BLOCK_TYPES` that knows how to make an
 * empty one, how to check one that came from outside, and how to print one.
 */

import { escapeHtml } from './html.js';
import { cleanHref } from './links.js';
import { parseSpans, plainText, spansToHtml } from './richtext.js';
import { asArray, asId, asInteger, asObject, asText, newId, ValidationError } from './validate.js';

/** @typedef {import('./richtext.js').Span} Span */
/** @typedef {{ id: string, type: 'paragraph', text: Span[] }} ParagraphBlock */
/** @typedef {{ id: string, type: 'heading', level: number, text: Span[] }} HeadingBlock */
/** @typedef {{ id: string, type: 'list', ordered: boolean, items: Span[][] }} ListBlock */
/** @typedef {{ id: string, type: 'quote', text: Span[], cite: string }} QuoteBlock */
/** @typedef {{ id: string, type: 'image', media: string, alt: string, caption: string }} ImageBlock */
/** @typedef {{ id: string, type: 'code', code: string }} CodeBlock */
/** @typedef {{ id: string, type: 'button', label: string, href: string }} ButtonBlock */
/** @typedef {{ id: string, type: 'latest', count: number, tag: string }} LatestBlock */
/** @typedef {{ id: string, type: 'divider' }} DividerBlock */
/** @typedef {ParagraphBlock | HeadingBlock | ListBlock | QuoteBlock | ImageBlock | CodeBlock | ButtonBlock | LatestBlock | DividerBlock} Block */
/** @typedef {Block['type']} BlockType */

/**
 * What a block may ask for while it is printed.
 * @typedef {object} BlockContext
 * @property {(href: string) => string | null} resolveHref
 * @property {(id: string) => { url: string, width: number, height: number } | null} media
 * @property {(tag: string, count: number) => { title: string, url: string, date: string, summary: string }[]} latest
 * @property {(message: string) => void} warn
 */

/**
 * @template {Block} B
 * @typedef {object} BlockSpec
 * @property {string} label
 * @property {string} hint
 * @property {() => Omit<B, 'id' | 'type'>} create
 * @property {(raw: Record<string, unknown>, path: string) => Omit<B, 'id' | 'type'>} parse
 * @property {(block: B, ctx: BlockContext) => string} render
 * @property {(block: B) => string} text the words in the block, for summaries
 */

/** @type {{ [K in BlockType]: BlockSpec<Extract<Block, { type: K }>> }} */
export const BLOCK_TYPES = {
  paragraph: {
    label: 'Paragraph',
    hint: 'Ordinary text',
    create: () => ({ text: [] }),
    parse: (raw, path) => ({ text: parseSpans(raw.text, `${path}.text`) }),
    render: (b, ctx) => (b.text.length === 0 ? '' : `<p>${spansToHtml(b.text, ctx.resolveHref)}</p>`),
    text: (b) => plainText(b.text),
  },
  heading: {
    label: 'Heading',
    hint: 'A title for a section',
    create: () => ({ level: 2, text: [] }),
    parse: (raw, path) => ({
      level: asInteger(raw.level, `${path}.level`, 2, 4),
      text: parseSpans(raw.text, `${path}.text`),
    }),
    render: (b, ctx) =>
      b.text.length === 0 ? '' : `<h${b.level}>${spansToHtml(b.text, ctx.resolveHref)}</h${b.level}>`,
    text: (b) => plainText(b.text),
  },
  list: {
    label: 'List',
    hint: 'Bullets or numbers',
    create: () => ({ ordered: false, items: [[]] }),
    parse: (raw, path) => {
      if (typeof raw.ordered !== 'boolean') throw new ValidationError(`${path}.ordered`, 'must be true or false');
      const items = asArray(raw.items, `${path}.items`, 1000);
      return { ordered: raw.ordered, items: items.map((item, i) => parseSpans(item, `${path}.items[${i}]`)) };
    },
    render: (b, ctx) => {
      const items = b.items.filter((item) => item.length > 0);
      if (items.length === 0) return '';
      const tag = b.ordered ? 'ol' : 'ul';
      const lines = items.map((item) => `<li>${spansToHtml(item, ctx.resolveHref)}</li>`);
      return `<${tag}>\n${lines.join('\n')}\n</${tag}>`;
    },
    text: (b) => b.items.map(plainText).join(', '),
  },
  quote: {
    label: 'Quote',
    hint: 'Someone else’s words',
    create: () => ({ text: [], cite: '' }),
    parse: (raw, path) => ({
      text: parseSpans(raw.text, `${path}.text`),
      cite: asText(raw.cite, `${path}.cite`, { max: 200, oneLine: true }),
    }),
    render: (b, ctx) => {
      if (b.text.length === 0) return '';
      const cite = b.cite === '' ? '' : `<figcaption>${escapeHtml(b.cite)}</figcaption>`;
      return `<figure class="quote"><blockquote><p>${spansToHtml(b.text, ctx.resolveHref)}</p></blockquote>${cite}</figure>`;
    },
    text: (b) => plainText(b.text),
  },
  image: {
    label: 'Picture',
    hint: 'A picture from your library',
    create: () => ({ media: '', alt: '', caption: '' }),
    parse: (raw, path) => ({
      media: raw.media === '' ? '' : asId(raw.media, `${path}.media`),
      alt: asText(raw.alt, `${path}.alt`, { max: 500, oneLine: true }),
      caption: asText(raw.caption, `${path}.caption`, { max: 500, oneLine: true }),
    }),
    render: (b, ctx) => {
      if (b.media === '') return '';
      const media = ctx.media(b.media);
      if (media === null) {
        ctx.warn('A picture on this page is no longer in the library, so it was left out.');
        return '';
      }
      if (b.alt === '') ctx.warn('A picture on this page has no description for people who cannot see it.');
      const img =
        `<img src="${escapeHtml(media.url)}" alt="${escapeHtml(b.alt)}"` +
        ` width="${media.width}" height="${media.height}" loading="lazy" decoding="async">`;
      const caption = b.caption === '' ? '' : `<figcaption>${escapeHtml(b.caption)}</figcaption>`;
      return `<figure class="picture">${img}${caption}</figure>`;
    },
    text: (b) => b.caption,
  },
  code: {
    label: 'Code',
    hint: 'Text in a fixed-width font',
    create: () => ({ code: '' }),
    parse: (raw, path) => ({ code: asText(raw.code, `${path}.code`, { max: 100_000 }) }),
    // HTML drops one newline straight after <pre>, so one is added to protect the real first line.
    render: (b) => (b.code === '' ? '' : `<pre>\n<code>${escapeHtml(b.code)}</code></pre>`),
    text: () => '',
  },
  button: {
    label: 'Button',
    hint: 'A link that stands out',
    create: () => ({ label: '', href: '' }),
    parse: (raw, path) => {
      const label = asText(raw.label, `${path}.label`, { max: 100, oneLine: true });
      if (raw.href === '') return { label, href: '' };
      const href = typeof raw.href === 'string' ? cleanHref(raw.href) : null;
      if (href === null) throw new ValidationError(`${path}.href`, 'is not a link we can use');
      return { label, href };
    },
    render: (b, ctx) => {
      if (b.label === '' || b.href === '') return '';
      const url = ctx.resolveHref(b.href);
      return url === null ? '' : `<p class="action"><a class="button" href="${escapeHtml(url)}">${escapeHtml(b.label)}</a></p>`;
    },
    text: () => '',
  },
  latest: {
    label: 'Latest posts',
    hint: 'A list that keeps itself up to date',
    create: () => ({ count: 3, tag: '' }),
    parse: (raw, path) => ({
      count: asInteger(raw.count, `${path}.count`, 1, 50),
      tag: asText(raw.tag, `${path}.tag`, { max: 40, oneLine: true }),
    }),
    render: (b, ctx) => {
      const posts = ctx.latest(b.tag, b.count);
      if (posts.length === 0) return '';
      const items = posts.map((p) => {
        const summary = p.summary === '' ? '' : `<p>${escapeHtml(p.summary)}</p>`;
        return `<li><a href="${escapeHtml(p.url)}">${escapeHtml(p.title)}</a> <time>${escapeHtml(p.date)}</time>${summary}</li>`;
      });
      return `<ul class="latest">\n${items.join('\n')}\n</ul>`;
    },
    text: () => '',
  },
  divider: {
    label: 'Divider',
    hint: 'A line between sections',
    create: () => ({}),
    parse: () => ({}),
    render: () => '<hr>',
    text: () => '',
  },
};

/**
 * The table above pairs each type with its own spec, but TypeScript cannot
 * follow that pairing through a lookup. This is the one place that says so.
 * @param {BlockType} type
 * @returns {BlockSpec<any>}
 */
export function specOf(type) {
  return BLOCK_TYPES[type];
}

/**
 * @param {unknown} type
 * @returns {type is BlockType}
 */
export function isBlockType(type) {
  return typeof type === 'string' && Object.hasOwn(BLOCK_TYPES, type);
}

/**
 * @template {BlockType} T
 * @param {T} type
 * @returns {Extract<Block, { type: T }>}
 */
export function createBlock(type) {
  return /** @type {any} */ ({ id: newId(), type, ...specOf(type).create() });
}

/**
 * Checks a list of blocks that came from outside and drops fields we do not know.
 * @param {unknown} value
 * @param {string} path
 * @returns {Block[]}
 */
export function parseBlocks(value, path) {
  const seen = new Set();
  return asArray(value, path, 2000).map((raw, i) => {
    const at = `${path}[${i}]`;
    const obj = asObject(raw, at);
    const id = asId(obj.id, `${at}.id`);
    if (seen.has(id)) throw new ValidationError(`${at}.id`, 'is used by another block on this page');
    seen.add(id);
    const { type } = obj;
    if (!isBlockType(type)) throw new ValidationError(`${at}.type`, 'is not a block type we know');
    return /** @type {Block} */ ({ id, type, ...specOf(type).parse(obj, at) });
  });
}

/**
 * @param {readonly Block[]} blocks
 * @param {BlockContext} ctx
 */
export function renderBlocks(blocks, ctx) {
  return blocks
    .map((b) => specOf(b.type).render(b, ctx))
    .filter((html) => html !== '')
    .join('\n');
}

/**
 * The first words of a page, cut between words.
 * @param {readonly Block[]} blocks
 * @param {number} max
 */
export function summarize(blocks, max) {
  let text = '';
  for (const block of blocks) {
    if (block.type !== 'paragraph') continue;
    text = `${text} ${plainText(block.text)}`.replace(/\s+/g, ' ').trim();
    if (text.length > max) break;
  }
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > 0 ? cut.slice(0, space) : text.slice(0, max)).toWellFormed().replace(/[\s,;:.–-]+$/u, '')}…`;
}

/**
 * Every link target in the blocks, in order.
 * @param {readonly Block[]} blocks
 * @returns {string[]}
 */
export function linksIn(blocks) {
  return blocks.flatMap((b) => {
    switch (b.type) {
      case 'paragraph':
      case 'heading':
      case 'quote':
        return b.text.flatMap((s) => s.href ?? []);
      case 'list':
        return b.items.flat().flatMap((s) => s.href ?? []);
      case 'button':
        return b.href === '' ? [] : [b.href];
      default:
        return [];
    }
  });
}
