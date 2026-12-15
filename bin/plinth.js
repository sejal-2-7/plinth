#!/usr/bin/env node
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { generateSite } from '../src/samples/generate.js';
import { seedSpokeShed } from '../src/samples/spoke-shed.js';
import { createAdminServer } from '../src/server/admin-server.js';
import { Publisher } from '../src/server/publisher.js';
import { createSiteServer } from '../src/server/site-server.js';
import { planSite } from '../src/site/plan.js';
import { publishSite } from '../src/site/publish.js';
import { loadTheme } from '../src/site/theme.js';
import { SiteStore } from '../src/store/site-store.js';

const HELP = `Plinth, a block-based content management system

  plinth serve      open the editor and the published site in your browser
  plinth seed       fill an empty site with the sample content
  plinth publish    write the whole site to a folder
  plinth bench      measure publishing on a large made-up site

Options
  --data <folder>   where the content is kept          (data)
  --out <folder>    where the site is written          (site)
  --port <number>   the editor; the site gets the next (4330)
  --posts <number>  how large the bench site is        (2000)
`;

const themesDir = fileURLToPath(new URL('../themes', import.meta.url));

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      data: { type: 'string', default: 'data' },
      out: { type: 'string', default: 'site' },
      port: { type: 'string', default: '4330' },
      posts: { type: 'string', default: '2000' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const command = positionals[0] ?? 'help';
  if (values.help || command === 'help') return console.log(HELP);
  const dataDir = path.resolve(values.data);
  const outDir = path.resolve(values.out);
  const inside = path.relative(outDir, dataDir);
  if (!inside.startsWith('..') && !path.isAbsolute(inside)) {
    throw new Error('--data cannot be inside --out, because publishing replaces that folder.');
  }

  switch (command) {
    case 'serve':
      return serve(dataDir, outDir, wholeNumber(values.port, '--port', 1, 65534));
    case 'seed': {
      const store = await SiteStore.open(dataDir);
      if (store.entries.size > 0 || store.media.size > 0) {
        throw new Error(`${dataDir} already has content. Choose another folder with --data, or move this one away first.`);
      }
      await seedSpokeShed(store);
      return console.log(`Added ${store.entries.size} sample pages and posts, and ${store.media.size} pictures.`);
    }
    case 'publish': {
      const store = await SiteStore.open(dataDir);
      const report = await new Publisher(store, themesDir, outDir).publish();
      console.log(`Published ${report.pages} pages (${report.files} files, ${kb(report.bytes)}) in ${report.ms} ms to ${outDir}`);
      for (const w of report.warnings) console.log(`  ${w.path}  ${w.message}`);
      return undefined;
    }
    case 'bench':
      return bench(wholeNumber(values.posts, '--posts', 1, 100_000));
    default:
      throw new Error(`There is no command called "${command}". Run "plinth help" to see them all.`);
  }
}

/**
 * @param {string} text
 * @param {string} name
 * @param {number} min
 * @param {number} max
 */
function wholeNumber(text, name, min, max) {
  const n = Number(text);
  if (!/^\d+$/.test(text) || n < min || n > max) throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
  return n;
}

/** @param {number} bytes */
const kb = (bytes) => `${Math.round(bytes / 1024).toLocaleString('en')} KB`;

/**
 * @param {string} dataDir
 * @param {string} outDir
 * @param {number} port
 */
async function serve(dataDir, outDir, port) {
  const store = await SiteStore.open(dataDir);
  const publisher = await new Publisher(store, themesDir, outDir).load();
  const base = () => publisher.last?.base ?? '';
  const siteUrl = () => `http://127.0.0.1:${port + 1}${base()}/`;
  await listen(createAdminServer({ store, publisher, themesDir, siteUrl }), port);
  await listen(createSiteServer({ outDir, base }), port + 1);
  console.log(`Editor          http://127.0.0.1:${port}/`);
  console.log(`Published site  ${siteUrl()}`);
  if (store.entries.size === 0) console.log('\nThis site is empty. For sample content, stop this and run "npm run seed" first.');
}

/**
 * @param {import('node:http').Server} server
 * @param {number} port
 * @returns {Promise<void>}
 */
function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', (/** @type {NodeJS.ErrnoException} */ error) => {
      reject(error.code === 'EADDRINUSE' ? new Error(`Port ${port} is already in use. Pick another with --port.`) : error);
    });
    server.listen(port, '127.0.0.1', resolve);
  });
}

/** @param {number} posts */
async function bench(posts) {
  const theme = await loadTheme(themesDir, 'workshop');
  const snapshot = generateSite(posts);
  const started = performance.now();
  const plan = planSite(snapshot, theme);
  const planned = performance.now();
  for (const route of plan.routes) await route.render();
  const rendered = performance.now();
  const dir = await mkdtemp(path.join(tmpdir(), 'plinth-bench-'));
  try {
    const report = await publishSite(snapshot, theme, path.join(dir, 'site'));
    console.log(`${posts} posts, ${report.files} files, ${kb(report.bytes)}`);
    console.log(`  plan      ${(planned - started).toFixed(0).padStart(6)} ms`);
    console.log(`  render    ${(rendered - planned).toFixed(0).padStart(6)} ms`);
    console.log(`  publish   ${report.ms.toFixed(0).padStart(6)} ms   (plan, render and write everything)`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error && error.stack && process.env.DEBUG ? error.stack : `plinth: ${error.message}`);
  process.exitCode = 1;
});
