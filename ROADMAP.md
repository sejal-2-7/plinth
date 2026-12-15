# Roadmap

The goal is a CMS that is pleasant to edit with and instant to visit: you move things by picking them up, publishing takes no time you can feel, and visitors never wait for a server.

Each session below is one finished piece of work of three hours or more, with a bar that can be checked. Sessions 1 to 4 add up to **at least 12.5 hours**.

| | Session | Time | Why now |
| --- | --- | --- | --- |
| 1 | Pick up and drop anything, with columns | 3.5–4.5 h | The biggest annoyance in other editors |
| 2 | Publish only what changed | 3–4 h | Speed for the person writing |
| 3 | Fast pages for visitors, measured | 3–4 h | Speed for everyone else |
| 4 | Never lose a version | 3–4 h | Makes it safe to try things |

## Session 1: pick up and drop anything, with columns

Today a page is a flat list, and blocks move one step at a time with buttons.

| Part | Time |
| --- | --- |
| A document that can nest: a section holds columns, columns hold blocks. Old files still open. All editing functions work at any depth. | 1–1.25 h |
| Dragging with the pointer: pick up by a handle, a line shows where it will land, drop beside a block to make columns, scroll at the edges, Escape puts it back | 1.25–1.5 h |
| A panel of blocks to drag in, and picture files dropped straight from the desktop | 0.5–0.75 h |
| The same moves with the keyboard, spoken for screen readers; columns in both themes that stack on a phone; tests and a review of the whole session | 0.75–1 h |

**Done when**
- On random nested pages, thousands of random moves never lose or repeat a block, never put a section inside itself, and undo returns the exact page before.
- The browser test drags with a real mouse: reorder, into a column, out of a column, side by side to make columns, and cancel.
- Dragging on a page of 500 blocks stays above 50 frames a second, measured in the browser.
- Every drag can also be done with the keyboard alone.

**See it:** build the Spoke Shed front page with three columns, using only the mouse.

## Session 2: publish only what changed

Today one corrected typo rebuilds every page. But one post also shows up in other places: the lists, its tags, the feed, the posts next to it, every "latest posts" block, and every page that links to it. The work is finding exactly those.

| Part | Time |
| --- | --- |
| While a page is printed, record everything it read: entries, fields, lists, templates, pictures | 1–1.25 h |
| After a change, work out which pages are out of date, print those, and leave files alone when the result is the same | 1–1.25 h |
| Survive a crash halfway, a theme change, and a `site/` folder that someone edited | 0.5–0.75 h |
| A report of what was rebuilt and why; the bench; tests and a review | 0.5–0.75 h |

**Done when**
- For thousands of random changes in a row, the result is byte for byte the same as building everything from nothing.
- With 5,000 posts, fixing one typo publishes in under 150 ms. Today it takes about 2 seconds.
- Stopping the program at random moments never leaves a broken site.

**See it:** change one title on the large site and read the list of pages it touched, with the reason for each.

## Session 3: fast pages for visitors, measured

A static page can still be slow if it sends a 4 MB photo to a phone.

| Part | Time |
| --- | --- |
| Several sizes of each picture, made in the browser when it is added, and `srcset` so that each screen takes the right one | 1–1.25 h |
| Only the CSS a page uses, file names that change with their contents so that they can be cached for a year, and compressed copies of every text file | 1–1.25 h |
| A measuring tool that opens the site in a real browser on a slow pretend connection, and records size, time to the main content, and how much the page jumps | 0.75–1 h |
| The results in the publish report, with a budget that warns when a page is too heavy; tests and a review | 0.25–0.5 h |

**Done when**
- A post with three large photos sends under 200 KB to a phone, and shows its main content in under 1 second on a simulated 4G connection.
- Nothing moves while the page loads: a layout shift of 0.
- The measurements run with one command and print a before and after table.

**See it:** the same post measured before and after, side by side.

## Session 4: never lose a version

Today saving replaces the last version for good.

| Part | Time |
| --- | --- |
| Every save is kept and stored as small differences; restore any version; bring back deleted pages from a screen instead of a folder | 1–1.25 h |
| Compare two versions inside the page itself: blocks added, removed, moved and changed, and changed words within a paragraph | 1.25–1.5 h |
| Keep unsaved work through a closed tab or a crash; tidy old versions by age; tests and a review | 0.75–1.25 h |

**Done when**
- For random histories, every old version comes back exactly, and applying a comparison to the old version gives the new one.
- 500 versions of a long page take less than 10 times the space of one.
- A moved paragraph shows as moved, not as deleted and added.

**See it:** step through the history of a page and watch the differences in place.

## After that

In no fixed order. Each is a session of its own or more.

5. **Bring in a WordPress site.** Read a WordPress export file: posts, pages, tags, pictures, and the markup of its block editor. Anything that cannot be turned into a block is reported, not dropped. Checked with made-up export files.
6. **Design without code.** Change a theme's colours, type and spacing with live preview, edit templates in the browser with mistakes shown in place, and keep the contrast readable.
7. **Your own content types.** Events, recipes, team members: define the fields, get a form to edit them, and lists that filter and sort.
8. **Search without a server.** An index built while publishing and split into small pieces, so searching 5,000 posts downloads only what one search needs.
9. **Plugins.** New blocks and publishing steps from a folder, with a clear list of what each may do, running apart from the rest so that a broken one cannot take the editor down.
10. **Writing together.** Accounts and roles on your own server, drafts that wait for review, and two people in one page at once.
11. **Select across blocks.** One selection over many blocks, and pasting from documents and web pages with the formatting kept.
12. **More than one language.** Translations that know when the original has changed, with addresses and menus for each language.

## How each session runs

1. Start by using the last session's result for a few minutes, and fix what feels wrong.
2. Agree on the shape of the data and the bar before writing code.
3. Build in the order of the table, with a commit for each part.
4. Finish with `npm run check`, `npm run test:browser` and the "See it" line, done by hand.
