/** Random documents and sites for the property tests. */

import { createBlock } from '../../src/core/blocks.js';
import { normalize } from '../../src/core/richtext.js';
import { DEFAULT_SETTINGS } from '../../src/core/settings.js';
import { makeRandom } from '../../src/samples/generate.js';

/** @typedef {import('../../src/core/blocks.js').Block} Block */
/** @typedef {import('../../src/core/richtext.js').Span} Span */
/** @typedef {import('../../src/core/entry.js').Entry} Entry */

const PIECES = ['oil', ' ', 'chain & cog', '<b>', '"quoted"', "it's", '\n', 'é', 'नमस्ते', '🚲', '&amp;', '</p>', '{{ site.title }}', 'x'];

/** @param {number} seed */
export function makeMaker(seed) {
  const random = makeRandom(seed);
  const below = (/** @type {number} */ n) => Math.floor(random() * n);
  /** @template T @param {readonly T[]} list @returns {T} */
  const pick = (list) => /** @type {T} */ (list[below(list.length)]);
  const chance = (/** @type {number} */ p) => random() < p;

  /**
   * @param {readonly string[]} hrefs
   * @returns {Span[]}
   */
  function spans(hrefs) {
    return normalize(
      Array.from({ length: below(5) }, () => {
        /** @type {Span} */
        const span = { text: Array.from({ length: 1 + below(3) }, () => pick(PIECES)).join('') };
        if (chance(0.3)) span.bold = true;
        if (chance(0.3)) span.italic = true;
        if (chance(0.15)) span.code = true;
        if (chance(0.25)) span.href = pick(hrefs);
        return span;
      }),
    );
  }

  /**
   * @param {{ hrefs?: readonly string[], media?: readonly string[], tags?: readonly string[] }} [from]
   * @returns {Block}
   */
  function block({ hrefs = ['https://example.com/?a=1&b=2', '#top', 'mailto:hi@example.com'], media = [''], tags = [''] } = {}) {
    switch (below(10)) {
      case 0:
        return { ...createBlock('heading'), level: 2 + below(3), text: spans(hrefs) };
      case 1:
      case 2:
        return { ...createBlock('list'), ordered: chance(0.5), items: Array.from({ length: 1 + below(4) }, () => spans(hrefs)) };
      case 3:
        return { ...createBlock('quote'), text: spans(hrefs), cite: chance(0.5) ? 'Someone & "co" <x>' : '' };
      case 4:
        return { ...createBlock('image'), media: pick(media), alt: 'A "picture" & more', caption: chance(0.5) ? 'See <here>' : '' };
      case 5:
        return { ...createBlock('code'), code: '\nif (a < b && b > c) {}\n' };
      case 6:
        return { ...createBlock('button'), label: 'Go & see', href: pick(hrefs) };
      case 7:
        return chance(0.5) ? createBlock('divider') : { ...createBlock('latest'), count: 1 + below(5), tag: pick(tags) };
      default:
        return { ...createBlock('paragraph'), text: spans(hrefs) };
    }
  }

  /** @returns {import('../../src/site/plan.js').Snapshot} */
  function site() {
    const count = 1 + below(25);
    const ids = Array.from({ length: count }, (_, i) => `e${i}`);
    const hrefs = [...ids.map((id) => `entry:${id}`), 'entry:gone', 'https://example.com/a?b=1&c=2', '/blog/'];
    const tags = ['Wheels', 'wheels', 'Night Ride', 'night-ride', 'Çà & là', 'पहिया'];
    const media = Array.from({ length: below(4) }, (_, i) => ({
      id: `m${i}`, file: `m${i}-picture.png`, name: 'picture.png', type: 'image/png', width: 4, height: 3, bytes: 1, createdAt: '',
    }));
    /** @type {Entry[]} */
    const entries = ids.map((id, i) => ({
      id,
      type: chance(0.3) ? 'page' : 'post',
      title: pick(['Wheels & <spokes>', 'पहिया', 'Plain', '"Hi"']),
      slug: pick([`a-${i}`, `पहिया-${i}`]),
      status: chance(0.75) ? 'published' : 'draft',
      date: `2026-0${1 + below(9)}-1${below(10)}`,
      summary: chance(0.3) ? 'Short & <sweet>' : '',
      tags: [...new Set([pick(tags), pick(tags)])],
      blocks: Array.from({ length: below(6) }, () => block({ hrefs, media: ['', 'gone', ...media.map((m) => m.id)], tags: ['', ...tags, 'none'] })),
      version: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
    }));
    return {
      settings: {
        ...DEFAULT_SETTINGS,
        title: 'Spokes & "more"',
        baseUrl: pick(['https://example.com', 'https://example.com/club/site']),
        home: chance(0.5) ? pick(ids) : '',
        menu: ids.filter(() => chance(0.2)),
        postsPerPage: 1 + below(6),
      },
      entries,
      media,
      readMedia: async () => new Uint8Array([1]),
    };
  }

  return { random, below, pick, chance, spans, block, site };
}

/**
 * Makes a value and everything in it impossible to change, so that a function
 * which edits its input fails loudly.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}
