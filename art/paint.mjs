// Paints the pictures in client/art. Run after changing anything in this folder:
//   node art/paint.mjs                 paints them all (about a minute)
//   node art/paint.mjs seat- flame     only the ones whose name starts with one of these
// It needs e2e's Playwright (cd e2e && npm ci), since the painting is done on a browser's canvas.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, '../e2e/x.js'))('playwright');
const out = join(here, '../client/art');
const only = process.argv.slice(2);
const mix = readFileSync(join(here, '../client/js/daylight.js'), 'utf8').replace("'use strict';", ''); // dlMix
const code = [mix, ...['painter.js', 'scenes.js', 'skies.js', 'drawings.js', 'icons.js', 'pieces.js'].map((f) => readFileSync(join(here, f), 'utf8'))].join('\n');

const browser = await chromium.launch();
const open = async () => {
  const page = await browser.newPage();
  await page.addScriptTag({ content: `${code}\nwindow.PICTURES = PICTURES;` });
  return page;
};
const first = await open();
const names = (await first.evaluate(() => Object.keys(window.PICTURES))).filter((n) => !only.length || only.some((o) => n.startsWith(o)));
const work = async (page) => {
  for (let name; (name = names.shift());) {
    const url = await page.evaluate(async (n) => { const [quality, paint] = window.PICTURES[n]; return (await paint()).toDataURL('image/webp', quality); }, name);
    const file = join(out, `${name}.webp`);
    mkdirSync(dirname(file), { recursive: true });
    const bytes = Buffer.from(url.split(',')[1], 'base64');
    writeFileSync(file, bytes);
    console.log(`${name} ${Math.round(bytes.length / 1024)} kB`);
  }
};
await Promise.all([first, ...await Promise.all(Array.from({ length: Math.min(3, availableParallelism() - 1) }, open))].map(work));
await browser.close();
