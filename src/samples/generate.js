/** Makes a large site with a fixed seed, for measuring speed. */

import { createBlock } from '../core/blocks.js';
import { DEFAULT_SETTINGS } from '../core/settings.js';

/** @typedef {import('../core/blocks.js').Block} Block */
/** @typedef {import('../core/entry.js').Entry} Entry */

const WORDS =
  'axle bearing brake cable chain cog crank fork frame gear grease hub lever link nut oil pad patch pedal pin pump ratchet rim saddle spoke sprocket stand tube tyre valve washer wheel'.split(' ');

/**
 * Random numbers that are the same on every run.
 * @param {number} seed
 */
export function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = state;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {number} posts
 * @param {number} [seed]
 * @returns {import('../site/plan.js').Snapshot}
 */
export function generateSite(posts, seed = 1) {
  const random = makeRandom(seed);
  const below = (/** @type {number} */ n) => Math.floor(random() * n);
  const words = (/** @type {number} */ n) => Array.from({ length: n }, () => WORDS[below(WORDS.length)]).join(' ');
  /** @type {Entry[]} */
  const entries = [];
  for (let i = 0; i < posts; i++) {
    /** @type {Block[]} */
    const blocks = [];
    for (let b = 0; b < 8; b++) {
      const text = [{ text: `${words(30)} ` }, { text: words(3), bold: /** @type {const} */ (true) }, { text: ` ${words(12)}.` }];
      if (i > 0 && b % 4 === 0) text.push({ text: ` ${words(2)}`, ...{ href: `entry:p${below(i)}` } });
      blocks.push(b % 4 === 2 ? { ...createBlock('heading'), text: [{ text: words(4) }] } : { ...createBlock('paragraph'), text });
    }
    const title = words(5);
    entries.push({
      id: `p${i}`,
      type: 'post',
      title: title.charAt(0).toUpperCase() + title.slice(1),
      slug: `${title.replaceAll(' ', '-')}-${i}`.slice(-60).replace(/^-/, ''),
      status: 'published',
      date: new Date(Date.UTC(2020, 0, 1 + Math.floor(i / 3))).toISOString().slice(0, 10),
      summary: '',
      tags: [...new Set([words(1), words(1)])],
      blocks,
      version: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
  }
  return {
    settings: { ...DEFAULT_SETTINGS, title: 'Big site' },
    entries,
    media: [],
    readMedia: () => Promise.reject(new Error('This site has no pictures.')),
  };
}
