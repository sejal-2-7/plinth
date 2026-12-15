/**
 * A small, strict HTML reader for tests. It accepts only tidy HTML: every tag
 * closed in order, every attribute value quoted, no stray `<`, `>` or `&`.
 */

const VOID = new Set(['br', 'hr', 'img', 'input', 'link', 'meta']);

/**
 * @param {string} html
 * @returns {{ links: string[], ids: string[], text: string }} `links` holds every `href` and `src`
 */
export function checkHtml(html) {
  /** @type {string[]} */
  const open = [];
  /** @type {string[]} */
  const links = [];
  /** @type {string[]} */
  const ids = [];
  let text = '';
  let at = 0;
  const fail = (/** @type {string} */ why) => {
    throw new Error(`${why} at …${html.slice(Math.max(0, at - 60), at + 60)}…`);
  };
  if (html.startsWith('<!doctype html>')) at = 15;
  while (at < html.length) {
    if (html[at] !== '<') {
      const next = html.indexOf('<', at);
      const part = html.slice(at, next === -1 ? undefined : next);
      if (part.includes('>')) fail('A stray ">"');
      text += decode(part, fail);
      at += part.length;
      continue;
    }
    const tag = /^<(\/?)([a-z][a-z0-9]*)((?: [a-z-]+(?:="[^"<>]*")?)*)>/.exec(html.slice(at, at + 5000));
    if (tag === null) return fail('A broken tag');
    const [whole, slash, name = '', attributes = ''] = tag;
    if (slash) {
      if (open.pop() !== name) fail(`</${name}> closes the wrong element`);
    } else {
      if (!VOID.has(name)) open.push(name);
      for (const [, key, value = ''] of attributes.matchAll(/ ([a-z-]+)(?:="([^"]*)")?/g)) {
        const plain = decode(value, fail);
        if (key === 'href' || key === 'src') links.push(plain);
        if (key === 'id') ids.push(plain);
      }
    }
    at += whole.length;
  }
  if (open.length > 0) fail(`<${open.at(-1)}> is never closed`);
  return { links, ids, text };
}

/** @type {Record<string, string>} */
const NAMES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

/**
 * @param {string} text
 * @param {(why: string) => void} fail
 */
function decode(text, fail) {
  return text.replace(/&(?:[a-z]+;|#\d+;)?/g, (entity) => {
    const plain = NAMES[entity];
    if (plain === undefined) fail(`A stray "&" (${entity})`);
    return plain ?? '';
  });
}
