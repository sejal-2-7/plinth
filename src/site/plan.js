/**
 * Decides which files make up the site. `planSite` is a pure function of the
 * content: it lists every address, and each one knows how to print itself.
 *
 * Publishing prints all of them. The preview prints only the one being looked
 * at. Nothing else in the project builds an address.
 */

import { linksIn, renderBlocks, summarize } from '../core/blocks.js';
import { formatDate } from '../core/dates.js';
import { slugify } from '../core/entry.js';
import { escapeXml, SafeHtml } from '../core/html.js';
import { entryIdOf } from '../core/links.js';

/** @typedef {import('../core/entry.js').Entry} Entry */
/** @typedef {import('../core/settings.js').Settings} Settings */
/** @typedef {import('./theme.js').Theme} Theme */
/** @typedef {{ id: string, file: string, name: string, type: string, width: number, height: number, bytes: number, createdAt: string }} Media */

/**
 * Everything the site is made from, at one moment.
 * @typedef {object} Snapshot
 * @property {Settings} settings
 * @property {Entry[]} entries
 * @property {Media[]} media
 * @property {(media: Media) => Promise<Uint8Array>} readMedia
 */
/**
 * @typedef {object} Route
 * @property {string} path the address inside the site, not yet percent-encoded, such as `/blog/hello/`
 * @property {string} file where it is written, such as `blog/hello/index.html`
 * @property {string} type
 * @property {() => string | Uint8Array | Promise<Uint8Array>} render
 */
/** @typedef {{ path: string, message: string }} Warning */
/**
 * @typedef {object} SitePlan
 * @property {Route[]} routes
 * @property {Map<string, string>} pathOf entry id to address
 * @property {() => Warning[]} warnings complete once every route has been rendered
 */

/** @type {Record<string, string>} */
export const CONTENT_TYPES = {
  css: 'text/css; charset=utf-8',
  gif: 'image/gif',
  html: 'text/html; charset=utf-8',
  ico: 'image/x-icon',
  jpg: 'image/jpeg',
  js: 'text/javascript; charset=utf-8',
  png: 'image/png',
  svg: 'image/svg+xml',
  txt: 'text/plain; charset=utf-8',
  webp: 'image/webp',
  woff2: 'font/woff2',
  xml: 'application/xml; charset=utf-8',
};

/** @param {string} file */
export function contentType(file) {
  return CONTENT_TYPES[file.slice(file.lastIndexOf('.') + 1)] ?? 'application/octet-stream';
}

/**
 * Newest first. The id settles ties so that the order never depends on luck.
 * @param {Entry} a
 * @param {Entry} b
 */
function newestFirst(a, b) {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  return a.id < b.id ? -1 : 1;
}

/**
 * @param {Snapshot} snapshot
 * @param {Theme} theme
 * @param {{ includeDrafts?: boolean, base?: string }} [options] `base` is put in
 *   front of every address; by default it is the folder in the site's own address
 * @returns {SitePlan}
 */
