# Plinth

A content management system with a block editor. You write pages out of blocks, see them in the site's real design while you type, and publish plain HTML files that any web server can send without doing any work.

![The Plinth editor with a live preview beside it](docs/editor.png)

## Why

WordPress sites can be slow, because the server builds pages while visitors wait. And parts of its editing are not friendly to use: there are still places where you cannot simply pick something up and drop it where you want it.

Plinth works on both from the other end. Pages are built once, when you press Publish, so there is nothing left to be slow. And the editor is its own small program, made so that moving things around can become the easiest part of it.

That raises a harder question, and it is the heart of the [roadmap](ROADMAP.md): when one word changes on a site of thousands of pages, which files have to be made again? Today the answer is "all of them". The next step is a build engine that knows, gives exactly the same bytes as a full build, and can be stopped at any moment without breaking the site.

## Try it

You need Node 20.15 or newer. Nothing else is used while it runs.

```sh
npm install       # only TypeScript, for checking types
npm run seed      # a made-up bike workshop, with pages, posts and pictures
npm start
```

Then open <http://127.0.0.1:4330/> for the editor. The published site is at <http://127.0.0.1:4331/> after your first Publish.

Both servers listen only on your own computer. There is no login, so do not put the editor on a public address. What you publish is the `site/` folder: copy that to any host.

## What works today

**Writing**
- Nine blocks: paragraph, heading, list, quote, picture, code, button, divider, and a list of the latest posts that keeps itself up to date.
- Type `/` to add a block. Enter splits, Backspace joins, arrow keys walk from block to block.
- Bold, italic, code and links, with undo and redo for everything.
- Links to your own pages follow the page when its address changes.
- A live preview in the real theme, before you save.
- Saving over a newer version from another tab is refused, not silently done.

**Publishing**
- Pages, posts, tags, lists over several pages, a menu, an RSS feed, a sitemap and a "not found" page.
- The new site is built beside the old one and swapped in when it is complete, so a mistake never leaves half a site.
- A report of links that lead nowhere and pictures without a description.

**Themes**
- Two themes, and a small template language for writing more. Every value is escaped, and mistakes name the file, line and column.

| Keys | |
| --- | --- |
| `/` | add a block, in an empty paragraph |
| Ctrl+B, Ctrl+I, Ctrl+E, Ctrl+K | bold, italic, code, link |
| Alt+↑, Alt+↓ | move the block |
| Ctrl+Z, Ctrl+Shift+Z | undo, redo |
| Ctrl+S | save |

## How it fits together

```
src/core/       the document: blocks, rich text, editing, undo. No browser, no files.
                The server and the editor run the same modules.
src/template/   the theme language: parser, renderer, filters
src/site/       plan.js decides every address on the site; publish.js writes them
src/store/      content as JSON files in data/, written so a crash cannot leave half a file
src/server/     the editor's API and preview, and a plain server for the published site
src/admin/      the editor in the browser, without a framework
themes/         workshop, almanac
```

Three decisions shape the rest:

1. **Rich text is never HTML.** It is a list of text pieces with marks on them. HTML is made once, at the end, so there is nothing to clean up and no way for a pasted script to get in.
2. **The site is a pure function of the content.** `planSite(content, theme)` returns every address with a function that prints it. Publishing prints all of them, the preview prints one.
3. **Editing is a set of pure functions.** The browser does the typing, and after every change the document is read back and checked.

The code is plain JavaScript. Types are written in comments and checked by TypeScript in strict mode, so there is no build step.

### Writing a theme

A theme is a folder with `theme.json`, `templates/` and `assets/`. It needs four templates: `page`, `post`, `list` and `not-found`.

```html
{% layout "base" %}
{% for post in posts %}
<h2><a href="{{ post.url }}">{{ post.title }}</a></h2>
<time>{{ post.date | date }}</time>
{% else %}
<p>Nothing here yet.</p>
{% end %}
```

There are `if`, `elsif`, `else`, `for`, `include` and `layout`, the operators `and`, `or`, `not`, `==` and `!=`, and the filters `date`, `default`, `length` and `limit`.

## Tests

```sh
npm run check          # types, then all tests
npm run test:browser   # the real editor in a real browser (needs Playwright)
npm run bench          # how long publishing takes
```

The tests lean on random input checked against something simpler:

- Every rich text operation is compared with doing the same thing one character at a time.
- Thousands of random edits must never lose a word or make an invalid page.
- On hundreds of random sites, every page must be tidy HTML, every internal link must lead to a page that exists, and drafts must not appear anywhere.
- The browser test presses hundreds of random keys, then compares the page, the document and the saved file.

## Limits

These are known, and most are in the [roadmap](ROADMAP.md).

- Blocks move with buttons and keys. There is no dragging yet, and no columns.
- Every publish builds the whole site again: about 1 second for 2,000 posts and 2 seconds for 5,000, on a small two-core machine.
- If the program is killed in the instant between the two renames that swap the new site in, the `site/` folder is missing until the next publish.
- Pictures are published at the size they were added.
- Only the latest saved version of a page is kept. Deleted pages go to `data/trash/`, and for now you bring one back by moving its file to `data/entries/` and starting again.
- One selection cannot cover two blocks.
- Pasting keeps the words, not the formatting.
- All content is held in memory.
- One person, one computer, no login.

## Licence

[MIT](LICENSE). The sample workshop is made up, and its pictures are drawn by code in `src/samples/draw.js`.
