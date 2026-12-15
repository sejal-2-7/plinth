/** "The Spoke Shed": a made-up community bike workshop, used as the sample site. */

import { createBlock } from '../core/blocks.js';
import { normalize } from '../core/richtext.js';
import { PICTURES } from './draw.js';

/** @typedef {import('../core/blocks.js').Block} Block */
/** @typedef {import('../core/richtext.js').Span} Span */

/**
 * Short notation for writing samples: `*italic*`, `**bold**`, `` `code` `` and `[words](link)`.
 * @param {string} text
 * @returns {Span[]}
 */
function t(text) {
  /** @type {Span[]} */
  const spans = [];
  for (const m of text.matchAll(/\*\*(.+?)\*\*|\*(.+?)\*|`(.+?)`|\[(.+?)\]\((.+?)\)|([^*`[]+|.)/g)) {
    if (m[1]) spans.push({ text: m[1], bold: true });
    else if (m[2]) spans.push({ text: m[2], italic: true });
    else if (m[3]) spans.push({ text: m[3], code: true });
    else if (m[4]) spans.push({ text: m[4], href: /** @type {string} */ (m[5]) });
    else spans.push({ text: /** @type {string} */ (m[6]) });
  }
  return normalize(spans);
}

/**
 * @template {import('../core/blocks.js').BlockType} T
 * @param {T} type
 * @param {Partial<Extract<Block, { type: T }>>} fields
 * @returns {Extract<Block, { type: T }>}
 */
const make = (type, fields) => ({ ...createBlock(type), ...fields });

const p = (/** @type {string} */ text) => make('paragraph', { text: t(text) });
const h = (/** @type {string} */ text, level = 2) => make('heading', { text: t(text), level });
const ul = (/** @type {string[]} */ ...items) => make('list', { items: items.map(t) });
const ol = (/** @type {string[]} */ ...items) => make('list', { ordered: true, items: items.map(t) });
const quote = (/** @type {string} */ text, /** @type {string} */ cite) => make('quote', { text: t(text), cite });
const button = (/** @type {string} */ label, /** @type {string} */ href) => make('button', { label, href });

/**
 * @param {import('../store/site-store.js').SiteStore} store an empty store
 */
export async function seedSpokeShed(store) {
  /** @type {Record<string, string>} */
  const media = {};
  for (const [name, draw] of Object.entries(PICTURES)) media[name] = (await store.addMedia(`${name}.png`, draw())).id;
  const picture = (/** @type {string} */ name, /** @type {string} */ alt, caption = '') =>
    make('image', { media: /** @type {string} */ (media[name]), alt, caption });

  /** @type {Record<string, { title: string, date: string, slug?: string, status?: 'draft', type?: 'page', tags?: string[], summary?: string, blocks: Block[] }>} */
  const entries = {
    home: {
      type: 'page',
      title: 'Fix your own bike, with someone to ask',
      slug: 'home',
      date: '2026-09-01',
      summary: 'A shared workshop with the right tools on the wall and a volunteer who has made your mistake before.',
      blocks: [
        picture('bike-in-the-shed', 'A blue bicycle standing in front of a yellow wall'),
        p('The Spoke Shed is a shared workshop. The tools are on the wall, the stands are free to use, and there is always a volunteer nearby who has **already made your mistake once**.'),
        button('See opening hours', 'entry:visit'),
        h('From the workbench'),
        make('latest', { count: 3 }),
      ],
    },
    visit: {
      type: 'page',
      title: 'Visit',
      date: '2026-09-01',
      blocks: [
        p('You do not need to book. Come in, pick a free stand, and write your name on the board.'),
        h('When we are open'),
        ul('**Tuesday** 17:00 to 20:30', '**Thursday** 17:00 to 20:30, beginners first', '**Saturday** 10:00 to 15:00'),
        h('What to bring'),
        p('Your bike, and old clothes. If you know which part you need, bring it. If you do not, we will work it out together. [Tools are here already](entry:tools).'),
        h('What it costs'),
        p('Using the shed is free. If you can, put something in the tin for oil and cables.'),
      ],
    },
    tools: {
      type: 'page',
      title: 'Tools we lend',
      slug: 'tools',
      date: '2026-09-03',
      blocks: [
        picture('spanner-wall', 'Five spanners hanging in order of size on a dark wall', 'Every tool has an outline on the wall. If you can see an outline, something is missing.'),
        p('Everything on the wall can be used in the shed. These can also go home with you for a week:'),
        ul('Track pump', 'Set of hex keys, 2 to 8 mm', 'Chain breaker', 'Cone spanners, 13 to 17 mm', 'Puncture kit (keep this one)'),
        quote('Put it back where its shadow is.', 'The sign by the door'),
      ],
    },
    'true-wheel': {
      title: 'How to straighten a wobbly wheel',
      date: '2026-12-08',
      tags: ['Wheels', 'How to'],
      blocks: [
        p('A wheel that rubs the brake once per turn is out of true. It looks like a job for a shop. It is mostly a job for patience.'),
        picture('wheel-in-the-stand', 'A bicycle wheel held in a blue truing stand', 'The stand is by the window, where the light is best.'),
        h('Before you start'),
        p('Spin the wheel and watch the gap beside the rim. Mark the spot where it moves closest with a bit of chalk.'),
        h('Make it straight'),
        ol(
          'Find the spokes next to the chalk mark.',
          'If the rim leans **left**, tighten the spokes that go to the **right** side of the hub by a quarter turn.',
          'Spin, look, and do it again. Never more than a quarter turn at a time.',
          'Stop when the wobble is under a millimetre. Nobody can feel less than that.',
        ),
        p('If a spoke will not turn, do not force it. A drop of oil and ten minutes will usually do it. Cone spanners and spoke keys are on [the tool wall](entry:tools).'),
      ],
    },
    'chain-wear': {
      title: 'When is a chain worn out?',
      date: '2026-11-24',
      tags: ['Chains', 'How to'],
      blocks: [
        picture('chain-links', 'A bicycle chain, drawn large'),
        p('Chains do not stretch. The pins inside wear down, and each link gets a hair longer. Once a chain is **0.75% longer** than new it starts to eat the sprockets, and those cost four times as much.'),
        h('Measure it with a ruler'),
        p('Twelve full links of a new chain are 12 inches from pin to pin, which is 304.8 mm. Put the ruler on one pin and read the other end:'),
        ul('Up to 306 mm: fine', 'About 307 mm: buy a chain this month', '308 mm or more: check the sprockets as well'),
        make('code', { code: 'wear (%) = (measured - 304.8) / 304.8 * 100\n\n307.1 mm  ->  0.75 %' }),
        p('Or ask for the little drop-in gauge. It does the sum for you.'),
      ],
    },
    'winter-hours': {
      title: 'Heaters are in, and so is soup',
      date: '2026-11-15',
      tags: ['News'],
      blocks: [
        p('Two heaters arrived this week, so the shed stays open on Thursdays all winter. The kettle has been joined by a soup pot.'),
        p('Opening hours are the same as before. They are on the [Visit](entry:visit) page.'),
      ],
    },
    'brake-squeal': {
      title: 'Four reasons brakes squeal',
      date: '2026-10-30',
      tags: ['Brakes', 'How to'],
      summary: 'In the order you should check them, starting with the free ones.',
      blocks: [
        p('Work down this list and stop when the noise does.'),
        ol('**Dirt.** Wipe the rim with a clean rag and a little alcohol.', '**Glaze.** Rub the pads with sandpaper until they are dull.', '**Angle.** The front of the pad should touch first, by the thickness of a card.', '**Age.** If the grooves are gone, so is the pad.'),
        make('divider', {}),
        p('Still loud? Bring it in on a Saturday. Some bikes are just like that, but most are not.'),
      ],
    },
    'first-hundred': {
      title: 'One hundred bikes back on the road',
      date: '2026-10-11',
      tags: ['News'],
      blocks: [
        p('On Saturday a green folding bike rolled out of the door, and somebody looked at the board and counted. It was number one hundred.'),
        quote('I came in for a puncture and left knowing what a bottom bracket is.', 'Visitor number 61'),
        p('Thank you to everyone who has swept a floor, sorted a box of bolts or [lent us a hand](entry:visit).'),
      ],
    },
    'puncture-basics': {
      title: 'Fix a puncture without swearing',
      date: '2026-09-20',
      tags: ['Wheels', 'How to'],
      blocks: [
        p('The patch is the easy part. Most second punctures happen because the first cause is still in the tyre.'),
        ol('Take the tube out and pump it up. Listen for the hole.', 'Hold the tube beside the tyre and find the same spot. **Feel inside for glass.**', 'Roughen the rubber, spread the glue thin, and wait until it is dry to the touch.', 'Press the patch on hard for a full minute.'),
        p('The wait is the step everyone skips. Set a timer.'),
      ],
    },
    'wheel-evening': {
      title: 'Wheel-building evening in February',
      date: '2026-12-12',
      status: 'draft',
      tags: ['News', 'Wheels'],
      blocks: [p('Date to be agreed. Eight places, all parts included. Ask Noor about the rims before this goes out.')],
    },
  };

  for (const [id, entry] of Object.entries(entries)) {
    await store.createEntry({ type: 'post', status: 'published', tags: [], summary: '', ...entry }, id);
  }
  await store.updateSettings({
    title: 'The Spoke Shed',
    tagline: 'A shared bike workshop, run by volunteers',
    baseUrl: 'https://spoke-shed.example',
    theme: 'workshop',
    home: 'home',
    menu: ['visit', 'tools'],
    postsPerPage: 5,
  });
}
