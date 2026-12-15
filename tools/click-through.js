/**
 * Uses the editor in a real browser, with a real mouse and keyboard, the way a
 * person would. Starts its own servers on an empty temporary site.
 *
 *   npm run test:browser
 *
 * Needs Playwright, which is not a dependency of the project:
 * `npm install --no-save playwright`, or set PLAYWRIGHT to the path of a copy.
 * SEED=12 changes the random typing, HEADED=1 shows the window, and CHROME=/path/to/chrome picks the browser.
 */

import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PICTURES } from '../src/samples/draw.js';
import { makeRandom } from '../src/samples/generate.js';

const module = await import(process.env.PLAYWRIGHT ?? 'playwright').catch(() => {
  console.error('This needs Playwright. Run: npm install --no-save playwright');
  process.exit(2);
});
const chromium = module.chromium ?? module.default.chromium;
const root = fileURLToPath(new URL('..', import.meta.url));

/** Finds two free ports in a row. @returns {Promise<number>} */
async function freePorts() {
  const isFree = (/** @type {number} */ port) =>
    new Promise((resolve) => {
      const server = createServer().once('error', () => resolve(false));
      server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
    });
  for (let port = 4400; port < 4500; port += 2) if ((await isFree(port)) && (await isFree(port + 1))) return port;
  throw new Error('No free ports between 4400 and 4500.');
}