export function planSite(snapshot, theme, options = {}) {
  const { settings } = snapshot;
  const origin = new URL(settings.baseUrl).origin;
  const base = options.base ?? new URL(settings.baseUrl).pathname.replace(/\/$/, '');
  const entries = snapshot.entries.filter((e) => options.includeDrafts || e.status === 'published');
  const posts = entries.filter((e) => e.type === 'post').sort(newestFirst);
  const mediaById = new Map(snapshot.media.map((m) => [m.id, m]));
  const home = entries.find((e) => e.id === settings.home && e.type === 'page');

  /** @type {Map<string, string>} */
  const pathOf = new Map();
  for (const e of entries) {
    pathOf.set(e.id, e === home ? '/' : e.type === 'post' ? `/blog/${e.slug}/` : `/${e.slug}/`);
  }

  /** @type {Map<string, { slug: string, name: string, posts: Entry[] }>} */
  const tags = new Map();
  for (const post of posts) {
    for (const name of post.tags) {
      const slug = slugify(name);
      const tag = tags.get(slug);
      if (tag) tag.posts.push(post);
      else tags.set(slug, { slug, name, posts: [post] });
    }
  }

  /** @param {string} path */
  const url = (path) => base + encodeURI(path);
  /** @param {Entry} e */
  const titleOf = (e) => e.title || 'Untitled';
  /** @param {Entry} e */
  const summaryOf = (e) => e.summary || summarize(e.blocks, 180);

  /** @type {Map<string, Set<string>>} */
  const warnings = new Map();
  /**
   * @param {string} path
   * @param {string} message
   */
  function warn(path, message) {
    const list = warnings.get(path) ?? new Set();
    warnings.set(path, list.add(message));
  }

  /** @type {Route[]} */
  const routes = [];
  /**
   * @param {string} path
   * @param {Route['render']} render
   */
  function add(path, render) {
    const file = path.endsWith('/') ? `${path.slice(1)}index.html` : path.slice(1);
    routes.push({ path, file, type: contentType(file), render });
  }

  const menu = settings.menu.flatMap((id) => {
    const entry = entries.find((e) => e.id === id);
    return entry ? [{ label: titleOf(entry), path: /** @type {string} */ (pathOf.get(id)) }] : [];
  });

  /**
   * The values every template can use.
   * @param {string} path
   * @param {string} title
   * @param {string} description
   */
  function common(path, title, description) {
    return {
      site: {
        title: settings.title,
        tagline: settings.tagline,
        url: url('/'),
        blog: url('/blog/'),
        feed: url('/feed.xml'),
        menu: menu.map((m) => ({ label: m.label, url: url(m.path), current: m.path === path })),
      },
      page: {
        title,
        full_title: title === settings.title ? title : `${title} – ${settings.title}`,
        description,
        address: origin + url(path),
        is_home: path === '/',
      },
      assets: `${base}/assets`,
    };
  }

  /** @param {Entry} e */
  function card(e) {
    return {
      title: titleOf(e),
      url: url(/** @type {string} */ (pathOf.get(e.id))),
      date: e.date,
      summary: summaryOf(e),
      tags: e.tags.map((name) => {
        const tag = /** @type {{ slug: string, name: string }} */ (tags.get(slugify(name)));
        return { name: tag.name, url: url(`/tags/${tag.slug}/`) };
      }),
    };
  }

  /**
   * @param {Entry} e
   * @param {string} path
   */
  function body(e, path) {
    return new SafeHtml(
      renderBlocks(e.blocks, {
        resolveHref(href) {
          const id = entryIdOf(href);
          if (id !== null) {
            const target = pathOf.get(id);
            if (target !== undefined) return url(target);
            warn(path, 'A link points to a page that is not published, so it was printed as plain text.');
            return null;
          }
          if (!href.startsWith('/')) return href;
          const target = pathnameOf(href);
          if (!addresses.has(target) && !addresses.has(`${target}/`)) warn(path, `There is nothing at ${href}, but this page links to it.`);
          return base + href;
        },
        media(id) {
          const media = mediaById.get(id);
          return media ? { url: url(`/media/${media.file}`), width: media.width, height: media.height } : null;
        },
        latest(tag, count) {
          const list = tag === '' ? posts : (tags.get(slugify(tag))?.posts ?? []);
          return list
            .filter((p) => p.id !== e.id)
            .slice(0, count)
            .map((p) => ({ ...card(p), date: formatDate(p.date) }));
        },
        warn: (message) => warn(path, message),
      }),
    );
  }

  for (const entry of entries) {
    const path = /** @type {string} */ (pathOf.get(entry.id));
    if (entry.type === 'page') {
      add(path, () =>
        theme.templates.render('page', {
          ...common(path, titleOf(entry), summaryOf(entry)),
          body: body(entry, path),
        }),
      );
    } else {
      const at = posts.indexOf(entry);
      add(path, () =>
        theme.templates.render('post', {
          ...common(path, titleOf(entry), summaryOf(entry)),
          post: card(entry),
          body: body(entry, path),
          newer: at > 0 ? card(/** @type {Entry} */ (posts[at - 1])) : null,
          older: at < posts.length - 1 ? card(/** @type {Entry} */ (posts[at + 1])) : null,
        }),
      );
    }
  }

  /**
   * A list of posts over as many pages as it needs.
   * @param {string} root
   * @param {string} title
   * @param {Entry[]} list
   */
  function addList(root, title, list) {
    const size = settings.postsPerPage;
    const count = Math.max(1, Math.ceil(list.length / size));
    const pathFor = (/** @type {number} */ n) => (n === 1 ? root : `${root}page/${n}/`);
    for (let n = 1; n <= count; n++) {
      add(pathFor(n), () =>
        theme.templates.render('list', {
          ...common(pathFor(n), title, settings.tagline),
          posts: list.slice((n - 1) * size, n * size).map(card),
          number: n,
          count,
          newer: n > 1 ? url(pathFor(n - 1)) : '',
          older: n < count ? url(pathFor(n + 1)) : '',
        }),
      );
    }
  }
  addList('/blog/', 'Blog', posts);
  for (const tag of tags.values()) addList(`/tags/${tag.slug}/`, tag.name, tag.posts);
  if (!home) {
    const first = /** @type {Route} */ (routes.find((r) => r.path === '/blog/'));
    add('/', first.render);
    if (settings.home !== '') warn('/', 'The home page is still a draft, so the list of posts is shown instead.');
  }

  add('/404.html', () =>
    theme.templates.render('not-found', { ...common('/404.html', 'Page not found', ''), latest: posts.slice(0, 3).map(card) }),
  );

  const pages = routes.filter((r) => r.file.endsWith('index.html')).map((r) => r.path);
  add('/sitemap.xml', () => {
    const lines = [...pages].sort().map((p) => `  <url><loc>${escapeXml(origin + url(p))}</loc></url>`);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${lines.join('\n')}\n</urlset>\n`;
  });
  add('/feed.xml', () => {
    const items = posts.slice(0, 20).map((p) => {
      const link = escapeXml(origin + url(/** @type {string} */ (pathOf.get(p.id))));
      return [
        '  <item>',
        `    <title>${escapeXml(titleOf(p))}</title>`,
        `    <link>${link}</link>`,
        `    <guid isPermaLink="false">${p.id}</guid>`,
        `    <pubDate>${new Date(`${p.date}T00:00:00Z`).toUTCString()}</pubDate>`,
        `    <description>${escapeXml(summaryOf(p))}</description>`,
        '  </item>',
      ].join('\n');
    });
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<rss version="2.0">',
      '<channel>',
      `  <title>${escapeXml(settings.title)}</title>`,
      `  <link>${escapeXml(origin + url('/'))}</link>`,
      `  <description>${escapeXml(settings.tagline)}</description>`,
      ...items,
      '</channel>',
      '</rss>',
      '',
    ].join('\n');
  });
  add('/robots.txt', () => `User-agent: *\nAllow: /\nSitemap: ${origin + url('/sitemap.xml')}\n`);

  for (const [file, contents] of theme.assets) add(`/assets/${file}`, () => contents);
  for (const id of usedMedia(entries)) {
    const media = mediaById.get(id);
    if (media) add(`/media/${media.file}`, () => snapshot.readMedia(media));
  }

  const addresses = new Set(routes.map((r) => r.path));
  return {
    routes,
    pathOf,
    warnings: () =>
      [...warnings]
        .flatMap(([path, messages]) => [...messages].map((message) => ({ path, message })))
        .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
  };
}

/**
 * The path part of a link, decoded, or the link itself if it cannot be decoded.
 * @param {string} href
 */
function pathnameOf(href) {
  const path = href.replace(/[?#].*$/, '');
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

/**
 * Ids of the pictures that the entries show.
 * @param {readonly Entry[]} entries
 */
export function usedMedia(entries) {
  const ids = new Set();
  for (const e of entries) for (const b of e.blocks) if (b.type === 'image' && b.media !== '') ids.add(b.media);
  return /** @type {Set<string>} */ (ids);
}

/**
 * Ids of the entries that this one links to.
 * @param {Entry} entry
 */
export function linkedEntries(entry) {
  return new Set(linksIn(entry.blocks).flatMap((href) => entryIdOf(href) ?? []));
}
