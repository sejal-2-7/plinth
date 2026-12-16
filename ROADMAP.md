# Roadmap

The heart of this project is a build engine: a small system of its own that remembers what every result was made from, works out the least it has to do after a change, and can be stopped at any moment without harm. Plinth, the CMS around it, is its first real user.

Each session below is one finished piece of work of three hours or more, with a bar that can be checked. Sessions 1 and 2 are the engine, **8 to 9 hours**. Sessions 1 to 4 add up to **at least 14.5 hours**.

| | Session | Time | What it gives |
| --- | --- | --- | --- |
| 1 | An engine that knows what depends on what | 4–4.5 h | After a change, only the affected files are made again |
| 2 | Publishing that can be killed at any moment | 4–4.5 h | Always the old site or the new one, never a mixture |
| 3 | Explain it, and make it large | 3–4 h | The reason for every rebuild, at 50,000 posts |
| 4 | Pick up and drop anything, with columns | 3.5–4.5 h | A nested editor, with a preview driven by the engine |

## Where it stands today

`planSite` is a pure function from content to addresses, but it is one big step: any change means printing all of it again. On a made-up site of 5,000 posts, which is 6,507 files, this is how many files really come out different after one edit. Five posts were tried for each kind.

| One edit | Files that change |
| --- | --- |
| A word near the end of a post | 1 |
| A word in the first paragraph, which is also the summary in lists | 4 to 6 |
| The title | 6 to 8 |
| The date, or taking the post off the site | 10 to 571, because the lists after it all shift |

A full publish takes about 2 seconds whichever it was. The difficulty is that no fixed rule gives the right answer: one word can matter to one file or to six, and it depends on what each page happened to read.

Publishing also has a gap. The new folder is swapped in with two renames. If the program dies between them, there is no site at all until someone publishes again.

## Session 1: an engine that knows what depends on what

It lives in `src/engine/` and knows nothing about pages or posts. It is given inputs and named functions, and it records what each function reads while it runs.

| Part | Time |
| --- | --- |
| The core: record reads as they happen, including reads that found nothing; run again only what is out of date; stop early when a result comes out the same; report a loop instead of hanging | 1.25–1.5 h |
| Split `planSite` into small steps on top of it: bodies, summaries, sorted lists, tags, neighbours, menu, feed, links | 1.25 h |
| Keep the record on disk, so that a restart does not mean starting over; drop what nothing uses any more; start clean if the format or the code has changed | 0.75 h |
| Tests, the bench and a review of the whole session | 0.75–1 h |

**Done when**
- After each of 10,000 random changes (edits, new addresses, tags, dates, deletions, menu, settings, templates), the result is byte for byte the same as building everything from nothing.
- A word changed near the end of a post prints exactly one page, and no body edit prints a page that comes out the same.
- With 5,000 posts, a typo is published in under 150 ms in a running editor.
- The engine passes the same kind of test on random graphs that have nothing to do with websites.
- Making the engine forget one kind of read on purpose makes the tests fail.

**See it:** change one word, and read which files were made again.

## Session 2: publishing that can be killed at any moment

| Part | Time |
| --- | --- |
| Store printed files by a hash of their contents, and describe each version of the site in one small list of addresses | 1–1.25 h |
| Switch versions by replacing one pointer file. The plain `site/` folder for ordinary hosts follows from a journal, and is finished or undone at the next start | 1.25 h |
| A test file system that can fail or stop at any single write, flush or rename, and a second test that kills the real program | 1–1.25 h |
| Notice and repair files that someone changed by hand; go back to an earlier version; clear out old ones; tests and a review | 0.75 h |

**Done when**
- Stopping at every single write step in turn, and killing the real program at 1,000 random moments, always ends after a restart in exactly the old site or exactly the new one.
- The built-in site server never serves a mixture, even before the repair.
- A full disk in the middle leaves the old site working, with a clear message.
- Going back to the version before takes under a second with 5,000 posts.

**See it:** kill the program during a publish, again and again, while a second window keeps checking the site.

## Session 3: explain it, and make it large

| Part | Time |
| --- | --- |
| `plinth why <address>` and a screen in the editor: the chain from the change to the page, step by step | 1–1.25 h |
| 50,000 posts: measure time and memory, then fix what is slow; print on several cores when everything must change, as with a new theme | 1.25–1.5 h |
| Publish while someone keeps typing, and rebuild when a theme file changes; tests and a review | 0.75–1.25 h |

**Done when**
- Every reason shown is true: undoing the named change brings back the earlier file exactly.
- With 50,000 posts, a typo is published in under 300 ms.
- A change of theme is at least twice as fast on four cores as on one, with the same bytes.

**See it:** change a date on the large site and follow why page 200 of the blog was made again.

## Session 4: pick up and drop anything, with columns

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
- What is typed shows in the preview within 100 ms, on a site with 5,000 posts.

**See it:** build the Spoke Shed front page with three columns, using only the mouse.

## After that

In no fixed order. Each is a session of its own or more. The first two are planned in detail at the end.

5. **Fast pages for visitors, measured** (3–4 h).
6. **Never lose a version** (3–4 h).
7. **Bring in a WordPress site.** Read a WordPress export file: posts, pages, tags, pictures, and the markup of its block editor. Anything that cannot be turned into a block is reported, not dropped. Checked with made-up export files.
8. **Design without code.** Change a theme's colours, type and spacing with live preview, edit templates in the browser with mistakes shown in place, and keep the contrast readable.
9. **Your own content types.** Events, recipes, team members: define the fields, get a form to edit them, and lists that filter and sort.
10. **Search without a server.** An index built while publishing and split into small pieces, so searching 5,000 posts downloads only what one search needs.
11. **Plugins.** New blocks and publishing steps from a folder, with a clear list of what each may do, running apart from the rest so that a broken one cannot take the editor down.
12. **Writing together.** Accounts and roles on your own server, drafts that wait for review, and two people in one page at once.
13. **Select across blocks.** One selection over many blocks, and pasting from documents and web pages with the formatting kept.
14. **More than one language.** Translations that know when the original has changed, with addresses and menus for each language.

## How each session runs

1. Start by using the last session's result for a few minutes, and fix what feels wrong.
2. Agree on the shape of the data and the bar before writing code.
3. Build in the order of the table, with a commit for each part.
4. Finish with `npm run check`, `npm run test:browser` and the "See it" line, done by hand.

## In detail: fast pages for visitors, measured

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

## In detail: never lose a version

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