const dir = await mkdtemp(path.join(tmpdir(), 'plinth-browser-'));
const port = await freePorts();
const home = `http://127.0.0.1:${port}`;
const siteHome = `http://127.0.0.1:${port + 1}`;
const server = spawn(process.execPath, ['bin/plinth.js', 'serve', '--data', `${dir}/data`, '--out', `${dir}/site`, '--port', String(port)], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((resolve, reject) => {
  server.stdout.once('data', resolve);
  server.once('exit', () => reject(new Error('The server did not start.')));
});

const browser = await chromium.launch({ headless: !process.env.HEADED, ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.setDefaultTimeout(8000);
/** @type {string[]} */
const problems = [];
page.on('console', (/** @type {any} */ m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (/** @type {Error} */ e) => problems.push(String(e.stack)));

/** What the editor shows, as short text: `P:words`, `UL:one|two`. @returns {Promise<string[]>} */
const shown = () =>
  page.$$eval('.canvas .block', (/** @type {HTMLElement[]} */ blocks) =>
    blocks.map((b) => {
      const fields = [...b.querySelectorAll('[data-item]')];
      const tag = fields[0] ? (fields[0].tagName === 'LI' ? fields[0].parentElement : fields[0])?.tagName : b.className.replace('block block-', '');
      return fields.length > 0 ? `${tag}:${fields.map((f) => f.textContent).join('|')}` : tag;
    }),
  );
const press = (/** @type {string} */ keys) => page.keyboard.press(keys);
const type = (/** @type {string} */ text) => page.keyboard.type(text);
const save = async () => {
  await press('Control+s');
  await page.waitForFunction(() => document.querySelector('.save-state')?.textContent === 'Saved');
};
/** @returns {Promise<any>} the entry that is open, as the server has it */
const stored = async () => {
  const id = new URL(page.url()).hash.split('/')[2];
  return (await page.request.get(`${home}/api/entries/${id}`)).json();
};
/** @param {string} name @param {() => Promise<void>} run */
async function step(name, run) {
  try {
    await run();
    assert.deepEqual(problems, [], 'The browser reported a problem');
    console.log(`ok    ${name}`);
  } catch (error) {
    console.log(`FAIL  ${name}`);
    await page.screenshot({ path: path.join(tmpdir(), 'plinth-failure.png') });
    console.log(`      screenshot: ${path.join(tmpdir(), 'plinth-failure.png')}`);
    throw error;
  }
}

try {
  await step('make a post from the empty list', async () => {
    await page.goto(home);
    await page.getByText('No posts yet').waitFor();
    await page.getByRole('button', { name: 'New post' }).click();
    await page.locator('.title').waitFor();
    await page.waitForFunction(() => document.activeElement?.classList.contains('title'));
    await type('My first post');
    assert.equal(await page.getByLabel('Address').inputValue(), 'my-first-post');
  });

  await step('typing, Enter and Backspace', async () => {
    await press('Enter');
    await type('One two');
    await press('Enter');
    await type('three');
    assert.deepEqual(await shown(), ['P:One two', 'P:three']);
    await press('Home');
    await press('Backspace');
    assert.deepEqual(await shown(), ['P:One twothree']);
    await type(' ');
    assert.deepEqual(await shown(), ['P:One two three']);
  });

  await step('Shift+Enter makes a line break that can be typed after', async () => {
    await press('End');
    await press('Shift+Enter');
    await type('next line');
    await save();
    assert.deepEqual((await stored()).blocks[0].text, [{ text: 'One two three\nnext line' }]);
  });

  await step('bold by selecting, and by switching it on before typing', async () => {
    await press('Enter');
    await type('plain ');
    await press('Control+b');
    await type('strong');
    await press('Control+b');
    await type(' end');
    await press('Shift+Home');
    await press('Control+i');
    await save();
    assert.deepEqual((await stored()).blocks[1].text, [
      { text: 'plain ', italic: true },
      { text: 'strong', bold: true, italic: true },
      { text: ' end', italic: true },
    ]);
  });

  await step('the / menu adds a list, and an empty item ends it', async () => {
    await press('End');
    await press('Enter');
    await type('/');
    await page.getByRole('menu').waitFor();
    await type('l');
    await press('Enter');
    await type('first');
    await press('Enter');
    await type('second');
    await press('Enter');
    await press('Enter');
    await type('after');
    assert.deepEqual((await shown()).slice(2), ['UL:first|second', 'P:after']);
  });

  await step('turning text into a heading', async () => {
    await page.getByLabel('Kind of text').selectOption('heading2');
    assert.deepEqual((await shown()).slice(3), ['H2:after']);
  });

  await step('undo all the way back, then redo it all', async () => {
    const before = await shown();
    const undo = page.getByRole('button', { name: 'Undo (Ctrl+Z)' });
    for (let i = 0; (await undo.isEnabled()) && i < 100; i++) await undo.click();
    assert.deepEqual(await shown(), ['P:']);
    const redo = page.getByRole('button', { name: 'Redo (Ctrl+Shift+Z)' });
    for (let i = 0; (await redo.isEnabled()) && i < 100; i++) await redo.click();
    assert.deepEqual(await shown(), before);
  });

  await step('moving a block with the keyboard and the buttons', async () => {
    await page.locator('.canvas h2').click();
    await press('Alt+ArrowUp');
    assert.deepEqual((await shown()).slice(2), ['H2:after', 'UL:first|second']);
    await type('!');
    assert.ok((await shown())[2]?.includes('!'), 'the cursor stayed in the block');
    await page.locator('.block-heading').getByRole('button', { name: 'Move down' }).click();
    assert.equal((await shown())[2], 'UL:first|second');
  });

  await step('arrow keys walk between blocks', async () => {
    await page.locator('.canvas li').first().click();
    await press('Home');
    await press('ArrowLeft');
    await type('<');
    assert.ok((await shown())[1]?.endsWith('<'));
    await press('ArrowRight');
    await type('>');
    assert.ok((await shown())[2]?.startsWith('UL:>first'));
    await press('ArrowDown');
    await press('ArrowDown');
    await type('#');
    assert.match((await shown())[3] ?? '', /^H2:.*#/);
  });

  await step('paste keeps the words and drops the styling', async () => {
    await press('End');
    await press('Enter');
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData('text/html', '<h1 onclick="x">a</h1><script>b</script>');
      data.setData('text/plain', 'pasted one\r\n\r\npasted two');
      document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    assert.deepEqual((await shown()).slice(4), ['P:pasted one', 'P:pasted two']);
  });

  await step('links to a page and to an address', async () => {
    await press('Shift+Home');
    await press('Control+k');
    await page.getByRole('dialog').getByRole('textbox').fill('javascript:alert(1)');
    await press('Enter');
    await page.getByRole('alert').waitFor();
    await page.getByRole('dialog').getByRole('textbox').fill('example.com/wheels');
    await press('Enter');
    await page.locator('.canvas a').waitFor();
    await save();
    assert.deepEqual((await stored()).blocks[5].text, [{ text: 'pasted two', href: 'https://example.com/wheels' }]);
  });

  await step('adding a picture from a file', async () => {
    const file = path.join(dir, 'A bike.png');
    await writeFile(file, /** @type {() => Buffer} */ (PICTURES['bike-in-the-shed'])());
    await page.getByRole('button', { name: 'Add a block', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Picture' }).click();
    await page.getByRole('button', { name: 'Choose a picture' }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('dialog').getByRole('button', { name: 'Add pictures' }).click();
    await (await chooser).setFiles(file);
    await page.getByLabel('Description', { exact: true }).last().fill('A bike');
    await save();
    const image = (await stored()).blocks[6];
    assert.deepEqual([image.type, image.alt], ['image', 'A bike']);
  });

  await step('the preview shows what is typed, before it is saved', async () => {
    await page.getByRole('button', { name: 'Preview' }).click();
    const frame = page.frameLocator('iframe[title="Preview"]');
    await frame.getByRole('heading', { name: 'My first post' }).waitFor();
    await page.locator('.canvas p').first().click();
    await press('Control+Home');
    await type('LIVE ');
    await frame.getByText('LIVE One two three').waitFor();
    await page.getByRole('button', { name: 'Preview' }).click();
  });

  await step('leaving with unsaved changes asks first', async () => {
    const address = page.url();
    await page.getByRole('link', { name: 'Pages' }).click();
    await page.getByRole('button', { name: 'Stay here' }).click();
    await page.waitForFunction((/** @type {string} */ a) => location.href === a, address);
    assert.match((await shown())[0] ?? '', /LIVE/);
  });

  await step('publish, and read it as a visitor', async () => {
    await page.getByLabel('Show on the site').check();
    await page.getByRole('button', { name: 'Publish site' }).click();
    await page.getByText('Everything is published').waitFor();
    const visitor = await context.newPage();
    await visitor.goto(siteHome);
    await visitor.getByRole('link', { name: 'My first post' }).first().click();
    await visitor.getByText('LIVE One two three').waitFor();
    assert.equal(await visitor.locator('strong').first().textContent(), 'strong');
    assert.equal(await visitor.locator('img').evaluate((/** @type {HTMLImageElement} */ i) => i.decode().then(() => i.naturalWidth)), 1280);
    await visitor.close();
  });

  await step('a second tab cannot overwrite a newer version', async () => {
    const entry = await stored();
    await page.request.put(`${home}/api/entries/${entry.id}`, { data: { ...entry, title: 'Changed elsewhere' } });
    await page.locator('.title').fill('Mine');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Keep editing' }).click();
    assert.equal(await page.locator('.title').inputValue(), 'Mine');
    assert.equal((await stored()).title, 'Changed elsewhere');
    problems.length = 0; // Chrome logs the refused save, as it should
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('button', { name: 'Reload and lose my changes' }).click();
    await page.waitForFunction(() => /** @type {HTMLTextAreaElement | null} */ (document.querySelector('.title'))?.value === 'Changed elsewhere');
    problems.length = 0;
  });

  await step('random typing: the page, the document and the file always agree', async () => {
    const random = makeRandom(Number(process.env.SEED ?? 7));
    const pick = (/** @type {string[]} */ list) => /** @type {string} */ (list[Math.floor(random() * list.length)]);
    const keys = ['Enter', 'Enter', 'Backspace', 'Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End',
      'Shift+Enter', 'Shift+ArrowLeft', 'Shift+Home', 'Control+b', 'Control+i', 'Control+e', 'Control+z', 'Control+Shift+z', 'Alt+ArrowUp', 'Alt+ArrowDown', 'Control+Backspace'];
    await page.locator('.canvas p').first().click();
    for (let i = 1; i <= 600; i++) {
      if (random() < 0.45) await type(pick(['a', 'b ', ' ', 'word', 'é', '🚲', '<i>']));
      else await press(pick(keys));
      if (random() < 0.05) await page.getByLabel('Kind of text').selectOption(pick(['paragraph', 'heading2', 'list', 'list1', 'quote'])).catch(() => {});
      if (i % 20 !== 0) continue;
      if (await page.evaluate(() => document.querySelector('.save-state')?.textContent !== 'Saved')) await save();
      const entry = await stored();
      const inFile = entry.blocks.flatMap((/** @type {any} */ b) => (b.type === 'list' ? b.items : b.text ? [b.text] : []));
      const words = inFile.map((/** @type {any[]} */ spans) => spans.map((s) => s.text).join('').replaceAll('\n', ''));
      const onPage = await page.$$eval('.canvas [data-item]', (/** @type {HTMLElement[]} */ f) => f.map((x) => (x.textContent ?? '').replaceAll(' ', ' ')));
      assert.deepEqual(onPage, words, `after ${i} keys`);
      const marks = await page.$$eval('.canvas [data-item]', (/** @type {HTMLElement[]} */ f) => f.map((x) => [...x.querySelectorAll('strong, b')].map((e) => e.textContent).join('')));
      const marksInFile = inFile.map((/** @type {any[]} */ spans) => spans.filter((s) => s.bold).map((s) => s.text.replaceAll('\n', '')).join(''));
      assert.deepEqual(marks, marksInFile, `bold after ${i} keys`);
    }
  });

  await step('settings, pictures and deleting', async () => {
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByLabel('Site name').fill('Renamed');
    await page.getByLabel('Almanac').check();
    await page.getByLabel('Add a page to the menu').selectOption({ label: 'Changed elsewhere' });
    await page.getByRole('button', { name: 'Save settings' }).click();
    await page.getByRole('link', { name: 'Renamed' }).waitFor();
    await page.getByRole('link', { name: 'Pictures' }).click();
    await page.getByRole('button', { name: 'Delete A bike.png' }).waitFor();
    await page.getByRole('link', { name: 'Posts' }).click();
    await page.getByRole('link', { name: 'Changed elsewhere' }).click();
    await page.getByRole('button', { name: 'Delete this post' }).click();
    await page.getByRole('button', { name: 'Delete post' }).click();
    await page.getByText('No posts yet').waitFor();
  });
  console.log('\nEverything worked.');
} finally {
  await browser.close();
  server.kill();
  await rm(dir, { recursive: true, force: true });
}
